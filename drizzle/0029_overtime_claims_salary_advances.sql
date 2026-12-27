-- Paperless pay requests.
-- Overtime claims: an employee claims extra hours worked on a day; their supervisor or HR approves and
-- the approved hours are written onto that day's attendance, which payroll already pays.
create table overtime_claims (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  work_date date not null,
  hours numeric(4,2) not null check (hours > 0 and hours <= 16),
  reason text not null check (length(reason) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  approved_hours numeric(4,2) check (approved_hours > 0 and approved_hours <= 16),
  requested_by text not null references users(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  check (status <> 'approved' or approved_hours is not null)
);
create unique index overtime_claims_one_open on overtime_claims(org_id, employee_id, work_date) where status in ('pending', 'approved');
create index overtime_claims_status on overtime_claims(org_id, status, created_at desc);

-- Salary advances: approved advances are repaid by monthly deductions on the coming payslips.
create table salary_advances (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  amount numeric(18,2) not null check (amount > 0),
  months integer not null check (months between 1 and 12),
  reason text not null check (length(reason) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  first_month date check (extract(day from first_month) = 1),
  requested_by text not null references users(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  check (status <> 'approved' or first_month is not null)
);
create index salary_advances_status on salary_advances(org_id, status, created_at desc);
create index salary_advances_employee on salary_advances(org_id, employee_id, created_at desc);

-- The repayment deductions point back to their advance.
alter table employee_deductions add column advance_id uuid references salary_advances(id);

alter table overtime_claims enable row level security;
create policy tenant_isolation on overtime_claims for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update on overtime_claims to procure_app;
alter table salary_advances enable row level security;
create policy tenant_isolation on salary_advances for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update on salary_advances to procure_app;
