-- Phase 5: purchase orders (Business Edition only) and goods receiving (both editions:
-- against a PO for companies, against the approved request for councils).

create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  request_id uuid not null,
  rfq_id uuid,
  quotation_id uuid,
  supplier_id uuid not null,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'issued', 'partially_received', 'received', 'closed', 'cancelled')),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(18,2) not null default 0 check (subtotal >= 0),
  tax_amount numeric(18,2) not null default 0 check (tax_amount >= 0),
  total numeric(18,2) generated always as (subtotal + tax_amount) stored,
  delivery_date date,
  delivery_address text,
  payment_terms text,
  terms text,
  notes text,
  created_by text not null references users(id),
  submitted_at timestamptz,
  approved_by text references users(id),
  approved_at timestamptz,
  issued_by text references users(id),
  issued_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, number),
  unique (org_id, id),
  check (approved_by is null or approved_by <> created_by),
  foreign key (org_id, request_id) references purchase_requests(org_id, id),
  foreign key (org_id, rfq_id) references rfqs(org_id, id),
  foreign key (org_id, quotation_id) references quotations(org_id, id),
  foreign key (org_id, supplier_id) references suppliers(org_id, id)
);
create index purchase_orders_request_idx on purchase_orders (org_id, request_id);

create table po_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  po_id uuid not null,
  line_no integer not null check (line_no > 0),
  request_item_id uuid,
  description text not null,
  quantity numeric(18,3) not null check (quantity > 0),
  unit text not null default 'each',
  unit_price numeric(18,2) not null check (unit_price >= 0),
  total numeric(18,2) generated always as (round(quantity * unit_price, 2)) stored,
  received_qty numeric(18,3) not null default 0 check (received_qty >= 0),
  unique (org_id, id),
  unique (po_id, line_no),
  check (received_qty <= quantity),
  foreign key (org_id, po_id) references purchase_orders(org_id, id) on delete cascade,
  foreign key (org_id, request_item_id) references purchase_request_items(org_id, id)
);

-- Councils never get purchase orders: official POs are issued in VIYA.
create or replace function business_only_guard() returns trigger language plpgsql as $$
begin
  if org_type(new.org_id) = 'council' then
    raise exception 'Purchase orders are not available to councils (official POs are issued in VIYA)' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger purchase_orders_business_only before insert or update on purchase_orders for each row execute function business_only_guard();

create table goods_receipts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  number text not null,
  request_id uuid not null,
  po_id uuid,
  received_on date not null,
  delivery_note_no text,
  notes text,
  received_by text not null references users(id),
  created_at timestamptz not null default now(),
  unique (org_id, number),
  unique (org_id, id),
  foreign key (org_id, request_id) references purchase_requests(org_id, id),
  foreign key (org_id, po_id) references purchase_orders(org_id, id)
);
create table goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  receipt_id uuid not null,
  po_line_id uuid,
  request_item_id uuid,
  description text not null,
  quantity_received numeric(18,3) not null check (quantity_received >= 0),
  quantity_rejected numeric(18,3) not null default 0 check (quantity_rejected >= 0),
  condition_note text,
  check (quantity_received > 0 or quantity_rejected > 0),
  check (po_line_id is not null or request_item_id is not null),
  foreign key (org_id, receipt_id) references goods_receipts(org_id, id) on delete cascade,
  foreign key (org_id, po_line_id) references po_lines(org_id, id),
  foreign key (org_id, request_item_id) references purchase_request_items(org_id, id)
);
-- Receipts are records of what physically arrived: they are never edited or deleted.
create trigger goods_receipts_no_update before update or delete on goods_receipts for each row execute function audit_logs_immutable();
create trigger goods_receipt_lines_no_update before update or delete on goods_receipt_lines for each row execute function audit_logs_immutable();

do $$
declare t text;
begin
  foreach t in array array['purchase_orders', 'po_lines', 'goods_receipts', 'goods_receipt_lines'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;

grant select, insert, update, delete on purchase_orders, po_lines to procure_app;
grant select, insert on goods_receipts, goods_receipt_lines to procure_app;
