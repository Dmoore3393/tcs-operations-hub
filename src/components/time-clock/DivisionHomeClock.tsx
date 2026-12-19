"use client";

import { useAuth } from "@/components/providers/AuthProvider";
import FlexibleClockPanel from "@/components/time-clock/FlexibleClockPanel";
import { SavedClockPunch } from "@/components/time-clock/ClockPunchDialogs";
import { saveClockPunch, type ClockPunchEvent, type ClockPunchReceipt } from "@/lib/clock-punch";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

const divisionClockDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short" });
const eventDate = divisionClockDate.format(new Date("2026-12-19T20:00:00Z"));
const eventEndsAt = Date.parse("2026-12-20T08:00:00Z");

type ClockEvent = {
  actorUserId: string;
  event: ClockPunchEvent;
  location: string;
  occurredAt: string;
};

type ClockStatus = {
  pinConfigured: boolean;
  latest?: ClockEvent;
};

export default function DivisionHomeClock() {
  const { session, user } = useAuth();
  if (!session?.access_token || !user || divisionClockDate.format(new Date()) !== eventDate) return null;
  return <DivisionHomePunch key={user.id} userId={user.id} token={session.access_token} />;
}

function DivisionHomePunch({ userId, token }: { userId: string; token: string }) {
  const [status, setStatus] = useState<ClockStatus | null>(null);
  const [pin, setPin] = useState("");
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<ClockPunchReceipt | null>(null);
  const [error, setError] = useState("");
  const savingRef = useRef(false);
  const statusRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (savingRef.current) return;
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch("/api/time-clock?days=2", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Could not refresh your clock status.");
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!data.myClockAccess?.divisionManualAllowed || Date.now() >= eventEndsAt) {
        setStatus(null);
        setPin("");
        return;
      }
      const events = data.events as ClockEvent[];
      const latest = events.filter(event => event.actorUserId === userId && event.occurredAt >= data.clockStateSince)
        .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
        .at(-1);
      setStatus({ pinConfigured: data.myClockAccess.pinConfigured, latest });
    } catch {
      if (!controller.signal.aborted) setError("Could not refresh your clock status. Open the full Time Clock to check your last punch.");
    } finally {
      window.clearTimeout(timeout);
    }
  }, [token, userId]);

  useEffect(() => {
    void refresh();
    const onFocus = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const expires = window.setTimeout(() => {
      statusRequest.current?.abort();
      setStatus(null);
      setPin("");
    }, Math.max(0, eventEndsAt - Date.now()));
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.clearTimeout(expires);
      statusRequest.current?.abort();
    };
  }, [refresh]);

  async function punch(event: "clock_in" | "clock_out") {
    if (savingRef.current || !status?.pinConfigured || Date.now() >= eventEndsAt) return;
    savingRef.current = true;
    statusRequest.current?.abort();
    setSaving(true);
    setError("");
    setPin("");
    try {
      const saved = await saveClockPunch(token, { event, source: "Division Manual", location: "Division", pin }, userId);
      setStatus(current => current && {
        ...current,
        latest: { actorUserId: userId, event: saved.event, location: saved.location, occurredAt: saved.occurredAt },
      });
      setReceipt(saved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not confirm your clock action.");
    } finally {
      savingRef.current = false;
      setSaving(false);
      void refresh();
    }
  }

  if (!status && !receipt) return null;

  const lastEvent = status?.latest?.event;
  const state = !lastEvent || lastEvent === "clock_out" ? "Off Clock" : lastEvent === "break_start" ? "On Break" : "Working";
  const outsideDivision = state !== "Off Clock" && status?.latest?.location !== "Division";

  return (
    <div className="space-y-2">
      {status && (
        <>
          <FlexibleClockPanel divisionToday pin={pin} onPinChange={setPin}
            pinConfigured={status.pinConfigured} state={state} busy={saving}
            workingOutsideDivision={outsideDivision} onClock={event => void punch(event)} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 text-sm font-semibold text-slate-700">
            <span role="status">{state === "Working" ? `Clocked in at ${status.latest?.location}` : state}</span>
            {!status.pinConfigured && <Link href="/time-clock#staff-clock-pin" className="font-bold underline">Set up your Staff PIN</Link>}
            {(outsideDivision || state === "On Break" || error) && <Link href="/time-clock" className="font-bold underline">Open Time Clock</Link>}
          </div>
        </>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-900">{error}</p>}
      {receipt && <SavedClockPunch receipt={receipt} onDone={() => setReceipt(null)} />}
    </div>
  );
}
