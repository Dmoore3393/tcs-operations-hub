import { createHash } from "node:crypto";
import { requireStaff } from "@/lib/server/require-staff";
import { isRespiteAdministrator, pacificDate, type CareSession, type Provider } from "@/lib/respite";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const response = (message: string, status = 400) => new Response(message, { status });
const str = (value: unknown) => typeof value === "string" ? value.trim() : "";
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + "T12:00:00Z").toJSON()?.slice(0, 10) === value;
const validMonth = (value: string) => /^20\d{2}-\d{2}$/.test(value) && isDate(value + "-01");
const nextDay = (value: string) => new Date(Date.parse(value + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

function pacificTimestamp(day: string, clock: string) {
  const wall = Date.parse(`${day}T${clock.slice(0, 5)}:00Z`);
  const guess = wall + 8 * 3600000;
  const parts = Object.fromEntries(localDate.formatToParts(guess).map(part => [part.type, part.value]));
  const observed = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  const timestamp = guess + wall - observed;
  const check = Object.fromEntries(localDate.formatToParts(timestamp).map(part => [part.type, part.value]));
  if (`${check.year}-${check.month}-${check.day}T${check.hour}:${check.minute}` !== `${day}T${clock.slice(0, 5)}`) return NaN;
  return timestamp;
}

function duration(day: string, start: string, endDay: string, end: string) {
  return (pacificTimestamp(endDay, end) - pacificTimestamp(day, start)) / 60000;
}

async function authorized(request: Request) {
  const staff = await requireStaff(request);
  if (!isRespiteAdministrator(staff.profile)) throw response("Respite Care is private to Danielle and Jennifer.", 403);
  const org = staff.profile.organization_id;
  const { data, error } = await staff.admin.from("respite_access").select("user_id").eq("organization_id", org).eq("user_id", staff.user.id).maybeSingle();
  if (error) throw error;
  if (!data) throw response("Respite Care is private to Danielle and Jennifer.", 403);
  return { admin: staff.admin, org, actor: staff.user.id };
}

type Access = Awaited<ReturnType<typeof authorized>>;

async function loadMonth({ admin, org }: Access, month: string) {
  const first = month + "-01";
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 10);
  const sessions: CareSession[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await admin.from("respite_sessions").select("id,child_id,provider,day,end_day,clock_in,clock_out,verified,updated_at")
      .eq("organization_id", org).gte("day", first).lt("day", next).order("day", { ascending: false }).order("id").range(offset, offset + 499);
    if (result.error) throw result.error;
    sessions.push(...(result.data as Omit<CareSession, "minutes">[]).map(row => ({
      ...row, minutes: row.end_day && row.clock_out ? duration(row.day, row.clock_in, row.end_day, row.clock_out) : 0,
    })));
    if (result.data.length < 500) break;
  }
  const rcc = sessions.filter(session => session.provider === "rcc");
  const revision = createHash("sha256").update(JSON.stringify(rcc)).digest("hex");
  const [current, prior] = await Promise.all([
    admin.from("respite_rcc_submissions").select("prepared_at,emailed_on").eq("organization_id", org).eq("month", first).eq("revision", revision).maybeSingle(),
    admin.from("respite_rcc_submissions").select("emailed_on").eq("organization_id", org).eq("month", first).neq("revision", revision)
      .not("emailed_on", "is", null).order("emailed_on", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (current.error || prior.error) throw current.error || prior.error;
  return { sessions, rcc, revision, submission: current.data, previousEmail: prior.data?.emailed_on ?? null };
}

function failed(error: unknown) {
  if (error instanceof Response) return error.text().then(message => Response.json({ error: message }, { status: error.status }));
  return Response.json({ error: "Respite Care could not complete this request. Please try again." }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const access = await authorized(request);
    const { admin, org } = access;
    const month = new URL(request.url).searchParams.get("month") ?? "";
    if (!validMonth(month)) throw response("Choose a valid month.");
    const [children, roster, allocations, tracked] = await Promise.all([
      admin.from("respite_children").select("id,name,hub_child_id").eq("organization_id", org).order("name"),
      admin.from("children").select("id,first_name,last_name").eq("organization_id", org).eq("enrollment_status", "Active").order("first_name").order("id"),
      admin.from("respite_allocations").select("child_id,provider,minutes").eq("organization_id", org).eq("month", month + "-01"),
      loadMonth(access, month),
    ]);
    if (children.error || roster.error || allocations.error) throw children.error || roster.error || allocations.error;
    return Response.json({
      children: children.data, allocations: allocations.data,
      roster: roster.data.map(row => ({ id: row.id, name: `${row.first_name} ${row.last_name}`.trim() })),
      sessions: tracked.sessions, revision: tracked.revision, submission: tracked.submission, previousEmail: tracked.previousEmail,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  try {
    const access = await authorized(request);
    const { admin, org, actor } = access;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") throw response("Enter valid Respite details.");
    const month = str(body.month);
    if (!validMonth(month)) throw response("Choose a valid month.");
    const first = month + "-01";

    if (body.action === "addChild") {
      const hubId = str(body.hubId);
      let name = str(body.name);
      if (hubId) {
        if (!uuid.test(hubId)) throw response("Choose a child from the Hub.");
        const { data, error } = await admin.from("children").select("first_name,last_name").eq("organization_id", org).eq("id", hubId).maybeSingle();
        if (error) throw error;
        if (!data) throw response("Choose a child from the Hub.");
        name = `${data.first_name} ${data.last_name}`.trim();
      }
      if (!name || name.length > 120) throw response("Enter the child’s name (up to 120 characters).");
      const { data, error } = await admin.from("respite_children").insert({ organization_id: org, hub_child_id: hubId || null, name, created_by: actor }).select("id").single();
      if (error?.code === "23505") throw response("This child is already in Respite Care.", 409);
      if (error) throw error;
      return Response.json({ id: data.id });
    }

    if (body.action === "prepare" || body.action === "emailed") {
      const tracked = await loadMonth(access, month);
      if (tracked.revision !== body.revision) throw response("The RCC ledger changed. Refresh and check the latest sessions.", 409);
      if (!tracked.rcc.length || tracked.rcc.some(session => !session.verified)) throw response("Verify each RCC session against Sandata first.");
      const key = { organization_id: org, month: first, revision: tracked.revision };
      if (body.action === "prepare") {
        const { error } = await admin.from("respite_rcc_submissions").upsert({ ...key, prepared_by: actor }, { onConflict: "organization_id,month,revision", ignoreDuplicates: true });
        if (error) throw error;
      } else {
        const date = str(body.date);
        if (!isDate(date) || date < first || date > pacificDate()) throw response("Enter the actual email date, through today.");
        if (!tracked.submission) throw response("Prepare this version of the timesheet first.");
        const { data, error } = await admin.from("respite_rcc_submissions").update({ emailed_on: date, emailed_by: actor })
          .match(key).is("emailed_on", null).select("revision").maybeSingle();
        if (error) throw error;
        if (!data) throw response("This timesheet was already marked emailed.", 409);
      }
      return Response.json({ ok: true });
    }

    if (body.action !== "allocation" && body.action !== "session") throw response("Choose a Respite action.");
    const child = str(body.child);
    const provider = str(body.provider) as Provider;
    if (!uuid.test(child) || (provider !== "maxim" && provider !== "rcc")) throw response("Choose the child and provider.");

    if (body.action === "allocation") {
      const minutes = body.minutes;
      if (!Number.isInteger(minutes) || minutes < 0 || minutes > 44640) throw response("Enter a monthly allocation between 0 and 744 hours.");
      const { error } = await admin.from("respite_allocations").upsert({ organization_id: org, child_id: child, month: first, provider, minutes, updated_by: actor }, { onConflict: "organization_id,month,provider,child_id" });
      if (error) throw error;
      return Response.json({ ok: true });
    }

    const day = str(body.day);
    const endDay = str(body.endDay);
    const start = str(body.start);
    const end = str(body.end);
    if (!isDate(day) || day.slice(0, 7) !== month || !time.test(start) || (!end && endDay) ||
      (end && (!isDate(endDay) || (endDay !== day && endDay !== nextDay(day)) || !time.test(end)))) {
      throw response("Enter clock-in and clock-out times on the selected month’s service date or the next morning.");
    }
    const startAt = pacificTimestamp(day, start);
    const endAt = end ? pacificTimestamp(endDay, end) : null;
    if (!Number.isFinite(startAt) || startAt > Date.now()) throw response("Enter a valid clock-in time through now.");
    if (endAt !== null && (!Number.isFinite(endAt) || endAt > Date.now() || endAt <= startAt || endAt - startAt > 90000000)) {
      throw response("Enter a valid clock-out after clock-in and through now.");
    }
    const patch = { child_id: child, provider, day, end_day: endDay || null, clock_in: start, clock_out: end || null, verified: Boolean(end) && body.verified === true, updated_by: actor, updated_at: new Date().toISOString() };
    if (body.id) {
      if (!uuid.test(str(body.id)) || !str(body.updatedAt)) throw response("Open the session again before editing.");
      const { data, error } = await admin.from("respite_sessions").update(patch).eq("organization_id", org).eq("id", body.id).eq("updated_at", body.updatedAt).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw response("The session changed. Refresh before editing it.", 409);
    } else {
      const { error } = await admin.from("respite_sessions").insert({ ...patch, organization_id: org });
      if (error?.code === "23505") throw response("This child already has a session awaiting clock-out with this provider.", 409);
      if (error) throw error;
    }
    return Response.json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
