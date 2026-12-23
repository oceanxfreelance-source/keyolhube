-- HR, part 1: employee records, recurring allowances, leave types, public holidays, leave
-- requests and balance adjustments. Both editions. Bank details are encrypted by the application
-- before they reach the database. Leave decisions and adjustments are recorded permanently.

create table employees (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_no text not null check (employee_no ~ '^[A-Z0-9][A-Z0-9_-]{0,29}$'),
  member_id uuid,
  full_name text not null check (length(trim(full_name)) between 2 and 160),
  preferred_name text,
  gender text check (gender in ('female', 'male')),
  date_of_birth date,
  nationality char(2) not null default 'MV',
  national_id text,
  passport_no text,
  passport_expiry date,
  work_permit_no text,
  work_permit_expiry date,
  visa_expiry date,
  email text,
  phone text,
  address text,
  emergency_contact text,
  emergency_phone text,
  department_id uuid,
  job_title text,
  manager_id uuid,
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'contract', 'part_time', 'intern', 'casual')),
  join_date date not null,
  probation_end date,
  contract_end date,
  status text not null default 'active' check (status in ('active', 'on_notice', 'terminated')),
  termination_date date,
  termination_reason text,
  basic_salary numeric(18,2) not null default 0 check (basic_salary >= 0),
  pension_enrolled boolean not null default true,
  bank_details_enc text,
  bank_account_hint text,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, employee_no),
  unique (org_id, id),
  foreign key (org_id, member_id) references organisation_members(org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id),
  foreign key (org_id, manager_id) references employees(org_id, id),
  check (manager_id is null or manager_id <> id),
  check (probation_end is null or probation_end >= join_date),
  check (contract_end is null or contract_end >= join_date),
  check ((status = 'terminated') = (termination_date is not null)),
  check (status <> 'terminated' or length(trim(coalesce(termination_reason, ''))) >= 3)
);
create unique index employees_one_per_member on employees (org_id, member_id) where member_id is not null;
create index employees_department_idx on employees (org_id, department_id);

create table employee_allowances (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  name text not null check (length(trim(name)) between 2 and 80),
  amount numeric(18,2) not null check (amount > 0),
  pensionable boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade
);

create table leave_types (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9_]{1,16}$'),
  name text not null check (length(trim(name)) between 2 and 80),
  days_per_year numeric(5,1) not null check (days_per_year between 0 and 366),
  paid boolean not null default true,
  requires_document boolean not null default false,
  min_service_months integer not null default 0 check (min_service_months between 0 and 120),
  gender text check (gender in ('female', 'male')),
  active boolean not null default true,
  sort_order integer not null default 0,
  unique (org_id, code),
  unique (org_id, id)
);

create table public_holidays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  holiday_date date not null,
  name text not null check (length(trim(name)) between 2 and 80),
  unique (org_id, holiday_date)
);

create table leave_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  leave_type_id uuid not null,
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null check (days > 0),
  reason text check (reason is null or length(reason) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by text not null references users(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id),
  foreign key (org_id, leave_type_id) references leave_types(org_id, id),
  check (end_date >= start_date),
  check ((status in ('approved', 'rejected')) = (decided_by is not null)),
  check (status <> 'rejected' or length(trim(coalesce(decision_note, ''))) >= 3)
);
create index leave_requests_employee_idx on leave_requests (org_id, employee_id, start_date);

create table leave_adjustments (
  id bigserial primary key,
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  leave_type_id uuid not null,
  year integer not null check (year between 2000 and 2100),
  days numeric(5,1) not null check (days <> 0),
  reason text not null check (length(trim(reason)) >= 3),
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id),
  foreign key (org_id, leave_type_id) references leave_types(org_id, id)
);

-- Leave rules the screens cannot bypass: no overlapping leave, nobody decides their own leave,
-- a decided request only moves to cancelled, and decisions are never rewritten.
create or replace function leave_request_guard() returns trigger language plpgsql as $$
declare v_user text;
begin
  if tg_op = 'DELETE' then
    raise exception 'Leave requests cannot be deleted; cancel them instead' using errcode = 'check_violation';
  end if;
  if new.status in ('pending', 'approved') and exists (
    select 1 from leave_requests l where l.org_id = new.org_id and l.employee_id = new.employee_id and l.id <> new.id
      and l.status in ('pending', 'approved') and daterange(l.start_date, l.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')) then
    raise exception 'This leave overlaps another leave request for the same employee' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if old.status in ('rejected', 'cancelled') then
      raise exception 'A rejected or cancelled leave request cannot change' using errcode = 'check_violation';
    end if;
    if old.status = 'approved' and new.status <> 'cancelled' then
      raise exception 'Approved leave can only be cancelled' using errcode = 'check_violation';
    end if;
    if old.employee_id <> new.employee_id or old.leave_type_id <> new.leave_type_id or old.start_date <> new.start_date or old.end_date <> new.end_date or old.days <> new.days then
      raise exception 'Leave dates and type cannot be edited; cancel and request again' using errcode = 'check_violation';
    end if;
    if old.status = 'approved' and (new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at) then
      raise exception 'A leave decision cannot be rewritten' using errcode = 'check_violation';
    end if;
  end if;
  if new.decided_by is not null and (tg_op = 'INSERT' or old.decided_by is null) then
    select m.user_id into v_user from employees e join organisation_members m on m.id = e.member_id where e.id = new.employee_id;
    if v_user is not null and v_user = new.decided_by then
      raise exception 'You cannot approve or reject your own leave' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger leave_request_guard before insert or update or delete on leave_requests for each row execute function leave_request_guard();

do $$
declare t text;
begin
  foreach t in array array['employees', 'employee_allowances', 'leave_types', 'public_holidays', 'leave_requests', 'leave_adjustments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on employees, employee_allowances, leave_types, leave_requests to procure_app;
grant select, insert, update, delete on public_holidays to procure_app;
grant select, insert on leave_adjustments to procure_app;
grant usage on sequence leave_adjustments_id_seq to procure_app;

-- Default leave types for every organisation (Maldives Employment Act; editable).
insert into leave_types (org_id, code, name, days_per_year, paid, requires_document, min_service_months, gender, sort_order)
select o.id, v.code, v.name, v.days, v.paid, v.doc, v.months, v.gender, v.sort from organisations o cross join (values
  ('ANNUAL', 'Annual leave', 30.0, true, false, 12, null, 1),
  ('SICK', 'Sick leave', 30.0, true, true, 0, null, 2),
  ('FAMILY', 'Family responsibility leave', 10.0, true, false, 0, null, 3),
  ('MATERNITY', 'Maternity leave', 60.0, true, true, 0, 'female', 4),
  ('PATERNITY', 'Paternity leave', 3.0, true, false, 0, 'male', 5),
  ('UNPAID', 'Unpaid leave', 0.0, false, false, 0, null, 6)
) as v(code, name, days, paid, doc, months, gender, sort)
on conflict do nothing;

insert into permissions (key, module, description) values
  ('hr.view', 'HR', 'View employee records'),
  ('hr.manage', 'HR', 'Add and edit employees and their documents'),
  ('hr.salary', 'HR', 'View and edit salaries and bank details'),
  ('leave.approve', 'HR', 'Approve or reject leave for anyone'),
  ('leave.manage', 'HR', 'Manage leave types, holidays and balance adjustments')
on conflict (key) do nothing;

-- An HR manager role for every existing organisation, and grants for existing system roles.
insert into roles (org_id, key, name, description, is_system)
select id, 'hr_manager', 'HR Manager', 'Employee records, leave and payroll', true from organisations
on conflict (org_id, key) do nothing;

insert into role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, p.key from roles r join (values
  ('owner', 'hr.view'), ('owner', 'hr.manage'), ('owner', 'hr.salary'), ('owner', 'leave.approve'), ('owner', 'leave.manage'),
  ('hr_manager', 'hr.view'), ('hr_manager', 'hr.manage'), ('hr_manager', 'hr.salary'), ('hr_manager', 'leave.approve'), ('hr_manager', 'leave.manage'), ('hr_manager', 'members.view'),
  ('manager', 'hr.view'), ('manager', 'leave.approve')
) as p(role_key, key) on p.role_key = r.key and r.is_system
on conflict do nothing;

insert into plan_features (plan_id, feature_key)
select id, 'hr' from plans
on conflict do nothing;
