-- HR, part 2: attendance, overtime and monthly payroll with Maldives Retirement Pension Scheme
-- contributions. Payslips keep a snapshot of everything used to calculate them, so a payslip
-- never changes after its payroll is approved, even if the employee record changes later.

-- ---------------------------------------------------------------- settings
create table payroll_settings (
  org_id uuid primary key references organisations(id) on delete cascade,
  pension_employee_rate numeric(5,2) not null default 7.00 check (pension_employee_rate between 0 and 100),
  pension_employer_rate numeric(5,2) not null default 7.00 check (pension_employer_rate between 0 and 100),
  overtime_rate_normal numeric(4,2) not null default 1.25 check (overtime_rate_normal between 1 and 5),
  overtime_rate_holiday numeric(4,2) not null default 1.50 check (overtime_rate_holiday between 1 and 5),
  standard_hours_month numeric(6,2) not null default 208.00 check (standard_hours_month between 40 and 400),
  work_start time not null default '08:00',
  late_after_minutes int not null default 15 check (late_after_minutes between 0 and 240),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- attendance
create table attendance_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  work_date date not null,
  status text not null check (status in ('present', 'late', 'half_day', 'absent', 'off')),
  check_in time,
  check_out time,
  overtime_hours numeric(5,2) not null default 0 check (overtime_hours between 0 and 24),
  overtime_holiday boolean not null default false,
  note text check (length(note) <= 500),
  source text not null default 'manual' check (source in ('self', 'manual')),
  recorded_by text not null references users(id),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (org_id, employee_id, work_date),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  check (check_out is null or check_in is null or check_out >= check_in)
);
create index attendance_records_date on attendance_records(org_id, work_date);

-- ---------------------------------------------------------------- payroll
create table payroll_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  run_no text not null,
  period_start date not null check (extract(day from period_start) = 1),
  status text not null default 'draft' check (status in ('draft', 'approved', 'paid', 'cancelled')),
  employees int not null default 0,
  gross numeric(18,2) not null default 0,
  deductions numeric(18,2) not null default 0,
  net numeric(18,2) not null default 0,
  pension_employee numeric(18,2) not null default 0,
  pension_employer numeric(18,2) not null default 0,
  notes text,
  prepared_by text not null references users(id),
  approved_by text references users(id),
  approved_at timestamptz,
  paid_by text references users(id),
  paid_at timestamptz,
  payment_reference text,
  cancelled_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, run_no)
);
create unique index payroll_runs_one_per_month on payroll_runs(org_id, period_start) where status <> 'cancelled';

create table payslips (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  run_id uuid not null,
  employee_id uuid not null,
  -- snapshot of the employee when calculated
  employee_no text not null,
  full_name text not null,
  job_title text,
  department text,
  nationality char(2) not null,
  bank_account_hint text,
  -- period
  calendar_days int not null,
  paid_days int not null,
  working_days int not null,
  -- earnings
  basic_salary numeric(18,2) not null,
  basic_pay numeric(18,2) not null,
  allowances jsonb not null default '[]',
  allowances_total numeric(18,2) not null default 0,
  overtime_hours numeric(6,2) not null default 0,
  overtime_holiday_hours numeric(6,2) not null default 0,
  overtime_pay numeric(18,2) not null default 0,
  other_earnings numeric(18,2) not null default 0 check (other_earnings >= 0),
  other_earnings_note text,
  -- days not paid
  unpaid_leave_days numeric(5,1) not null default 0,
  absent_days numeric(5,1) not null default 0,
  unpaid_deduction numeric(18,2) not null default 0,
  -- deductions
  pension_enrolled boolean not null,
  pensionable_pay numeric(18,2) not null default 0,
  pension_employee numeric(18,2) not null default 0,
  pension_employer numeric(18,2) not null default 0,
  tax_deduction numeric(18,2) not null default 0 check (tax_deduction >= 0),
  other_deductions numeric(18,2) not null default 0 check (other_deductions >= 0),
  other_deductions_note text,
  -- totals
  gross numeric(18,2) not null,
  total_deductions numeric(18,2) not null,
  net numeric(18,2) not null check (net >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, employee_id),
  foreign key (org_id, run_id) references payroll_runs(org_id, id) on delete cascade,
  foreign key (org_id, employee_id) references employees(org_id, id)
);
create index payslips_employee on payslips(org_id, employee_id);

-- Payslips change only while their payroll is a draft.
create or replace function payslip_guard() returns trigger language plpgsql as $$
declare v_status text;
begin
  select status into v_status from payroll_runs where id = coalesce(new.run_id, old.run_id);
  if v_status is distinct from 'draft' then
    raise exception 'This payroll is % and its payslips cannot change', v_status using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger payslip_guard before insert or update or delete on payslips for each row execute function payslip_guard();

-- Payroll states: draft -> approved -> paid, or cancelled from draft or approved. Never deleted.
-- The approver is someone other than the preparer, unless the owner switched payroll approval off.
create or replace function payroll_run_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payroll runs cannot be deleted; cancel them instead' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'A payroll starts as a draft' using errcode = 'check_violation'; end if;
    return new;
  end if;
  if old.status in ('paid', 'cancelled') then
    raise exception 'A % payroll cannot change', old.status using errcode = 'check_violation';
  end if;
  if old.period_start <> new.period_start or old.run_no <> new.run_no or old.prepared_by <> new.prepared_by then
    raise exception 'The payroll period cannot change' using errcode = 'check_violation';
  end if;
  if old.status = 'approved' and new.status not in ('approved', 'paid', 'cancelled') then
    raise exception 'An approved payroll can only be paid or cancelled' using errcode = 'check_violation';
  end if;
  if old.status = 'approved' and (new.gross <> old.gross or new.net <> old.net or new.deductions <> old.deductions or new.employees <> old.employees
      or new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at) then
    raise exception 'An approved payroll cannot be recalculated' using errcode = 'check_violation';
  end if;
  if new.status = 'approved' and old.status = 'draft' then
    if new.approved_by is null or new.approved_at is null then
      raise exception 'Record who approved the payroll' using errcode = 'check_violation';
    end if;
    if new.approved_by = new.prepared_by and approvals_required(new.org_id) then
      raise exception 'The person who prepared a payroll cannot approve it' using errcode = 'check_violation';
    end if;
  end if;
  if new.status = 'paid' and (new.paid_by is null or new.paid_at is null) then
    raise exception 'Record who marked the payroll paid' using errcode = 'check_violation';
  end if;
  if new.status = 'cancelled' and coalesce(length(trim(new.cancelled_reason)), 0) < 3 then
    raise exception 'Give a reason for cancelling the payroll' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger payroll_run_guard before insert or update or delete on payroll_runs for each row execute function payroll_run_guard();

-- Attendance in a month whose payroll is approved or paid is locked.
create or replace function attendance_lock_guard() returns trigger language plpgsql as $$
declare v_date date := coalesce(new.work_date, old.work_date);
begin
  if exists (select 1 from payroll_runs r where r.org_id = coalesce(new.org_id, old.org_id) and r.period_start = date_trunc('month', v_date)::date and r.status in ('approved', 'paid')) then
    raise exception 'Payroll for this month is approved, so its attendance is locked' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and old.work_date <> new.work_date then
    if exists (select 1 from payroll_runs r where r.org_id = old.org_id and r.period_start = date_trunc('month', old.work_date)::date and r.status in ('approved', 'paid')) then
      raise exception 'Payroll for this month is approved, so its attendance is locked' using errcode = 'check_violation';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger attendance_lock_guard before insert or update or delete on attendance_records for each row execute function attendance_lock_guard();

do $$
declare t text;
begin
  foreach t in array array['payroll_settings', 'attendance_records', 'payroll_runs', 'payslips'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on payroll_settings, payroll_runs to procure_app;
grant select, insert, update, delete on attendance_records, payslips to procure_app;

insert into payroll_settings (org_id) select id from organisations on conflict do nothing;

insert into permissions (key, module, description) values
  ('attendance.manage', 'Attendance', 'Record and correct attendance and overtime for anyone'),
  ('payroll.prepare', 'Payroll', 'Prepare monthly payroll and edit payslips'),
  ('payroll.approve', 'Payroll', 'Approve payroll and mark it paid'),
  ('reports.view', 'Reports', 'View HR reports'),
  ('departments.manage', 'Administration', 'Create and edit departments')
on conflict (key) do nothing;

insert into roles (org_id, key, name, description, is_system)
select id, 'payroll_officer', 'Payroll Officer', 'Prepares payroll; cannot approve their own run', true from organisations
on conflict (org_id, key) do nothing;

insert into role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, p.key from roles r join (values
  ('owner', 'attendance.manage'), ('owner', 'payroll.prepare'), ('owner', 'payroll.approve'),
  ('hr_manager', 'attendance.manage'), ('hr_manager', 'payroll.prepare'), ('hr_manager', 'departments.manage'), ('hr_manager', 'reports.view'), ('hr_manager', 'reports.export'), ('hr_manager', 'documents.manage'), ('hr_manager', 'audit.view'),
  ('payroll_officer', 'hr.view'), ('payroll_officer', 'hr.salary'), ('payroll_officer', 'attendance.manage'), ('payroll_officer', 'payroll.prepare'), ('payroll_officer', 'reports.view'), ('payroll_officer', 'reports.export'),
  ('manager', 'payroll.approve'), ('manager', 'reports.view'), ('manager', 'reports.export')
) as p(role_key, key) on p.role_key = r.key and r.is_system
join permissions pk on pk.key = p.key
on conflict do nothing;

insert into plan_features (plan_id, feature_key)
select p.id, f.k from plans p cross join (values ('attendance'), ('payroll'), ('reports'), ('departments'), ('documents'), ('audit_log'), ('hr')) as f(k)
on conflict do nothing;
