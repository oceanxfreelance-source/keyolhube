-- Phase 6: supplier invoices with three-way matching, and payment records (Business Edition only).
-- OceanX records payments made elsewhere (bank, cheque); it never moves money.

-- Reversals (a voided payment, a cancelled invoice) are negative entries of the same type, marked by source_type.
do $$
declare c text;
begin
  select conname into c from pg_constraint where conrelid = 'budget_ledger'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%transfer_out%commitment_release%';
  execute format('alter table budget_ledger drop constraint %I', c);
end $$;
alter table budget_ledger add constraint budget_ledger_sign check (
  (entry_type in ('allocation', 'supplementary', 'transfer_in', 'commitment') and amount >= 0)
  or (entry_type in ('expenditure', 'payment') and (amount >= 0 or source_type like '%\_reversal'))
  or (entry_type in ('transfer_out', 'commitment_release') and amount <= 0)
  or entry_type = 'revision'
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  supplier_invoice_no text not null check (length(trim(supplier_invoice_no)) between 1 and 80),
  supplier_id uuid not null,
  po_id uuid not null,
  request_id uuid not null,
  invoice_date date not null,
  due_date date,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(18,2) not null check (subtotal >= 0),
  tax_amount numeric(18,2) not null default 0 check (tax_amount >= 0),
  total numeric(18,2) generated always as (subtotal + tax_amount) stored,
  status text not null default 'received' check (status in ('received', 'approved', 'partially_paid', 'paid', 'rejected', 'cancelled')),
  match_status text not null check (match_status in ('matched', 'discrepancy')),
  match_issues jsonb not null default '[]'::jsonb,
  override_reason text,
  notes text,
  entered_by text not null references users(id),
  approved_by text references users(id),
  approved_at timestamptz,
  rejected_reason text,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, number),
  unique (org_id, id),
  check (approved_by is null or approved_by <> entered_by),
  check (match_status = 'matched' or approved_by is null or length(trim(coalesce(override_reason, ''))) >= 10),
  foreign key (org_id, supplier_id) references suppliers(org_id, id),
  foreign key (org_id, po_id) references purchase_orders(org_id, id),
  foreign key (org_id, request_id) references purchase_requests(org_id, id)
);
-- The same supplier invoice cannot be entered twice (unless the earlier one was cancelled).
create unique index invoices_no_duplicates on invoices (org_id, supplier_id, lower(supplier_invoice_no)) where status <> 'cancelled';
create index invoices_po_idx on invoices (org_id, po_id);

create table invoice_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  invoice_id uuid not null,
  line_no integer not null check (line_no > 0),
  po_line_id uuid,
  description text not null,
  quantity numeric(18,3) not null check (quantity > 0),
  unit_price numeric(18,2) not null check (unit_price >= 0),
  total numeric(18,2) generated always as (round(quantity * unit_price, 2)) stored,
  unique (invoice_id, line_no),
  foreign key (org_id, invoice_id) references invoices(org_id, id) on delete cascade,
  foreign key (org_id, po_line_id) references po_lines(org_id, id)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  invoice_id uuid not null,
  amount numeric(18,2) not null check (amount > 0),
  paid_on date not null,
  method text not null check (method in ('bank_transfer', 'cheque', 'cash', 'card', 'other')),
  reference text,
  notes text,
  status text not null default 'recorded' check (status in ('recorded', 'voided')),
  void_reason text,
  recorded_by text not null references users(id),
  voided_by text references users(id),
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, number),
  check (status = 'recorded' or length(trim(coalesce(void_reason, ''))) >= 3),
  foreign key (org_id, invoice_id) references invoices(org_id, id)
);
create index payments_invoice_idx on payments (org_id, invoice_id);

create or replace function business_only_guard() returns trigger language plpgsql as $$
begin
  if org_type(new.org_id) = 'council' then
    raise exception '% are not available to councils (official documents are issued and paid in VIYA)', replace(tg_table_name, '_', ' ') using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger invoices_business_only before insert or update on invoices for each row execute function business_only_guard();
create trigger payments_business_only before insert or update on payments for each row execute function business_only_guard();

do $$
declare t text;
begin
  foreach t in array array['invoices', 'invoice_lines', 'payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on invoices, invoice_lines, payments to procure_app;
grant delete on invoice_lines to procure_app;
