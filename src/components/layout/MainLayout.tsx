"use client";
import AccountPhoto from "@/components/account/AccountPhoto";
import {StaffLanguageSwitch} from "@/components/i18n/StaffLanguage";

import {groupHubTools,toolSectionOpen} from "@/lib/hub-tool-groups";
import LegalFooter from "@/components/LegalFooter";

import { GatorGuide } from "@/components/brand/HubJoy";
import Link from "next/link";
import { useHubPathname } from "@/hooks/useHubPathname";
import {
  BarChart3,
  Bot,
  BookOpen,
  BriefcaseBusiness,
  Building2,
  Bus,
  BadgeDollarSign,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  Camera,
  ChevronDown,
  DoorOpen,
  ClipboardCheck,
  Cloud,
  CloudAlert,
  CloudCheck,
  Coffee,
  FileText,
  HeartPulse,
  Hammer,
  Lock,
  Utensils,
  FolderOpen,
  Home,
  Info,
  LoaderCircle,
  LogOut,
  Megaphone,
  MessageCircleHeart,
  Newspaper,
  Pin,
  PackageCheck,
  Printer,
  Settings,
  Search,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Store,
  Syringe,
  Trophy,
  TrendingUp,
  Users,
  UserRound,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { locationOptionLabel, type LocationKey } from "@/lib/location-config";
import { useHubLocation } from "@/components/providers/LocationProvider";
import { canAccessRoute, useAuth } from "@/components/providers/AuthProvider";
import { HUB_SYNC_EVENT, type HubSyncDetail } from "@/lib/sync-events";
import MobileQuickActions from "@/components/layout/MobileQuickActions";
import NotificationBell from "@/components/notifications/NotificationBell";
import AppSetupPrompt from "@/components/pwa/AppSetupPrompt";

const navItems = [
  { label: "Dashboard", href: "/", icon: Home },
  { label: "Executive Dashboard", href: "/executive-dashboard", icon: BarChart3 },
  { label: "Employee Lounge", href: "/employee-lounge", icon: Coffee },
  { label: "Time Clock", href: "/time-clock", icon: CalendarClock },
  { label: "Time Off & Availability", href: "/time-off", icon: CalendarOff },
  { label: "My Schedule", href: "/my-schedule", icon: CalendarDays },
  { label: "Staff Schedules", href: "/staff-schedules", icon: CalendarDays },
  { label: "Communications", href: "/communications", icon: MessageCircleHeart },
  { label: "Employee Bulletin Board", href: "/employee-bulletin", icon: Pin },
  { label: "Notifications", href: "/notifications", icon: HeartPulse },
  { label: "Families", href: "/families", icon: Users },
  { label: "Family Access & Privacy", href: "/family-access", icon: Lock },
  { label: "Family Communications", href: "/family-communications", icon: Megaphone },
  { label: "Family Matters", href: "/family-matters", icon: MessageCircleHeart },
  { label: "Monthly Newsletters", href: "/newsletters", icon: Newspaper },
  { label: "Children", href: "/children", icon: UserRound },
  { label: "Child Photos", href: "/child-photos", icon: Camera },
  { label: "Weekly Child Check-Ins", href: "/weekly-checkins", icon: Sparkles },
  { label: "Check-In / Out", href: "/attendance", icon: DoorOpen },
  { label: "Child File Audits", href: "/child-file-audits", icon: ClipboardCheck },
  { label: "Enrollment Readiness", href: "/enrollment-readiness", icon: Sparkles },
  { label: "Immunization Tracker", href: "/immunization-tracker", icon: Syringe },
  { label: "School Age Support", href: "/school-age-support", icon: BookOpen },
  { label: "Student Store", href: "/student-store", icon: Store },
  { label: "Team Store", href: "/team-store", icon: Store },
  { label: "Training Center", href: "/training-center", icon: BookOpen },
  { label: "Child Schedules", href: "/child-schedules", icon: CalendarClock },
  { label: "Family Care Calendar", href: "/family-care-calendar", icon: CalendarDays },
  { label: "Daily Care", href: "/daily-care", icon: Utensils },
  { label: "Meals & Menus", href: "/meals", icon: Utensils },
  { label: "KidKare", href: "/kidkare", icon: ShieldCheck },
  { label: "CACFP Command Center", href: "/cacfp-command-center", icon: Utensils },
  { label: "Timesheets", href: "/timesheets", icon: FileText },
  { label: "Respite Care", href: "/respite", icon: HeartPulse },
  { label: "Payroll Hours", href: "/payroll-ops", icon: CalendarClock },
  { label: "Opening / Closing", href: "/shift-reports", icon: FileText },
  { label: "Health & Safety", href: "/health-safety", icon: HeartPulse },
  { label: "Emergency Cards", href: "/emergency-cards", icon: HeartPulse },
  { label: "Employees", href: "/employees", icon: BriefcaseBusiness },
  { label: "New-Hire Onboarding", href: "/staff-onboarding", icon: ClipboardCheck },
  { label: "Organization & Lanes", href: "/organization", icon: Users },
  { label: "Staff Performance", href: "/staff-performance", icon: Trophy },
  { label: "30/60/90 Check-Ins", href: "/employee-checkins", icon: ClipboardCheck },
  { label: "Team Access", href: "/team-access", icon: Lock },
  { label: "Staffing Command Center", href: "/scheduling", icon: CalendarDays },
  { label: "Transportation", href: "/transportation", icon: Bus },
  { label: "Transportation Fees", href: "/transportation-fees", icon: Bus },
  { label: "Billing & Subsidy", href: "/billing-command-center", icon: BadgeDollarSign },
  { label: "Ratios", href: "/ratios", icon: ShieldCheck },
  { label: "Work Plans", href: "/work-plans", icon: ClipboardCheck },
  { label: "Compliance Center", href: "/compliance", icon: ShieldCheck },
  { label: "Pop-up Inspections", href: "/pop-up-inspections", icon: ClipboardCheck },
      { href: "/inspection-results", label: "Inspection Results & Corrections", icon: ClipboardCheck },
  { label: "Licensing Inspection Mode", href: "/inspection-mode", icon: ClipboardCheck },
  { label: "Maintenance Department", href: "/maintenance", icon: Hammer },
  { label: "Files", href: "/files", icon: FolderOpen },
  { label: "Digital Forms", href: "/digital-forms", icon: FileText },
  { label: "Tour Board", href: "/enrollment-pipeline", icon: Users },
  { label: "Enrollment Forecast", href: "/enrollment-forecast", icon: TrendingUp },
  { label: "Reports", href: "/reports", icon: BarChart3 },
  { label: "Marketing", href: "/marketing", icon: Megaphone },
  { label: "Printable Studio", href: "/print-studio", icon: Printer },
  { label: "AI Director", href: "/ai-director", icon: Bot },
  { label: "Locations", href: "/locations", icon: Building2 },
  { label: "Audit Log", href: "/audit-log", icon: ScrollText },
  { label: "App Readiness", href: "/app-readiness", icon: PackageCheck },
  { label: "Settings", href: "/settings", icon: Settings },
];

const pageMeta: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Operations Dashboard", subtitle: "Today across Thomason Childcare Solutions" },
  "/executive-dashboard": { title: "Executive Operations Dashboard", subtitle: "Company-wide enrollment, capacity, funding, compliance, tours, and operating risk" },
  "/employee-lounge": { title: "Employee Lounge", subtitle: "Connect, celebrate, recharge, and find your team tools" },
  "/time-clock": { title: "Time Clock", subtitle: "Clock in, clock out, and review your time" },
  "/time-off": { title: "Time Off & Availability", subtitle: "Requests, blocked dates, approvals, and attendance accountability rules" },
  "/my-schedule": { title: "My Schedule", subtitle: "Published shifts, location assignments, and schedule acknowledgement" },
  "/employee-bulletin": { title: "Employee Bulletin Board", subtitle: "Announcements, reminders, policy updates, training, recognition, and pinned notes" },
  "/communications": { title: "TCS Communications", subtitle: "Team conversations, announcements, family messages and follow-through" },
  "/notifications": { title: "Notification Center", subtitle: "Transportation, emergency, Tour Board, and staff schedule alerts" },
  "/families": { title: "Family Accounts", subtitle: "Guardians, billing, subsidies, and communication" },
  "/family-access": { title: "Family Access & Privacy", subtitle: "Separate households, custody-aware portal permissions, and private billing access" },
  "/family-communications": { title: "Family Communication Center", subtitle: "Secure TCS-to-family conversations connected to Parent Portal" },
  "/family-matters": { title: "Family Matters", subtitle: "Policy reminders, thank-yous, closures, and scheduled family messages" },
  "/newsletters": { title: "Monthly Newsletters", subtitle: "Upload and publish secure family newsletters to Parent Portal" },
  "/children": { title: "Children", subtitle: "Enrollment, health alerts, and child files" },
  "/child-photos": { title: "Child Photos", subtitle: "Secure profile pictures and daily photo moments for families" },
  "/weekly-checkins": { title: "Weekly Child Check-Ins", subtitle: "End-of-week progress notes families can celebrate" },
  "/children/import-brightwheel": { title: "Import Brightwheel Roster", subtitle: "Bulk-import child records without sending Parent Portal invitations" },
  "/attendance": { title: "Check-In / Check-Out", subtitle: "Live attendance, pickup verification, and daily handoff records" },
  "/child-file-audits": { title: "Child File Audits", subtitle: "In-home and School Age file checklists, document dates, expirations, and next audit tracking" },
  "/enrollment-readiness": { title: "Enrollment Readiness", subtitle: "Smart enrollment packets based on program, age, transportation, and file audits" },
  "/immunization-tracker": { title: "Immunization Tracker", subtitle: "California child-care and school shot records, conditional follow-up, and medical exemptions" },
  "/school-age-support": { title: "School Age Support Center", subtitle: "Homework, school contacts, IEP/504 supports, behavior plans, and review dates" },
  "/student-store": { title: "The Hub Student Store", subtitle: "Gator Cash, child profiles, school-age jobs, applications, purchases, and location inventory" },
  "/team-store": { title: "The Hub Team Store", subtitle: "Complete trainings, earn XP, and redeem staff rewards" },
  "/training-center": { title: "Training Center", subtitle: "Assigned trainings, certificate uploads, verification, renewals, and XP" },
  "/child-schedules": { title: "Child Schedules", subtitle: "Exact daily care times that drive ratios" },
  "/family-care-calendar": { title: "Family Care Calendar", subtitle: "Parent schedule requests, closures, approvals, and dated care planning" },
  "/daily-care": { title: "Daily Care", subtitle: "Bottles, diapers, potty progress, rest, and daily notes" },
  "/meals": { title: "Meals & Menus", subtitle: "Weekly menus, food served, and individual child intake" },
  "/kidkare": { title: "KidKare", subtitle: "Daily submissions, monthly claims, and child enrollment" },
  "/cacfp-command-center": { title: "CACFP Command Center", subtitle: "KidKare enrollment, menus, meal services, and claim-readiness review" },
  "/respite": { title: "Respite Care", subtitle: "Allocations, care sessions, and RCC submissions" },
  "/timesheets": { title: "Timesheets", subtitle: "Signatures, handoffs, completion, scanning, and department submission" },
  "/payroll-ops": { title: "Payroll Hours Dashboard", subtitle: "Scheduled versus actual hours, overtime risk, and payroll export" },
  "/shift-reports": { title: "Opening & Closing Reports", subtitle: "Private staff handoffs and pickup reminders" },
  "/health-safety": { title: "Health & Safety", subtitle: "Incidents, illness, medication, and follow-up" },
  "/emergency-cards": { title: "Emergency Medical Cards", subtitle: "Emergency contacts, medical consent, alerts, and vehicle backup packets" },
  "/staff-onboarding": { title: "New-Hire Onboarding", subtitle: "Before-start checklist, training follow-up, leadership verification and 30/60/90 reviews" },
  "/employees": { title: "Employees", subtitle: "Live staff directory, TCS lanes, qualifications, and assignments" },
  "/organization": { title: "Organization & TCS Lanes", subtitle: "Approved lane sheets, job titles, reporting lines, and chain of command" },
  "/staff-performance": { title: "Staff Performance Command Center", subtitle: "Recognition, accountability, coaching, trends, and leadership follow-up" },
  "/employee-checkins": { title: "Employee 30/60/90 Check-Ins", subtitle: "Structured onboarding conversations, support, goals, and employee acknowledgment" },
  "/team-access": { title: "Team Access", subtitle: "Email invitations, staff roles, locations, and employee permissions" },
  "/staff-schedules": { title: "Staff Schedules", subtitle: "Weekly team schedules, locations and shift assignments" },
  "/scheduling": { title: "Staffing Command Center", subtitle: "Live child demand, floor coverage, transportation adjustments, and staffing gaps" },
  "/transportation": { title: "Transportation", subtitle: "Routes, schools, drivers, and vehicle readiness" },
  "/transportation-setup": { title: "Transportation Setup", subtitle: "Daily dispatch, call-outs, recurring routes, schools and vehicles" },
  "/transportation-v2": { title: "Live Transportation", subtitle: "Pickup, transit, arrival, emergency access, and handoff confirmation" },
  "/transportation-fees": { title: "Transportation Fees", subtitle: "Weekly route-to-billing audit and family payment tracking" },
  "/billing-command-center": { title: "Billing & Subsidy Command Center", subtitle: "Family funding, subsidy timesheets, and transportation billing oversight" },
  "/ratios": { title: "Ratios & Daily Plan", subtitle: "Who is in care, when, and required coverage" },
  "/work-plans": { title: "Work Plans", subtitle: "Weekly goals, initials, and printable task sheets" },
  "/compliance": { title: "Compliance Center", subtitle: "Cross-system child, emergency, immunization, form, and expiration readiness" },
  "/pop-up-inspections": { title: "Pop-up Inspections", subtitle: "Private location visits, checklists, notes and follow-up" },
  "/inspection-mode": { title: "Licensing Inspection Mode", subtitle: "Inspection-ready snapshot and direct links to secured source records" },
  "/maintenance": { title: "Maintenance Department", subtitle: "Facility work orders, location rest awareness and maintenance updates" },
  "/files": { title: "Compliance Files", subtitle: "Missing documents, signatures, and expirations" },
  "/digital-forms": { title: "Digital Forms", subtitle: "Prepare, sign, correct, and verify form workflows" },
  "/enrollment-pipeline": { title: "Tour Board", subtitle: "Track every childcare inquiry, tour, no-show, late arrival, follow-up, and enrollment outcome" },
  "/enrollment-forecast": { title: "Enrollment Forecast", subtitle: "30, 60, and 90-day enrollment, openings, exits, and pipeline demand" },
  "/reports": { title: "Reports", subtitle: "Enrollment, attendance, staffing, and operations" },
  "/marketing": { title: "Marketing Studio", subtitle: "Generate captions and printable image ads" },
  "/print-studio": { title: "AI Printable Studio", subtitle: "Ratio plans, work plans, menus, notices, and transportation boards" },
  "/ai-director": { title: "AI Director", subtitle: "Draft, plan, review, and organize daily operations" },
  "/locations": { title: "Locations", subtitle: "Daily open/closed times, capacity, licensing, and colors" },
  "/locations/tehachapi": { title: "Thomason Family Childcare", subtitle: "Tehachapi location overview, staffing, roster, daily operations, and files" },
  "/audit-log": { title: "Audit Log", subtitle: "Immutable create, update, review, export, and deletion history" },
  "/app-readiness": { title: "App Readiness Command Center", subtitle: "Security, role testing, device QA, and v1 freeze status" },
  "/settings": { title: "Hub Settings", subtitle: "Policies, defaults, notifications, and system setup" },
};

type ThemeStyle = CSSProperties & {
  "--theme-50": string;
  "--theme-100": string;
  "--theme-300": string;
  "--theme-500": string;
  "--theme-600": string;
  "--theme-700": string;
  "--theme-800": string;
  "--theme-950": string;
  "--theme-on-primary": string;
  "--theme-accent": string;
};

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const pathname = useHubPathname();
  const [toolQuery, setToolQuery] = useState("");
  const toolSearch = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && window.innerWidth >= 1024) { event.preventDefault(); toolSearch.current?.focus(); }
      if (event.key === "Escape" && document.activeElement === toolSearch.current) { setToolQuery(""); toolSearch.current?.blur(); }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const [showLocationHelp, setShowLocationHelp] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [sync, setSync] = useState<HubSyncDetail>({ state: "idle", message: "Secure shared data" });
  const [isOnline, setIsOnline] = useState(true);
  const [hasParentPortalAccess, setHasParentPortalAccess] = useState(false);
  const { location, setLocation, availableLocations, locationLocked, mainLocation, theme } = useHubLocation();
  const { profile, user, session, signOut } = useAuth();
  const meta = useMemo(() => pageMeta[pathname] ?? pageMeta["/"], [pathname]);
  const visibleNavItems = useMemo(() => navItems.filter((item) => canAccessRoute(profile, item.href)).map(item => item.href === "/staff-schedules" && profile?.role.toLowerCase().includes("licensee") ? { ...item, label: "My Team’s Schedule" } : item), [profile]);
  useEffect(() => {
    function handleSync(event: Event) {
      const custom = event as CustomEvent<HubSyncDetail>;
      setSync(custom.detail);
    }
    window.addEventListener(HUB_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(HUB_SYNC_EVENT, handleSync);
  }, []);

  useEffect(() => {
    const update = () => setIsOnline(window.navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    if (!session?.access_token) {
      setHasParentPortalAccess(false);
      return;
    }

    let active = true;
    void fetch("/api/parent/account-status", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({})) as { hasActiveAccess?: boolean };
        if (active) setHasParentPortalAccess(Boolean(response.ok && payload.hasActiveAccess));
      })
      .catch(() => {
        if (active) setHasParentPortalAccess(false);
      });

    return () => {
      active = false;
    };
  }, [session?.access_token]);
  const syncVisual = sync.state === "saving" || sync.state === "loading"
    ? { label: sync.state === "saving" ? "Saving" : "Loading", icon: <LoaderCircle className="h-4 w-4 animate-spin" />, className: "text-blue-700 bg-blue-50 border-blue-200" }
    : sync.state === "error" || sync.state === "conflict"
      ? { label: sync.state === "conflict" ? "Updated" : "Save issue", icon: <CloudAlert className="h-4 w-4" />, className: sync.state === "conflict" ? "text-amber-800 bg-amber-50 border-amber-200" : "text-red-700 bg-red-50 border-red-200" }
      : sync.state === "saved"
        ? { label: "Saved", icon: <CloudCheck className="h-4 w-4" />, className: "text-emerald-700 bg-emerald-50 border-emerald-200" }
        : { label: "Live", icon: <Cloud className="h-4 w-4" />, className: "text-slate-600 bg-slate-50 border-slate-200" };

  const themeStyle: ThemeStyle = {
    "--theme-50": theme.primarySoft,
    "--theme-100": theme.primarySoft,
    "--theme-300": theme.primaryLight,
    "--theme-500": theme.primary,
    "--theme-600": theme.primary,
    "--theme-700": theme.primaryDark,
    "--theme-800": theme.primaryDark,
    "--theme-950": theme.ink,
    "--theme-on-primary": theme.textOnPrimary,
    "--theme-accent": theme.accent,
  };

  if (!canAccessRoute(profile, pathname)) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-5">
        <section className="w-full max-w-xl rounded-3xl bg-white p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-red-700"><Lock className="h-7 w-7" /></div>
          <h1 className="mt-5 text-2xl font-black text-slate-950">This tool is not included in your access</h1>
          <p className="mt-3 leading-7 text-slate-600">Your role, assigned locations, and individual permissions control which parts of the Hub you can open. Ask a TCS Owner/Admin if your work assignment requires this tool.</p>
          <Link href="/" className="mt-6 inline-flex rounded-xl bg-slate-950 px-5 py-3 text-sm font-black text-white">Return to Dashboard</Link>
        </section>
      </main>
    );
  }

  return (
    <div data-staff-shell="true" className="tcs-theme min-h-screen bg-slate-100 text-slate-950" style={themeStyle} data-location={location}>
      <aside className="fixed inset-y-0 left-0 z-50 hidden w-72 flex-col text-white shadow-2xl lg:flex" style={{ background: `linear-gradient(180deg, ${theme.primary} 0%, ${theme.primaryDark} 58%, ${theme.ink} 100%)`, color: theme.textOnPrimary }}>
        <div className="flex items-start justify-between border-b border-white/10 p-6">
          <div>
            <img src="/app-icon-192.png" alt="The Hub" className="h-11 w-11 rounded-2xl object-cover shadow-lg" />
            <h1 className="mt-3 text-xl font-black">Operations Hub</h1>
            <p className="mt-1 text-xs font-semibold opacity-75">{location === "All Locations" ? "Thomason Childcare Solutions" : theme.fullName}</p>
          </div>
        </div>

        <label className="relative mx-3 mt-4 block"><span className="sr-only">Find a Hub tool</span><Search className="pointer-events-none absolute left-3 top-4 h-5 w-5 text-emerald-950" aria-hidden="true" /><input ref={toolSearch} value={toolQuery} onChange={(event) => setToolQuery(event.target.value)} placeholder="Find a tool…" className="min-h-12 w-full rounded-xl border border-white/30 bg-white py-3 pl-11 pr-3 text-base text-slate-950 placeholder:text-slate-600" /><span className="mt-2 block text-sm font-semibold text-white">⌘ / Ctrl K to search</span></label>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Hub tools">
          {groupHubTools(visibleNavItems,toolQuery).map(group=><details key={group.title} open={toolSectionOpen(group,pathname,toolQuery)} className="rounded-xl border border-white/15 px-1">
            <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-black">{group.title}</summary>
            <div className="space-y-1 pb-2">{group.items.map(item=>{const active=pathname===item.href;const Icon=item.icon;return <Link key={item.href} href={item.href} aria-current={active?'page':undefined} className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-base font-bold transition ${active?'bg-white shadow-lg':'hover:bg-white/12'}`} style={{color:active?theme.ink:theme.textOnPrimary}}><Icon className="h-5 w-5 flex-none" aria-hidden="true"/>{item.label}</Link>;})}</div>
          </details>)}
          {!groupHubTools(visibleNavItems,toolQuery).length&&<p role="status" className="p-3 text-base">No matching tools. Try a shorter name.</p>}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="relative overflow-hidden rounded-2xl bg-white/10 p-3">
            <div className="flex items-end gap-2">
              <GatorGuide size="sm" />
              <div className="min-w-0 pb-1">
                <p className="text-base font-black uppercase tracking-wider opacity-70">Gator reminder</p>
                <p className="mt-1 text-sm font-black leading-5">Parent messages stay in Brightwheel during staff rollout</p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div className="lg:pl-72">
        <header className="sticky top-0 z-30 lg:hidden">
          <div className="border-b border-slate-200/80 bg-white/95 pt-[env(safe-area-inset-top)] shadow-sm backdrop-blur-xl">
            <div className="flex min-h-[62px] items-center justify-between gap-3 px-4">
              <Link href="/" className="flex min-w-0 items-center gap-3">
                <img src="/app-icon-192.png" alt="The Hub" className="h-10 w-10 flex-none rounded-[14px] object-cover shadow-sm" />
                <span className="min-w-0">
                  <span className="block truncate text-base font-black uppercase tracking-[.14em]" style={{ color: theme.primary }}>The Hub</span>
                  <span className="block truncate text-base font-black text-slate-950">{meta.title}</span>
                </span>
              </Link>

              <div className="relative flex items-center gap-2">
                <NotificationBell />
                <button onClick={() => setShowUserMenu((current) => !current)} className="grid h-10 w-10 place-items-center rounded-[14px] text-xs font-black shadow-sm" style={{ background: theme.primarySoft, color: theme.ink }} aria-label="Open user menu"><AccountPhoto token={session?.access_token} name={profile?.full_name || "Staff"}/></button>
                {showUserMenu && <div className="absolute right-0 top-12 z-50 w-[min(19rem,calc(100vw-2rem))] rounded-[24px] border border-slate-200 bg-white p-4 text-sm shadow-2xl"><p className="font-black text-slate-950"><span translate="no" className="contents">{profile?.full_name || "TCS Staff"}</span></p><p className="mt-1 truncate text-xs text-slate-500"><span translate="no" className="contents">{profile?.email || user?.email}</span></p>{profile?.job_title && <p className="mt-3 text-sm font-black text-emerald-800">{profile.job_title}</p>}{profile?.secondary_title && <p className="mt-1 text-xs font-bold text-amber-700">{profile.secondary_title}</p>}<div className="mt-2 flex flex-wrap gap-2">{profile?.lane_level && <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-base font-black uppercase tracking-wider text-emerald-800">Level {profile.lane_level}</span>}<span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-base font-black uppercase tracking-wider text-slate-700">Hub access: {profile?.role}</span></div><StaffLanguageSwitch/>{hasParentPortalAccess && <Link href="/parent" className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-black text-white"><Users className="h-4 w-4" /> Switch to Parent Portal</Link>}<button onClick={() => { window.localStorage.removeItem("tcs-hub-app-setup-v1"); window.location.reload(); }} className={`${hasParentPortalAccess ? "mt-2" : "mt-4"} flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 font-black text-slate-700`}><Settings className="h-4 w-4" /> App Setup</button><Link href="/account" className="mt-2 flex w-full items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 font-black text-slate-700">Account & Profile</Link><button onClick={() => void signOut()} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 font-black text-white"><LogOut className="h-4 w-4" /> Sign Out</button></div>}
              </div>
            </div>

            <div className="flex items-center gap-2 px-4 pb-2.5">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Selected location</span>
                <select value={location} disabled={availableLocations.length === 1} onChange={(event) => setLocation(event.target.value as LocationKey)} className="h-9 w-full appearance-none truncate rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-8 text-base font-black text-slate-700 outline-none">
                  {availableLocations.map((item) => <option key={item} value={item}>{locationOptionLabel(item)}{mainLocation?(item===mainLocation?" · Main":" · Backup"):""}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              </label>
              <span title={sync.message} className={`inline-flex h-9 flex-none items-center gap-1.5 rounded-xl border px-2.5 text-base font-black ${syncVisual.className}`}>{syncVisual.icon}{syncVisual.label}</span>
            </div>
          </div>
        </header>

        <header className="sticky top-0 z-30 hidden border-b border-slate-200 bg-white/95 shadow-sm backdrop-blur lg:block">
          <div className="flex min-h-20 items-center justify-between gap-4 px-8">
            <div className="min-w-0">
              <h2 className="truncate text-2xl font-black text-slate-950">{meta.title}</h2>
              <p className="truncate text-sm text-slate-500">{meta.subtitle}</p>
            </div>

            <div className="relative flex items-center gap-3"><NotificationBell />
              <div className="relative">
                <label className="relative block">
                  <span className="sr-only">Selected location</span>
                  <select value={location} disabled={availableLocations.length === 1} onChange={(event) => setLocation(event.target.value as LocationKey)} className="appearance-none rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-3.5 pr-9 text-sm font-bold text-slate-700 outline-none hover:bg-slate-100" title="Changes the Hub colors and sets the active location for schedules, ratios, and printable tools">
                    {availableLocations.map((item) => <option key={item} value={item}>{locationOptionLabel(item)}{mainLocation?(item===mainLocation?" · Main":" · Backup"):""}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                </label>
              </div>
              <button type="button" onClick={() => setShowLocationHelp((current) => !current)} className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50" aria-label="What does the location selector do?"><Info className="h-4 w-4" /></button>
              <div title={sync.message} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black ${syncVisual.className}`}>{syncVisual.icon}{syncVisual.label}</div>
              <div className="hidden rounded-xl border border-slate-200 bg-white px-3 py-2 text-right xl:block">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">Signed in</p>
                <p className="max-w-44 truncate text-sm font-black text-slate-800"><span translate="no" className="contents">{profile?.full_name || user?.email}</span></p>
              </div>
              <button onClick={() => setShowUserMenu((current) => !current)} className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-black" style={{ background: theme.primarySoft, color: theme.ink }} aria-label="Open user menu"><AccountPhoto token={session?.access_token} name={profile?.full_name || "Staff"}/></button>
              {showLocationHelp && <div className="absolute right-12 top-14 z-40 w-80 rounded-2xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-600 shadow-xl"><p className="font-black text-slate-950">Active location selector</p><p className="mt-1">It changes the Hub’s colors and tells location-aware pages which site you are working on. {locationLocked ? "Your usual location stays recorded. Choose another open TCS location when providing backup; your role permissions stay the same." : "Choose All Locations for company-wide information."}</p></div>}
              {showUserMenu && <div className="absolute right-0 top-14 z-40 w-72 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-xl"><p className="font-black text-slate-950"><span translate="no" className="contents">{profile?.full_name || "TCS Staff"}</span></p><p className="mt-1 truncate text-xs text-slate-500"><span translate="no" className="contents">{profile?.email || user?.email}</span></p>{profile?.job_title && <p className="mt-3 text-sm font-black text-emerald-800">{profile.job_title}</p>}{profile?.secondary_title && <p className="mt-1 text-xs font-bold text-amber-700">{profile.secondary_title}</p>}<div className="mt-2 flex flex-wrap gap-2">{profile?.lane_level && <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-base font-black uppercase tracking-wider text-emerald-800">Level {profile.lane_level}</span>}<span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-base font-black uppercase tracking-wider text-slate-700">Hub access: {profile?.role}</span></div><StaffLanguageSwitch/>{hasParentPortalAccess && <Link href="/parent" className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 font-black text-white"><Users className="h-4 w-4" /> Switch to Parent Portal</Link>}<button onClick={() => { window.localStorage.removeItem("tcs-hub-app-setup-v1"); window.location.reload(); }} className={`${hasParentPortalAccess ? "mt-2" : "mt-4"} flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 font-black text-slate-700`}><Settings className="h-4 w-4" /> App Setup</button><Link href="/account" className="mt-2 flex w-full items-center justify-center rounded-xl border border-slate-200 px-4 py-2.5 font-black text-slate-700">Account & Profile</Link><button onClick={() => void signOut()} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 py-2.5 font-black text-white"><LogOut className="h-4 w-4" /> Sign Out</button></div>}
            </div>
          </div>
        </header>

        <div className="lg:hidden">
          {!isOnline ? <div className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-base font-bold text-red-900"><span>Offline — transportation status actions are queued; other saves may need retry when service returns.</span><CloudAlert className="h-4 w-4 flex-none" /></div> :
            sync.state === "saving" || sync.state === "loading" ? <div className="flex items-center gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-base font-bold text-blue-900"><LoaderCircle className="h-4 w-4 animate-spin" /> Syncing changes…</div> :
            sync.state === "error" ? <div className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-base font-bold text-red-900"><span>Save failed. Your latest change may need to be retried.</span><button onClick={() => window.location.reload()} className="rounded-lg bg-red-800 px-2 py-1 text-base font-black text-white">Retry</button></div> :
            sync.state === "saved" ? <div className="flex items-center gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-base font-bold text-emerald-800"><CloudCheck className="h-3.5 w-3.5" /> Saved and synced</div> : null}
        </div>

        {mainLocation&&<aside className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-base text-emerald-950 sm:mx-5 lg:mx-8"><p><strong>Main location: {locationOptionLabel(mainLocation)}</strong> — your priority.{location!==mainLocation?` You’re helping at ${locationOptionLabel(location)}.`:" Switch locations above when providing backup."}</p>{location!==mainLocation&&<button type="button" className="min-h-11 rounded-xl border border-emerald-700 bg-white px-4 py-2 font-bold" onClick={()=>setLocation(mainLocation)}>Return to main location</button>}</aside>}
        <main className="hub-page-content px-3 pb-28 pt-3 sm:px-5 sm:pt-5 lg:p-8">{children}<div className="mt-8"><LegalFooter /></div></main>
      </div>
      <AppSetupPrompt />
      <MobileQuickActions />
    </div>
  );
}
