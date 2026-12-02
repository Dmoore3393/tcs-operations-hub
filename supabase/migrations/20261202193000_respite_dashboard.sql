create table public.respite_access (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  primary key (organization_id, user_id)
);

insert into public.respite_access (organization_id, user_id)
select organization_id, user_id from public.staff_access
where is_active and role = 'Owner / Admin'
  and lower(trim(full_name)) in ('danielle moore', 'jennifer thomason')
  and organization_id in (
    select organization_id from public.staff_access
    where is_active and role = 'Owner / Admin'
      and lower(trim(full_name)) in ('danielle moore', 'jennifer thomason')
    group by organization_id
    having count(*) = 2 and count(distinct lower(trim(full_name))) = 2
  );

create table public.respite_children (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  hub_child_id uuid references public.children(id) on delete set null,
  name text not null check (length(trim(name)) between 1 and 120),
  created_by uuid not null references auth.users(id),
  unique (organization_id, id),
  unique (organization_id, hub_child_id)
);
create unique index respite_unique_standalone_name on public.respite_children (organization_id, lower(name)) where hub_child_id is null;

insert into public.respite_children (organization_id, hub_child_id, name, created_by)
select c.organization_id, c.id, concat_ws(' ', c.first_name, c.last_name), a.user_id
from public.children c
join public.respite_access a on a.organization_id = c.organization_id
join public.staff_access s on s.user_id = a.user_id and s.organization_id = a.organization_id
where lower(trim(s.full_name)) = 'danielle moore'
  and c.enrollment_status = 'Active'
  and lower(trim(c.record_data->>'subsidy')) = 'respite'
  and (c.first_name, c.last_name) in (('Kailani', 'Santiago Gomes'), ('Dogie', 'Thomason'));

create table public.respite_allocations (
  organization_id uuid not null,
  child_id uuid not null,
  provider text not null check (provider in ('maxim', 'rcc')),
  month date not null check (extract(day from month) = 1),
  minutes integer not null check (minutes between 0 and 44640),
  updated_by uuid not null references auth.users(id),
  primary key (organization_id, month, provider, child_id),
  foreign key (organization_id, child_id) references public.respite_children (organization_id, id)
);

create table public.respite_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  child_id uuid not null,
  provider text not null check (provider in ('maxim', 'rcc')),
  day date not null,
  end_day date check (end_day between day and day + 1),
  clock_in time not null,
  clock_out time,
  verified boolean not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  check ((end_day is null) = (clock_out is null)),
  check (clock_out is not null or not verified),
  check (timezone('America/Los_Angeles', end_day + clock_out) > timezone('America/Los_Angeles', day + clock_in)),
  foreign key (organization_id, child_id) references public.respite_children (organization_id, id)
);
create index respite_sessions_month on public.respite_sessions (organization_id, day, id);
create unique index respite_one_open_session on public.respite_sessions (organization_id, child_id, provider) where clock_out is null;
create index respite_sessions_child on public.respite_sessions (organization_id, child_id);

create table public.respite_rcc_submissions (
  organization_id uuid not null references public.organizations(id),
  month date not null check (extract(day from month) = 1),
  revision text not null,
  prepared_at timestamptz not null default now(),
  prepared_by uuid not null references auth.users(id),
  emailed_on date,
  emailed_by uuid references auth.users(id),
  primary key (organization_id, month, revision)
);

alter table public.respite_access enable row level security;
alter table public.respite_children enable row level security;
alter table public.respite_allocations enable row level security;
alter table public.respite_sessions enable row level security;
alter table public.respite_rcc_submissions enable row level security;
revoke all on public.respite_access, public.respite_children, public.respite_allocations, public.respite_sessions, public.respite_rcc_submissions from public, anon, authenticated;
grant select on public.respite_access to service_role;
grant select, insert on public.respite_children to service_role;
grant select, insert, update on public.respite_allocations, public.respite_sessions, public.respite_rcc_submissions to service_role;
