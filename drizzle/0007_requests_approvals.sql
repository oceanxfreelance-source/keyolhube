-- Phase 3: purchase requests, configurable approval workflows, approval tasks, delegations,
-- document numbering.

create table number_sequences (
  org_id uuid not null references organisations(id) on delete cascade,
  doc_type text not null,
  year integer not null,
  next_value integer not null default 1,
  primary key (org_id, doc_type, year)
);

-- Next document number for the current organisation (row-locked, so no duplicates under concurrency).
create or replace function next_doc_number(p_doc_type text, p_year integer) returns integer
language plpgsql as $$
declare v integer;
begin
  insert into number_sequences (org_id, doc_type, year, next_value) values (app_org(), p_doc_type, p_year, 2)
    on conflict (org_id, doc_type, year) do update set next_value = number_sequences.next_value + 1
    returning next_value - 1 into v;
  return v;
end $$;

create table purchase_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  title text not null check (length(trim(title)) between 3 and 200),
  description text,
  department_id uuid,
  requester_member_id uuid not null,
  requested_by text not null references users(id),
  activity_code_id uuid,
  budget_line_id uuid,
  project_id uuid,
  category text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  required_date date,
  justification text,
  notes text,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  estimated_total numeric(18,2) not null default 0 check (estimated_total >= 0),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'under_review', 'awaiting_approval', 'changes_requested', 'approved', 'rejected', 'sent_to_procurement', 'in_procurement', 'completed', 'cancelled')),
  budget_exception boolean not null default false,
  workflow_id uuid,
  submitted_at timestamptz,
  approved_at timestamptz,
  committed_amount numeric(18,2) not null default 0 check (committed_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, number),
  unique (org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id),
  foreign key (org_id, requester_member_id) references organisation_members(org_id, id),
  foreign key (org_id, activity_code_id) references activity_codes(org_id, id),
  foreign key (org_id, budget_line_id) references budget_lines(org_id, id),
  foreign key (org_id, project_id) references projects(org_id, id)
);
create index purchase_requests_status_idx on purchase_requests (org_id, status);
create index purchase_requests_requester_idx on purchase_requests (org_id, requester_member_id);

create table purchase_request_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  request_id uuid not null,
  line_no integer not null check (line_no > 0),
  description text not null check (length(trim(description)) between 1 and 500),
  quantity numeric(18,3) not null check (quantity > 0),
  unit text not null default 'each',
  unit_price numeric(18,2) not null check (unit_price >= 0),
  total numeric(18,2) generated always as (round(quantity * unit_price, 2)) stored,
  unique (org_id, id),
  unique (request_id, line_no),
  foreign key (org_id, request_id) references purchase_requests(org_id, id) on delete cascade
);

create table request_events (
  id bigserial primary key,
  org_id uuid not null,
  request_id uuid not null,
  from_status text,
  to_status text not null,
  action text not null,
  actor_user_id text references users(id),
  comment text,
  at timestamptz not null default now(),
  foreign key (org_id, request_id) references purchase_requests(org_id, id) on delete cascade
);
create index request_events_request_idx on request_events (org_id, request_id, id);
create trigger request_events_no_update before update or delete on request_events for each row execute function audit_logs_immutable();

create table approval_workflows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 120),
  description text,
  priority integer not null default 100,
  active boolean not null default true,
  -- {minAmount, maxAmount, departmentIds[], activityCodeIds[], projectIds[], categories[], priorities[], budgetExceptionOnly}
  conditions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create table approval_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  workflow_id uuid not null,
  step_no integer not null check (step_no > 0),
  name text not null,
  mode text not null default 'any' check (mode in ('any', 'all')),
  -- {type: 'members'|'role'|'department_head'|'budget_owner', memberIds?, roleId?}
  assignee jsonb not null,
  escalate_after_hours integer check (escalate_after_hours is null or escalate_after_hours > 0),
  unique (workflow_id, step_no),
  foreign key (org_id, workflow_id) references approval_workflows(org_id, id) on delete cascade
);

alter table purchase_requests add foreign key (org_id, workflow_id) references approval_workflows(org_id, id);

create table approval_delegations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  from_member_id uuid not null,
  to_member_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  reason text,
  created_by text not null references users(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and from_member_id <> to_member_id),
  foreign key (org_id, from_member_id) references organisation_members(org_id, id),
  foreign key (org_id, to_member_id) references organisation_members(org_id, id)
);

create table approval_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  request_id uuid not null,
  round integer not null default 1,
  step_no integer not null,
  step_name text not null,
  mode text not null check (mode in ('any', 'all')),
  member_id uuid not null,
  via_delegation_from uuid,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'changes_requested', 'superseded')),
  comment text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (org_id, request_id) references purchase_requests(org_id, id) on delete cascade,
  foreign key (org_id, member_id) references organisation_members(org_id, id)
);
create index approval_tasks_member_idx on approval_tasks (org_id, member_id, status);
create index approval_tasks_request_idx on approval_tasks (org_id, request_id);

do $$
declare t text;
begin
  foreach t in array array['number_sequences', 'purchase_requests', 'purchase_request_items', 'request_events', 'approval_workflows',
                           'approval_steps', 'approval_delegations', 'approval_tasks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;

grant select, insert, update, delete on number_sequences, purchase_requests, purchase_request_items, approval_workflows, approval_steps,
  approval_delegations, approval_tasks to procure_app;
grant select, insert on request_events to procure_app;
grant usage, select on all sequences in schema public to procure_app;
grant execute on function next_doc_number(text, integer) to procure_app;
