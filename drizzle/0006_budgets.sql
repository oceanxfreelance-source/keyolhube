-- Phase 2: financial years, activity codes, projects, cost centres, budget lines, revisions,
-- transfers and the append-only budget ledger.
create extension if not exists btree_gist;

create table financial_years (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  start_date date not null,
  end_date date not null,
  status text not null default 'planning' check (status in ('planning', 'open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date > start_date),
  unique (org_id, label),
  unique (org_id, id),
  exclude using gist (org_id with =, daterange(start_date, end_date, '[]') with &&)
);

create table budget_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null, name text not null,
  unique (org_id, code), unique (org_id, id)
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (length(trim(code)) between 1 and 40),
  name text not null check (length(trim(name)) between 1 and 160),
  description text,
  department_id uuid,
  start_date date, end_date date,
  status text not null default 'active' check (status in ('active', 'on_hold', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code), unique (org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table cost_centres (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null, name text not null, department_id uuid, active boolean not null default true,
  unique (org_id, code), unique (org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id)
);

create table activity_codes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (length(trim(code)) between 1 and 40),
  name text not null check (length(trim(name)) between 1 and 160),
  description text,
  parent_id uuid,
  department_id uuid,
  category_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code), unique (org_id, id),
  foreign key (org_id, parent_id) references activity_codes(org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id),
  foreign key (org_id, category_id) references budget_categories(org_id, id)
);

create table budget_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  financial_year_id uuid not null,
  activity_code_id uuid not null,
  department_id uuid,
  project_id uuid,
  cost_centre_id uuid,
  owner_member_id uuid,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  original_amount numeric(18,2) not null check (original_amount >= 0),
  control_mode text not null default 'warn' check (control_mode in ('warn', 'block')),
  status text not null default 'open' check (status in ('open', 'frozen', 'closed')),
  notes text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, financial_year_id) references financial_years(org_id, id),
  foreign key (org_id, activity_code_id) references activity_codes(org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id),
  foreign key (org_id, project_id) references projects(org_id, id),
  foreign key (org_id, cost_centre_id) references cost_centres(org_id, id),
  foreign key (org_id, owner_member_id) references organisation_members(org_id, id)
);
create unique index budget_lines_unique on budget_lines (org_id, financial_year_id, activity_code_id,
  coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(cost_centre_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table budget_adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  budget_line_id uuid not null,
  kind text not null check (kind in ('revision', 'supplementary')),
  amount numeric(18,2) not null check (amount <> 0),
  reason text not null check (length(trim(reason)) >= 5),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by text not null references users(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_comment text,
  created_at timestamptz not null default now(),
  check (kind <> 'supplementary' or amount > 0),
  foreign key (org_id, budget_line_id) references budget_lines(org_id, id)
);

create table budget_transfers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  from_line_id uuid not null,
  to_line_id uuid not null,
  amount numeric(18,2) not null check (amount > 0),
  reason text not null check (length(trim(reason)) >= 5),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by text not null references users(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decision_comment text,
  created_at timestamptz not null default now(),
  check (from_line_id <> to_line_id),
  foreign key (org_id, from_line_id) references budget_lines(org_id, id),
  foreign key (org_id, to_line_id) references budget_lines(org_id, id)
);

-- The ledger: every movement on a budget line. Signed amounts:
--   allocation/revision/supplementary/transfer_in: + (revision may be -), transfer_out: -
--   commitment: + (approved purchases), commitment_release: - (when expenditure is recognised or a purchase is cancelled)
--   expenditure: + (recognised spending), payment: + (payments recorded against expenditure)
create table budget_ledger (
  seq bigserial primary key,
  org_id uuid not null references organisations(id) on delete cascade,
  budget_line_id uuid not null,
  entry_type text not null check (entry_type in ('allocation', 'revision', 'supplementary', 'transfer_in', 'transfer_out', 'commitment', 'commitment_release', 'expenditure', 'payment')),
  amount numeric(18,2) not null,
  source_type text not null,
  source_id uuid,
  memo text,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  foreign key (org_id, budget_line_id) references budget_lines(org_id, id),
  check (
    (entry_type in ('allocation', 'supplementary', 'transfer_in', 'commitment', 'expenditure', 'payment') and amount >= 0)
    or (entry_type in ('transfer_out', 'commitment_release') and amount <= 0)
    or entry_type = 'revision'
  )
);
create index budget_ledger_line_idx on budget_ledger (org_id, budget_line_id);
create index budget_ledger_source_idx on budget_ledger (org_id, source_type, source_id);
create trigger budget_ledger_no_update before update or delete on budget_ledger for each row execute function audit_logs_immutable();

-- Balances per line, computed from the ledger. security_invoker: row-level security of the caller applies.
create view budget_line_balances with (security_invoker = true) as
select l.id as budget_line_id, l.org_id,
  coalesce(sum(e.amount) filter (where e.entry_type in ('allocation', 'revision', 'supplementary', 'transfer_in', 'transfer_out')), 0)::numeric(18,2) as allocation,
  coalesce(sum(e.amount) filter (where e.entry_type in ('commitment', 'commitment_release')), 0)::numeric(18,2) as commitment,
  coalesce(sum(e.amount) filter (where e.entry_type = 'expenditure'), 0)::numeric(18,2) as expenditure,
  coalesce(sum(e.amount) filter (where e.entry_type = 'payment'), 0)::numeric(18,2) as paid
from budget_lines l left join budget_ledger e on e.budget_line_id = l.id and e.org_id = l.org_id
group by l.id, l.org_id;

do $$
declare t text;
begin
  foreach t in array array['financial_years', 'budget_categories', 'projects', 'cost_centres', 'activity_codes', 'budget_lines',
                           'budget_adjustments', 'budget_transfers', 'budget_ledger'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;

grant select, insert, update, delete on financial_years, budget_categories, projects, cost_centres, activity_codes, budget_lines,
  budget_adjustments, budget_transfers to procure_app;
grant select, insert on budget_ledger to procure_app;
grant select on budget_line_balances to procure_app;
grant usage, select on all sequences in schema public to procure_app;
