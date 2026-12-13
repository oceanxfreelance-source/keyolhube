-- Phase 11: Sales and customers (private companies, sole proprietorships and opted-in "other"
-- organisations; never councils). Quotes, tax invoices, credit notes and customer receipts.
-- Maldives GST (8%) and Tourism GST (17%) are seeded as editable tax rates.

alter table organisations add column if not exists tax_tin text check (tax_tin is null or length(trim(tax_tin)) between 3 and 40);
alter table organisation_settings add column if not exists gst_registered boolean not null default false;
alter table organisation_settings add column if not exists invoice_footer text check (invoice_footer is null or length(invoice_footer) <= 1000);

create table tax_rates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9_]{1,16}$'),
  name text not null check (length(trim(name)) between 2 and 80),
  rate numeric(6,3) not null check (rate >= 0 and rate <= 100),
  kind text not null default 'standard' check (kind in ('standard', 'zero', 'exempt')),
  active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'standard' or rate = 0),
  unique (org_id, code),
  unique (org_id, id)
);
create unique index tax_rates_one_default on tax_rates (org_id) where is_default;

create table customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{0,29}$'),
  name text not null check (length(trim(name)) between 2 and 200),
  legal_name text,
  tin text,
  contact_person text,
  email text,
  phone text,
  address text,
  payment_terms_days integer not null default 30 check (payment_terms_days between 0 and 365),
  credit_limit numeric(18,2) check (credit_limit is null or credit_limit >= 0),
  notes text,
  active boolean not null default true,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{0,29}$'),
  name text not null check (length(trim(name)) between 2 and 200),
  description text,
  kind text not null default 'service' check (kind in ('product', 'service')),
  unit text not null default 'each' check (length(trim(unit)) between 1 and 20),
  unit_price numeric(18,2) not null check (unit_price >= 0),
  tax_rate_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id),
  foreign key (org_id, tax_rate_id) references tax_rates(org_id, id)
);

create table sales_docs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  kind text not null check (kind in ('quote', 'invoice', 'credit_note')),
  number text,
  customer_id uuid not null,
  issue_date date not null,
  due_date date,
  valid_until date,
  status text not null default 'draft',
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  tax_total numeric(18,2) not null default 0 check (tax_total >= 0),
  total numeric(18,2) generated always as (subtotal + tax_total) stored,
  paid_amount numeric(18,2) not null default 0 check (paid_amount >= 0),
  credited_amount numeric(18,2) not null default 0 check (credited_amount >= 0),
  source_id uuid,
  reference text,
  notes text,
  internal_notes text,
  created_by text not null references users(id),
  issued_by text references users(id),
  issued_at timestamptz,
  void_reason text,
  voided_by text references users(id),
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'quote' and status in ('draft', 'sent', 'accepted', 'declined', 'invoiced'))
      or (kind = 'invoice' and status in ('draft', 'issued', 'partially_paid', 'paid', 'void'))
      or (kind = 'credit_note' and status in ('draft', 'issued', 'void'))),
  -- Tax invoices and credit notes are numbered when issued, so the sequence has no gaps from deleted drafts.
  check (kind = 'quote' or status = 'draft' or number is not null),
  check (kind <> 'quote' or number is not null),
  check (paid_amount + credited_amount <= subtotal + tax_total),
  check (kind = 'invoice' or (paid_amount = 0 and credited_amount = 0)),
  check (kind <> 'credit_note' or source_id is not null),
  check (due_date is null or due_date >= issue_date),
  check (status <> 'void' or length(trim(coalesce(void_reason, ''))) >= 5),
  unique (org_id, id),
  foreign key (org_id, customer_id) references customers(org_id, id),
  foreign key (org_id, source_id) references sales_docs(org_id, id)
);
create unique index sales_docs_number on sales_docs (org_id, kind, number) where number is not null;
create index sales_docs_customer_idx on sales_docs (org_id, customer_id, kind);

create table sales_doc_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  doc_id uuid not null,
  line_no integer not null check (line_no > 0),
  product_id uuid,
  description text not null check (length(trim(description)) between 1 and 500),
  quantity numeric(18,3) not null check (quantity > 0),
  unit text not null default 'each',
  unit_price numeric(18,2) not null check (unit_price >= 0),
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  tax_rate_id uuid,
  tax_code text not null,
  tax_rate numeric(6,3) not null check (tax_rate between 0 and 100),
  net numeric(18,2) not null check (net >= 0),
  tax numeric(18,2) not null check (tax >= 0),
  unique (doc_id, line_no),
  foreign key (org_id, doc_id) references sales_docs(org_id, id) on delete cascade,
  foreign key (org_id, product_id) references products(org_id, id),
  foreign key (org_id, tax_rate_id) references tax_rates(org_id, id)
);

create table customer_receipts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  customer_id uuid not null,
  invoice_id uuid not null,
  received_on date not null,
  amount numeric(18,2) not null check (amount > 0),
  method text not null check (method in ('bank_transfer', 'cash', 'cheque', 'card', 'other')),
  reference text,
  notes text,
  recorded_by text not null references users(id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by text references users(id),
  void_reason text,
  check (voided_at is null or length(trim(coalesce(void_reason, ''))) >= 5),
  unique (org_id, number),
  foreign key (org_id, customer_id) references customers(org_id, id),
  foreign key (org_id, invoice_id) references sales_docs(org_id, id)
);
create index customer_receipts_invoice_idx on customer_receipts (org_id, invoice_id);

-- Councils never get sales.
create trigger customers_business_only before insert or update on customers for each row execute function business_only_guard();
create trigger sales_docs_business_only before insert or update on sales_docs for each row execute function business_only_guard();
create trigger customer_receipts_business_only before insert or update on customer_receipts for each row execute function business_only_guard();
create trigger tax_rates_business_only before insert or update on tax_rates for each row execute function business_only_guard();

-- Once a document leaves draft its contents are frozen. Payment and credit amounts move only through
-- receipts and credit notes, and an invoice's paid / part-paid status always follows those amounts.
create or replace function sales_docs_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'Only drafts can be deleted' using errcode = '23514'; end if;
    return old;
  end if;
  if old.status <> 'draft' then
    if new.kind <> old.kind or new.customer_id <> old.customer_id or new.issue_date <> old.issue_date
       or new.due_date is distinct from old.due_date or new.currency <> old.currency or new.subtotal <> old.subtotal
       or new.tax_total <> old.tax_total or new.number is distinct from old.number or new.source_id is distinct from old.source_id then
      raise exception 'An issued document cannot be changed; void it or issue a credit note' using errcode = '23514';
    end if;
    if new.status = 'draft' then raise exception 'An issued document cannot go back to draft' using errcode = '23514'; end if;
  end if;
  if old.status = 'void' and new.status <> 'void' then raise exception 'A void document stays void' using errcode = '23514'; end if;
  if new.kind = 'invoice' and new.status = 'void' and old.status <> 'void' and (new.paid_amount > 0 or new.credited_amount > 0) then
    raise exception 'An invoice with receipts or credit notes cannot be voided' using errcode = '23514';
  end if;
  if new.kind = 'invoice' and new.status in ('issued', 'partially_paid', 'paid') then
    new.status := case when new.paid_amount + new.credited_amount = 0 then 'issued'
                       when new.paid_amount + new.credited_amount >= new.subtotal + new.tax_total then 'paid'
                       else 'partially_paid' end;
  end if;
  return new;
end $$;
create trigger sales_docs_guard before update or delete on sales_docs for each row execute function sales_docs_guard();

create or replace function sales_doc_lines_guard() returns trigger language plpgsql as $$
declare s text;
begin
  select status into s from sales_docs where id = coalesce(new.doc_id, old.doc_id);
  if s is not null and s <> 'draft' then raise exception 'Lines of an issued document cannot be changed' using errcode = '23514'; end if;
  return coalesce(new, old);
end $$;
create trigger sales_doc_lines_guard before insert or update or delete on sales_doc_lines for each row execute function sales_doc_lines_guard();

-- Receipts update the invoice they pay. They are never edited: only voided, with a reason.
create or replace function customer_receipts_apply() returns trigger language plpgsql as $$
declare inv sales_docs;
begin
  if tg_op = 'INSERT' then
    select * into inv from sales_docs where id = new.invoice_id for update;
    if inv.kind <> 'invoice' or inv.status not in ('issued', 'partially_paid') then
      raise exception 'Receipts can only be recorded against an unpaid issued invoice' using errcode = '23514';
    end if;
    if inv.customer_id <> new.customer_id then raise exception 'The receipt is for a different customer' using errcode = '23514'; end if;
    update sales_docs set paid_amount = paid_amount + new.amount, updated_at = now() where id = inv.id;
    return new;
  end if;
  if new.amount <> old.amount or new.invoice_id <> old.invoice_id or new.customer_id <> old.customer_id or new.received_on <> old.received_on
     or new.number <> old.number or (old.voided_at is not null) then
    raise exception 'Receipts cannot be changed; void it and record a new one' using errcode = '23514';
  end if;
  if new.voided_at is not null then
    update sales_docs set paid_amount = paid_amount - old.amount, updated_at = now() where id = old.invoice_id;
  end if;
  return new;
end $$;
create trigger customer_receipts_apply_ins after insert on customer_receipts for each row execute function customer_receipts_apply();
create trigger customer_receipts_apply_upd before update on customer_receipts for each row execute function customer_receipts_apply();

do $$
declare t text;
begin
  foreach t in array array['tax_rates', 'customers', 'products', 'sales_docs', 'sales_doc_lines', 'customer_receipts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on tax_rates, customers, products, sales_docs, sales_doc_lines, customer_receipts to procure_app;
grant delete on sales_docs, sales_doc_lines to procure_app;

-- Maldives tax rates for every existing non-council organisation (editable in Settings).
insert into tax_rates (org_id, code, name, rate, kind, is_default)
select o.id, v.code, v.name, v.rate, v.kind, v.is_default from organisations o cross join (values
  ('GST', 'GST 8%', 8.000, 'standard', true),
  ('TGST', 'Tourism GST 17%', 17.000, 'standard', false),
  ('ZERO', 'Zero-rated', 0.000, 'zero', false),
  ('EXEMPT', 'Exempt', 0.000, 'exempt', false)
) as v(code, name, rate, kind, is_default)
where o.type <> 'council'
on conflict do nothing;

insert into permissions (key, module, description) values
  ('sales.view', 'Sales', 'View customers, quotes, invoices and receipts'),
  ('sales.manage', 'Sales', 'Manage customers and products; draft quotes and invoices'),
  ('sales.issue', 'Sales', 'Issue and void invoices; issue credit notes'),
  ('sales.receipts', 'Sales', 'Record and void customer receipts')
on conflict (key) do nothing;

insert into role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, p.key from roles r join organisations o on o.id = r.org_id join (values
  ('owner', 'sales.view'), ('owner', 'sales.manage'), ('owner', 'sales.issue'), ('owner', 'sales.receipts'),
  ('manager', 'sales.view'),
  ('finance_officer', 'sales.view'), ('finance_officer', 'sales.manage'), ('finance_officer', 'sales.issue'), ('finance_officer', 'sales.receipts')
) as p(role_key, key) on p.role_key = r.key and r.is_system
where o.type <> 'council'
on conflict do nothing;

insert into plan_features (plan_id, feature_key)
select id, 'sales' from plans where key in ('professional', 'business', 'enterprise')
on conflict do nothing;
