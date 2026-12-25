-- Final settlement when an employee leaves: what they are owed (salary for the last month, unused
-- annual leave, notice pay, other earnings) less what they owe (pension, outstanding loan balances,
-- other deductions). Draft -> approved -> paid, or cancelled. Never deleted. The approver is someone
-- other than the preparer, unless the owner switched approvals off. An approved settlement is locked.
create table final_settlements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  last_working_day date not null,
  reason text not null check (length(trim(reason)) between 3 and 1000),
  status text not null default 'draft' check (status in ('draft', 'approved', 'paid', 'cancelled')),
  -- Whether the last month's salary is paid here (then the monthly payroll leaves them out).
  includes_final_salary boolean not null default false,
  notice_days_in_lieu numeric(6,1) not null default 0 check (notice_days_in_lieu between 0 and 365),
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  total_earnings numeric(18,2) not null default 0 check (total_earnings >= 0),
  total_deductions numeric(18,2) not null default 0 check (total_deductions >= 0),
  net numeric(18,2) not null default 0,
  employer_pension numeric(18,2) not null default 0 check (employer_pension >= 0),
  notes text check (length(notes) <= 2000),
  prepared_by text not null references users(id),
  approved_by text references users(id),
  approved_at timestamptz,
  paid_by text references users(id),
  paid_at timestamptz,
  payment_reference text check (length(payment_reference) <= 120),
  cancelled_reason text check (length(cancelled_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  check (net = total_earnings - total_deductions),
  check (status <> 'paid' or (paid_at is not null and payment_reference is not null)),
  foreign key (org_id, employee_id) references employees(org_id, id)
);
-- One live settlement per employee.
create unique index final_settlements_one_live on final_settlements(org_id, employee_id) where status <> 'cancelled';

create or replace function final_settlement_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Settlements cannot be deleted; cancel them instead' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'A settlement starts as a draft' using errcode = 'check_violation'; end if;
    return new;
  end if;
  if old.status in ('paid', 'cancelled') then
    raise exception 'A % settlement cannot change', old.status using errcode = 'check_violation';
  end if;
  if old.employee_id <> new.employee_id or old.prepared_by <> new.prepared_by then
    raise exception 'The settlement employee cannot change' using errcode = 'check_violation';
  end if;
  if old.status = 'approved' and (new.status not in ('approved', 'paid', 'cancelled') or new.lines <> old.lines or new.net <> old.net
      or new.last_working_day <> old.last_working_day or new.includes_final_salary <> old.includes_final_salary
      or new.approved_by is distinct from old.approved_by) then
    raise exception 'An approved settlement is locked' using errcode = 'check_violation';
  end if;
  if old.status = 'draft' and new.status = 'paid' then
    raise exception 'Approve the settlement before marking it paid' using errcode = 'check_violation';
  end if;
  if new.status = 'approved' and old.status = 'draft' then
    if new.approved_by is null or new.approved_at is null then
      raise exception 'Record who approved the settlement' using errcode = 'check_violation';
    end if;
    if new.approved_by = new.prepared_by and approvals_required(new.org_id) then
      raise exception 'The person who prepared a settlement cannot approve it' using errcode = 'check_violation';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger final_settlement_guard before insert or update or delete on final_settlements
  for each row execute function final_settlement_guard();

alter table final_settlements enable row level security;
create policy tenant_isolation on final_settlements for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update on final_settlements to procure_app;
