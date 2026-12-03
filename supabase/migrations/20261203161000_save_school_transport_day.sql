create function public.save_school_transport_day(
  p_org uuid, p_actor uuid, p_day date, p_school text, p_changes jsonb
)
returns integer language plpgsql security invoker set search_path = public as $$
declare
  change jsonb;
  v_route_id uuid;
  school text;
  changed integer := 0;
begin
  if p_day is null or nullif(btrim(p_school), '') is null
     or jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Choose a school, date, and daily route changes';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 200
     or (select count(distinct lower(item->>'routeId')) from jsonb_array_elements(p_changes) item)
        <> jsonb_array_length(p_changes) then
    raise exception 'Choose between 1 and 200 distinct daily routes';
  end if;

  -- Use the same service-day lock as individual saves and call-outs.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || ':' || p_day::text, 0));

  for change in select item from jsonb_array_elements(p_changes) item order by item->>'routeId' loop
    if coalesce(change->>'action', '') not in ('save', 'skip')
       or jsonb_typeof(change->'plan') is distinct from 'object' then
      raise exception 'Choose a pickup or no-pickup decision for each route';
    end if;

    v_route_id := (change->>'routeId')::uuid;
    select btrim(coalesce(stop.plan_data->>'school', route.record_data->>'school', ''))
      into school
      from public.transportation_routes route
      left join public.transportation_day_stops stop
        on stop.organization_id = route.organization_id and stop.route_id = route.id and stop.service_date = p_day
      where route.organization_id = p_org and route.id = v_route_id
      for update of route;
    if school is distinct from btrim(p_school) or
       (change->'plan' ? 'school' and btrim(change->'plan'->>'school') is distinct from school) then
      raise exception 'A route changed schools. Refresh before trying again';
    end if;

    changed := changed + public.save_transport_day_stop(
      p_org, p_actor, v_route_id, p_day, change->>'action', change->'plan', (change->>'expectedVersion')::integer
    );
  end loop;
  return changed;
end
$$;
revoke all on function public.save_school_transport_day(uuid, uuid, date, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_school_transport_day(uuid, uuid, date, text, jsonb) to service_role;
