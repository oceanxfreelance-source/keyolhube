-- Shift rosters, for workplaces that do not run on one fixed office time: resorts and guest houses
-- (24/7 front office, F&B, security), fitness and recreation centres (early and late opening),
-- councils (ferry, waste, security and weekend duty).
--
-- Shifts are defined once (code, start, end, unpaid break). A roster gives each employee, per day,
-- a shift or an off day. On a rostered day, lateness, early leave and overtime follow the shift;
-- an off day replaces Friday as their rest day. Days with no roster entry follow the office hours.
create table shifts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9]{1,4}$'),
  name text not null check (length(trim(name)) between 2 and 60),
  start_time time not null,
  end_time time not null,
  break_minutes int not null default 0 check (break_minutes between 0 and 600),
  color text not null default 'blue' check (color in ('blue', 'green', 'amber', 'violet', 'rose', 'slate')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, code),
  -- end before start means the shift runs past midnight (e.g. 22:00 to 06:00).
  check (end_time <> start_time)
);

create table roster_entries (
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  work_date date not null,
  shift_id uuid,
  note text check (length(note) <= 200),
  updated_by text not null references users(id),
  updated_at timestamptz not null default now(),
  primary key (org_id, employee_id, work_date),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  -- No shift = rostered off.
  foreign key (org_id, shift_id) references shifts(org_id, id)
);
create index roster_entries_date on roster_entries(org_id, work_date);

-- Overnight shifts: the check-out falls on the next calendar day.
alter table attendance_records add column overnight boolean not null default false;
alter table attendance_records drop constraint attendance_records_check;
alter table attendance_records add constraint attendance_records_times check (check_out is null or check_in is null or overnight or check_out >= check_in);

do $$
declare t text;
begin
  foreach t in array array['shifts', 'roster_entries'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on shifts to procure_app;
grant select, insert, update, delete on roster_entries to procure_app;
