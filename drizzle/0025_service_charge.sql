-- Service charge distribution (resorts, guest houses, restaurants). Each month HR enters the service
-- charge collected and how to share it: by days worked (attendance) or days employed, equally or by
-- points per person. Shares are worked out to the laari with nothing lost to rounding, approved by a
-- second person, and paid on that month's payslips. Not pensionable.
alter table employees add column service_charge_points numeric(4,2) not null default 1 check (service_charge_points between 0 and 10);

create table service_charge_months (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  period_start date not null check (extract(day from period_start) = 1),
  amount numeric(18,2) not null check (amount > 0),
  basis text not null check (basis in ('attendance', 'employed')),
  weighting text not null check (weighting in ('equal', 'points')),
  include_paid_leave boolean not null default true,
  min_days int not null default 0 check (min_days between 0 and 31),
  exclude_probation boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'approved', 'cancelled')),
  distributed numeric(18,2) not null default 0,
  people int not null default 0,
  notes text check (length(notes) <= 1000),
  prepared_by text not null references users(id),
  approved_by text references users(id),
  approved_at timestamptz,
  cancelled_reason text check (length(cancelled_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);
create unique index service_charge_one_live on service_charge_months(org_id, period_start) where status <> 'cancelled';

create table service_charge_shares (
  org_id uuid not null references organisations(id) on delete cascade,
  month_id uuid not null,
  employee_id uuid not null,
  days numeric(5,1) not null default 0 check (days >= 0),
  points numeric(4,2) not null default 0 check (points >= 0),
  amount numeric(18,2) not null default 0 check (amount >= 0),
  excluded_reason text check (length(excluded_reason) <= 200),
  primary key (month_id, employee_id),
  foreign key (org_id, month_id) references service_charge_months(org_id, id) on delete cascade,
  foreign key (org_id, employee_id) references employees(org_id, id)
);

create or replace function service_charge_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Service charge months cannot be deleted; cancel them instead' using errcode = 'check_violation'; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'A service charge month starts as a draft' using errcode = 'check_violation'; end if;
    return new;
  end if;
  if old.status = 'cancelled' then raise exception 'A cancelled service charge month cannot change' using errcode = 'check_violation'; end if;
  if old.period_start <> new.period_start or old.prepared_by <> new.prepared_by then
    raise exception 'The service charge month cannot change' using errcode = 'check_violation';
  end if;
  if old.status = 'approved' and (new.status <> 'cancelled' or new.amount <> old.amount or new.distributed <> old.distributed) then
    raise exception 'An approved service charge is locked' using errcode = 'check_violation';
  end if;
  if new.status = 'approved' and old.status = 'draft' then
    if new.approved_by is null or new.approved_at is null then raise exception 'Record who approved the service charge' using errcode = 'check_violation'; end if;
    if new.approved_by = new.prepared_by and approvals_required(new.org_id) then
      raise exception 'The person who prepared the service charge cannot approve it' using errcode = 'check_violation';
    end if;
    if new.distributed <> new.amount then raise exception 'The shares must add up to the amount' using errcode = 'check_violation'; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger service_charge_guard before insert or update or delete on service_charge_months for each row execute function service_charge_guard();

-- Shares change only while their month is a draft.
create or replace function service_charge_share_guard() returns trigger language plpgsql as $$
declare v_status text;
begin
  select status into v_status from service_charge_months where id = coalesce(new.month_id, old.month_id);
  if v_status is distinct from 'draft' then
    raise exception 'This service charge is % and its shares cannot change', v_status using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end $$;
create trigger service_charge_share_guard before insert or update or delete on service_charge_shares for each row execute function service_charge_share_guard();

alter table payslips add column service_charge numeric(18,2) not null default 0 check (service_charge >= 0);

do $$
declare t text;
begin
  foreach t in array array['service_charge_months', 'service_charge_shares'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on service_charge_months to procure_app;
grant select, insert, update, delete on service_charge_shares to procure_app;
