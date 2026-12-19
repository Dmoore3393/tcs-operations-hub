import { correctedClockRows } from "@/lib/clock-corrections";
import { normalizeLocation } from "@/lib/location-config";
import { CLOCK_STATE_LOOKBACK_MS, activeClockLocation, stationAccessAllowed } from "@/lib/staff-clock-stations";
import { requireStaff, staffErrorResponse } from "@/lib/server/require-staff";
import { staffClockPinConfigured, verifyStaffClockPin } from "@/lib/server/staff-clock-pin";

type DbRow = Record<string, unknown>;
type ClockEventType = "clock_in" | "clock_out" | "break_start" | "break_end";
type ClockSource = "Location QR" | "Division Manual" | "Maintenance Manual" | "Flexible Manual" | "Admin Override" | "Manual Entry" | "Active Shift" | "Legacy";
type AttendanceSettingsRow = {
  late_tracking_enabled: boolean;
  late_grace_minutes: number | null;
  early_departure_tracking_enabled: boolean;
  early_departure_grace_minutes: number | null;
  enforce_schedule_clocking: boolean;
  early_clock_in_window_minutes: number;
  late_clock_out_window_minutes: number;
  flag_scheduled_hours_overage: boolean;
  flexible_clock_user_ids: string[];
};

function object(value: unknown): DbRow {
  return value && typeof value === "object" && !Array.isArray(value) ? value as DbRow : {};
}
function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}
function pacificDate(value: string | Date = new Date()) {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
function divisionManualOpen(organizationId: string, day: string) {
  // Approved for TCS staff working at Division on December 19 only.
  return organizationId === "00000000-0000-4000-8000-000000000001" && day === "2026-12-19";
}

function eventFromMetadata(metadata: unknown): ClockEventType | "" {
  const value = text(object(metadata).event);
  return ["clock_in", "clock_out", "break_start", "break_end"].includes(value) ? value as ClockEventType : "";
}
function sourceFromMetadata(metadata: unknown): ClockSource {
  const value = text(object(metadata).clockSource);
  if (["Location QR", "Division Manual", "Maintenance Manual", "Flexible Manual", "Admin Override", "Manual Entry", "Active Shift"].includes(value)) return value as ClockSource;
  return "Legacy";
}
function effectiveStaffUserId(row: DbRow) {
  return text(object(row.metadata).targetStaffUserId) || text(row.actor_user_id);
}
function transitionAllowed(last: ClockEventType | "", next: ClockEventType) {
  if (next === "clock_in") return !last || last === "clock_out";
  if (next === "break_start") return last === "clock_in" || last === "break_end";
  if (next === "break_end") return last === "break_start";
  return last === "clock_in" || last === "break_end";
}
function minutesFromTime(value: string) {
  const [hourText, minuteText] = value.slice(0, 5).split(":");
  const hour = Number(hourText);
  const minute = Number(minuteText);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : 0;
}
function clockLabel(minutes: number) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${suffix}`;
}
function pacificClockMinutes(value: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(value);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}
function exceptionCovers(
  row: DbRow,
  nowMinutes: number,
  shiftId: string | null,
  direction: "start" | "end" | "any",
) {
  if (text(row.status) !== "Approved") return false;
  const rowShiftId = text(row.shift_id);
  if (rowShiftId && shiftId && rowShiftId !== shiftId) return false;
  if (rowShiftId && !shiftId) return false;
  const start = text(row.approved_start_time) ? minutesFromTime(text(row.approved_start_time)) : null;
  const end = text(row.approved_end_time) ? minutesFromTime(text(row.approved_end_time)) : null;
  if (direction === "start") return start !== null && nowMinutes >= start && (end === null || nowMinutes <= end);
  if (direction === "end") return end !== null && nowMinutes <= end && (start === null || nowMinutes >= start);
  return (start === null || nowMinutes >= start) && (end === null || nowMinutes <= end);
}
function isMaintenanceLane(row: DbRow | undefined) {
  const department = text(row?.department).toLowerCase();
  const group = text(row?.lane_group).toLowerCase();
  const jobTitle = text(row?.job_title).toLowerCase();
  return department === "maintenance" || group.includes("maintenance") || jobTitle.includes("maintenance");
}
function workedMinutes(events: DbRow[], currentLocationId: string, through: Date) {
  const rows = events
    .filter((row) => text(row.location_id) === currentLocationId)
    .map((row) => ({ event: eventFromMetadata(row.metadata), occurredAt: text(row.occurred_at) }))
    .filter((row) => row.event && row.occurredAt)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  let workingFrom: number | null = null;
  let breakFrom: number | null = null;
  let total = 0;
  let breaks = 0;
  for (const row of rows) {
    const stamp = new Date(row.occurredAt).getTime();
    if (!Number.isFinite(stamp)) continue;
    if (row.event === "clock_in") workingFrom = stamp;
    if (row.event === "break_start" && workingFrom !== null) breakFrom = stamp;
    if (row.event === "break_end" && breakFrom !== null) {
      breaks += Math.max(0, stamp - breakFrom);
      breakFrom = null;
    }
    if (row.event === "clock_out" && workingFrom !== null) {
      total += Math.max(0, stamp - workingFrom);
      workingFrom = null;
      breakFrom = null;
    }
  }
  if (workingFrom !== null) total += Math.max(0, through.getTime() - workingFrom);
  if (breakFrom !== null) breaks += Math.max(0, through.getTime() - breakFrom);
  return Math.max(0, Math.round((total - breaks) / 60000));
}
async function createPendingPerformanceEvent(args: {
  admin: Awaited<ReturnType<typeof requireStaff>>["admin"];
  organizationId: string;
  staffUserId: string;
  locationId: string;
  eventDate: string;
  typeCode: string;
  sourceReference: string;
  summary: string;
  notes: string;
  createdBy: string;
}) {
  const { admin, organizationId, staffUserId, locationId, eventDate, typeCode, sourceReference, summary, notes, createdBy } = args;
  const eventType = await admin
    .from("staff_performance_event_types")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("code", typeCode)
    .eq("is_active", true)
    .maybeSingle();
  if (eventType.error) throw eventType.error;
  if (!eventType.data?.id) return;

  const existing = await admin
    .from("staff_performance_events")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("staff_user_id", staffUserId)
    .eq("source_system", "Time Clock")
    .eq("source_reference", sourceReference)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return;

  const result = await admin.from("staff_performance_events").insert({
    organization_id: organizationId,
    staff_user_id: staffUserId,
    location_id: locationId,
    event_type_id: eventType.data.id,
    event_date: eventDate,
    summary,
    notes,
    recognition_points: 0,
    status: "Pending Review",
    source_system: "Time Clock",
    source_reference: sourceReference,
    created_by: createdBy,
  });
  if (result.error) throw result.error;
}

/** Keep rejected clock actions readable by web and packaged clients. */
async function clockErrorResponse(error: unknown) {
  const response = staffErrorResponse(error);
  if (response.headers.get("Content-Type")?.includes("application/json")) return response;
  return Response.json({error: (await response.text()) || "Time clock request failed."}, {
    status: response.status,
    headers: {"Cache-Control": "no-store"},
  });
}

export async function GET(request: Request) {
  try {
    const { admin, user, profile, isOwner, isLicensee } = await requireStaff(request);
    const url = new URL(request.url);
    const requestedDays = Number(url.searchParams.get("days") || 14);
    const days = Math.max(1, Math.min(isOwner || isLicensee ? requestedDays : 14, 60));
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const today = pacificDate();
    const clockStateSince = new Date(Date.now() - CLOCK_STATE_LOOKBACK_MS).toISOString();

    const clockHistoryQuery = () => admin
      .from("audit_log")
      .select("id,organization_id,location_id,actor_user_id,metadata,occurred_at")
      .eq("organization_id", profile.organization_id)
      .eq("table_name", "time_clock")
      .gte("occurred_at", since)
      .order("occurred_at", { ascending: true });

    async function loadClockHistory() {
      if (!isOwner || days <= 14) return await clockHistoryQuery();
      const pageSize = 500;
      const data: NonNullable<Awaited<ReturnType<typeof clockHistoryQuery>>["data"]> = [];
      for (let offset = 0; ; offset += pageSize) {
        const result = await clockHistoryQuery().order("id").range(offset, offset + pageSize - 1);
        if (result.error) return result;
        data.push(...result.data);
        if (result.data.length < pageSize) return { data, error: null };
      }
    }

    const [eventsResult, personalEventsResult, staffResult, laneResult, locationResult, settingsResult, shiftResult, exceptionResult] = await Promise.all([
      loadClockHistory(),
      admin
        .from("audit_log")
        .select("id,organization_id,location_id,actor_user_id,metadata,occurred_at")
        .eq("organization_id", profile.organization_id)
        .eq("table_name", "time_clock")
        .or(`actor_user_id.eq.${user.id},metadata->>targetStaffUserId.eq.${user.id}`)
        .gte("occurred_at", clockStateSince)
        .order("occurred_at", { ascending: false })
        .limit(500),
      admin.from("staff_access")
        .select("user_id,full_name,email,role,locations")
        .eq("organization_id", profile.organization_id)
        .eq("is_active", true),
      admin.from("staff_lane_profiles")
        .select("staff_user_id,full_name,lane_group,job_title,department,is_active")
        .eq("organization_id", profile.organization_id)
        .eq("is_active", true),
      admin.from("locations")
        .select("id,slug,name,full_name,is_active")
        .eq("organization_id", profile.organization_id),
      admin.from("staff_attendance_settings")
        .select("enforce_schedule_clocking,early_clock_in_window_minutes,late_clock_out_window_minutes,flag_scheduled_hours_overage,flexible_clock_user_ids")
        .eq("organization_id", profile.organization_id)
        .maybeSingle(),
      admin.from("staff_shifts")
        .select("id,location_id,user_id,shift_date,start_time,end_time,status,position_label")
        .eq("organization_id", profile.organization_id)
        .eq("user_id", user.id)
        .eq("shift_date", today)
        .eq("status", "Published")
        .order("start_time"),
      admin.from("staff_clock_exceptions")
        .select("id,location_id,shift_id,work_date,approval_scope,approved_start_time,approved_end_time,reason,status,approved_at")
        .eq("organization_id", profile.organization_id)
        .eq("staff_user_id", user.id)
        .eq("work_date", today)
        .eq("status", "Approved")
        .order("approved_at", { ascending: false }),
    ]);
    if (eventsResult.error) throw eventsResult.error;
    if (personalEventsResult.error) throw personalEventsResult.error;
    if (staffResult.error) throw staffResult.error;
    if (laneResult.error) throw laneResult.error;
    if (locationResult.error) throw locationResult.error;
    if (settingsResult.error) throw settingsResult.error;
    if (shiftResult.error) throw shiftResult.error;
    if (exceptionResult.error) throw exceptionResult.error;

    const staffRows = (staffResult.data ?? []) as unknown as DbRow[];
    const laneRows = (laneResult.data ?? []) as unknown as DbRow[];
    const staffMap = new Map(staffRows.map((row) => [text(row.user_id), row]));
    const locationMap = new Map((locationResult.data ?? []).map((row) => [String(row.id), row]));
    const laneByUserId = new Map(laneRows.filter((row) => text(row.staff_user_id)).map((row) => [text(row.staff_user_id), row]));
    const laneByName = new Map(laneRows.map((row) => [text(row.full_name).toLowerCase(), row]));
    const myLane = laneByUserId.get(user.id) ?? laneByName.get(profile.full_name.toLowerCase());
    const allowedLocationKeys = new Set((isLicensee ? [profile.primary_location || ""] : profile.locations ?? []).map((item) => normalizeLocation(item)));

    const eventRows = new Map(
      [...(eventsResult.data ?? []), ...(personalEventsResult.data ?? [])].map((row) => [row.id, row]),
    );
    const events = correctedClockRows([...eventRows.values()] as unknown as DbRow[])
      .map((row) => {
        const metadata = object(row.metadata);
        const performedByUserId = text(row.actor_user_id);
        const staffUserId = effectiveStaffUserId(row);
        const locationId = text(row.location_id);
        const staff = staffMap.get(staffUserId);
        const performedBy = staffMap.get(performedByUserId);
        const location = locationMap.get(locationId) as DbRow | undefined;
        const normalized = location
          ? normalizeLocation(`${text(location.slug)} ${text(location.name)} ${text(location.full_name)}`)
          : "All Locations";
        const locationLabel = normalized === "All Locations"
          ? (text(metadata.location) || "Maintenance / Offsite")
          : normalized;

        return {
          id: String(row.id ?? ""),
          actorUserId: staffUserId,
          performedByUserId,
          performedByName: text(performedBy?.full_name) || text(performedBy?.email) || text(metadata.performedByName) || "TCS Staff",
          staffName: text(staff?.full_name) || text(staff?.email) || text(metadata.targetStaffName) || "TCS Staff",
          role: text(staff?.role),
          location: locationLabel,
          event: eventFromMetadata(metadata),
          source: sourceFromMetadata(metadata),
          occurredAt: text(row.occurred_at),
          correction: metadata.correction ?? null,
          scheduleReview: Array.isArray(metadata.scheduleReview) ? metadata.scheduleReview.filter((reason): reason is string => typeof reason === "string") : [],
          manualEntry: metadata.manualEntry ? {enteredAt:text(metadata.enteredAt),reason:text(metadata.reason)} : null,
        };
      })
      .filter((event) => event.event)
      .filter((event) => {
        if (isOwner) return true;
        if (event.actorUserId === user.id) return true;
        if (!isLicensee) return false;
        const normalized = normalizeLocation(event.location);
        return normalized !== "All Locations" && allowedLocationKeys.has(normalized);
      });

    return Response.json({
      events,
      currentUserId: user.id,
      today,
      clockStateSince,
      myClockAccess: {
        pinConfigured: staffClockPinConfigured(user),
        pinUpdatedAt: typeof user.app_metadata?.tcs_clock_pin_updated_at === "string"
          ? user.app_metadata.tcs_clock_pin_updated_at
          : "",
        isMaintenance: isMaintenanceLane(myLane),
        manualAllowed: isMaintenanceLane(myLane),
        divisionManualAllowed: divisionManualOpen(profile.organization_id, today)
          && !isMaintenanceLane(myLane)
          && Boolean(activeClockLocation(locationResult.data ?? [], "Division")),
        flexibleAllowed: isOwner && (settingsResult.data?.flexible_clock_user_ids ?? []).includes(user.id),
      },
      adminClockStaff: isOwner
        ? staffRows
            .filter((row) => text(row.user_id) && text(row.user_id) !== user.id)
            .map((row) => {
              const staffUserId = text(row.user_id);
              const lane = laneByUserId.get(staffUserId) ?? laneByName.get(text(row.full_name).toLowerCase());
              return {
                userId: staffUserId,
                fullName: text(row.full_name) || text(row.email),
                role: text(row.role),
                locations: Array.isArray(row.locations) ? row.locations : [],
                isMaintenance: isMaintenanceLane(lane),
              };
            })
            .sort((a, b) => a.fullName.localeCompare(b.fullName))
        : [],
      clockPolicy: {
        enforce_schedule_clocking: settingsResult.data?.enforce_schedule_clocking ?? true,
        early_clock_in_window_minutes: settingsResult.data?.early_clock_in_window_minutes ?? 4,
        late_clock_out_window_minutes: settingsResult.data?.late_clock_out_window_minutes ?? 4,
        flag_scheduled_hours_overage: settingsResult.data?.flag_scheduled_hours_overage ?? true,
      },
      myPublishedShifts: (shiftResult.data ?? []).map((shift) => {
        const location = locationMap.get(String(shift.location_id)) as DbRow | undefined;
        return {
          ...shift,
          location: normalizeLocation(`${text(location?.slug)} ${text(location?.name)} ${text(location?.full_name)}`),
        };
      }),
      myApprovedExceptions: exceptionResult.data ?? [],
    }, { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" } });
  } catch (error) {
    return clockErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile, isOwner } = await requireStaff(request);
    const body = object(await request.json().catch(() => ({})));
    const event = text(body.event) as ClockEventType;
    const requestedSource = text(body.source);
    const targetUserId = text(body.targetUserId) || user.id;
    const adminOverride = targetUserId !== user.id;

    if (!["clock_in", "clock_out", "break_start", "break_end"].includes(event)) {
      throw new Response("Choose a valid time clock action.", { status: 400 });
    }
    if (adminOverride && !isOwner) {
      throw new Response("Only an Owner/Admin can clock another staff member in or out.", { status: 403 });
    }
    if (adminOverride && !["clock_in", "clock_out"].includes(event)) {
      throw new Response("Admin staff clock actions are limited to Clock In and Clock Out.", { status: 400 });
    }

    const targetProfileResult = adminOverride
      ? await admin.from("staff_access")
          .select("user_id,organization_id,email,full_name,role,is_active,locations")
          .eq("organization_id", profile.organization_id)
          .eq("user_id", targetUserId)
          .eq("is_active", true)
          .maybeSingle()
      : { data: profile, error: null };

    if (targetProfileResult.error) throw targetProfileResult.error;
    if (!targetProfileResult.data) {
      throw new Response("That active staff account was not found.", { status: 404 });
    }
    const targetProfile = targetProfileResult.data;

    const [laneResult, settingsResult] = await Promise.all([
      admin.from("staff_lane_profiles")
        .select("staff_user_id,full_name,lane_group,job_title,department,is_active")
        .eq("organization_id", profile.organization_id)
        .eq("is_active", true),
      admin.from("staff_attendance_settings")
        .select("late_tracking_enabled,late_grace_minutes,early_departure_tracking_enabled,early_departure_grace_minutes,enforce_schedule_clocking,early_clock_in_window_minutes,late_clock_out_window_minutes,flag_scheduled_hours_overage,flexible_clock_user_ids")
        .eq("organization_id", profile.organization_id)
        .maybeSingle(),
    ]);
    if (laneResult.error) throw laneResult.error;
    if (settingsResult.error) throw settingsResult.error;
    const settings = (settingsResult.data ?? {
      late_tracking_enabled: false,
      late_grace_minutes: null,
      early_departure_tracking_enabled: false,
      early_departure_grace_minutes: null,
      enforce_schedule_clocking: true,
      early_clock_in_window_minutes: 4,
      late_clock_out_window_minutes: 4,
      flag_scheduled_hours_overage: true,
      flexible_clock_user_ids: [],
    }) as AttendanceSettingsRow;
    // Server-managed access for specific active owners; request metadata cannot grant it.
    const flexibleAllowed = !adminOverride && isOwner && (settings.flexible_clock_user_ids ?? []).includes(user.id);
    const laneRows = (laneResult.data ?? []) as unknown as DbRow[];
    const targetLane = laneRows.find((row) => text(row.staff_user_id) === targetUserId)
      ?? laneRows.find((row) => text(row.full_name).toLowerCase() === text(targetProfile.full_name).toLowerCase());
    const targetIsMaintenance = isMaintenanceLane(targetLane);

    const occurredAt = new Date();
    const today = pacificDate(occurredAt);
    let clockSource: ClockSource;
    if (adminOverride) {
      clockSource = "Admin Override";
      const adminPin = text(body.pin);
      if (!staffClockPinConfigured(user)) {
        throw new Response("Set your staff clock PIN before using an Admin clock action.", { status: 409 });
      }
      if (!verifyStaffClockPin(user, adminPin)) {
        throw new Response("Your Admin staff clock PIN did not match.", { status: 403 });
      }
    } else if (event === "clock_in" || event === "clock_out") {
      const pin = text(body.pin);
      if (!staffClockPinConfigured(user)) {
        throw new Response("Set your personal staff clock PIN before clocking in or out.", { status: 409 });
      }
      if (!verifyStaffClockPin(user, pin)) {
        throw new Response("Your staff clock PIN did not match.", { status: 403 });
      }

      if (requestedSource === "Location QR") {
        clockSource = "Location QR";
      } else if (requestedSource === "Division Manual" && divisionManualOpen(profile.organization_id, today) && !targetIsMaintenance) {
        clockSource = "Division Manual";
      } else if (requestedSource === "Maintenance Manual" && targetIsMaintenance) {
        clockSource = "Maintenance Manual";
      } else if (requestedSource === "Flexible Manual" && flexibleAllowed) {
        clockSource = "Flexible Manual";
      } else {
        throw new Response(
          targetIsMaintenance
            ? "Use the location QR or the Maintenance manual clock option."
            : "Regular staff must scan the TCS location QR to clock in or out.",
          { status: 403 },
        );
      }
    } else {
      if (adminOverride) {
        throw new Response("Only the employee can manage their own break.", { status: 403 });
      }
      clockSource = "Active Shift";
    }

    const nowMinutes = pacificClockMinutes(occurredAt);
    const recentSince = new Date(occurredAt.getTime() - CLOCK_STATE_LOOKBACK_MS).toISOString();

    const recentResult = await admin
      .from("audit_log")
      .select("id,location_id,actor_user_id,metadata,occurred_at")
      .eq("organization_id", profile.organization_id)
      .eq("table_name", "time_clock")
      .or(`actor_user_id.eq.${targetUserId},metadata->>targetStaffUserId.eq.${targetUserId}`)
      .gte("occurred_at", recentSince)
      .order("occurred_at", { ascending: false })
      .limit(500);
    if (recentResult.error) throw recentResult.error;

    const targetRecent = correctedClockRows((recentResult.data ?? []) as unknown as DbRow[]).reverse()
      .filter((row) => effectiveStaffUserId(row) === targetUserId);
    const targetToday = targetRecent
      .filter((row) => pacificDate(text(row.occurred_at)) === today);
    const lastRow = targetRecent.find((row) => text(row.occurred_at) >= recentSince);
    const last = lastRow ? eventFromMetadata(lastRow.metadata) : "";

    if (!transitionAllowed(last, event)) {
      const labels: Record<string, string> = {
        clock_in: "clock in",
        clock_out: "clock out",
        break_start: "start a break",
        break_end: "end a break",
      };
      throw new Response(
        `You cannot ${labels[event]} after the current time-clock state. Refresh the page and review the last recorded action.`,
        { status: 400 },
      );
    }

    const locationsResult = await admin
      .from("locations")
      .select("id,slug,name,full_name,is_active")
      .eq("organization_id", profile.organization_id);
    if (locationsResult.error) throw locationsResult.error;

    const locations = (locationsResult.data ?? []) as unknown as DbRow[];
    let location: DbRow | null = null;
    let locationLabel = "";
    const requestedLocationText = text(body.location);

    if (clockSource === "Division Manual") {
      location = activeClockLocation(locations, "Division") ?? null;
      if (!location || requestedLocationText !== "Division") {
        throw new Response("Today’s manual clock is available at Division only.", { status: 403 });
      }
      if (event === "clock_out" && text(lastRow?.location_id) !== text(location.id)) {
        throw new Response("Use your usual clock option to close the shift at its original location.", { status: 409 });
      }
      locationLabel = "Division";
    } else if (event === "break_start" || event === "break_end" || (event === "clock_out" && clockSource === "Flexible Manual")) {
      if (!lastRow || !["clock_in", "break_end", "break_start"].includes(last)) {
        throw new Response("An active shift is required before managing a break.", { status: 409 });
      }
      const lastLocationId = text(lastRow.location_id);
      location = locations.find((row) => text(row.id) === lastLocationId) ?? null;
      locationLabel = text(object(lastRow.metadata).location)
        || (location
          ? normalizeLocation(`${text(location.slug)} ${text(location.name)} ${text(location.full_name)}`)
          : "Maintenance / Offsite");
    } else if (requestedLocationText === "Administration / Offsite" && clockSource === "Flexible Manual") {
      locationLabel = "Administration / Offsite";
    } else if (
      requestedLocationText === "Maintenance / Offsite"
      && (clockSource === "Maintenance Manual" || (clockSource === "Admin Override" && targetIsMaintenance))
    ) {
      location = null;
      locationLabel = "Maintenance / Offsite";
    } else {
      const requested = normalizeLocation(requestedLocationText);
      if (requested === "All Locations") {
        throw new Response("Choose a valid TCS work location.", { status: 400 });
      }

      if (clockSource === "Location QR" && !stationAccessAllowed(requested, targetProfile.locations ?? [], isOwner)) {
        throw new Response("That location is outside this staff account's assignment.", { status: 403 });
      }

      location = clockSource === "Location QR" ? activeClockLocation(locations, requested) ?? null
        : locations.find(row => normalizeLocation(`${text(row.slug)} ${text(row.name)} ${text(row.full_name)}`) === requested) ?? null;
      if (!location) throw new Response("The selected work location was not found.", { status: 400 });
      locationLabel = requested;
    }

    const [shiftsResult, exceptionsResult] = await Promise.all([
      location
        ? admin.from("staff_shifts")
            .select("id,start_time,end_time,status")
            .eq("organization_id", profile.organization_id)
            .eq("user_id", targetUserId)
            .eq("location_id", text(location.id))
            .eq("shift_date", today)
            .eq("status", "Published")
            .order("start_time", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      location
        ? admin.from("staff_clock_exceptions")
            .select("id,shift_id,approved_start_time,approved_end_time,approval_scope,reason,status")
            .eq("organization_id", profile.organization_id)
            .eq("staff_user_id", targetUserId)
            .eq("location_id", text(location.id))
            .eq("work_date", today)
            .eq("status", "Approved")
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (shiftsResult.error) throw shiftsResult.error;
    if (exceptionsResult.error) throw exceptionsResult.error;

    const shifts = (shiftsResult.data ?? []) as unknown as DbRow[];
    const exceptions = (exceptionsResult.data ?? []) as unknown as DbRow[];
    const earlyWindow = Math.max(0, Number(settings.early_clock_in_window_minutes ?? 4));
    const lateWindow = Math.max(0, Number(settings.late_clock_out_window_minutes ?? 4));
    const enforceSchedule = settings.enforce_schedule_clocking !== false;

    const relevantShift = shifts.find((shift) => nowMinutes <= minutesFromTime(text(shift.end_time)) + lateWindow) ?? shifts.at(-1) ?? null;
    const relevantShiftId = relevantShift ? text(relevantShift.id) : null;
    const approvedStart = exceptions.some((row) => exceptionCovers(row, nowMinutes, relevantShiftId, "start"));
    const approvedEnd = exceptions.some((row) => exceptionCovers(row, nowMinutes, relevantShiftId, "end"));
    const approvedAny = exceptions.some((row) => exceptionCovers(row, nowMinutes, relevantShiftId, "any"));
    const bypassSchedule = flexibleAllowed || clockSource === "Maintenance Manual" || clockSource === "Admin Override";

    // Schedule differences are review flags, never a reason to lose actual work time.
    // Persist the reasons with the punch before any secondary performance writes.
    const scheduleReview: string[] = [];
    if (!bypassSchedule && !isOwner && (event === "clock_in" || event === "clock_out")) {
      if (!relevantShift && enforceSchedule && !approvedAny) {
        scheduleReview.push("No published shift at this location today.");
      } else if (relevantShift && enforceSchedule && event === "clock_in") {
        const startMinutes = minutesFromTime(text(relevantShift.start_time));
        const endMinutes = minutesFromTime(text(relevantShift.end_time));
        if (nowMinutes < startMinutes - earlyWindow && !approvedStart && !approvedAny) {
          scheduleReview.push(`Clocked in more than ${earlyWindow} minutes before the ${clockLabel(startMinutes)} shift start.`);
        }
        if (nowMinutes > endMinutes + lateWindow && !approvedAny) {
          scheduleReview.push("Clocked in after the published shift ended.");
        }
      }
      if (relevantShift && event === "clock_out" && settings.flag_scheduled_hours_overage !== false
        && nowMinutes > minutesFromTime(text(relevantShift.end_time)) + lateWindow && !approvedEnd && !approvedAny) {
        scheduleReview.push(`Clocked out more than ${lateWindow} minutes after the published shift end.`);
      }
    }

    const metadata = {
      kind: "staff_time_clock",
      event,
      location: locationLabel,
      clientTimestamp: text(body.clientTimestamp).slice(0, 40),
      scheduleExceptionApproved: approvedAny,
      scheduleReview,
      clockSource,
      targetStaffUserId: targetUserId,
      targetStaffName: text(targetProfile.full_name),
      performedByUserId: user.id,
      performedByName: profile.full_name,
      adminOverride,
      flexibleClocking: flexibleAllowed,
    };

    // The manual audit RPC accepts REVIEW/EXPORT only. Record a validated clock
    // action here, with tenant, actor and actual time supplied by this server.
    const { data: savedPunch, error: auditError } = await admin.from("audit_log").insert({
      organization_id: profile.organization_id,
      actor_user_id: user.id,
      action: "CREATE",
      table_name: "time_clock",
      row_id: null,
      location_id: location ? text(location.id) : null,
      metadata,
      occurred_at: occurredAt.toISOString(),
    }).select("id").single();
    if (auditError || !savedPunch?.id) throw new Error("Could not save the clock action. Refresh your time clock and try again.");

    let needsLeadershipReview = scheduleReview.length > 0;
    const shouldRunPerformanceChecks = (clockSource === "Location QR" || clockSource === "Division Manual") && targetUserId === user.id && !flexibleAllowed;

    let reviewWarning = "";
    try {
      if (shouldRunPerformanceChecks && (event === "clock_in" || event === "clock_out") && relevantShift && location) {
        const shiftStart = minutesFromTime(text(relevantShift.start_time));
        const shiftEnd = minutesFromTime(text(relevantShift.end_time));
        const lateGrace = Number(settings.late_grace_minutes ?? 0);
        const earlyGrace = Number(settings.early_departure_grace_minutes ?? 0);

        const shouldFlagLate = Boolean(
          event === "clock_in"
          && settings.late_tracking_enabled
          && settings.late_grace_minutes !== null
          && nowMinutes > shiftStart + lateGrace
        );
        const shouldFlagEarly = Boolean(
          event === "clock_out"
          && settings.early_departure_tracking_enabled
          && settings.early_departure_grace_minutes !== null
          && nowMinutes < shiftEnd - earlyGrace
        );

        if (shouldFlagLate || shouldFlagEarly) {
          const typeCode = shouldFlagLate ? "late_arrival" : "early_departure";
          const difference = shouldFlagLate ? nowMinutes - shiftStart : shiftEnd - nowMinutes;
          await createPendingPerformanceEvent({
            admin,
            organizationId: profile.organization_id,
            staffUserId: targetUserId,
            locationId: text(location.id),
            eventDate: today,
            typeCode,
            sourceReference: `${typeCode}:${relevantShiftId}:${today}`,
            summary: shouldFlagLate
              ? `Possible late arrival: clocked in ${difference} minute${difference === 1 ? "" : "s"} after the scheduled start.`
              : `Possible early departure: clocked out ${difference} minute${difference === 1 ? "" : "s"} before the scheduled end.`,
            notes: "Created automatically from the Hub Time Clock and published staff schedule. Leadership review is required before confirmation.",
            createdBy: user.id,
          });
          needsLeadershipReview = true;
        }

        if (event === "clock_out" && settings.flag_scheduled_hours_overage !== false) {
          const currentLocationId = text(location.id);
          const actualWorked = workedMinutes(targetToday, currentLocationId, occurredAt);
          const scheduledWorked = shifts.reduce((sum, shift) => {
            const start = minutesFromTime(text(shift.start_time));
            const end = minutesFromTime(text(shift.end_time));
            return sum + Math.max(0, end - start);
          }, 0);
          const allowedClockWindowMinutes = earlyWindow + lateWindow;
          const overageBeyondWindow = actualWorked - (scheduledWorked + allowedClockWindowMinutes);
          const beyondClockWindow = nowMinutes > shiftEnd + lateWindow;

          if ((overageBeyondWindow > 0 || beyondClockWindow) && !approvedEnd && !approvedAny) {
            const amount = Math.max(overageBeyondWindow, Math.max(0, nowMinutes - (shiftEnd + lateWindow)));
            await createPendingPerformanceEvent({
              admin,
              organizationId: profile.organization_id,
              staffUserId: targetUserId,
              locationId: currentLocationId,
              eventDate: today,
              typeCode: "unapproved_shift_overage",
              sourceReference: `unapproved_shift_overage:${today}:${currentLocationId}`,
              summary: `Possible unapproved shift overage: ${amount} minute${amount === 1 ? "" : "s"} beyond the permitted clock window.`,
              notes: beyondClockWindow
                ? `Clock-out occurred more than ${lateWindow} minutes after the published shift end. Actual clock time was preserved. Leadership must verify whether the additional work was approved.`
                : `Total worked time exceeded the published scheduled duration plus the normal ${earlyWindow}-minute early and ${lateWindow}-minute late clock windows. Leadership must verify whether the additional work was approved.`,
              createdBy: user.id,
            });
            needsLeadershipReview = true;
          }
        }
      }

    } catch {
      needsLeadershipReview = true;
      reviewWarning = "Your time was saved, but the schedule-review flag could not be created. Please notify an administrator; do not repeat this clock action.";
      console.error("Time clock schedule-review flag failed after saving receipt", String(savedPunch.id));
    }
    return Response.json({
      ok: true,
      id: String(savedPunch.id),
      reviewWarning,
      scheduleReview,
      event,
      occurredAt: occurredAt.toISOString(),
      location: locationLabel,
      targetStaffUserId: targetUserId,
      targetStaffName: text(targetProfile.full_name),
      performedByUserId: user.id,
      source: clockSource,
      needsLeadershipReview,
      policy: {
        earlyClockInWindowMinutes: earlyWindow,
        lateClockOutWindowMinutes: lateWindow,
      },
    });
  } catch (error) {
    return clockErrorResponse(error);
  }
}
