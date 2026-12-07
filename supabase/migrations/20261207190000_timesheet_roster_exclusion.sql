create function public.timesheet_form_in_scope(p_org uuid, p_child uuid, p_record jsonb)
returns boolean language sql stable security invoker set search_path=public as $$
  select nullif(btrim(p_record->>'submittedOn'), '') is not null
    or nullif(btrim(p_record->>'emailedAt'), '') is not null
    or nullif(btrim(p_record->>'emailedByJenniferAt'), '') is not null
    or not exists (
      select 1 from public.children c
      where c.organization_id=p_org and c.id=p_child
        and c.record_data @> '{"timesheetsExcluded":true}'::jsonb
    )
$$;
revoke all on function public.timesheet_form_in_scope(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.timesheet_form_in_scope(uuid,uuid,jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.log_timesheet_submission(p_org uuid, p_actor uuid, p_site uuid, p_period text, p_type text, p_expected jsonb, p_date date, p_email text, p_email_only boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.timesheets%rowtype; site_slug text; actor_name text; batch uuid:=gen_random_uuid(); n int:=0; total int; v jsonb; stage text;
begin
 if not public.timesheet_actor_can(p_actor,p_org,p_site,'emailBatch') or not public.timesheet_policy_applies(p_period)
    or p_type not in ('CCCC','CCRC Stage 1','CCRC Stage 2','DCFS','Respite') then raise exception 'Unauthorized timesheet batch'; end if;
 if p_email is not null and (length(p_email)>254 or p_email !~ '^[^[:space:]@,;]+@[^[:space:]@,;]+\.[^[:space:]@,;]+$') then raise exception 'Enter a valid optional email'; end if;
 if not p_email_only and (p_date is null or p_date>(now() at time zone 'America/Los_Angeles')::date) then raise exception 'Choose a submission date through today'; end if;
 select slug into strict site_slug from public.locations where id=p_site and organization_id=p_org;
 select full_name into strict actor_name from public.staff_access where user_id=p_actor and organization_id=p_org;
 perform pg_advisory_xact_lock(hashtextextended(concat(p_org,'/',p_site,'/',p_period),0));
 select count(distinct x->>'id') into total from jsonb_array_elements(p_expected) x;
 if total=0 or total<>jsonb_array_length(p_expected) then raise exception 'Refresh the batch'; end if;
 for r in select * from public.timesheets where organization_id=p_org and location_id=p_site and service_period=p_period
    and public.timesheet_form_in_scope(organization_id, child_id, record_data)
    and coalesce(record_data->>'timesheetType',record_data->>'fundingSource',funding_source)=p_type order by id for update loop
   if not exists(select 1 from jsonb_array_elements(p_expected) x where (x->>'id')::uuid=r.id and (x->>'updatedAt')::timestamptz=r.updated_at)
     or (r.record_data->>'submissionIssue') is not null then raise exception 'Refresh the batch or resolve its correction first';end if;
   v:=r.record_data;stage:=r.workflow_stage;
   if p_email_only then
     if nullif(v->>'emailedAt','') is null then raise exception 'Record the submission first'; end if;
     v:=v||jsonb_build_object('departmentEmail',coalesce(p_email,''));
   elsif nullif(v->>'emailedAt','') is null then
     stage:='Complete';
     v:=v||jsonb_build_object('submittedOn',p_date,'emailedAt',p_date,'emailRecordedAt',now(),'emailedBy',actor_name,'emailedByUserId',p_actor,
       'submissionControlVersion',3,'submissionRecordedExternally',true,'workflowOwner',case when site_slug='tehachapi' then 'Jennifer' else 'Danielle' end,
       'workflowReviewer','','departmentEmail',coalesce(p_email,''),'emailBatchId',batch,'stage',stage);
   else
     n:=n+1;continue; -- Preserve previously submitted forms in a mixed batch.
   end if;
   update public.timesheets set record_data=v,workflow_stage=stage,updated_by=p_actor,updated_at=clock_timestamp() where id=r.id;
   insert into public.audit_log(organization_id,location_id,actor_user_id,action,table_name,row_id,metadata)
     values(p_org,p_site,p_actor,'REVIEW','timesheets',r.id,jsonb_build_object('command_action',case when p_email_only then 'editSubmissionEmail' else 'logSubmissionDate' end,'batch_id',batch,'before',r.record_data,'after',v));
   n:=n+1;
 end loop;
 if n<>total then raise exception 'Batch membership changed';end if;
 return n;
end $function$;

CREATE OR REPLACE FUNCTION public.record_timesheet_controlled_batch(p_organization_id uuid, p_location_id uuid, p_service_period text, p_type text, p_actor_id uuid, p_action text, p_batch_id uuid, p_updates jsonb, p_route_id uuid, p_route_updated_at timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare item jsonb; r public.timesheets; route public.timesheet_submission_routes; n integer; next_data jsonb; proof_field text; proof_type text; current_workflow boolean;
begin
  current_workflow := public.timesheet_policy_applies(p_service_period);
  if p_action not in ('scanBatch','approveBatch','emailBatch','verifyBatch','receiptBatch','flagBatch','reopenBatch','setDeadline') or
     (p_type not in ('CCRC Stage 1','CCRC Stage 2','CCCC','DCFS','Respite') and not (p_type='CCRC' and p_action in ('flagBatch','reopenBatch','setDeadline'))) or
     jsonb_typeof(p_updates)<>'array' or jsonb_array_length(p_updates)=0 or
     not public.timesheet_actor_can(p_actor_id,p_organization_id,p_location_id,p_action) then raise exception 'Unauthorized or invalid batch'; end if;
  if p_action in ('approveBatch','emailBatch') then
    select * into route from public.timesheet_submission_routes where id=p_route_id and organization_id=p_organization_id and location_id=p_location_id and funding_source=p_type for share;
    if not found or route.updated_at is distinct from p_route_updated_at or coalesce((route.record_data->>'routingVerified')::boolean,false)=false then raise exception 'Route changed or is not verified'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(concat(p_organization_id,'/',p_location_id,'/',p_service_period),0));
  perform 1 from public.timesheets where organization_id=p_organization_id and location_id=p_location_id and service_period=p_service_period for update;
  select count(*) into n from public.timesheets where organization_id=p_organization_id and location_id=p_location_id and service_period=p_service_period
    and public.timesheet_form_in_scope(organization_id, child_id, record_data)
    and coalesce(record_data->>'timesheetType',record_data->>'fundingSource',funding_source)=p_type;
  if n<>jsonb_array_length(p_updates) or (select count(distinct value->>'id') from jsonb_array_elements(p_updates))<>n then raise exception 'Batch membership changed'; end if;
  for item in select value from jsonb_array_elements(p_updates) loop
    select * into r from public.timesheets where id=(item->>'id')::uuid and organization_id=p_organization_id and location_id=p_location_id and service_period=p_service_period;
    if not found or not public.timesheet_form_in_scope(r.organization_id, r.child_id, r.record_data) or r.updated_at is distinct from (item->>'expected_updated_at')::timestamptz or coalesce(r.record_data->>'timesheetType',r.record_data->>'fundingSource',r.funding_source)<>p_type then raise exception 'Batch record changed'; end if;
    next_data:=item->'record_data';
    if p_action='verifyBatch' and r.record_data->>'emailedByUserId'=p_actor_id::text then raise exception 'Sender cannot verify their own submission'; end if;
    if p_action='emailBatch' and ((not current_workflow and nullif(r.record_data->>'licenseeApprovalFingerprint','') is null) or lower(next_data->>'departmentEmail')<>lower(route.department_email)) then raise exception 'Approval or recipient mismatch'; end if;
    proof_field:=case p_action when 'scanBatch' then 'scanDocumentId' when 'emailBatch' then 'emailEvidenceDocumentId' when 'receiptBatch' then 'receiptDocumentId' else null end;
    proof_type:=case p_action when 'scanBatch' then 'Timesheet Batch Scan' when 'emailBatch' then 'Timesheet Sent Email Proof' when 'receiptBatch' then 'Timesheet Agency Receipt' else null end;
    if proof_field is not null then
      if current_workflow and coalesce(next_data->(case p_action when 'scanBatch' then 'scanRecordedExternally' when 'emailBatch' then 'submissionRecordedExternally' else 'receiptRecordedExternally' end),'false'::jsonb)='true'::jsonb then
        if p_action='scanBatch' and (nullif(next_data->>'scannedAt','') is null or next_data->>'scanRecordedByUserId' is distinct from p_actor_id::text or next_data->'scanQualityChecked' is distinct from 'true'::jsonb or nullif(next_data->>'completedAt','') is null) then raise exception 'Confirm external scanning with actor, completion and timestamp';end if;
        if p_action='emailBatch' and (nullif(next_data->>'scannedAt','') is null or nullif(next_data->>'emailedAt','') is null or (next_data->>'emailedAt')::timestamptz>now()+interval '2 minutes' or next_data->>'emailedByUserId' is distinct from p_actor_id::text or next_data->'attachmentConfirmed' is distinct from 'true'::jsonb or lower(coalesce(next_data->>'departmentEmail','')) is distinct from lower(route.department_email)) then raise exception 'Confirm external submission with the correct recipient, attachments, actor and timestamp';end if;
        if p_action='receiptBatch' and (length(coalesce(next_data->>'agencyReceiptReference',''))<3 or nullif(next_data->>'agencyReceiptAt','') is null or next_data->>'agencyReceiptByUserId' is distinct from p_actor_id::text) then raise exception 'Confirm external agency acknowledgment with reference and actor';end if;
      elsif not exists(select 1 from public.document_records where id=nullif(next_data->>proof_field,'')::uuid and organization_id=p_organization_id and location_id=p_location_id and document_type=proof_type and status='Active') then raise exception 'Invalid submission evidence';end if;
    end if;
    if p_action='reopenBatch' then
      next_data:=next_data || jsonb_build_object('submissionHistory',coalesce(r.record_data->'submissionHistory','[]'::jsonb)||jsonb_build_array(jsonb_build_object('reopenedAt',clock_timestamp(),'reopenedBy',p_actor_id,'previous',r.record_data-'submissionHistory')));
    end if;
    update public.timesheets set record_data=next_data,workflow_stage=item->>'workflow_stage',updated_by=p_actor_id,updated_at=clock_timestamp() where id=r.id;
    insert into public.audit_log(organization_id,location_id,actor_user_id,action,table_name,row_id,metadata)
      values(p_organization_id,p_location_id,p_actor_id,'REVIEW','timesheets',r.id,jsonb_build_object('command_action',p_action,'batch_id',p_batch_id,'before',r.record_data,'after',next_data));
  end loop;
  return n;
end $function$;
