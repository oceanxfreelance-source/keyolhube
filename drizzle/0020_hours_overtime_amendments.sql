-- Office hours and overtime rules, overtime rates per employee, and time amendment requests.

-- Official hours (e.g. 08:00 to 14:00) and when overtime starts. Overtime on a working day is the
-- time worked beyond overtime_after_hours; on a Friday, Saturday or public holiday every hour worked
-- is overtime. Less than overtime_min_minutes counts as nothing; the rest is rounded down to
-- overtime_round_minutes. With auto_overtime off, overtime is only what HR enters by hand.
alter table payroll_settings
  add column work_end time not null default '14:00',
  add column overtime_after_hours numeric(4,2) not null default 6 check (overtime_after_hours between 1 and 16),
  add column overtime_min_minutes int not null default 30 check (overtime_min_minutes between 0 and 240),
  add column overtime_round_minutes int not null default 15 check (overtime_round_minutes in (1, 5, 10, 15, 30, 60)),
  add column auto_overtime boolean not null default true;
alter table payroll_settings add constraint payroll_settings_hours check (work_end > work_start);

-- Overtime per employee: the organisation's rates, custom multipliers, a fixed hourly amount, or none.
alter table employees
  add column overtime_policy text not null default 'default' check (overtime_policy in ('default', 'custom', 'none')),
  add column overtime_rate_normal numeric(4,2) check (overtime_rate_normal between 1 and 5),
  add column overtime_rate_holiday numeric(4,2) check (overtime_rate_holiday between 1 and 5),
  add column overtime_hourly_amount numeric(18,2) check (overtime_hourly_amount > 0);
alter table employees add constraint employees_overtime_custom check (
  overtime_policy <> 'custom' or (overtime_rate_normal is not null and overtime_rate_holiday is not null));

-- Where an attendance record's overtime came from: calculated from check-in and check-out, or
-- entered by hand (which a later recalculation never overwrites).
alter table attendance_records add column overtime_source text not null default 'manual' check (overtime_source in ('auto', 'manual'));

-- The overtime basis used on each payslip, so later adjustments use the same rates.
alter table payslips
  add column overtime_policy text not null default 'default',
  add column overtime_hourly numeric(18,4),
  add column overtime_rate_normal numeric(4,2),
  add column overtime_rate_holiday numeric(4,2);

-- Time amendments: an employee asks for a check-in or check-out time to be corrected (forgot to
-- swipe, phone off, working outside the office). Their manager or HR approves or rejects it.
create table attendance_amendments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  work_date date not null,
  check_in time,
  check_out time,
  reason text not null check (length(trim(reason)) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  previous jsonb,
  requested_by text not null references users(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  check (check_in is not null or check_out is not null),
  check (check_out is null or check_in is null or check_out > check_in),
  check ((status in ('approved', 'rejected')) = (decided_by is not null)),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade
);
create index attendance_amendments_emp on attendance_amendments(org_id, employee_id, work_date);
create unique index attendance_amendments_one_pending on attendance_amendments(org_id, employee_id, work_date) where status = 'pending';
alter table attendance_amendments enable row level security;
create policy tenant_isolation on attendance_amendments for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update on attendance_amendments to procure_app;
