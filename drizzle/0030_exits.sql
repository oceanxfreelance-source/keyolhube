-- Paperless leaving: resignation (or a termination HR starts), acceptance, a clearance checklist
-- (handover, property return, money owed, exit interview), and completion, which records the leaving
-- on the employee. One open exit per employee.
create table exits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  kind text not null check (kind in ('resignation', 'termination', 'contract_end', 'retirement')),
  status text not null default 'requested' check (status in ('requested', 'in_progress', 'completed', 'withdrawn', 'declined')),
  proposed_last_day date not null,
  last_working_day date,
  reason text not null check (length(reason) between 3 and 2000),
  submitted_by text not null references users(id),
  submitted_at timestamptz not null default now(),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 500),
  interview jsonb,
  interview_at timestamptz,
  completed_by text references users(id),
  completed_at timestamptz,
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  check (status not in ('in_progress', 'completed') or last_working_day is not null)
);
create unique index exits_one_open on exits(org_id, employee_id) where status in ('requested', 'in_progress');
create index exits_status on exits(org_id, status, submitted_at desc);

create table exit_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  exit_id uuid not null references exits(id) on delete cascade,
  area text not null check (area in ('handover', 'property', 'money', 'hr')),
  title text not null check (length(title) between 2 and 120),
  owner text not null check (owner in ('manager', 'hr', 'payroll')),
  sort integer not null default 0,
  done_by text references users(id),
  done_at timestamptz,
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
create index exit_tasks_exit on exit_tasks(org_id, exit_id, sort);

alter table exits enable row level security;
create policy tenant_isolation on exits for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update on exits to procure_app;
alter table exit_tasks enable row level security;
create policy tenant_isolation on exit_tasks for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update, delete on exit_tasks to procure_app;
