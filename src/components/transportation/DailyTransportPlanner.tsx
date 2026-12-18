"use client";
import {useEffect,useState,type ComponentProps} from 'react';
import TransportationWorkflowGate from './TransportationWorkflowGate';
import Link from 'next/link';
import type {ChildRecord} from '@/lib/children';
import type {SchoolRecord,VehicleRecord} from '@/lib/hub-data';
import {transportCareLocation,transportChildKey} from '@/lib/transport-child-schools';
import {transportTripPeriod,transportDestination} from '@/lib/transport-trips';
import {schoolPickupTime,transportServiceDate,transportPickupChoice,transportTimeInput,type DayRoute,type TransportDayStop} from '@/lib/transportation-day';
import {useTransportDay} from '@/hooks/useTransportDay';
import {inputClass} from '@/components/hub/HubUI';
import TransportDriverSelect from './TransportDriverSelect';
const primary='min-h-11 rounded-xl bg-emerald-800 px-4 py-2 font-bold text-white disabled:opacity-50';
const secondary='min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 font-bold text-slate-900 disabled:opacity-50';
export default function DailyTransportPlanner(props:ComponentProps<typeof LegacyDailyTransportPlanner>){return <TransportationWorkflowGate location={props.location} legacy={<LegacyDailyTransportPlanner {...props}/>}/>;}
function LegacyDailyTransportPlanner({routes,location,schools=[],roster=[],vehicles=[],locations=[],onEditSchool,focusChildId='',onClearFocus}:{routes:DayRoute[];location:string;schools?:SchoolRecord[];roster?:ChildRecord[];vehicles?:VehicleRecord[];locations?:string[];onEditSchool?:(school:string)=>void;focusChildId?:string;onClearFocus?:()=>void}){
 const [date,setDate]=useState(transportServiceDate),[trip,setTrip]=useState(focusChildId ? 'All trips' : 'Afternoon'),[notice,setNotice]=useState('');
 const [schoolError,setSchoolError]=useState<{school:string;message:string}|null>(null);
 const [drafts,setDrafts]=useState<Record<string,Draft>>({});
 const [schoolDefaults,setSchoolDefaults]=useState<Record<string,SchoolDefaults>>({});
 const [openSettings,setOpenSettings]=useState('');
 const day=useTransportDay(routes,date),past=date<transportServiceDate();
 const dirty=Object.keys(drafts).length>0;
 useEffect(()=>{
  if(!dirty)return;
  const warn=(event:BeforeUnloadEvent)=>event.preventDefault();
  window.addEventListener('beforeunload',warn);
  return ()=>window.removeEventListener('beforeunload',warn);
 },[dirty]);
 function updateDraft(id:number,draft:Draft|null){
  setDrafts(current=>{
   const next={...current};
   if(draft)next[id]=draft;
   else delete next[id];
   return next;
  });
 }
 const rosterById=new Map(roster.map(child=>[transportChildKey(child),child]));
 const rows=routes.filter(route=>route.status!=='Not Riding'&&(!focusChildId||route.childId===focusChildId)&&(trip==='All trips'||transportTripPeriod(route)===trip)&&(location==='All Locations'||transportCareLocation(route.location)===transportCareLocation(location)));
 const groups=new Map<string,DayRoute[]>();
 for(const route of rows){const stop=day.stopFor(route),effective={...route,...stop?.plan_data},school=effective.school?.trim()||'School not recorded';const group=groups.get(school)||[];group.push(route);groups.set(school,group);}
 const locked=(route:DayRoute)=>route.runDate===date&&['Picked Up','Arrived','Dropped Off','Checked In'].includes(route.runStatus||'');
 const pending=rows.filter(route=>!locked(route)&&transportPickupChoice(day.stopFor(route))==='unreviewed').length;
 const choices=rows.reduce((out,route)=>{out[transportPickupChoice(day.stopFor(route))]++;return out;},{pickup:0,no_pickup:0,unreviewed:0});
 function selectDate(next:string){
  const nextDate=next||transportServiceDate();
  if(nextDate===date)return;
  if(dirty&&!window.confirm('Discard unsaved changes before switching dates?'))return;
  setDrafts({});setSchoolDefaults({});setOpenSettings('');setSchoolError(null);setDate(nextDate);setNotice('');
 }
 function applySchoolSettings(key:string,list:DayRoute[],patch:SchoolDefaults){
  setSchoolDefaults(current=>({...current,[key]:{...current[key],...patch}}));
  setSchoolError(null);
  setDrafts(current=>{
   const next={...current};
   for(const route of list){
    const stop=day.stopFor(route),base=pickupBase(route,stop),value=current[route.id]||base;
    if(locked(route)||stop?.called_out&&stop.callout_reason==='sick'||value.version!==base.version||value.choice!=='pickup')continue;
    const changed=withSchoolSettings(value,patch);
    if(changed.time!==value.time||changed.fields.driver!==value.fields.driver||changed.fields.driverLaneId!==value.fields.driverLaneId)next[route.id]=changed;
   }
   return next;
  });
 }
 async function saveSchool(school:string, list:DayRoute[]){
  setNotice('');setSchoolError(null);
  const pending=list.filter(route=>drafts[route.id]);
  for(const route of pending){
   const stop=day.stopFor(route),draft=drafts[route.id];
   if(locked(route)||stop?.called_out&&stop.callout_reason==='sick'||draft.version!==(stop?.version||0)){
    setSchoolError({school,message:`Review ${route.child} before saving. This trip changed since you started editing.`});
    return;
   }
   if(draft.choice==='unreviewed'||draft.choice==='pickup'&&!transportTimeInput(draft.time)){
    setSchoolError({school,message:`Choose a pickup decision and enter a time if needed for ${route.child}.`});
    return;
   }
  }
  const ok=await day.saveSchool(school,pending.map(route=>{
   const draft=drafts[route.id];
   return {route,action:draft.choice==='no_pickup'?'skip':'save',plan:draft.choice==='no_pickup'?{}:{...draft.fields,pickup:draft.time},expectedVersion:draft.version};
  }));
  if(!ok)return;
  setDrafts(current=>{
   const next={...current};
   for(const route of pending)delete next[route.id];
   return next;
  });
  setNotice(`${school}: ${pending.length} ${pending.length===1?'trip':'trips'} saved for ${date}.`);
 }
 return <section id="daily-route-planner" className="space-y-4 rounded-3xl border border-emerald-200 bg-white p-4 sm:p-6">
  <header><h2 className="text-2xl font-black text-emerald-950">Daily School Pickup Checklist</h2><p className="mt-2 text-base text-slate-700">Choose the date, then go school by school. Mark each child <strong>Needs pickup</strong> or <strong>No pickup</strong>, choose a school driver and pickup time, then use <strong>Save school routes</strong>.</p></header>
  {focusChildId && <div className="flex flex-wrap items-center gap-3">
    <p>Pick a date and save <strong>No pickup</strong> for that date only.</p>
    <button type="button" className={secondary} onClick={onClearFocus}>Show all children</button>
  </div>}
  <div className="flex flex-wrap items-end gap-3"><label className="font-bold">Date<input aria-label="Route date" type="date" className={`${inputClass} mt-1 block`} value={date} onChange={e=>selectDate(e.target.value)} disabled={day.saving}/></label><label className="font-bold">Session<select aria-label="Route session" className={`${inputClass} mt-1 block`} value={trip} onChange={e=>setTrip(e.target.value)} disabled={day.saving}><option>Afternoon</option><option>Morning</option><option>All trips</option></select></label><button className={secondary} disabled={day.saving} onClick={()=>selectDate(transportServiceDate())}>Today</button><button className={secondary} disabled={day.saving} onClick={()=>{const d=new Date(transportServiceDate()+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);selectDate(d.toISOString().slice(0,10));}}>Tomorrow</button><button className={secondary} disabled={day.saving} onClick={()=>void day.refresh()}>Refresh</button></div>
  <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 font-bold text-amber-950">{date} · {location} · {day.ready?`${choices.pickup} pickup · ${choices.no_pickup} no pickup · ${pending} still need a decision`:'Loading decisions…'}. Not reviewed is not a pickup confirmation.</p>
  {(day.error||day.actionError)&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-900">{day.error||day.actionError}</p>}
  {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 font-bold text-emerald-950">{notice}</p>}
  {day.ready && focusChildId && !rows.length && <p>No trips for this child match the current filters.</p>}
  {past&&<p>Past dates are view only. Completed trips and their history are retained.</p>}
  {!day.canPlan&&day.ready&&<p className="rounded-xl bg-slate-50 p-3">Administration sets the daily pickup list. Licensees can continue reporting absences through Routes & call-outs.</p>}
  {!day.ready?<p role="status">{day.error?'Retry loading before making transportation decisions.':'Loading daily selections…'}</p>:[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([school,list])=>{
   const changed=list.filter(route=>drafts[route.id]).length;
   return <section key={school} className="overflow-hidden rounded-2xl border border-slate-200">
    <header className="flex flex-wrap items-center justify-between gap-2 bg-emerald-950 px-4 py-3 text-white">
     <h3 className="text-lg font-black">{school} <span className="font-normal">· {list.length} children / trips</span></h3>
     {day.canPlan&&!past&&school!=='School not recorded'&&<p className="text-sm" aria-live="polite">{changed ? `${changed} unsaved` : ''}</p>}
    </header>
    {day.canPlan&&!past&&school!=='School not recorded'&&(['Afternoon','Morning'] as const).map(period=>{
     const matching=list.filter(route=>transportTripPeriod(route)===period);
     if(!matching.length)return null;
     const key=`${school}/${period}`;
     const settings=schoolDefaults[key]||{};
     const regular=schoolPickupTime(schools,school,'regular'),minimum=schoolPickupTime(schools,school,'minimum');
     const pickupDrivers=new Set<string>();
     for(const route of matching){
      const pickup=drafts[route.id]||pickupBase(route,day.stopFor(route));
      if(pickup.choice==='pickup')pickupDrivers.add(pickup.fields.driver||'');
     }
     const sharedDriver=pickupDrivers.size===1?[...pickupDrivers][0]:'';
     const driverSummary=pickupDrivers.size>1?'Driver assignments differ':sharedDriver||settings.driver||'Driver not set';
     return <div key={key} className="border-b bg-slate-50 p-3">
      <button type="button" className={secondary} aria-expanded={openSettings===key} onClick={()=>setOpenSettings(openSettings===key?'':key)}>{period} school pickup settings</button>
      <span className="ml-2 text-sm text-slate-700">{driverSummary}</span>
      {openSettings===key&&<fieldset disabled={day.saving} className="mt-3 space-y-2">
       <div className="max-w-sm"><label className="font-bold">School driver<TransportDriverSelect driver={settings.driver||''} driverLaneId={settings.driverLaneId} onChange={(driver,driverLaneId)=>{
        if(driver)applySchoolSettings(key,matching,{driver,driverLaneId});
        else setSchoolDefaults(current=>({...current,[key]:{time:current[key]?.time}}));
       }}/></label></div>
       {period==='Afternoon'&&<div className="flex flex-wrap items-end gap-2">
        <button type="button" className={secondary} disabled={!regular} onClick={()=>applySchoolSettings(key,matching,{time:regular})}>Regular Day</button>
        <button type="button" className={secondary} disabled={!minimum} onClick={()=>applySchoolSettings(key,matching,{time:minimum})}>Minimum Day</button>
        {(!regular||!minimum)&&onEditSchool&&school!=='School not recorded'&&<button type="button" className={secondary} onClick={()=>onEditSchool(school)}>Set school dismissal times</button>}
       </div>}
       <label className="block font-bold">Shared pickup time<input type="time" className={`${inputClass} mt-1 block`} value={settings.time||''} onChange={event=>{
        const time=transportTimeInput(event.target.value);
        if(time)applySchoolSettings(key,matching,{time});
        else setSchoolDefaults(current=>({...current,[key]:{...current[key],time:undefined}}));
       }}/></label>
       <p className="text-sm text-slate-700">These settings fill in trips marked Needs pickup in this school and session. Save school routes when you’re ready.</p>
      </fieldset>}
     </div>;
    })}
    <div className="divide-y divide-slate-200">{list.sort((a,b)=>{
     const ca=rosterById.get(a.childId||''),cb=rosterById.get(b.childId||'');
     return ca&&cb?ca.lastName.localeCompare(cb.lastName)||ca.firstName.localeCompare(cb.firstName):a.child.localeCompare(b.child);
    }).map(route=><PickupRow key={`${date}:${route.id}`} route={route} stop={day.stopFor(route)} date={date} vehicles={vehicles} locations={locations}
      disabled={past||!day.canPlan||day.saving||locked(route)} locked={locked(route)}
      draft={drafts[route.id]} schoolDefaults={schoolDefaults[`${school}/${transportTripPeriod(route)}`]} onDraft={draft=>{setSchoolError(null);updateDraft(route.id,draft);}}
      onSave={async(choice,time,fields,version)=>{
       const ok=await day.change(route,choice==='no_pickup'?'skip':'save',choice==='no_pickup'?{}:{...fields,pickup:time},version);
       if(ok)setNotice(`${route.child}: ${choice==='pickup'?`pickup at ${time}`:'no pickup'} saved for ${date} only.`);
       return ok;
      }}
      absenceDisabled={past||day.saving||locked(route)}
      onCallout={day.canCallOut&&!past?async()=>{if(await day.change(route,'callout',{},day.stopFor(route)?.version||0,'sick'))setNotice('Out sick saved for all remaining linked trips on this date.');}:undefined}
      onRestore={day.canCallOut&&!past&&day.stopFor(route)?.called_out?async()=>{if(await day.change(route,'restore',{},day.stopFor(route)?.version||0))setNotice('Transportation call-out cleared explicitly. Review and save each remaining daily trip.');}:undefined}
    />)}</div>
    {day.canPlan&&!past&&school!=='School not recorded'&&<footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-emerald-50 p-3">
     {schoolError?.school===school&&<p role="alert" className="w-full font-bold text-red-900">{schoolError.message}</p>}
     <button type="button" className={primary} aria-label={`Save school routes for ${school}`} disabled={day.saving||!changed} onClick={()=>void saveSchool(school,list)}>Save school routes</button>
    </footer>}
   </section>;
  })}
  {day.ready&&!rows.length&&<p>No children have reusable trip details in this view. <Link className="font-bold underline" href="/transportation-setup?tab=children">Add or review Children & Schools</Link>. Adding trip details does not confirm tomorrow’s pickup.</p>}
 </section>;
}
type Choice='pickup'|'no_pickup'|'unreviewed';
type Draft={choice:Choice;time:string;version:number;fields:Partial<DayRoute>};
type SchoolDefaults={driver?:string;driverLaneId?:string;time?:string};
function pickupBase(route:DayRoute,stop?:TransportDayStop):Draft {
 const effective={...route,...stop?.plan_data};
 return {choice:transportPickupChoice(stop),time:transportTimeInput(stop?.plan_data.pickup||''),version:stop?.version||0,fields:{...stop?.plan_data,driver:effective.driver,driverLaneId:effective.driverLaneId||'',vehicle:effective.vehicle,school:effective.school,tripPeriod:transportTripPeriod(effective),pickupLocation:effective.pickupLocation||'',dropoff:effective.dropoff||'',dropoffLocation:effective.dropoffLocation||'',notes:effective.notes||''}};
}
function withSchoolSettings(value:Draft,settings:SchoolDefaults):Draft {
 return {...value,time:settings.time||value.time,fields:settings.driver?{...value.fields,driver:settings.driver,driverLaneId:settings.driverLaneId}:value.fields};
}
function PickupRow({route,stop,date,vehicles,locations,disabled,locked,draft,schoolDefaults,onDraft,onSave,onRestore,onCallout,absenceDisabled}:{route:DayRoute;stop?:TransportDayStop;date:string;vehicles:VehicleRecord[];locations:string[];disabled:boolean;locked:boolean;draft?:Draft;schoolDefaults?:SchoolDefaults;onDraft:(draft:Draft|null)=>void;onSave:(choice:'pickup'|'no_pickup',time:string,fields:Partial<DayRoute>,version:number)=>Promise<boolean>;onRestore?:()=>Promise<void>;onCallout?:()=>Promise<void>;absenceDisabled:boolean}){
 const [details,setDetails]=useState(false),[error,setError]=useState('');
 const effective={...route,...stop?.plan_data};
 const base=pickupBase(route,stop);
 const value=draft||base,sick=Boolean(stop?.called_out&&stop.callout_reason==='sick'),stale=Boolean(draft&&draft.version!==(stop?.version||0));
 function edit(patch:Partial<Draft>){onDraft({...value,...patch});setError('');}
 async function save(){if(disabled||sick||value.choice==='unreviewed')return;if(value.choice==='pickup'&&!transportTimeInput(value.time)){setError('Enter the pickup time for this date.');return;}if(await onSave(value.choice,value.time,value.fields,value.version))onDraft(null);}
 return <article className={`p-4 ${sick?'bg-red-50':'bg-white'}`}>
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-lg font-black" translate="no">{route.child}</h4><p className="text-sm text-slate-700">{transportTripPeriod(effective)} · {route.location} → {transportDestination(effective)}</p></div><span className="font-bold text-slate-700">{locked?route.runStatus:sick?'Out sick':base.choice==='pickup'?'Pickup saved':base.choice==='no_pickup'?'No pickup saved':'Not reviewed'}</span></div>
  <div className="mt-3 flex flex-wrap items-end gap-3"><fieldset disabled={disabled||sick} className="flex flex-wrap gap-3"><legend className="mb-1 font-bold">{date} decision</legend>{(['pickup','no_pickup'] as const).map(choice=><label key={choice} className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-3"><input type="radio" name={`pickup-${route.id}`} checked={value.choice===choice} onChange={()=>{if(choice==='pickup'&&schoolDefaults){onDraft(withSchoolSettings({...value,choice},schoolDefaults));setError('');}else edit({choice});}}/>{choice==='pickup'?'Needs pickup':'No pickup'}</label>)}</fieldset><label className="font-bold">Pickup time<input aria-label={`Pickup time for ${route.child}`} type="time" className={`${inputClass} mt-1 block`} value={value.time} disabled={disabled||sick||value.choice!=='pickup'} onChange={e=>edit({time:e.target.value})}/></label><button type="button" className={primary} disabled={disabled||sick||value.choice==='unreviewed'||stale} onClick={()=>void save()}>Save {date} decision</button><button type="button" className={secondary} onClick={()=>setDetails(!details)}>Trip details</button></div>
  <p className="mt-2 text-sm text-slate-600">{value.fields.vehicle||'Vehicle not assigned'}{draft&&<> · Unsaved changes <button type="button" className="min-h-11 px-2 font-bold underline" disabled={disabled} onClick={()=>onDraft(null)}>Discard edits</button></>}</p>
  {stale&&<p role="alert" className="mt-2 text-red-900">Another person changed this row. Your edits have been kept. <button className="font-bold underline" onClick={()=>{onDraft(null);setError('');}}>Discard my edits and use the latest saved row</button></p>}
  {error&&<p role="alert" className="mt-2 text-red-900">{error}</p>}
  {onCallout&&!sick&&<button type="button" className={`${secondary} mt-2`} disabled={absenceDisabled} onClick={()=>{if(window.confirm(`Mark ${route.child} out sick for all remaining linked trips on ${date}?`))void onCallout();}}>Out sick — all remaining trips</button>}
  {onRestore&&<button className={`${secondary} mt-2`} disabled={absenceDisabled} onClick={()=>{if(window.confirm(`Clear ${route.child}'s transportation call-out for ${date}? Review all linked trips afterward.`))void onRestore();}}>Restore linked trips and review</button>}
  {details&&<fieldset disabled={disabled||sick} className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-3 md:grid-cols-2"><label className="font-bold">Vehicle<select className={inputClass} value={value.fields.vehicle||''} onChange={e=>edit({fields:{...value.fields,vehicle:e.target.value}})}><option value="">Choose vehicle</option>{[...new Set([value.fields.vehicle||'',...vehicles.filter(v=>v.status!=='Out of Service').map(v=>v.name)])].filter(Boolean).map(v=><option key={v}>{v}</option>)}</select></label><label className="font-bold">{transportTripPeriod(route)==='Morning'?'Morning pickup location':'Care destination'}<input list={`destinations-${route.id}`} className={inputClass} value={transportTripPeriod(route)==='Morning'?value.fields.pickupLocation||'':value.fields.dropoffLocation||route.location} onChange={e=>edit({fields:{...value.fields,[transportTripPeriod(route)==='Morning'?'pickupLocation':'dropoffLocation']:e.target.value}})}/><datalist id={`destinations-${route.id}`}>{locations.filter(v=>v!=='All Locations').map(v=><option key={v} value={v}/>)}</datalist></label><label className="font-bold">Notes for this date<input className={inputClass} value={value.fields.notes||''} maxLength={1000} onChange={e=>edit({fields:{...value.fields,notes:e.target.value}})}/></label></fieldset>}
 </article>;
}
