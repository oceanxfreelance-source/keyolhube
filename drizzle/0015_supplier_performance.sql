-- Supplier performance. Scores are calculated on demand from what is already recorded
-- (delivery dates, receipts, rejected quantities, invoice matching, quotations). This migration
-- adds the one thing that cannot be calculated: ratings that staff give a supplier after a
-- purchase. Ratings are append-only, and each person can rate a purchase once. Both editions.

create table supplier_reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  supplier_id uuid not null,
  po_id uuid,
  request_id uuid,
  quality smallint not null check (quality between 1 and 5),
  delivery smallint not null check (delivery between 1 and 5),
  service smallint not null check (service between 1 and 5),
  comment text check (comment is null or length(comment) <= 2000),
  reviewed_by text not null references users(id),
  created_at timestamptz not null default now(),
  foreign key (org_id, supplier_id) references suppliers (org_id, id),
  foreign key (org_id, po_id) references purchase_orders (org_id, id),
  foreign key (org_id, request_id) references purchase_requests (org_id, id),
  check (po_id is null or request_id is null)
);
create index supplier_reviews_supplier_idx on supplier_reviews (org_id, supplier_id, created_at);
create unique index supplier_reviews_one_per_po on supplier_reviews (org_id, po_id, reviewed_by) where po_id is not null;
create unique index supplier_reviews_one_per_request on supplier_reviews (org_id, request_id, reviewed_by) where request_id is not null;

-- A rating linked to a purchase must be about the supplier of that purchase.
create or replace function supplier_review_check() returns trigger language plpgsql as $$
begin
  if new.po_id is not null and not exists (
    select 1 from purchase_orders p where p.id = new.po_id and p.org_id = new.org_id and p.supplier_id = new.supplier_id
      and p.status in ('issued', 'partially_received', 'received', 'closed')) then
    raise exception 'That purchase order is not an issued order from this supplier' using errcode = 'check_violation';
  end if;
  if new.request_id is not null and not exists (
    select 1 from rfqs r join quotations q on q.id = r.selected_quotation_id
    where r.request_id = new.request_id and r.org_id = new.org_id and q.supplier_id = new.supplier_id and r.status = 'awarded') then
    raise exception 'This supplier was not selected for that request' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger supplier_review_check before insert on supplier_reviews for each row execute function supplier_review_check();

alter table supplier_reviews enable row level security;
create policy tenant_isolation on supplier_reviews for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert on supplier_reviews to procure_app;

insert into permissions (key, module, description) values
  ('suppliers.review', 'Procurement', 'Rate suppliers after a purchase')
on conflict (key) do nothing;

insert into role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, 'suppliers.review' from roles r
where r.is_system and r.key in ('owner', 'manager', 'department_head', 'procurement_officer', 'finance_officer', 'receiving_officer')
on conflict do nothing;
