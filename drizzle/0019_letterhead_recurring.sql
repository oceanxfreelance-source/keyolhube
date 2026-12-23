-- Official documents on the organisation's own letterhead, recurring salary deductions, and
-- automatic monthly payroll drafts.

-- Letterhead: an uploaded header (and optional footer) image, so letterheads with Dhivehi (Thaana)
-- text, emblems and colours print exactly as designed. Without an image, the logo, name and address
-- are used. Also the details printed on the letter to the bank.
create table org_letterhead (
  org_id uuid primary key references organisations(id) on delete cascade,
  header_file_id uuid references files(id),
  footer_file_id uuid references files(id),
  bank_letter_to text check (length(bank_letter_to) <= 300),
  debit_account text check (length(debit_account) <= 40),
  letter_ref_prefix text check (length(letter_ref_prefix) <= 60),
  prepared_title text not null default 'Prepared by' check (length(prepared_title) between 2 and 60),
  approved_title text not null default 'Approved by' check (length(approved_title) between 2 and 60),
  updated_at timestamptz not null default now()
);

-- Deductions that repeat every month (loan or advance repayments, union fees, housing...). They are
-- copied onto each payslip automatically between the start and end month.
create table employee_deductions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  name text not null check (length(trim(name)) between 2 and 80),
  amount numeric(18,2) not null check (amount > 0),
  start_month date not null check (extract(day from start_month) = 1),
  end_month date check (end_month is null or (extract(day from end_month) = 1 and end_month >= start_month)),
  active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade
);
create index employee_deductions_emp on employee_deductions(org_id, employee_id);

alter table payslips
  add column recurring_deductions jsonb not null default '[]'::jsonb check (jsonb_typeof(recurring_deductions) = 'array'),
  add column recurring_deductions_total numeric(18,2) not null default 0 check (recurring_deductions_total >= 0);

-- Automatic monthly draft: on this day of each month the payroll for the month is prepared in the
-- name of the person who switched it on (so that person still cannot approve it).
alter table payroll_settings
  add column auto_prepare_day int check (auto_prepare_day between 1 and 28),
  add column auto_prepare_user text references users(id);

do $$
declare t text;
begin
  foreach t in array array['org_letterhead', 'employee_deductions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on org_letterhead to procure_app;
grant select, insert, update on employee_deductions to procure_app;

-- For the daily scheduler: organisations with automatic payroll switched on. Runs with the owner's
-- rights so the scheduler can see across organisations, but returns only what it needs.
create or replace function due_auto_payrolls()
returns table (org_id uuid, slug text, time_zone text, auto_prepare_day int, user_id text)
language sql stable security definer set search_path = public as $$
  select o.id, o.slug, o.time_zone, s.auto_prepare_day, s.auto_prepare_user
  from payroll_settings s join organisations o on o.id = s.org_id
  where o.status = 'active' and s.auto_prepare_day is not null and s.auto_prepare_user is not null
$$;
revoke all on function due_auto_payrolls() from public;
grant execute on function due_auto_payrolls() to procure_app;
