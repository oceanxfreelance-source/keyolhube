-- Phase 9: fixed asset register ("asset inventory") and consumable stock. Both editions.
-- Asset history and stock movements are append-only. Stock on hand is kept by the database
-- itself from the movements, so it can never go below zero or drift from its history.

create table assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  tag text not null,
  name text not null check (length(trim(name)) between 2 and 200),
  category text not null check (length(trim(category)) between 2 and 80),
  description text,
  serial_no text,
  department_id uuid,
  location text,
  custodian text,
  supplier_id uuid,
  request_id uuid,
  reference text,
  acquired_on date not null,
  cost numeric(18,2) not null check (cost >= 0),
  residual_value numeric(18,2) not null default 0 check (residual_value >= 0),
  depreciation_method text not null default 'straight_line' check (depreciation_method in ('straight_line', 'none')),
  useful_life_months integer check (useful_life_months between 1 and 1200),
  warranty_until date,
  condition text not null default 'good' check (condition in ('new', 'good', 'fair', 'poor')),
  status text not null default 'in_use' check (status in ('in_use', 'in_storage', 'under_repair', 'lost', 'disposed')),
  disposed_on date,
  disposal_method text check (disposal_method in ('sold', 'scrapped', 'donated', 'written_off', 'transferred_out')),
  disposal_proceeds numeric(18,2) check (disposal_proceeds >= 0),
  disposal_reason text,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, tag),
  unique (org_id, id),
  check (residual_value <= cost),
  check (depreciation_method = 'none' or useful_life_months is not null),
  check ((status = 'disposed') = (disposed_on is not null)),
  check (status <> 'disposed' or (disposal_method is not null and length(trim(coalesce(disposal_reason, ''))) >= 3)),
  check (disposed_on is null or disposed_on >= acquired_on),
  foreign key (org_id, department_id) references departments(org_id, id),
  foreign key (org_id, supplier_id) references suppliers(org_id, id),
  foreign key (org_id, request_id) references purchase_requests(org_id, id)
);
create index assets_status_idx on assets (org_id, status);
create unique index assets_serial_unique on assets (org_id, lower(serial_no)) where serial_no is not null and status <> 'disposed';

create table asset_events (
  id bigserial primary key,
  org_id uuid not null,
  asset_id uuid not null,
  event_type text not null check (event_type in ('registered', 'updated', 'transferred', 'status_changed', 'maintenance', 'note', 'disposed')),
  details jsonb not null default '{}'::jsonb,
  note text,
  cost numeric(18,2) check (cost >= 0),
  actor_user_id text not null references users(id),
  occurred_on date not null default current_date,
  created_at timestamptz not null default now(),
  foreign key (org_id, asset_id) references assets(org_id, id) on delete cascade
);
create index asset_events_asset_idx on asset_events (org_id, asset_id, id);

create table stock_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{0,29}$'),
  name text not null check (length(trim(name)) between 2 and 200),
  category text,
  unit text not null check (length(trim(unit)) between 1 and 30),
  location text,
  reorder_level numeric(18,3) not null default 0 check (reorder_level >= 0),
  reorder_qty numeric(18,3) check (reorder_qty > 0),
  on_hand numeric(18,3) not null default 0 check (on_hand >= 0),
  avg_cost numeric(18,4) not null default 0 check (avg_cost >= 0),
  active boolean not null default true,
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id)
);

create table stock_movements (
  id bigserial primary key,
  org_id uuid not null,
  item_id uuid not null,
  movement_type text not null check (movement_type in ('receipt', 'issue', 'adjustment')),
  quantity numeric(18,3) not null,
  unit_cost numeric(18,4),
  value numeric(18,2),
  balance_after numeric(18,3),
  department_id uuid,
  issued_to text,
  supplier_id uuid,
  reference text,
  note text,
  occurred_on date not null default current_date,
  recorded_by text not null references users(id),
  created_at timestamptz not null default now(),
  check ((movement_type = 'adjustment' and quantity <> 0) or (movement_type <> 'adjustment' and quantity > 0)),
  check (movement_type <> 'receipt' or (unit_cost is not null and unit_cost >= 0)),
  check (movement_type <> 'adjustment' or length(trim(coalesce(note, ''))) >= 3),
  foreign key (org_id, item_id) references stock_items(org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id),
  foreign key (org_id, supplier_id) references suppliers(org_id, id)
);
create index stock_movements_item_idx on stock_movements (org_id, item_id, id);

-- Applies each movement to its item under a row lock: receipts update the weighted average cost;
-- issues and adjustments are valued at the current average. Stock may never go below zero.
create or replace function apply_stock_movement() returns trigger language plpgsql as $$
declare it stock_items%rowtype; newq numeric(18,3);
begin
  select * into it from stock_items where id = new.item_id and org_id = new.org_id for update;
  if not found then raise exception 'stock item not found' using errcode = 'foreign_key_violation'; end if;
  if new.movement_type = 'receipt' then
    newq := it.on_hand + new.quantity;
    update stock_items set avg_cost = case when newq = 0 then 0 else round((it.on_hand * it.avg_cost + new.quantity * new.unit_cost) / newq, 4) end,
      on_hand = newq, updated_at = now() where id = it.id;
    new.value := round(new.quantity * new.unit_cost, 2);
  else
    if not it.active and new.movement_type = 'issue' then raise exception 'This stock item is inactive' using errcode = 'check_violation'; end if;
    newq := it.on_hand + case when new.movement_type = 'issue' then -new.quantity else new.quantity end;
    if newq < 0 then
      raise exception 'Not enough stock: % on hand', trim(to_char(it.on_hand, 'FM999999999990.###')) using errcode = 'check_violation';
    end if;
    new.unit_cost := it.avg_cost;
    new.value := round(abs(new.quantity) * it.avg_cost, 2);
    update stock_items set on_hand = newq, updated_at = now() where id = it.id;
  end if;
  new.balance_after := newq;
  return new;
end $$;
create trigger stock_movements_apply before insert on stock_movements for each row execute function apply_stock_movement();

-- on_hand and avg_cost change only through movements.
create or replace function stock_item_guard() returns trigger language plpgsql as $$
begin
  if (new.on_hand, new.avg_cost) is distinct from (old.on_hand, old.avg_cost) and pg_trigger_depth() < 2 then
    raise exception 'Stock levels change only through stock movements' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger stock_items_guard before update on stock_items for each row execute function stock_item_guard();

do $$
declare t text;
begin
  foreach t in array array['assets', 'asset_events', 'stock_items', 'stock_movements'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;
grant select, insert, update on assets, stock_items to procure_app;
-- History is append-only for the application.
grant select, insert on asset_events, stock_movements to procure_app;
grant usage on sequence asset_events_id_seq, stock_movements_id_seq to procure_app;

-- New permissions (the migration script also upserts these) and their grants for existing organisations.
insert into permissions (key, module, description) values
  ('assets.view', 'Inventory', 'View the fixed asset register'),
  ('assets.manage', 'Inventory', 'Register, edit and move fixed assets'),
  ('assets.dispose', 'Inventory', 'Record the disposal of fixed assets'),
  ('stock.view', 'Inventory', 'View stock items and levels'),
  ('stock.manage', 'Inventory', 'Create stock items, receive and adjust stock'),
  ('stock.issue', 'Inventory', 'Issue stock to departments and staff')
on conflict (key) do nothing;

insert into role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, p.key from roles r join (values
  ('owner', 'assets.view'), ('owner', 'assets.manage'), ('owner', 'assets.dispose'), ('owner', 'stock.view'), ('owner', 'stock.manage'), ('owner', 'stock.issue'),
  ('manager', 'assets.view'), ('manager', 'stock.view'),
  ('department_head', 'assets.view'), ('department_head', 'stock.view'),
  ('procurement_officer', 'assets.view'), ('procurement_officer', 'assets.manage'), ('procurement_officer', 'stock.view'), ('procurement_officer', 'stock.manage'), ('procurement_officer', 'stock.issue'),
  ('finance_officer', 'assets.view'), ('finance_officer', 'assets.manage'), ('finance_officer', 'assets.dispose'), ('finance_officer', 'stock.view'),
  ('receiving_officer', 'stock.view'), ('receiving_officer', 'stock.manage'), ('receiving_officer', 'stock.issue')
) as p(role_key, key) on p.role_key = r.key and r.is_system
on conflict do nothing;

insert into plan_features (plan_id, feature_key)
select id, f from plans cross join (values ('fixed_assets'), ('stock')) as v(f)
where key in ('council', 'professional', 'business', 'enterprise')
on conflict do nothing;
