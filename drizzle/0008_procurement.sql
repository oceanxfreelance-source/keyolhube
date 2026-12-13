-- Phase 4: suppliers, attachments, RFQs, quotations and selection, council VIYA references and
-- internal procurement tracking.

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{0,29}$'),
  name text not null check (length(trim(name)) between 2 and 200),
  legal_name text,
  registration_no text,
  tax_no text,
  category text,
  contact_person text,
  email text,
  phone text,
  address text,
  country char(2),
  payment_terms text,
  status text not null default 'active' check (status in ('active', 'inactive', 'blocked')),
  status_reason text,
  notes text,
  -- AES-256-GCM ciphertext of {bankName, accountName, accountNumber, swift}; never sent to the browser
  -- unless the viewer has suppliers.bank_details.
  bank_details_enc text,
  bank_account_hint text,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id)
);

-- Files attached to any record (supplier documents, quotations, invoices, delivery notes...).
create table attachments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  file_id uuid not null references files(id),
  subject_type text not null check (subject_type ~ '^[a-z_]{2,40}$'),
  subject_id uuid not null,
  kind text not null default 'other',
  label text,
  uploaded_by text not null references users(id),
  created_at timestamptz not null default now()
);
create index attachments_subject_idx on attachments (org_id, subject_type, subject_id);

create table rfqs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  request_id uuid not null,
  title text not null,
  description text,
  due_date date,
  status text not null default 'open' check (status in ('open', 'evaluating', 'awarded', 'cancelled')),
  selected_quotation_id uuid,
  decision_reason text,
  decision_not_lowest boolean,
  decided_by text references users(id),
  decided_at timestamptz,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, number),
  unique (org_id, id),
  foreign key (org_id, request_id) references purchase_requests(org_id, id)
);
create index rfqs_request_idx on rfqs (org_id, request_id);

create table rfq_suppliers (
  org_id uuid not null,
  rfq_id uuid not null,
  supplier_id uuid not null,
  invited_at timestamptz not null default now(),
  primary key (rfq_id, supplier_id),
  foreign key (org_id, rfq_id) references rfqs(org_id, id) on delete cascade,
  foreign key (org_id, supplier_id) references suppliers(org_id, id)
);

create table quotations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  rfq_id uuid not null,
  supplier_id uuid not null,
  reference text,
  quote_date date not null,
  valid_until date,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  delivery_days integer check (delivery_days is null or delivery_days >= 0),
  payment_terms text,
  warranty text,
  notes text,
  tax_amount numeric(18,2) not null default 0 check (tax_amount >= 0),
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  total numeric(18,2) generated always as (subtotal + tax_amount) stored,
  meets_requirements boolean not null default true,
  status text not null default 'received' check (status in ('received', 'selected', 'not_selected', 'withdrawn')),
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (rfq_id, supplier_id),
  foreign key (org_id, rfq_id) references rfqs(org_id, id) on delete cascade,
  foreign key (org_id, supplier_id) references suppliers(org_id, id)
);
alter table rfqs add foreign key (org_id, selected_quotation_id) references quotations(org_id, id);

create table quotation_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  quotation_id uuid not null,
  line_no integer not null check (line_no > 0),
  request_item_id uuid,
  description text not null,
  quantity numeric(18,3) not null check (quantity > 0),
  unit text not null default 'each',
  unit_price numeric(18,2) not null check (unit_price >= 0),
  total numeric(18,2) generated always as (round(quantity * unit_price, 2)) stored,
  unique (quotation_id, line_no),
  foreign key (org_id, quotation_id) references quotations(org_id, id) on delete cascade,
  foreign key (org_id, request_item_id) references purchase_request_items(org_id, id)
);

-- Council Edition: official numbers issued by VIYA, recorded manually. OceanX never issues them.
create table official_references (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  request_id uuid not null,
  ref_type text not null check (ref_type in ('viya_pr', 'viya_po', 'viya_grn', 'viya_pv', 'viya_payment', 'other')),
  ref_no text not null check (length(trim(ref_no)) between 1 and 80),
  ref_date date,
  amount numeric(18,2) check (amount is null or amount >= 0),
  notes text,
  recorded_by text not null references users(id),
  created_at timestamptz not null default now(),
  unique (org_id, ref_type, ref_no),
  foreign key (org_id, request_id) references purchase_requests(org_id, id)
);

-- Council internal tracking stage on the request, plus an append-only history.
alter table purchase_requests add column council_stage text check (council_stage in
  ('collecting_quotations', 'quotation_selected', 'sent_to_viya', 'viya_po_issued', 'goods_received', 'sent_for_payment', 'paid_in_viya'));
create table council_stage_events (
  id bigserial primary key,
  org_id uuid not null,
  request_id uuid not null,
  stage text not null,
  note text,
  actor_user_id text not null references users(id),
  at timestamptz not null default now(),
  foreign key (org_id, request_id) references purchase_requests(org_id, id)
);
create trigger council_stage_events_no_update before update or delete on council_stage_events for each row execute function audit_logs_immutable();

-- Edition guard: council-only records cannot exist for other organisation types, whatever the application does.
create or replace function council_only_guard() returns trigger language plpgsql as $$
begin
  if org_type(new.org_id) <> 'council' then
    raise exception 'VIYA references and council tracking are only available to councils' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger official_references_council_only before insert or update on official_references for each row execute function council_only_guard();
create trigger council_stage_events_council_only before insert on council_stage_events for each row execute function council_only_guard();
create or replace function council_stage_guard() returns trigger language plpgsql as $$
begin
  if new.council_stage is not null and new.council_stage is distinct from old.council_stage and org_type(new.org_id) <> 'council' then
    raise exception 'Council tracking is only available to councils' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger purchase_requests_council_stage before update on purchase_requests for each row execute function council_stage_guard();

do $$
declare t text;
begin
  foreach t in array array['suppliers', 'attachments', 'rfqs', 'rfq_suppliers', 'quotations', 'quotation_items', 'official_references', 'council_stage_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;

grant select, insert, update, delete on suppliers, attachments, rfqs, rfq_suppliers, quotations, quotation_items to procure_app;
grant select, insert on official_references, council_stage_events to procure_app;
grant delete on official_references to procure_app;
grant usage, select on all sequences in schema public to procure_app;
