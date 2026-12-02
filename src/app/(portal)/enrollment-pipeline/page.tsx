"use client";
import ChoiceSelect from "@/components/forms/ChoiceSelect";
import StaffNameSelect from "@/components/forms/StaffNameSelect";
import SchoolNameSelect from "@/components/forms/SchoolNameSelect";


import "./tour-board.css";
import Link from "next/link";
import { canAccessRoute, useAuth } from "@/components/providers/AuthProvider";
import { useHubLocation } from "@/components/providers/LocationProvider";
import { usePersistentState } from "@/hooks/usePersistentState";
import { starterEnrollmentLeads } from "@/lib/admin-ops";
import { fundingSources } from "@/lib/children";
import { sendHubNotificationEvent } from "@/lib/notification-client";
import {
  TOUR_BOARD_COLUMNS,
  crmTags,
  daysSince,
  lastContactActivity,
  leadAgeDays,
  leadNeedsAttention,
  leadTemperature,
  latestTour,
  makeTourId,
  normalizeTourLead,
  type ContactMethod,
  type LeadActivity,
  type LeadSource,
  type TourBoardLead,
  type TourBoardStage,
  type TourRating,
  type TourVisit,
  type TourVisitStatus,
} from "@/lib/tour-board";
import {
  Bell,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  FileCheck2,
  FileText,
  Heart,
  Home,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

const programs = ["Infant", "Toddler", "Preschool", "Pre-K", "School Age", "Extended Hours", "Weekend Care", "Other"];
const ageGroups = ["Infant", "Toddler", "Preschool", "Pre-K", "School Age", "Multiple Children", "Other"];
const sources: LeadSource[] = ["Website", "Facebook", "Instagram", "Google", "Parent Referral", "Phone", "Text", "Walk-In", "Community Event", "Agency", "Other"];
const contactMethods: ContactMethod[] = ["Phone Call", "Text", "Email", "Website", "Facebook", "Instagram", "In Person", "Other"];

function nowLocal() {
  const date = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function todayKey() { return new Date().toISOString().slice(0, 10); }
function leadDisplayName(lead: TourBoardLead) {
  return lead.familyName.trim() || lead.parentName.trim() || "Unnamed inquiry";
}

function personInitials(value: string) {
  return value.replace(/Family$/i, "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "F";
}
function formatShortDate(value: string) {
  if (!value) return "Not set";
  const date = new Date(value.includes("T") ? value : `${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined }).format(date);
}
function formatDateTime(value: string) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}
function isPastDue(value: string) {
  if (!value) return false;
  return value < todayKey();
}
function relativeLabel(value: string) {
  const days = daysSince(value);
  if (days === null) return "No contact yet";
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}
function blankLead(location: string, staffName: string): TourBoardLead {
  const createdAt = new Date().toISOString();
  return normalizeTourLead({
    id: Date.now(), location, familyName: "", parentName: "", phone: "", email: "", childName: "", childAge: "", requestedCare: "", transportationNeeded: false,
    subsidy: "", stage: "New Inquiry", tourDate: "", followUpDate: "", assignedTo: staffName, notes: "", createdAt,
    programType: "", ageGroup: "", leadSource: "Other", inquiryMethod: "Other", preferredStartDate: "", contactedAt: "", nextAction: "Contact family",
    priority: "Normal", enrollmentPacketSentAt: "", enrolledAt: "", waitlistReason: "", declinedReason: "", updatedAt: createdAt, tourHistory: [],
    tags: [], childRecordStartedAt: "",
    activity: [{ id: makeTourId("activity"), at: createdAt, kind: "Inquiry", by: staffName, note: "New childcare inquiry added to the Tour Board." }],
  } as any);
}

export default function TourBoardPage() {
  const { profile, user, session } = useAuth();
  const { location, setLocation, availableLocations } = useHubLocation();
  const staffName = profile?.full_name || profile?.email || user?.email || "TCS Team";
  const [storedLeads, setStoredLeads] = usePersistentState<TourBoardLead[]>("tcs-enrollment-pipeline-v1", starterEnrollmentLeads.map((item) => normalizeTourLead(item as any)));
  const leads = useMemo(() => storedLeads.map((item) => normalizeTourLead(item as any)), [storedLeads]);

  const [search, setSearch] = useState("");
  const [programFilter, setProgramFilter] = useState("All Programs");
  const [ageFilter, setAgeFilter] = useState("All Ages");
  const [statusFilter, setStatusFilter] = useState<"All Statuses" | TourBoardStage>("All Statuses");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [leadDraft, setLeadDraft] = useState<TourBoardLead | null>(null);
  const [detailLead, setDetailLead] = useState<TourBoardLead | null>(null);
  const [scheduleLead, setScheduleLead] = useState<TourBoardLead | null>(null);
  const [tourLead, setTourLead] = useState<TourBoardLead | null>(null);
  const [activityLead, setActivityLead] = useState<TourBoardLead | null>(null);
  const [activityKind, setActivityKind] = useState<"Reminder" | "Contact" | "Follow-Up">("Follow-Up");
  const [activityNote, setActivityNote] = useState("");
  const [leadError, setLeadError] = useState("");
  const [notice, setNotice] = useState("");

  const [tourWhen, setTourWhen] = useState("");
  const [tourHost, setTourHost] = useState(staffName);
  const [tourScheduleNote, setTourScheduleNote] = useState("");

  const [tourStatus, setTourStatus] = useState<TourVisitStatus>("Completed");
  const [arrivalAt, setArrivalAt] = useState("");
  const [conductedBy, setConductedBy] = useState(staffName);
  const [tourRating, setTourRating] = useState<TourRating>("Good Fit");
  const [familyReaction, setFamilyReaction] = useState("");
  const [questionsConcerns, setQuestionsConcerns] = useState("");
  const [tourNotes, setTourNotes] = useState("");
  const [tourNextStep, setTourNextStep] = useState("");
  const [tourFollowUp, setTourFollowUp] = useState("");

  const allowed = canAccessRoute(profile, "/enrollment-pipeline");
  const scoped = useMemo(() => leads.filter((lead) => location === "All Locations" || lead.location === location), [leads, location]);
  const filtered = useMemo(() => scoped.filter((lead) => {
    const query = search.trim().toLowerCase();
    const queryMatch = !query || [lead.familyName, lead.parentName, lead.childName, lead.phone, lead.email, lead.requestedCare, lead.notes, lead.assignedTo, lead.leadSource].join(" ").toLowerCase().includes(query);
    const programMatch = programFilter === "All Programs" || lead.programType === programFilter || lead.requestedCare === programFilter;
    const ageMatch = ageFilter === "All Ages" || lead.ageGroup === ageFilter || lead.childAge === ageFilter;
    const statusMatch = statusFilter === "All Statuses" || lead.stage === statusFilter;
    return queryMatch && programMatch && ageMatch && statusMatch;
  }), [scoped, search, programFilter, ageFilter, statusFilter]);
  const selected = selectedId ? leads.find((lead) => lead.id === selectedId) ?? null : null;

  const allTours = scoped.flatMap((lead) => lead.tourHistory.map((tour) => ({ lead, tour })));
  const noShows = allTours.filter(({ tour }) => tour.status === "No Show").length;
  const lateTours = allTours.filter(({ tour }) => tour.status === "Completed" && tour.lateMinutes > 0).length;
  const overdueFollowUps = scoped.filter((lead) => !["Enrolled", "Waitlist", "Declined"].includes(lead.stage) && isPastDue(lead.followUpDate)).length;
  const needsAttention = scoped.filter((lead) => leadNeedsAttention(lead)).length;
  const hotLeads = scoped.filter((lead) => leadTemperature(lead) === "Hot").length;
  const untouchedNewLeads = scoped.filter((lead) => lead.stage === "New Inquiry" && !lastContactActivity(lead)).length;
  const packetsWaiting = scoped.filter((lead) => lead.enrollmentPacketSentAt && !["Enrolled", "Declined"].includes(lead.stage)).length;
  const toursToday = allTours.filter(({ tour }) => tour.status === "Scheduled" && tour.scheduledAt.slice(0, 10) === todayKey()).length;
  const touredFamilies = scoped.filter((lead) => lead.tourHistory.some((tour) => tour.status === "Completed")).length;
  const enrolledCount = scoped.filter((lead) => lead.stage === "Enrolled").length;
  const conversion = touredFamilies ? Math.round((enrolledCount / touredFamilies) * 100) : 0;

  const upcomingTours = allTours.filter(({ tour }) => tour.status === "Scheduled" && tour.scheduledAt >= nowLocal()).sort((a, b) => a.tour.scheduledAt.localeCompare(b.tour.scheduledAt)).slice(0, 6);
  const followUps = scoped.filter((lead) => lead.followUpDate && !["Enrolled", "Declined"].includes(lead.stage)).sort((a, b) => a.followUpDate.localeCompare(b.followUpDate)).slice(0, 6);
  const sourceCounts = useMemo(() => {
    const map = new Map<string, number>();
    scoped.forEach((lead) => map.set(lead.leadSource || "Other", (map.get(lead.leadSource || "Other") || 0) + 1));
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [scoped]);

  const automationQueue = useMemo(() => scoped
    .filter((lead) => !["Enrolled", "Declined"].includes(lead.stage))
    .map((lead) => {
      const recent = latestTour(lead);
      const untouched = lead.stage === "New Inquiry" && !lastContactActivity(lead);
      const overdue = isPastDue(lead.followUpDate);
      const noShow = recent?.status === "No Show";
      const tourToday = recent?.status === "Scheduled" && recent.scheduledAt.slice(0, 10) === todayKey();
      const reason = noShow ? "No-show recovery" : overdue ? "Follow-up overdue" : untouched ? "New lead needs first contact" : tourToday ? "Tour today — send reminder" : "";
      return { lead, reason };
    })
    .filter((item) => item.reason)
    .sort((a, b) => {
      const rank = (reason: string) => reason === "No-show recovery" ? 0 : reason === "Follow-up overdue" ? 1 : reason === "New lead needs first contact" ? 2 : 3;
      return rank(a.reason) - rank(b.reason) || a.lead.createdAt.localeCompare(b.lead.createdAt);
    }), [scoped]);

  useEffect(() => {
    if (!session?.access_token || automationQueue.length === 0) return;
    const locationsNeedingFollowUp = [...new Set(automationQueue.map((item) => item.lead.location).filter(Boolean))];
    locationsNeedingFollowUp.forEach((targetLocation) => {
      void sendHubNotificationEvent({
        accessToken: session.access_token,
        eventType: "tour_follow_up",
        location: targetLocation,
        eventKey: `tour-automation:${targetLocation}:${todayKey()}`,
      });
    });
  }, [automationQueue, session?.access_token]);

  function persistLead(updated: TourBoardLead) {
    const normalized = normalizeTourLead({ ...updated, updatedAt: new Date().toISOString() } as any);
    setStoredLeads((current) => {
      const rows = current.map((item) => normalizeTourLead(item as any));
      return rows.some((item) => item.id === normalized.id) ? rows.map((item) => item.id === normalized.id ? normalized : item) : [...rows, normalized];
    });
    setSelectedId(normalized.id);
    return normalized;
  }
  function activity(kind: LeadActivity["kind"], note: string): LeadActivity {
    return { id: makeTourId("activity"), at: new Date().toISOString(), kind, by: staffName, note };
  }
  function addActivityToLead(lead: TourBoardLead, kind: LeadActivity["kind"], note: string, stage?: TourBoardStage) {
    const updated = persistLead({ ...lead, stage: stage ?? lead.stage, activity: [...lead.activity, activity(kind, note)] });
    setNotice(`${leadDisplayName(updated)}: ${note}`);
  }
  function saveLead() {
    if (!leadDraft?.parentName.trim()) {
      setLeadError("Enter the parent or guardian’s name. The family last name is optional.");
      return;
    }
    if (/^CCRC$/i.test(leadDraft.subsidy.trim())) {
      setLeadError("CCRC must be identified as Stage 1 or Stage 2 before saving.");
      return;
    }
    setLeadError("");
    const exists = leads.some((item) => item.id === leadDraft.id);
    const draft = normalizeTourLead(leadDraft as any);
    const updated = exists ? draft : { ...draft, activity: [...draft.activity, activity("Inquiry", `Inquiry recorded from ${draft.leadSource} via ${draft.inquiryMethod}.`)] };
    const saved = persistLead(updated);
    void sendHubNotificationEvent({
      accessToken: session?.access_token,
      eventType: "tour_board_update",
      location: saved.location,
      eventKey: `tour-lead:${saved.id}:${saved.updatedAt}`,
    });
    setLeadDraft(null);
    setNotice(`${leadDisplayName(updated)} saved to the Tour Board.`);
  }
  function openNewLead() {
    setLeadError("");
    const defaultLocation = location === "All Locations" ? (availableLocations.find((item) => item !== "All Locations") || "Division") : location;
    setLeadDraft(blankLead(defaultLocation, staffName));
  }
  function openSchedule(lead: TourBoardLead) {
    setScheduleLead(lead); setTourWhen(lead.tourDate || ""); setTourHost(lead.assignedTo || staffName); setTourScheduleNote("");
  }
  function saveSchedule() {
    if (!scheduleLead || !tourWhen) { setNotice("Choose a tour date and time."); return; }
    const visit: TourVisit = { id: makeTourId(), scheduledAt: tourWhen, status: "Scheduled", lateMinutes: 0, conductedBy: tourHost || staffName, rating: "Not Rated", familyReaction: "", questionsConcerns: "", notes: tourScheduleNote, nextStep: "Complete the tour and record the outcome.", followUpDate: "", loggedAt: new Date().toISOString(), loggedBy: staffName };
    const saved = persistLead({ ...scheduleLead, stage: "Tour Scheduled", tourDate: tourWhen, assignedTo: tourHost || staffName, nextAction: "Tour scheduled", tourHistory: [...scheduleLead.tourHistory, visit], activity: [...scheduleLead.activity, activity("Tour", `Tour scheduled for ${formatDateTime(tourWhen)} with ${tourHost || staffName}.`)] });
    void sendHubNotificationEvent({
      accessToken: session?.access_token,
      eventType: "tour_board_update",
      location: saved.location,
      eventKey: `tour-scheduled:${saved.id}:${visit.id}`,
    });
    setScheduleLead(null); setNotice("Tour scheduled and added to the family history.");
  }
  function openTourOutcome(lead: TourBoardLead) {
    const visit = latestTour(lead);
    setTourLead(lead); setTourStatus("Completed"); setArrivalAt(visit?.scheduledAt || nowLocal()); setConductedBy(visit?.conductedBy || staffName); setTourRating("Good Fit"); setFamilyReaction(""); setQuestionsConcerns(""); setTourNotes(""); setTourNextStep(""); setTourFollowUp(lead.followUpDate || "");
  }
  function saveTourOutcome() {
    if (!tourLead) return;
    const base = latestTour(tourLead);
    const scheduledAt = base?.scheduledAt || tourLead.tourDate || nowLocal();
    let lateMinutes = 0;
    if (tourStatus === "Completed" && arrivalAt) {
      lateMinutes = Math.max(0, Math.round((new Date(arrivalAt).getTime() - new Date(scheduledAt).getTime()) / 60000));
    }
    const completedVisit: TourVisit = {
      id: base?.id || makeTourId(), scheduledAt, status: tourStatus, arrivalAt: tourStatus === "Completed" ? arrivalAt : undefined, lateMinutes,
      conductedBy: conductedBy || staffName, rating: tourStatus === "Completed" ? tourRating : "Not Rated", familyReaction, questionsConcerns, notes: tourNotes,
      nextStep: tourNextStep, followUpDate: tourFollowUp, loggedAt: new Date().toISOString(), loggedBy: staffName,
    };
    const otherTours = base ? tourLead.tourHistory.filter((item) => item.id !== base.id) : tourLead.tourHistory;
    const nextStage: TourBoardStage = tourStatus === "Completed" ? "Toured" : tourStatus === "No Show" ? "Follow-Up" : tourStatus === "Rescheduled" ? "Tour Scheduled" : "Follow-Up";
    const statusNote = tourStatus === "Completed"
      ? `Tour completed by ${completedVisit.conductedBy}${lateMinutes ? `; family arrived ${lateMinutes} minutes late` : "; family arrived on time"}. Rating: ${tourRating}.`
      : tourStatus === "No Show" ? `Tour no-show recorded for ${formatDateTime(scheduledAt)}.` : `Tour marked ${tourStatus.toLowerCase()}.`;
    const saved = persistLead({ ...tourLead, stage: nextStage, followUpDate: tourFollowUp, nextAction: tourNextStep || (tourStatus === "No Show" ? "Contact family to reschedule" : "Follow up after tour"), tourHistory: [...otherTours, completedVisit], activity: [...tourLead.activity, activity("Tour", statusNote)] });
    void sendHubNotificationEvent({
      accessToken: session?.access_token,
      eventType: tourStatus === "No Show" || Boolean(tourFollowUp) ? "tour_follow_up" : "tour_board_update",
      location: saved.location,
      eventKey: `tour-outcome:${saved.id}:${completedVisit.id}:${completedVisit.loggedAt}`,
    });
    setTourLead(null); setNotice(statusNote);
  }
  function openActivity(lead: TourBoardLead, kind: "Reminder" | "Contact" | "Follow-Up", preset = "") {
    setActivityLead(lead);
    setActivityKind(kind);
    setActivityNote(preset || (kind === "Reminder" ? `Tour reminder sent for ${formatDateTime(lead.tourDate)}.` : ""));
  }
  function quickContact(lead: TourBoardLead, method: "Call" | "Text") {
    openActivity(lead, "Contact", `${method} with family: `);
  }
  function markEnrolled(lead: TourBoardLead) {
    if (lead.stage === "Enrolled") return;
    const when = new Date().toISOString();
    persistLead({
      ...lead,
      stage: "Enrolled",
      enrolledAt: when,
      nextAction: "Create child record and complete enrollment setup",
      activity: [...lead.activity, activity("Status Change", "Family marked enrolled in the Tour Board.")],
    });
    setNotice(`${leadDisplayName(lead)} marked enrolled. You can now start the child record.`);
  }
  function startChildRecord(lead: TourBoardLead) {
    const childParts = lead.childName.trim().split(/\s+/);
    const handoff = {
      tourLeadId: lead.id,
      childName: lead.childName,
      firstName: childParts[0] || "",
      lastName: childParts.slice(1).join(" "),
      familyName: lead.familyName,
      primaryGuardian: lead.parentName,
      phone: lead.phone,
      guardianEmail: lead.email,
      location: lead.location,
      subsidy: lead.subsidy || "",
      ageGroup: lead.ageGroup || "",
      weeklySchedule: lead.scheduleNeeded || lead.requestedCare || "",
      preferredStartDate: lead.preferredStartDate || "",
      transportation: lead.transportationNeeded ? (lead.schoolName ? `Transportation needed • ${lead.schoolName}` : "Transportation needed") : "No transportation",
    };
    sessionStorage.setItem("tcs-tour-child-handoff", JSON.stringify(handoff));
    const when = new Date().toISOString();
    persistLead({
      ...lead,
      childRecordStartedAt: when,
      nextAction: "Finish child record in Children Center",
      activity: [...lead.activity, activity("Status Change", "Child record handoff started in Children Center.")],
    });
    window.location.href = "/children?fromTour=1";
  }
  function saveActivity() {
    if (!activityLead || !activityNote.trim()) return;
    const nextStage = activityKind === "Contact" && activityLead.stage === "New Inquiry" ? "Contacted" : activityKind === "Follow-Up" ? "Follow-Up" : activityLead.stage;
    const contactedAt = activityKind === "Contact" ? new Date().toISOString() : activityLead.contactedAt;
    const saved = persistLead({ ...activityLead, stage: nextStage, contactedAt, activity: [...activityLead.activity, activity(activityKind, activityNote.trim())] });
    if (activityKind === "Follow-Up") {
      void sendHubNotificationEvent({
        accessToken: session?.access_token,
        eventType: "tour_follow_up",
        location: saved.location,
        eventKey: `tour-followup:${saved.id}:${saved.updatedAt}`,
      });
    }
    setActivityLead(null); setActivityNote(""); setNotice(`${activityKind} logged.`);
  }
  function markPacketSent(lead: TourBoardLead) {
    const when = new Date().toISOString();
    persistLead({ ...lead, enrollmentPacketSentAt: when, nextAction: lead.nextAction || "Follow up on enrollment packet", activity: [...lead.activity, activity("Packet", "Enrollment packet sent/given to family.")] });
    setNotice(`${leadDisplayName(lead)}: enrollment packet marked sent.`);
  }

  if (!allowed) return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",background:"#25171b",padding:20}}><section style={{maxWidth:520,background:"white",borderRadius:24,padding:32,textAlign:"center"}}><h1>Tour Board access is not enabled</h1><p>Ask an Owner/Admin to add the Tour Board permission if your job includes tours or enrollment follow-up.</p><Link href="/">Return to Dashboard</Link></section></main>;

  return <div className="tour-shell">
    <aside className="tour-sidebar">
      <div className="tour-brand"><div className="tour-brand-mark"><span>♡</span> The<br/>Hub</div><small>CHILDCARE OPERATIONS<br/>FOR A BRIGHTER TOMORROW</small></div>
      <nav className="tour-nav">
        <Link href="/"><Home/>Dashboard</Link><button className="active"><Heart/>Tour Board</button><Link href="/families"><Users/>Families & Enrollment</Link><Link href="/employee-bulletin"><MessageCircle/>Communications</Link><Link href="/scheduling"><CalendarDays/>Calendar</Link><Link href="/reports"><FileText/>Reports</Link><Link href="/files"><FileCheck2/>Parent Resources</Link><Link href="/settings"><Settings/>Settings</Link>
      </nav>
      <div className="tour-side-quote">Thriving<br/>Children.<br/>Stronger<br/>Tomorrows.<small>THE HUB<br/>CHILDCARE OPERATIONS</small></div>
    </aside>

    <div className="tour-main">
      <header className="tour-topbar"><label className="tour-global-search"><Search/><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search families, notes, or keywords..."/></label><button className="tour-bell"><Bell/><span>{overdueFollowUps + toursToday}</span></button><div className="tour-user"><span className="tour-avatar">{personInitials(staffName)}</span><div><strong>{staffName}</strong><small>{profile?.role || "TCS Team"}</small></div></div></header>

      <section className="tour-hero"><div className="tour-hero-copy"><h1>THE HUB TOUR BOARD</h1><h2>Guide families from first interest to enrollment.</h2><div className="tour-hero-values"><span>♥ More Families</span><span>👥 Stronger Communities</span><span>☀ Brighter Futures</span></div></div><div className="tour-family-photo" aria-label="Childcare tour family"/><div className="tour-hero-note">TOURS<br/><b>Today.</b><br/>Families<br/><b>Tomorrow.</b> ♡</div></section>

      <section className="tour-tools">
        {notice&&<div style={{marginBottom:8,border:"1px solid #f0c4be",background:"#fff3ef",borderRadius:8,padding:"8px 10px",fontSize:11,fontWeight:800,display:"flex",justifyContent:"space-between"}}><span>{notice}</span><button style={{border:0,background:"transparent"}} onClick={()=>setNotice("")}><X size={14}/></button></div>}
        <div className="tour-filter-row"><select value={location} onChange={(e)=>setLocation(e.target.value as any)} disabled={availableLocations.length===1}>{availableLocations.map((item)=><option key={item}>{item}</option>)}</select><select value={programFilter} onChange={(e)=>setProgramFilter(e.target.value)}><option>All Programs</option>{programs.map(item=><option key={item}>{item}</option>)}</select><select value={ageFilter} onChange={(e)=>setAgeFilter(e.target.value)}><option>All Ages</option>{ageGroups.map(item=><option key={item}>{item}</option>)}</select><select value={statusFilter} onChange={(e)=>setStatusFilter(e.target.value as any)}><option>All Statuses</option>{[...TOUR_BOARD_COLUMNS,"Declined" as const].map(item=><option key={item}>{item}</option>)}</select><label className="tour-search-leads"><Search size={15}/><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search leads..."/></label></div>
        <div className="tour-actions"><button className="tour-primary" onClick={openNewLead}><Plus/>Add New Lead</button><button className="tour-action" disabled={!selected} onClick={()=>selected&&openSchedule(selected)}><CalendarPlus/>Schedule Tour</button><button className="tour-action" disabled={!selected} onClick={()=>selected&&openActivity(selected,"Reminder")}><Send/>Send / Log Reminder</button><button className="tour-action" disabled={!selected} onClick={()=>selected&&openActivity(selected,"Follow-Up")}><Phone/>Log Follow-Up</button><button className="tour-action" disabled={!selected} onClick={()=>selected&&markPacketSent(selected)}><ClipboardCheck/>Enrollment Packet Sent</button>{selected&&<span style={{alignSelf:"center",fontSize:10,fontWeight:900,color:"#9b5551"}}>Selected: {leadDisplayName(selected)}</span>}</div>
      </section>

      <section className="tour-kpi-strip">
        <div className="tour-kpi"><span>Tours Today</span><strong>{toursToday}</strong></div>
        <div className="tour-kpi danger"><span>Needs Attention</span><strong>{needsAttention}</strong></div>
        <div className="tour-kpi hot"><span>Hot Leads</span><strong>{hotLeads}</strong></div>
        <div className={`tour-kpi ${overdueFollowUps?"danger":"good"}`}><span>Overdue Follow-Ups</span><strong>{overdueFollowUps}</strong></div>
      </section>
      <section className="tour-crm-focus">
        <div><span className="tour-focus-icon">☎</span><p><strong>{untouchedNewLeads}</strong> New leads not contacted yet</p></div>
        <div><span className="tour-focus-icon">✉</span><p><strong>{packetsWaiting}</strong> Enrollment packets waiting</p></div>
        <div><span className="tour-focus-icon">⚠</span><p><strong>{noShows}</strong> Tour no-shows need follow-up</p></div>
        <div><span className="tour-focus-icon">⏱</span><p><strong>{lateTours}</strong> Late tour arrivals logged</p></div>
      </section>

      {automationQueue.length > 0 && <section style={{margin:"0 18px 14px",background:"#fff8ed",border:"1px solid #edcda8",borderRadius:16,padding:14}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,marginBottom:10}}>
          <div><strong style={{fontSize:14,color:"#492c27"}}>Follow-Up Automation Queue</strong><p style={{fontSize:10,color:"#805f57",marginTop:3}}>The Hub automatically surfaces leads that need action and sends a private staff alert. Family contact still requires a staff-reviewed call, text, or email.</p></div>
          <span style={{background:"#f7dfc1",color:"#6e3c26",borderRadius:999,padding:"5px 9px",fontSize:10,fontWeight:900}}>{automationQueue.length} due</span>
        </div>
        <div style={{display:"grid",gap:8}}>
          {automationQueue.slice(0,6).map(({lead,reason}) => <div key={lead.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,background:"white",border:"1px solid #efddd0",borderRadius:12,padding:"10px 12px"}}>
            <div><strong style={{fontSize:11,color:"#3e2926"}}>{leadDisplayName(lead)}</strong><p style={{fontSize:9,color:"#8a6a61",marginTop:2}}>{reason} • {lead.location}</p></div>
            <button onClick={() => openActivity(lead, reason.includes("Tour today") ? "Reminder" : "Follow-Up", reason.includes("No-show") ? "Follow up after missed tour and offer a new tour time: " : reason.includes("Tour today") ? `Tour reminder for ${formatDateTime(lead.tourDate)}: ` : "Follow up with family: ")} style={{border:0,borderRadius:9,background:"#814f42",color:"white",padding:"7px 9px",fontSize:9,fontWeight:900}}>Open Follow-Up</button>
          </div>)}
        </div>
      </section>}

      <div className="tour-board-wrap">
        <section className="tour-board">
          {TOUR_BOARD_COLUMNS.map((column) => {
            const rows = filtered.filter((lead) => lead.stage === column);
            return <div className="tour-column" key={column}>
              <div className="tour-col-head"><strong>{column}</strong><span className="tour-col-count">{rows.length}</span></div>
              {rows.length === 0 && <div className="tour-empty">No families here right now.</div>}
              {rows.map((lead) => {
                const recent = latestTour(lead);
                const lastContact = lastContactActivity(lead);
                const temperature = leadTemperature(lead);
                const tags = crmTags(lead);
                const ageDays = leadAgeDays(lead);
                return <article className={`tour-card ${selectedId===lead.id?"selected":""} ${temperature==="Needs Attention"?"needs-attention":""}`} key={lead.id} onClick={() => setSelectedId(lead.id)}>
                  <div className="tour-card-top">
                    <div>
                      <div className="tour-temp-row">
                        <span className={`tour-temperature ${temperature.toLowerCase().replace(" ","-")}`}>{temperature === "Hot" ? "🔥 Hot" : temperature === "Warm" ? "● Warm" : temperature === "Needs Attention" ? "⚠ Needs Attention" : "Normal"}</span>
                        <span className="tour-lead-age">{ageDays === 0 ? "New today" : `${ageDays}d in pipeline`}</span>
                      </div>
                      <h3>{leadDisplayName(lead)}</h3>
                      <p className="tour-card-owner">{lead.assignedTo ? `Owner: ${lead.assignedTo}` : "Unassigned"}</p>
                    </div>
                    <span className="tour-initials">{personInitials(leadDisplayName(lead))}</span>
                  </div>

                  <div className="tour-card-meta">
                    <span><UserRound/><span translate="no" className="contents">{lead.childName || "Child name needed"}</span> • {lead.childAge || lead.ageGroup || "Age not entered"}</span>
                    <span><MapPin/>{lead.location}</span>
                    <span><Users/>{lead.programType || lead.requestedCare || "Program not entered"}</span>
                  </div>

                  <div className="tour-contact-summary">
                    <div><small>Last contact</small><strong>{lastContact ? relativeLabel(lastContact.at) : "No contact yet"}</strong></div>
                    <div><small>Next step</small><strong>{lead.nextAction || (lead.followUpDate ? `Follow up ${formatShortDate(lead.followUpDate)}` : "Set next action")}</strong></div>
                  </div>

                  {tags.length > 0 && <div className="tour-tags">{tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
                  {recent?.status === "No Show" && <div className="tour-card-alert">⚠ No-show on {formatShortDate(recent.scheduledAt)}</div>}
                  {recent?.status === "Completed" && recent.lateMinutes > 0 && <div className="tour-card-alert">⏱ Arrived {recent.lateMinutes} minutes late for latest tour</div>}
                  {lead.followUpDate && isPastDue(lead.followUpDate) && !["Enrolled","Waitlist"].includes(lead.stage) && <div className="tour-card-alert">Follow-up overdue since {formatShortDate(lead.followUpDate)}</div>}

                  <div className="tour-card-quick" onClick={(event) => event.stopPropagation()}>
                    <button onClick={() => quickContact(lead,"Call")}><Phone/>Call</button>
                    <button onClick={() => quickContact(lead,"Text")}><MessageCircle/>Text</button>
                    {column === "Tour Scheduled" && <button onClick={() => openTourOutcome(lead)}><CheckCircle2/>Record Tour</button>}
                    {column !== "Enrolled" && !["Waitlist","Declined"].includes(column) && <button onClick={() => markEnrolled(lead)}><FileCheck2/>Enrolled</button>}
                    {column === "Enrolled" && <button className="good" onClick={() => startChildRecord(lead)}><UserRound/>Child Record</button>}
                    <button onClick={() => { setDetailLead(lead); setSelectedId(lead.id); }}>Open</button>
                  </div>
                </article>;
              })}
            </div>;
          })}
        </section>
      </div>

      {statusFilter==="Declined"&&<div style={{padding:"0 15px 10px"}}><section className="tour-panel"><div className="tour-panel-title"><strong>Declined / Closed Leads</strong><span>{filtered.filter(l=>l.stage==="Declined").length}</span></div></section></div>}

      <section className="tour-bottom"><div className="tour-panel"><div className="tour-panel-title"><strong>📅 Upcoming Tours</strong><span>{upcomingTours.length} next</span></div><div className="upcoming-list">{upcomingTours.length===0&&<div className="tour-empty">No upcoming tours scheduled.</div>}{upcomingTours.map(({lead,tour})=><div className="upcoming-row" key={tour.id}><b>{formatShortDate(tour.scheduledAt)}</b><span><strong>{leadDisplayName(lead)}</strong><br/>{formatDateTime(tour.scheduledAt)} • {lead.location} • {tour.conductedBy||"Unassigned"}</span></div>)}</div></div><div className="tour-panel"><div className="tour-panel-title"><strong>🏡 Tour Conversion</strong><span>{touredFamilies} toured</span></div><div className="conversion"><div className="conversion-ring" style={{"--conversion":`${conversion}%`} as any}><strong>{conversion}%</strong></div><div className="conversion-stats"><b>{scoped.length}</b>Total Leads<b>{enrolledCount}</b>Enrolled<b>{scoped.filter(l=>l.stage==="Follow-Up").length}</b>In Follow-Up</div></div></div><div className="tour-panel"><div className="tour-panel-title"><strong>📊 Lead Sources</strong><span>{scoped.length} leads</span></div><div className="source-ring"><div className="source-donut"/><div className="source-list">{sourceCounts.length===0&&<div>No source data yet.</div>}{sourceCounts.map(([source,count])=><div key={source}><span>{source}</span><b>{count}</b></div>)}</div></div></div><div className="tour-panel"><div className="tour-panel-title"><strong>📝 Notes & Follow-Ups</strong><span>{followUps.length} next</span></div><div className="follow-list">{followUps.length===0&&<div className="tour-empty">Nothing waiting for follow-up.</div>}{followUps.map((lead)=><div className="follow-row" key={lead.id}><b style={{color:isPastDue(lead.followUpDate)?"#c7433e":"#a86b14"}}>{formatShortDate(lead.followUpDate)}</b><span><strong>{leadDisplayName(lead)}</strong><br/><span translate="no" className="contents">{lead.nextAction||lead.notes||"Follow up with family"}</span></span></div>)}</div></div></section>
    </div>

    {leadDraft&&<ModalShell title={leads.some(item=>item.id===leadDraft.id)?"Update Family Lead":"Add New Childcare Lead"} subtitle="CRM-style family record: who they are, what they need, what happened last, and what happens next." onClose={()=>{setLeadError("");setLeadDraft(null);}} wide>
      <div className="tour-crm-form-title">Family & Contact</div>
      <div className="tour-form">
        <Field label="Location"><select value={leadDraft.location} onChange={(e)=>setLeadDraft({...leadDraft,location:e.target.value})}>{availableLocations.filter(item=>item!=="All Locations").map(item=><option key={item}>{item}</option>)}</select></Field>
        <Field label="Pipeline status"><select value={leadDraft.stage} onChange={(e)=>setLeadDraft({...leadDraft,stage:e.target.value as TourBoardStage})}>{[...TOUR_BOARD_COLUMNS,"Declined" as const].map(item=><option key={item}>{item}</option>)}</select></Field>
        <Field label="Family last name (optional)"><input value={leadDraft.familyName} onChange={(e)=>setLeadDraft({...leadDraft,familyName:e.target.value})} placeholder="Family last name"/></Field>
        <Field label="Parent / guardian (required)"><input value={leadDraft.parentName} onChange={(e)=>setLeadDraft({...leadDraft,parentName:e.target.value})}/></Field>
        <Field label="Phone"><input value={leadDraft.phone} onChange={(e)=>setLeadDraft({...leadDraft,phone:e.target.value})}/></Field>
        <Field label="Email"><input type="email" value={leadDraft.email} onChange={(e)=>setLeadDraft({...leadDraft,email:e.target.value})}/></Field>
        <Field label="Best contact time"><ChoiceSelect label="Best contact time" allowCustom options={["Morning","Afternoon","Evening","Any time"]} value={leadDraft.bestContactTime} onChange={bestContactTime=>setLeadDraft({...leadDraft,bestContactTime})}/></Field>
        <Field label="How they contacted us"><select value={leadDraft.inquiryMethod} onChange={(e)=>setLeadDraft({...leadDraft,inquiryMethod:e.target.value as ContactMethod})}>{contactMethods.map(item=><option key={item}>{item}</option>)}</select></Field>
      </div>

      <div className="tour-crm-form-title">Childcare Need</div>
      <div className="tour-form">
        <Field label="Child name"><input value={leadDraft.childName} onChange={(e)=>setLeadDraft({...leadDraft,childName:e.target.value})}/></Field>
        <Field label="Child age"><input value={leadDraft.childAge} onChange={(e)=>setLeadDraft({...leadDraft,childAge:e.target.value})} placeholder="3y 4m"/></Field>
        <Field label="Additional children / siblings"><input value={leadDraft.additionalChildren} onChange={(e)=>setLeadDraft({...leadDraft,additionalChildren:e.target.value})} placeholder="Names / ages if applicable"/></Field>
        <Field label="Age group"><select value={leadDraft.ageGroup} onChange={(e)=>setLeadDraft({...leadDraft,ageGroup:e.target.value})}><option value="">Choose age group</option>{ageGroups.map(item=><option key={item}>{item}</option>)}</select></Field>
        <Field label="Program type"><select value={leadDraft.programType} onChange={(e)=>setLeadDraft({...leadDraft,programType:e.target.value})}><option value="">Choose program</option>{programs.map(item=><option key={item}>{item}</option>)}</select></Field>
        <Field label="Preferred start date"><input type="date" value={leadDraft.preferredStartDate} onChange={(e)=>setLeadDraft({...leadDraft,preferredStartDate:e.target.value})}/></Field>
        <Field label="Funding / subsidy"><select value={leadDraft.subsidy} onChange={(e)=>setLeadDraft({...leadDraft,subsidy:e.target.value})}><option value="">Not known yet</option>{leadDraft.subsidy === "CCRC" && <option value="CCRC" disabled>CCRC — choose Stage 1 or Stage 2</option>}{fundingSources.map((source)=><option key={source}>{source}</option>)}</select></Field>
        <Field label="School name"><SchoolNameSelect allowCustom value={leadDraft.schoolName} onChange={schoolName=>setLeadDraft({...leadDraft,schoolName})}/></Field>
        <Field label="Schedule needed" full><input value={leadDraft.scheduleNeeded} onChange={(e)=>setLeadDraft({...leadDraft,scheduleNeeded:e.target.value})} placeholder="Example: Mon–Fri after school until 5:30 PM"/></Field>
        <Field label="Requested care / notes about schedule" full><textarea value={leadDraft.requestedCare} onChange={(e)=>setLeadDraft({...leadDraft,requestedCare:e.target.value})} placeholder="Full day, after school, extended hours, weekend care, days needed..."/></Field>
        <label className="tour-check"><input type="checkbox" checked={leadDraft.transportationNeeded} onChange={(e)=>setLeadDraft({...leadDraft,transportationNeeded:e.target.checked})}/>Transportation needed</label>
      </div>

      <div className="tour-crm-form-title">CRM Follow-Up</div>
      <div className="tour-form">
        <Field label="Lead source"><select value={leadDraft.leadSource} onChange={(e)=>setLeadDraft({...leadDraft,leadSource:e.target.value as LeadSource})}>{sources.map(item=><option key={item}>{item}</option>)}</select></Field>
        <Field label="Assigned to"><StaffNameSelect label="Assigned to" value={leadDraft.assignedTo} onChange={assignedTo=>setLeadDraft({...leadDraft,assignedTo})}/></Field>
        <Field label="Priority / temperature"><select value={leadDraft.priority} onChange={(e)=>setLeadDraft({...leadDraft,priority:e.target.value as TourBoardLead["priority"]})}><option>Normal</option><option>Hot Lead</option><option>Urgent</option></select></Field>
        <Field label="Follow-up date"><input type="date" value={leadDraft.followUpDate} onChange={(e)=>setLeadDraft({...leadDraft,followUpDate:e.target.value})}/></Field>
        <Field label="Next action" full><input value={leadDraft.nextAction} onChange={(e)=>setLeadDraft({...leadDraft,nextAction:e.target.value})} placeholder="Call tomorrow, send rates, schedule tour, follow up on packet..."/></Field>
        <Field label="Tags" full><input value={(leadDraft.tags||[]).join(", ")} onChange={(e)=>setLeadDraft({...leadDraft,tags:e.target.value.split(",").map(tag=>tag.trim()).filter(Boolean)})} placeholder="Sibling Enrollment, Extended Hours, Waiting on Documents..."/></Field>
        <Field label="General notes" full><textarea value={leadDraft.notes} onChange={(e)=>setLeadDraft({...leadDraft,notes:e.target.value})}/></Field>
        {leadDraft.stage==="Waitlist"&&<Field label="Waitlist reason" full><textarea value={leadDraft.waitlistReason} onChange={(e)=>setLeadDraft({...leadDraft,waitlistReason:e.target.value})}/></Field>}
        {leadDraft.stage==="Declined"&&<Field label="Why they did not enroll" full><textarea value={leadDraft.declinedReason} onChange={(e)=>setLeadDraft({...leadDraft,declinedReason:e.target.value})} placeholder="Price, hours, no space, chose another provider, unable to reach, subsidy issue..."/></Field>}
      </div>
      {leadError && <p role="alert" className="my-3 rounded-lg bg-red-50 p-3 font-semibold text-red-900">{leadError}</p>}
      <div className="tour-modal-actions"><button className="tour-cancel" onClick={()=>{setLeadError("");setLeadDraft(null);}}>Cancel</button><button className="tour-save" onClick={saveLead}>Save Lead</button></div>
    </ModalShell>}

    {scheduleLead&&<ModalShell title={`Schedule Tour • ${leadDisplayName(scheduleLead)}`} subtitle="Every scheduled tour stays in the family's history, even if they reschedule or do not show." onClose={()=>setScheduleLead(null)}><div className="tour-form"><Field label="Tour date & time" full><input type="datetime-local" value={tourWhen} onChange={(e)=>setTourWhen(e.target.value)}/></Field><Field label="Who will give the tour" full><StaffNameSelect label="Who will give the tour" value={tourHost} onChange={setTourHost}/></Field><Field label="Scheduling notes" full><textarea value={tourScheduleNote} onChange={(e)=>setTourScheduleNote(e.target.value)} placeholder="Anything the tour host should know before the family arrives..."/></Field></div><div className="tour-modal-actions"><button className="tour-cancel" onClick={()=>setScheduleLead(null)}>Cancel</button><button className="tour-save" onClick={saveSchedule}>Schedule Tour</button></div></ModalShell>}

    {tourLead&&<ModalShell title={`How did the tour go? • ${leadDisplayName(tourLead)}`} subtitle="Complete this right after the tour so the next person knows exactly what happened." onClose={()=>setTourLead(null)} wide><div className="tour-form"><Field label="Tour outcome"><select value={tourStatus} onChange={(e)=>setTourStatus(e.target.value as TourVisitStatus)}><option>Completed</option><option>No Show</option><option>Cancelled</option><option>Rescheduled</option></select></Field><Field label="Tour conducted by"><StaffNameSelect label="Tour conducted by" value={conductedBy} onChange={setConductedBy}/></Field>{tourStatus==="Completed"&&<><Field label="Actual arrival time"><input type="datetime-local" value={arrivalAt} onChange={(e)=>setArrivalAt(e.target.value)}/></Field><Field label="Overall fit"><select value={tourRating} onChange={(e)=>setTourRating(e.target.value as TourRating)}><option>Excellent Fit</option><option>Good Fit</option><option>Needs Follow-Up</option><option>Not a Fit</option></select></Field><Field label="How did the family react?" full><textarea value={familyReaction} onChange={(e)=>setFamilyReaction(e.target.value)} placeholder="What did they like? Did they seem excited, unsure, ready to enroll?"/></Field><Field label="Questions / concerns they raised" full><textarea value={questionsConcerns} onChange={(e)=>setQuestionsConcerns(e.target.value)} placeholder="Transportation, hours, rates, behavior support, subsidy, availability..."/></Field></>}<Field label="Tour notes" full><textarea value={tourNotes} onChange={(e)=>setTourNotes(e.target.value)} placeholder={tourStatus==="No Show"?"Any contact attempts or context about the no-show...":"What happened during the tour?"}/></Field><Field label="Next step"><input value={tourNextStep} onChange={(e)=>setTourNextStep(e.target.value)} placeholder="Send enrollment packet, call tomorrow, reschedule..."/></Field><Field label="Follow-up date"><input type="date" value={tourFollowUp} onChange={(e)=>setTourFollowUp(e.target.value)}/></Field></div><div className="tour-modal-actions"><button className="tour-cancel" onClick={()=>setTourLead(null)}>Cancel</button><button className="tour-save" onClick={saveTourOutcome}>Save Tour Outcome</button></div></ModalShell>}

    {activityLead&&<ModalShell title={`${activityKind} • ${leadDisplayName(activityLead)}`} subtitle="Keep a running contact history so anyone can pick up the family relationship." onClose={()=>setActivityLead(null)}><div className="tour-form"><Field label={`${activityKind} notes`} full><textarea value={activityNote} onChange={(e)=>setActivityNote(e.target.value)} placeholder="What was sent, said, promised, or decided?"/></Field></div><div className="tour-modal-actions"><button className="tour-cancel" onClick={()=>setActivityLead(null)}>Cancel</button><button className="tour-save" onClick={saveActivity}>Save {activityKind}</button></div></ModalShell>}

    {detailLead&&<ModalShell title={leadDisplayName(detailLead)} subtitle={`${detailLead.parentName} • ${detailLead.phone || "No phone"} • ${detailLead.email || "No email"}`} onClose={()=>setDetailLead(null)} wide>
      <div className="tour-crm-profile-head">
        <div>
          <span className={`tour-temperature ${leadTemperature(detailLead).toLowerCase().replace(" ","-")}`}>{leadTemperature(detailLead)==="Hot"?"🔥 Hot":leadTemperature(detailLead)==="Warm"?"● Warm":leadTemperature(detailLead)==="Needs Attention"?"⚠ Needs Attention":"Normal"}</span>
          <strong>{detailLead.stage}</strong>
        </div>
        <div><small>Lead age</small><b>{leadAgeDays(detailLead)} days</b></div>
        <div><small>Last contact</small><b>{lastContactActivity(detailLead)?relativeLabel(lastContactActivity(detailLead)!.at):"No contact yet"}</b></div>
        <div><small>Next follow-up</small><b>{detailLead.followUpDate?formatShortDate(detailLead.followUpDate):"Not scheduled"}</b></div>
      </div>

      <div className="tour-tags tour-profile-tags">{crmTags(detailLead).map((tag)=><span key={tag}>{tag}</span>)}</div>

      <div className="tour-profile-actions">
        <button onClick={()=>{quickContact(detailLead,"Call");setDetailLead(null)}}><Phone/>Log Call</button>
        <button onClick={()=>{quickContact(detailLead,"Text");setDetailLead(null)}}><MessageCircle/>Log Text</button>
        <button onClick={()=>{openActivity(detailLead,"Follow-Up");setDetailLead(null)}}><Clock3/>Follow-Up</button>
        <button onClick={()=>{openSchedule(detailLead);setDetailLead(null)}}><CalendarPlus/>Schedule Tour</button>
        <button onClick={()=>{markPacketSent(detailLead);setDetailLead(null)}}><ClipboardCheck/>Packet Sent</button>
        {detailLead.stage!=="Enrolled"&&<button className="good" onClick={()=>{markEnrolled(detailLead);setDetailLead(null)}}><CheckCircle2/>Mark Enrolled</button>}
        {detailLead.stage==="Enrolled"&&<button className="good" onClick={()=>startChildRecord(detailLead)}><UserRound/>Create Child Record</button>}
      </div>

      <div className="tour-detail-grid">
        <section className="tour-detail-box">
          <h3>Family & Child Snapshot</h3>
          <div className="tour-card-meta">
            <span><UserRound/>Child: <span translate="no" className="contents">{detailLead.childName||"Not entered"}</span> • {detailLead.childAge||detailLead.ageGroup||"Age not entered"}</span>
            {detailLead.additionalChildren&&<span><Users/>Additional children: {detailLead.additionalChildren}</span>}
            <span><MapPin/>{detailLead.location}</span>
            <span><Users/>{detailLead.programType||detailLead.requestedCare||"Program not entered"}</span>
            <span><Sparkles/>{detailLead.subsidy||"Funding not entered"}</span>
            <span><Phone/><span translate="no" className="contents">{detailLead.phone||"No phone"}</span></span>
            <span><Mail/><span translate="no" className="contents">{detailLead.email||"No email"}</span></span>
          </div>
          <div className="tour-crm-facts">
            <p><b>Preferred start:</b><span>{detailLead.preferredStartDate?formatShortDate(detailLead.preferredStartDate):"Not entered"}</span></p>
            <p><b>Schedule needed:</b><span>{detailLead.scheduleNeeded||detailLead.requestedCare||"Not entered"}</span></p>
            <p><b>Transportation:</b><span>{detailLead.transportationNeeded?(detailLead.schoolName?`Yes • ${detailLead.schoolName}`:"Yes"):"No"}</span></p>
            <p><b>Best contact time:</b><span>{detailLead.bestContactTime||"Not entered"}</span></p>
            <p><b>Lead source:</b><span>{detailLead.leadSource}</span></p>
            <p><b>Assigned to:</b><span>{detailLead.assignedTo||"Unassigned"}</span></p>
          </div>
        </section>

        <section className="tour-detail-box">
          <h3>What Happens Next</h3>
          <div className={`tour-next-step-box ${leadNeedsAttention(detailLead)?"attention":""}`}>
            <small>Next action</small>
            <strong>{detailLead.nextAction||"Set the next action for this family"}</strong>
            <span>{detailLead.followUpDate?`Follow up ${formatShortDate(detailLead.followUpDate)}`:"No follow-up date scheduled"}</span>
          </div>
          <p className="tour-profile-note"><b>Enrollment packet:</b> {detailLead.enrollmentPacketSentAt?`Sent ${formatShortDate(detailLead.enrollmentPacketSentAt)}`:"Not marked sent"}</p>
          {detailLead.stage==="Declined"&&<p className="tour-profile-note"><b>Closed reason:</b> {detailLead.declinedReason||"Not entered"}</p>}
          {detailLead.stage==="Waitlist"&&<p className="tour-profile-note"><b>Waitlist reason:</b> {detailLead.waitlistReason||"Not entered"}</p>}
          <div className="tour-actions"><button className="tour-action" onClick={()=>{setLeadDraft(detailLead);setDetailLead(null)}}>Edit Family Record</button><button className="tour-action" onClick={()=>{openTourOutcome(detailLead);setDetailLead(null)}}>Record Tour Outcome</button></div>
        </section>

        <section className="tour-detail-box">
          <h3>Tour History</h3>
          <div className="tour-history">{detailLead.tourHistory.length===0&&<div className="tour-empty">No tours scheduled yet.</div>}{[...detailLead.tourHistory].sort((a,b)=>b.scheduledAt.localeCompare(a.scheduledAt)).map((tour)=><div className="tour-history-entry" key={tour.id}><strong>{tour.status} • {formatDateTime(tour.scheduledAt)}</strong><small>{tour.conductedBy?`Tour host: ${tour.conductedBy}`:"Host not assigned"}{tour.lateMinutes?` • ${tour.lateMinutes} min late`:""}</small>{tour.rating!=="Not Rated"&&<div>Fit: {tour.rating}</div>}{tour.familyReaction&&<div>Family reaction: {tour.familyReaction}</div>}{tour.questionsConcerns&&<div>Questions/concerns: {tour.questionsConcerns}</div>}{tour.notes&&<div>Notes: <span translate="no" className="contents">{tour.notes}</span></div>}{tour.nextStep&&<div>Next: {tour.nextStep}</div>}</div>)}</div>
        </section>

        <section className="tour-detail-box">
          <h3>CRM Activity Timeline</h3>
          <div className="tour-history">{[...detailLead.activity].sort((a,b)=>b.at.localeCompare(a.at)).map((entry)=><div className="tour-history-entry crm" key={entry.id}><strong>{entry.kind} • {formatDateTime(entry.at)}</strong><small>{entry.by||"TCS Team"}</small><div><span translate="no" className="contents">{entry.note}</span></div></div>)}</div>
        </section>
      </div>
    </ModalShell>}
  </div>;
}

function ModalShell({ title, subtitle, onClose, wide = false, children }: { title: string; subtitle: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  return <div className="tour-modal-backdrop"><section className={`tour-modal ${wide?"wide":""}`}><button className="tour-close" onClick={onClose}><X size={17}/></button><h2>{title}</h2><p>{subtitle}</p>{children}</section></div>;
}
function Field({ label, full = false, children }: { label: string; full?: boolean; children: React.ReactNode }) {
  return <label className={`tour-field ${full?"full":""}`}><span>{label}</span>{children}</label>;
}
