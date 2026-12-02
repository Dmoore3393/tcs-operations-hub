"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CalendarDays, Clock3, FileText, HeartHandshake, Layers3, LockKeyhole, Mail, Plus, Smartphone, Users } from "lucide-react";
import MainLayout from "@/components/layout/MainLayout";
import { useAuth } from "@/components/providers/AuthProvider";
import { hubRequest } from "@/lib/hub-request";
import { hourLabel, isRespiteAdministrator, pacificDate, RESPITE_PROVIDERS, type CareSession, type Provider, type RespiteMonth } from "@/lib/respite";
import "./respite.css";

type Editor = { kind: "child" | "allocation" | "session" | "email"; child?: string; provider?: Provider; session?: CareSession };
const providerKeys = ["maxim", "rcc"] as const;
const monthTitle = (month: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month + "-01T12:00Z"));
function clock(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function downloadTimesheet(data: RespiteMonth, month: string) {
  const escape = (value: string | number) => {
    const text = String(value);
    return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
  };
  const rows = data.sessions.filter(session => session.provider === "rcc")
    .sort((a, b) => a.day.localeCompare(b.day) || a.clock_in.localeCompare(b.clock_in))
    .map(session => [data.children.find(child => child.id === session.child_id)?.name || "", session.day, clock(session.clock_in), session.end_day ?? "", session.clock_out ? clock(session.clock_out) : "", session.minutes, hourLabel(session.minutes)]);
  const csv = [["Child", "Service date", "Clock in (Pacific)", "Clock-out date", "Clock out (Pacific)", "Minutes", "Duration"], ...rows].map(row => row.map(escape).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `RCC-Respite-${month}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RespitePage() {
  return <MainLayout><RespiteDashboard /></MainLayout>;
}

function RespiteDashboard() {
  const { session, profile } = useAuth();
  const token = session?.access_token;
  const allowed = Boolean(profile && isRespiteAdministrator(profile));
  const [month, setMonth] = useState(() => pacificDate().slice(0, 7));
  const [data, setData] = useState<RespiteMonth | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [filter, setFilter] = useState<Provider | "all">("all");
  const [childFilter, setChildFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!token || !allowed) return;
    let current = true;
    hubRequest<RespiteMonth>(`/api/respite?month=${month}`, token)
      .then(result => { if (current) setData(result); })
      .catch(reason => { if (current) setError(reason.message); });
    return () => { current = false; };
  }, [allowed, month, refresh, token]);

  function open(next: Editor) {
    setError("");
    setNotice("");
    setEditor(next);
    requestAnimationFrame(() => document.getElementById("respite-editor")?.scrollIntoView({ block: "nearest" }));
  }

  async function save(payload: Record<string, unknown>, message: string) {
    if (!token) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await hubRequest<{ id?: string }>("/api/respite", token, { method: "POST", body: JSON.stringify({ ...payload, month }) });
      setEditor(result.id ? { kind: "allocation", child: result.id } : null);
      setData(null);
      setRefresh(value => value + 1);
      setNotice(message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The change could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !data) return;
    const fields = new FormData(event.currentTarget);
    if (editor.kind === "child") {
      void save({ action: "addChild", hubId: fields.get("hubId"), name: fields.get("name") }, "Child added to Respite Care.");
    } else if (editor.kind === "allocation") {
      void save({ action: "allocation", child: fields.get("child"), provider: fields.get("provider"), minutes: Number(fields.get("hours")) * 60 + Number(fields.get("minutes")) }, "Monthly allocation saved.");
    } else if (editor.kind === "session") {
      void save({ action: "session", id: editor.session?.id, updatedAt: editor.session?.updated_at, child: fields.get("child"), provider: fields.get("provider"), day: fields.get("day"), endDay: fields.get("endDay") || (fields.get("end") ? fields.get("day") : ""), start: fields.get("start"), end: fields.get("end"), verified: fields.has("verified") }, "Care session saved.");
    } else {
      void save({ action: "emailed", date: fields.get("date"), revision: data.revision }, "RCC email date recorded.");
    }
  }

  if (!allowed) return null;
  const sessions = data?.sessions ?? [];
  const allocations = data?.allocations ?? [];
  const used = sessions.reduce((sum, item) => sum + item.minutes, 0);
  const allocated = allocations.reduce((sum, item) => sum + item.minutes, 0);
  const trackedChildren = new Set([...allocations, ...sessions].map(item => item.child_id));
  const rcc = sessions.filter(item => item.provider === "rcc");
  const rccReady = rcc.length > 0 && rcc.every(item => item.verified);
  const emailed = data?.submission?.emailed_on;
  const due = month + "-25";
  const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  const selected = sessions.filter(item => (filter === "all" || item.provider === filter) && (!childFilter || item.child_id === childFilter));
  const childName = (id: string) => data?.children.find(child => child.id === id)?.name ?? "";
  const disable = !data || saving;
  const currentAllocation = allocations.find(item => item.provider === editor?.provider && item.child_id === editor?.child);

  return <div className="rsp">
    <header className="rsp-heading">
      <div className="rsp-title"><span className="rsp-icon"><HeartHandshake /></span><div><h1>Respite Care</h1><p>Monthly allocations, care sessions, and RCC submissions</p></div></div>
      <div className="rsp-actions">
        <span className="rsp-private"><LockKeyhole size={15} /> Danielle & Jennifer</span>
        <label className="rsp-month">Service month<input type="month" min="2000-01" max="2099-12" value={month} disabled={saving} onChange={event => {
          if (!event.target.value) return;
          setMonth(event.target.value); setData(null); setEditor(null); setChildFilter(""); setError(""); setNotice("");
        }} /></label>
        <button disabled={disable} className="rsp-primary" onClick={() => open({ kind: "session" })}><Plus size={17} /> Log care session</button>
        <button disabled={disable} onClick={() => open({ kind: "allocation" })}><Layers3 size={17} /> Manage allocations</button>
        <button disabled={disable} onClick={() => open({ kind: "child" })}><Plus size={17} /> Add child</button>
      </div>
    </header>

    {notice && <p role="status" className="rsp-message">{notice}</p>}
    {error && <div role="alert" className="rsp-message rsp-error">{error} {!data && <button onClick={() => { setError(""); setRefresh(value => value + 1); }}>Retry</button>}</div>}
    {!data && !error && <p role="status" className="rsp-message">Loading Respite Care…</p>}

    {data && editor && <section id="respite-editor" className="rsp-card rsp-form">
      <h2>{{ child: "Add a respite child", allocation: "Monthly allocation", session: editor.session ? "Edit care session" : "Log care session", email: "Record RCC email" }[editor.kind]}</h2>
      <form key={JSON.stringify(editor)} onSubmit={submit}>
        {editor.kind === "child" && <>
          <label>Link an existing Hub child<select name="hubId" defaultValue=""><option value="">Add a respite-only child</option>{data.roster.filter(entry => !data.children.some(child => child.hub_child_id === entry.id)).map(child => <option key={child.id} value={child.id}>{child.name}</option>)}</select></label>
          <label>Respite-only child’s name<input name="name" maxLength={120} placeholder="Enter first and last name" /></label>
          <p>Respite-only children appear here without being enrolled in the Hub.</p>
        </>}
        {(editor.kind === "allocation" || editor.kind === "session") && <>
          {data.children.length === 0 && <p>Add a child before recording hours.</p>}
          <label>Child<select name="child" required defaultValue={editor.session?.child_id ?? editor.child ?? ""}><option value="">Choose a child</option>{data.children.map(child => <option key={child.id} value={child.id}>{child.name}</option>)}</select></label>
          <label>Provider<select name="provider" required defaultValue={editor.session?.provider ?? editor.provider ?? ""}><option value="">Choose a provider</option>{providerKeys.map(provider => <option key={provider} value={provider}>{RESPITE_PROVIDERS[provider]}</option>)}</select></label>
        </>}
        {editor.kind === "allocation" && <>
          <label>Authorized hours<input name="hours" type="number" min="0" max="744" step="1" defaultValue={currentAllocation ? Math.floor(currentAllocation.minutes / 60) : undefined} required /></label>
          <label>Additional minutes<input name="minutes" type="number" min="0" max="59" step="1" defaultValue={(currentAllocation?.minutes ?? 0) % 60} required /></label>
          <p>Allocation for {monthTitle(month)}.</p>
        </>}
        {editor.kind === "session" && <>
          <label>Service date<input name="day" type="date" required min={month + "-01"} max={monthEnd < pacificDate() ? monthEnd : pacificDate()} defaultValue={editor.session?.day ?? (pacificDate().startsWith(month) ? pacificDate() : month + "-01")} /></label>
          <label>Clock in (Pacific)<input name="start" type="time" required defaultValue={editor.session?.clock_in.slice(0, 5)} /></label>
          <label>Clock out (Pacific, if finished)<input name="end" type="time" defaultValue={editor.session?.clock_out?.slice(0, 5)} /></label>
          <label>Clock-out date, if overnight<input name="endDay" type="date" defaultValue={editor.session?.end_day && editor.session.end_day !== editor.session.day ? editor.session.end_day : undefined} /></label>
          <label className="rsp-check"><input name="verified" type="checkbox" defaultChecked={editor.session?.verified} /> I verified these times in the provider’s app.</label>
        </>}
        {editor.kind === "email" && <label>Date you emailed the RCC timesheet<input name="date" type="date" required min={month + "-01"} max={pacificDate()} defaultValue={pacificDate()} /></label>}
        <div className="rsp-form-actions"><button className="rsp-primary" disabled={saving || ((editor.kind === "session" || editor.kind === "allocation") && !data.children.length)}>{saving ? "Saving…" : "Save"}</button><button type="button" disabled={saving} onClick={() => setEditor(null)}>Cancel</button></div>
      </form>
    </section>}

    {data && <>
      <section className="rsp-overview" aria-label="Month overview">
        <h2><CalendarDays /> {monthTitle(month)}</h2>
        <div><Users /><span><strong>{trackedChildren.size}</strong> Children tracked</span></div>
        <div><Clock3 /><span><strong>{hourLabel(used)}</strong> Used</span></div>
        <div><Layers3 /><span><strong>{hourLabel(allocated)}</strong> Allocated</span></div>
        <div><HeartHandshake /><span><strong>{hourLabel(allocated - used)}</strong> Remaining</span></div>
      </section>
      {data.children.some(child => !trackedChildren.has(child.id)) && <section className="rsp-card rsp-setup">
        <h2>Set up this month</h2>
        <div className="rsp-row-actions">{data.children.filter(child => !trackedChildren.has(child.id)).map(child =>
          <button key={child.id} disabled={saving} onClick={() => open({ kind: "allocation", child: child.id })}><Plus size={16} /> Set allocation for {child.name}</button>
        )}</div>
      </section>}
      <div className="rsp-provider-grid">
        {providerKeys.map(provider => {
          const service = sessions.filter(item => item.provider === provider);
          const grants = allocations.filter(item => item.provider === provider);
          const ids = new Set([...grants, ...service].map(item => item.child_id));
          const total = grants.reduce((sum, item) => sum + item.minutes, 0);
          const booked = service.reduce((sum, item) => sum + item.minutes, 0);
          return <section className={`rsp-card rsp-provider rsp-${provider}`} key={provider}>
            <header><span className="rsp-icon">{provider === "maxim" ? <Smartphone /> : <FileText />}</span><div><h2>{RESPITE_PROVIDERS[provider]}</h2><p>{provider === "maxim" ? "Provider app · Clock in and out" : "Sandata · Monthly timesheet"}</p></div></header>
            <div className="rsp-totals"><span>{hourLabel(total)} allocated</span><span>{hourLabel(booked)} used</span><span>{hourLabel(total - booked)} remaining</span></div>
            {provider === "rcc" && <><ol className="rsp-progress">
              <li data-done={rccReady}>Sandata verified</li><li data-done={Boolean(rcc.length)}>Hours entered</li><li data-done={Boolean(data.submission)}>Timesheet prepared</li><li data-done={Boolean(emailed)}>Emailed</li>
            </ol><p className="rsp-deadline">{emailed ? `Emailed ${emailed}` : `${rcc.length && due < pacificDate() ? "Overdue since" : "Due"} ${monthTitle(month).split(" ")[0]} 25`}</p>{!emailed && data.previousEmail && <p className="rsp-message">Ledger updated since the RCC timesheet was emailed on {data.previousEmail}.</p>}</>}
            <div className="rsp-rows">
              {data.children.filter(child => ids.has(child.id)).map(child => {
                const grant = grants.find(item => item.child_id === child.id);
                const visits = service.filter(item => item.child_id === child.id).sort((a,b) => b.day.localeCompare(a.day) || b.clock_in.localeCompare(a.clock_in));
                const tally = visits.reduce((sum, item) => sum + item.minutes, 0);
                const remaining = (grant?.minutes ?? 0) - tally;
                const percent = grant?.minutes ? Math.round(tally * 100 / grant.minutes) : 0;
                return <article key={child.id} className="rsp-child">
                  <strong translate="no">{child.name}</strong>
                  <p>{grant ? `${hourLabel(grant.minutes)} allocated` : "Allocation needed"} · {hourLabel(tally)} used{grant ? ` · ${hourLabel(Math.abs(remaining))} ${remaining < 0 ? "over allocation" : "remaining"}` : ""}</p>
                  {!!grant?.minutes && <div className="rsp-meter"><progress aria-label={`${child.name} allocation utilization`} max={100} value={Math.min(100, percent)} /> <span>{percent}%</span></div>}
                  {visits[0] && <small>Latest session {visits[0].day}, {clock(visits[0].clock_in)}{visits[0].clock_out ? `–${clock(visits[0].clock_out)} · ${hourLabel(visits[0].minutes)}` : " · In progress"}</small>}
                  <div className="rsp-row-actions"><button onClick={() => { setFilter(provider); setChildFilter(child.id); document.getElementById("respite-ledger")?.scrollIntoView({ block: "start" }); }}>View sessions</button><button disabled={saving} onClick={() => open({ kind: "allocation", child: child.id, provider })}>Edit allocation</button></div>
                </article>;
              })}
              {!ids.size && <p className="rsp-empty">No hours allocated or logged for this month.</p>}
            </div>
            {provider === "rcc" && <div className="rsp-rcc-actions">
              {data.submission ? <button className="rsp-primary" onClick={() => downloadTimesheet(data, month)}>Download RCC timesheet CSV</button> : <button className="rsp-primary" disabled={!rccReady || saving} onClick={() => void save({ action: "prepare", revision: data.revision }, "RCC timesheet prepared. Download the CSV for review before emailing.")}>Prepare timesheet</button>}
              <button disabled={!data.submission || Boolean(emailed) || saving} onClick={() => open({ kind: "email" })}><Mail size={16} /> Mark as emailed</button>
              {!!rcc.length && !rccReady && <small>Finish and verify each session in Sandata before preparing the timesheet.</small>}
            </div>}
          </section>;
        })}
      </div>

      <section className="rsp-card rsp-ledger" id="respite-ledger">
        <h2><Clock3 /> Care Session Ledger</h2>
        <div className="rsp-filters">{(["all", ...providerKeys] as const).map(provider => <button key={provider} aria-pressed={filter === provider} onClick={() => { setFilter(provider); setChildFilter(""); }}>{provider === "all" ? "All sessions" : RESPITE_PROVIDERS[provider]} ({provider === "all" ? sessions.length : sessions.filter(item => item.provider === provider).length})</button>)}
          {childFilter && <button onClick={() => setChildFilter("")}>Clear {childName(childFilter)} filter</button>}
        </div>
        <div className="rsp-table-wrap" tabIndex={0} role="region" aria-label="Care session table"><table>
          <thead><tr>{["Child", "Provider", "Date", "Clock in", "Clock out", "Duration", "Verification", "Actions"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{selected.map(item => <tr key={item.id}>
            <th scope="row" translate="no">{childName(item.child_id)}</th><td><span className={`rsp-tag rsp-${item.provider}`}>{RESPITE_PROVIDERS[item.provider]}</span></td>
            <td>{item.day}</td><td>{clock(item.clock_in)}</td><td>{item.clock_out ? clock(item.clock_out) : "In progress"}{item.end_day && item.end_day !== item.day && <small> · {item.end_day}</small>}</td>
            <td>{item.clock_out ? hourLabel(item.minutes) : "—"}</td><td><span className={`rsp-tag ${item.verified ? "rsp-verified" : "rsp-review"}`}>{item.verified ? item.provider === "rcc" ? "Sandata recorded" : "App recorded" : item.clock_out ? "Needs review" : "Awaiting clock-out"}</span></td>
            <td><button disabled={saving} onClick={() => open({ kind: "session", session: item })} aria-label={`Edit session for ${childName(item.child_id)} on ${item.day}`}>Edit</button></td>
          </tr>)}</tbody>
        </table></div>
        {!selected.length && <p className="rsp-empty">No care sessions match this view.</p>}
        <footer>Continue clocking in and out in the required provider app. The Hub tracks the hours you log here.</footer>
      </section>
    </>}
  </div>;
}
