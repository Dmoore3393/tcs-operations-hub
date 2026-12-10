"use client";

import { isRespiteAdministrator } from "@/lib/respite";

import {readStaffActivity,writeStaffActivity,clearStaffActivity,staffIdleExpired} from '@/lib/staff-session-idle';
import {canApproveChildSchedules} from "@/lib/child-schedule-authority";
import { isSupabaseConfigured, supabase, supabaseAuthStorageKey } from "@/lib/supabase/client";
import {
  canUsePopUpInspections,
  employeeCanAccessRoute,
  employeeCanReadState,
  employeeCanWriteState,
  isEmployeeAccessRole,
  isLicenseeAccessRole,
  isOwnerAccessRole,
  isSupportedAccessRole,
  normalizeAccessRole,
} from "@/lib/team-access";
import { clearImportDrafts } from "@/lib/brightwheel-import-draft";
import { requestStaffProfile, retryStaffProfile, StaffAccessUnavailable } from "@/lib/staff-profile-request";
import { unregisterCurrentNativeDevice } from "@/lib/push-client";
import { signOutWithLocalRecovery } from "@/lib/supabase/sign-out";
import type { Session, User } from "@supabase/supabase-js";
import { AlertTriangle, Database, LockKeyhole, LogOut } from "lucide-react";
import AppLoadingScreen from "@/components/pwa/AppLoadingScreen";
import { useRouter } from "next/navigation";
import { useHubPathname } from "@/hooks/useHubPathname";
import { stationFromQuery, stationPath } from "@/lib/staff-clock-stations";
import { normalizeHubPathname } from "@/lib/route-pathname";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

export type StaffAccessProfile = {
  preferred_language?:"en"|"es"|null;
  primary_location?:string|null;
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  locations: string[];
  permissions: string[];
  is_active: boolean;
  organization_id: string;
  invited_at: string | null;
  accepted_at: string | null;
  lane_profile_id: string | null;
  job_title: string | null;
  secondary_title: string | null;
  lane_level: number | null;
  lane_group: string | null;
  reports_to_label: string | null;
};

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: StaffAccessProfile | null;
  loading: boolean;
  isPasswordRecovery: boolean;
  isSystemOwner: boolean;
  isCorporateAdmin: boolean;
  isLocationLicensee: boolean;
  isEmployee: boolean;
  isLocationRestricted: boolean;
  canManageSystem: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const ownerOnlyRoutes = new Set(["/settings", "/team-access", "/locations", "/audit-log", "/app-readiness", "/marketing", "/executive-dashboard", "/payroll-ops", "/account-deletion-requests"]);
const ownerOnlyReadStateKeys = new Set(["tcs-settings"]);
const ownerOnlyWriteStateKeys = new Set([
  "tcs-settings",
  "tcs-locations-v2",
  "tcs-location-hours-v2",
  "tcs-schools-v2",
  "tcs-vehicles-v2",
  "tcs-timesheet-department-routes-v1",
  "tcs-employee-bulletin-v1",
  "tcs-team-trainings-v1",
]);
const trainingAdminNames = new Set(["danielle moore", "jennifer thomason", "heather graham"]);

function isParentPortalRoute(pathname: string) {
  return pathname === "/parent-login" || pathname === "/parent" || pathname.startsWith("/parent/");
}

function isPublicInfoRoute(pathname: string) {
  return pathname === "/password-recovery" || pathname === "/privacy" || pathname === "/terms" || pathname === "/support" || pathname === "/account";
}

function isTrainingAdminProfile(profile: StaffAccessProfile | null) {
  if (!profile) return false;
  if (isOwnerAccessRole(profile.role)) return true;
  return trainingAdminNames.has((profile.full_name || "").trim().toLowerCase());
}

function isAssignedTimesheetStaff(profile: StaffAccessProfile | null) {
  if (!profile) return false;
  const name = (profile.full_name || "").trim().toLowerCase();
  return ["nathaly", "dynasty", "latrice", "danielle", "jennifer", "heather", "anthony", "tony"].some((firstName) => new RegExp(`\\b${firstName}\\b`).test(name))
    || /\bnoah\b/.test(name);
}

export function normalizedStaffRole(role = "") {
  return normalizeAccessRole(role);
}

export function isOwnerRole(role = "") {
  return isOwnerAccessRole(role);
}

export function isCorporateAdminRole(role = "") {
  return isOwnerAccessRole(role);
}

export function isLicenseeRole(role = "") {
  return isLicenseeAccessRole(role);
}

export function isEmployeeRole(role = "") {
  return isEmployeeAccessRole(role);
}

export function isApprovedPilotRole(role = "") {
  return isSupportedAccessRole(role);
}

export function canAccessRoute(profile: StaffAccessProfile | null, routePathname: string) {
  const pathname = normalizeHubPathname(routePathname);
  if (!profile) return false;
  if (pathname === "/inspection-results" || pathname.startsWith("/inspection-results/")) return canUsePopUpInspections(profile) || (profile.is_active && isLicenseeRole(profile.role));
  if (pathname === "/pop-up-inspections" || pathname.startsWith("/pop-up-inspections/")) return canUsePopUpInspections(profile);
  if (pathname === "/respite" || pathname.startsWith("/respite/")) return isRespiteAdministrator(profile);
  if (pathname === "/timesheets" && isAssignedTimesheetStaff(profile)) return true;
  if (isOwnerRole(profile.role)) return true;
  if (isLicenseeRole(profile.role)) return !ownerOnlyRoutes.has(pathname);
  if (isEmployeeRole(profile.role)) return employeeCanAccessRoute(profile.permissions ?? [], pathname);
  return false;
}

export function canReadStateKey(profile: StaffAccessProfile | null, stateKey: string) {
  if (!profile) return false;
  if (isOwnerRole(profile.role)) return true;
  if (isLicenseeRole(profile.role)) return !ownerOnlyReadStateKeys.has(stateKey);
  if (isEmployeeRole(profile.role)) return employeeCanReadState(profile.permissions ?? [], stateKey);
  return false;
}

export function canWriteStateKey(profile: StaffAccessProfile | null, stateKey: string) {
  if (!profile) return false;
  if(stateKey==="tcs-child-schedules-v2")return canApproveChildSchedules(profile);
  if (stateKey === "tcs-team-trainings-v1" && isTrainingAdminProfile(profile)) return true;
  if (isOwnerRole(profile.role)) return true;
  if (isLicenseeRole(profile.role)) return !ownerOnlyWriteStateKeys.has(stateKey);
  if (isEmployeeRole(profile.role)) return employeeCanWriteState(profile.permissions ?? [], stateKey);
  return false;
}

export function canAccessStateKey(profile: StaffAccessProfile | null, stateKey: string) {
  return canReadStateKey(profile, stateKey);
}

function initials(name: string, email: string) {
  const source = name.trim() || email;
  return source
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}


const AUTH_OPERATION_TIMEOUT_MS = 8000;

function withTimeout<T>(operation: PromiseLike<T>, label: string) {
  let timer: number | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out`));
    }, AUTH_OPERATION_TIMEOUT_MS);
  });

  return Promise.race([Promise.resolve(operation), timeout]).finally(() => {
    if (timer !== undefined) window.clearTimeout(timer);
  });
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = useHubPathname();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [storedProfile, setProfile] = useState<StaffAccessProfile | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [checkingFamilyAccess, setCheckingFamilyAccess] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [staffAccessUnavailable, setStaffAccessUnavailable] = useState(false);
  const profile = storedProfile?.user_id === session?.user.id ? storedProfile : null;
  const activeSessionRef = useRef<Session | null>(null);
  const verificationGenerationRef = useRef(0);
  const pendingProfileRef = useRef<{ token: string; task: Promise<void> } | null>(null);
  const [isPasswordRecovery,setIsPasswordRecovery]=useState(false);
  const signingOutRef = useRef(false);
  const verifiedStaffUserRef = useRef<string | null>(null);
  const lastActivityRef = useRef(0);
  const timeoutTriggeredRef = useRef(false);

  const loadProfile = useCallback((activeSession: Session | null): Promise<void> => {
    if (!activeSession || signingOutRef.current) return Promise.resolve();
    const token = activeSession.access_token;
    const generation = verificationGenerationRef.current;
    const isCurrent = () => !signingOutRef.current &&
      verificationGenerationRef.current === generation && activeSessionRef.current?.access_token === token;
    if (!isCurrent()) return Promise.resolve();
    if (pendingProfileRef.current?.token === token) return pendingProfileRef.current.task;

    const task = (async () => {
      try {
        const payload = await retryStaffProfile(
          () => requestStaffProfile<StaffAccessProfile>(token, 8_000),
          isCurrent,
          () => setStaffAccessUnavailable(true),
        );
        if (!payload || !isCurrent()) return;
        if (payload.profile.user_id !== activeSession.user.id || !isApprovedPilotRole(payload.profile.role)) {
          throw new Error("This account does not have approved staff access. Ask a TCS Owner/Admin to check Team Access.");
        }

        verifiedStaffUserRef.current = payload.profile.user_id;
        setAccessError("");
        setStaffAccessUnavailable(false);
        setProfile({
          ...payload.profile,
          permissions: Array.isArray(payload.profile.permissions) ? payload.profile.permissions : [],
          locations: Array.isArray(payload.profile.locations) ? payload.profile.locations : [],
        });
      } catch (error) {
        if (!isCurrent()) return;
        verifiedStaffUserRef.current = null;
        setProfile(null);
        setStaffAccessUnavailable(error instanceof StaffAccessUnavailable);
        setAccessError(error instanceof Error ? error.message : "The Hub could not finish checking your staff access.");
        throw error;
      }
    })().finally(() => {
      if (pendingProfileRef.current?.task === task) pendingProfileRef.current = null;
      if (isCurrent()) setLoading(false);
    });

    pendingProfileRef.current = { token, task };
    return task;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let mounted = true;
    let receivedAuthEvent = false;

    const setActiveSession = (nextSession: Session | null, isRecovery = false) => {
      if (!nextSession || isRecovery || activeSessionRef.current?.user.id !== nextSession.user.id) {
        verificationGenerationRef.current += 1;
        pendingProfileRef.current = null;
        verifiedStaffUserRef.current = null;
        setProfile(null);
        setAccessError("");
        setStaffAccessUnavailable(false);
      }
      activeSessionRef.current = nextSession;
      setSession(nextSession);
      setLoading(Boolean(nextSession && verifiedStaffUserRef.current !== nextSession.user.id));
    };

    void (async () => {
      try {
        const { data, error } = await withTimeout(supabase.auth.getSession(), "Secure sign-in check");
        if (!mounted || signingOutRef.current || receivedAuthEvent) return;
        setActiveSession(data.session ?? null);
        if (error) setAccessError(error.message);
        void loadProfile(data.session ?? null).catch(() => { /* The access screen reports the error. */ });
      } catch {
        if (!mounted || signingOutRef.current || receivedAuthEvent) return;
        setActiveSession(null);
        setAccessError("The Hub could not finish checking your sign-in. Please sign in again.");
      }
    })();

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (signingOutRef.current) return;
      receivedAuthEvent = true;
      const isRecovery = _event === "PASSWORD_RECOVERY";
      if (isRecovery || !nextSession) setIsPasswordRecovery(isRecovery);
      setActiveSession(nextSession, isRecovery);
      if (!nextSession) {
        try { clearImportDrafts(window.sessionStorage); } catch { /* Storage may be unavailable. */ }
        return;
      }

      // Keep the Supabase callback synchronous while it holds the auth lock.
      window.setTimeout(() => {
        if (mounted) void loadProfile(nextSession).catch(() => { /* The access screen reports the error. */ });
      }, 0);
    });

    return () => {
      mounted = false;
      verificationGenerationRef.current += 1;
      activeSessionRef.current = null;
      pendingProfileRef.current = null;
      subscription.subscription.unsubscribe();
    };
  }, [loadProfile]);

  useEffect(() => {
    if (loading || !isSupabaseConfigured) return;
    if (isParentPortalRoute(pathname) || isPublicInfoRoute(pathname)) return;

    const station = ["/time-clock", "/login", "/accept-invite"].includes(pathname) ? stationFromQuery(window.location.search) : null;
    if (!session) {
      if (pathname !== "/login" && pathname !== "/accept-invite") router.replace(station ? stationPath(station, "/login") : "/login");
      return;
    }

    if (!profile) return;

    if (!profile.accepted_at && pathname !== "/accept-invite") {
      router.replace(station ? stationPath(station, "/accept-invite") : "/accept-invite");
      return;
    }

    if (station && profile.accepted_at && !isPasswordRecovery && (pathname === "/login" || pathname === "/accept-invite")) {
      router.replace(stationPath(station));
      return;
    }

    const maintenanceOnly=isEmployeeRole(profile.role) && (profile.permissions||[]).some(permission=>permission==="maintenance_view"||permission==="maintenance_manage") && (profile.permissions||[]).every(permission=>permission==="maintenance_view"||permission==="maintenance_manage"||permission==="transportation");
    if(profile.accepted_at && !isPasswordRecovery && maintenanceOnly && ["/","/login","/accept-invite"].includes(pathname)){router.replace("/maintenance");return;}
    if (profile.accepted_at && !isPasswordRecovery && (pathname === "/login" || pathname === "/accept-invite")) {
      router.replace("/");
    }
  }, [loading, pathname, profile, router, session,isPasswordRecovery]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      // Let effect cleanup cancel a superseded check before updating the UI.
      await Promise.resolve();
      if (cancelled || signingOutRef.current) return;
      if (
        loading || !isSupabaseConfigured || !session || profile || staffAccessUnavailable ||
        isParentPortalRoute(pathname) || isPublicInfoRoute(pathname) || pathname === "/login" ||
        (pathname === "/time-clock" && stationFromQuery(window.location.search))
      ) {
        setCheckingFamilyAccess(false);
        return;
      }
      setCheckingFamilyAccess(true);
      try {
        const response = await withTimeout(
          fetch("/api/parent/overview", {
            method: "GET",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${session.access_token}`,
              "Cache-Control": "no-cache",
            },
          }),
          "Family access check",
        );
        if (!cancelled && response.ok) {
          router.replace("/parent");
          return;
        }
      } catch {
        // If this is not a family account, fall through to the normal staff-access message.
      } finally {
        if (!cancelled) setCheckingFamilyAccess(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loading, pathname, profile, router, session, staffAccessUnavailable]);

  const signedInAccessToken = session?.access_token;
  const signedInUserId = session?.user.id;
  const signOut = useCallback(async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    if(signedInUserId)clearStaffActivity(window.localStorage,signedInUserId);
    try { clearImportDrafts(window.sessionStorage); } catch { /* Sign-out still clears credentials. */ }
    setLoading(true);
    try {
      if (supabase) {
        if (signedInAccessToken) await unregisterCurrentNativeDevice(signedInAccessToken);
        const auth = supabase.auth;
        await signOutWithLocalRecovery(
          (options) => auth.signOut(options),
          window.localStorage,
          supabaseAuthStorageKey,
        );
      }
      verificationGenerationRef.current += 1;
      activeSessionRef.current = null;
      pendingProfileRef.current = null;
      setSession(null);
      setProfile(null);
      setAccessError("");
      // A full navigation drops stale in-memory Auth state and pending checks.
      const station = normalizeHubPathname(window.location.pathname) === "/time-clock" ? stationFromQuery(window.location.search) : null;
      window.location.replace(station ? stationPath(station, "/login") : "/login");
    } catch {
      signingOutRef.current = false;
      setLoading(false);
      setAccessError("The Hub could not clear this device's sign-in. Please close the app and retry.");
    }
  }, [signedInAccessToken,signedInUserId]);

  useEffect(() => {
    if (!session || !profile || session.user.id!==profile.user_id || pathname === "/login") return;

    const userId=profile.user_id;
    timeoutTriggeredRef.current = false;
    const now=Date.now(),saved=readStaffActivity(window.localStorage,userId,now);
    lastActivityRef.current=saved??now;
    if(saved===null)writeStaffActivity(window.localStorage,userId,now);

    const enforceTimeout = () => {
      if (timeoutTriggeredRef.current) return;
      const now=Date.now(),otherTab=readStaffActivity(window.localStorage,userId,now);
      if(otherTab!==null&&otherTab>lastActivityRef.current)lastActivityRef.current=otherTab;
      if (!staffIdleExpired(lastActivityRef.current,now)) return;
      timeoutTriggeredRef.current = true;
      window.sessionStorage.setItem("tcs-security-timeout", "1");
      void signOut();
    };
    const markActivity = () => {
      if(document.visibilityState!=="visible"||timeoutTriggeredRef.current)return;
      // A click after suspension must not revive an already-idle session.
      enforceTimeout();
      if(timeoutTriggeredRef.current)return;
      lastActivityRef.current=Date.now();
      writeStaffActivity(window.localStorage,userId,lastActivityRef.current);
    };
    enforceTimeout();

    const visibility = () => {
      if (document.visibilityState === "visible") {
        enforceTimeout();
        if (!timeoutTriggeredRef.current) markActivity();
      }
    };

    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart"];
    events.forEach((eventName) => window.addEventListener(eventName, markActivity, { passive: true }));
    document.addEventListener("visibilitychange", visibility);
    const timer = window.setInterval(enforceTimeout, 30000);

    return () => {
      events.forEach((eventName) => window.removeEventListener(eventName, markActivity));
      document.removeEventListener("visibilitychange", visibility);
      window.clearInterval(timer);
    };
  }, [pathname, profile, session, signOut]);

  const value = useMemo<AuthContextValue>(() => {
    const isSystemOwner = isOwnerRole(profile?.role);
    const isLocationLicensee = isLicenseeRole(profile?.role);
    const isEmployee = isEmployeeRole(profile?.role);
    return {
      session,
      user: session?.user ?? null,
      profile,
      loading,
      isPasswordRecovery,
      isSystemOwner,
      isCorporateAdmin: isSystemOwner,
      isLocationLicensee,
      isEmployee,
      isLocationRestricted: isLocationLicensee || isEmployee,
      canManageSystem: isSystemOwner,
      refreshProfile: async () => loadProfile(session),
      signOut,
    };
  }, [loadProfile, loading, profile, session, signOut,isPasswordRecovery]);

  if (pathname === "/login" || pathname === "/accept-invite" || pathname === "/account" || isParentPortalRoute(pathname)) {
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-5">
        <section className="w-full max-w-2xl rounded-3xl bg-white p-7 shadow-2xl sm:p-10">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800"><Database className="h-7 w-7" /></div>
          <p className="mt-5 text-xs font-black uppercase tracking-[0.18em] text-amber-700">Secure setup required</p>
          <h1 className="mt-2 text-3xl font-black text-slate-950">Connect Supabase before entering live information</h1>
          <p className="mt-3 leading-7 text-slate-600">Follow <strong>FINAL-SETUP-GUIDE.md</strong>, add the Supabase URL, publishable key, and server secret to <strong>.env.local</strong>, and restart the app.</p>
          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><AlertTriangle className="mr-2 inline h-4 w-4" />Do not enter child, family, medical, employee, or timesheet information until the secure connection is active.</div>
        </section>
      </main>
    );
  }

  // Token refresh and tab-focus SIGNED_IN events must not unmount staff forms.
  // New accounts still wait for their own profile; denied access clears profile.
  const verifiedSession = session && profile?.user_id === session.user.id;
  if ((loading && !verifiedSession) || checkingFamilyAccess) return <AppLoadingScreen />;

  if (!session) return null;

  if (!profile) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-5">
        <section className="w-full max-w-xl rounded-3xl bg-white p-7 text-center shadow-2xl sm:p-10">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-red-700"><LockKeyhole className="h-7 w-7" /></div>
          <h1 className="mt-5 text-2xl font-black text-slate-950">{staffAccessUnavailable ? "Staff verification is temporarily unavailable" : "We couldn’t finish signing you in"}</h1>
          <p className="mt-3 leading-7 text-slate-600">{accessError || "This account is signed in, but it has not been approved for the TCS Operations Hub."}</p>
          <p className="mt-2 text-sm text-slate-500">Signed in as <span translate="no" className="contents">{session.user.email}</span></p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <button
              onClick={() => {
                setLoading(true);
                void loadProfile(session).catch(() => { /* The access screen reports the error. */ });
              }}
              className="inline-flex items-center justify-center rounded-xl bg-emerald-700 px-5 py-3 text-sm font-black text-white"
            >
              Retry
            </button>
            <a href="/account" className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold">Account & Privacy</a><button onClick={() => void signOut()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-black text-white"><LogOut className="h-4 w-4" /> Sign Out</button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <AuthContext.Provider value={value}>
      {staffAccessUnavailable && (
        <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950">
          Staff verification is temporarily unavailable. The Hub is retrying. Some actions may be unavailable.
        </p>
      )}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}

export function staffInitials(profile: StaffAccessProfile | null, email = "") {
  return initials(profile?.full_name ?? "", profile?.email ?? email);
}
