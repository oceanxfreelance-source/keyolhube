-- OceanX Procure — Phase 1 foundation.
-- Runs as the owner role. The application connects as procure_app, which is NOT the owner and has
-- no BYPASSRLS, so the row-level security policies below always apply to it.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------------------------
-- Request context helpers. The app sets these per transaction with set_config(..., true).
-- Missing values return null, so policies match nothing (deny by default).
-- ---------------------------------------------------------------------------------------------
create or replace function app_org() returns uuid language sql stable as
  $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;
create or replace function app_user() returns text language sql stable as
  $$ select nullif(current_setting('app.user_id', true), '') $$;
create or replace function app_platform() returns boolean language sql stable as
  $$ select coalesce(current_setting('app.platform', true), '') = 'on' $$;

-- ---------------------------------------------------------------------------------------------
-- Identity (Better Auth). Global tables: users exist independently of organisations.
-- ---------------------------------------------------------------------------------------------
create table users (
  id text primary key,
  name text not null,
  email text not null unique,
  email_verified boolean not null default false,
  image text,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sessions_user_idx on sessions(user_id);
create table accounts (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  account_id text not null,
  provider_id text not null,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index accounts_user_idx on accounts(user_id);
create table verifications (
  id text primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index verifications_identifier_idx on verifications(identifier);
create table rate_limits (
  id text primary key,
  key text not null unique,
  count integer not null,
  last_request bigint not null
);

-- ---------------------------------------------------------------------------------------------
-- Platform (OceanX staff, plans and features). Global, no tenant data.
-- ---------------------------------------------------------------------------------------------
create table platform_staff (
  user_id text primary key references users(id) on delete cascade,
  role text not null check (role in ('owner', 'support', 'billing')),
  created_at timestamptz not null default now()
);
create table permissions (
  key text primary key,
  module text not null,
  description text not null
);
create table plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  edition text not null check (edition in ('council', 'business', 'any')),
  max_users integer check (max_users is null or max_users > 0),
  max_storage_mb integer check (max_storage_mb is null or max_storage_mb > 0),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table plan_features (
  plan_id uuid not null references plans(id) on delete cascade,
  feature_key text not null,
  primary key (plan_id, feature_key)
);

-- ---------------------------------------------------------------------------------------------
-- Organisations and membership
-- ---------------------------------------------------------------------------------------------
create table organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  type text not null check (type in ('council', 'business', 'other')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  is_demo boolean not null default false,
  base_currency char(3) not null default 'MVR' check (base_currency ~ '^[A-Z]{3}$'),
  time_zone text not null default 'Indian/Maldives',
  country char(2) not null default 'MV' check (country ~ '^[A-Z]{2}$'),
  registration_no text,
  address text,
  phone text,
  email text,
  logo_file_id uuid,
  created_by text references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table organisation_settings (
  org_id uuid primary key references organisations(id) on delete cascade,
  financial_year_start_month smallint not null default 1 check (financial_year_start_month between 1 and 12),
  financial_year_start_day smallint not null default 1 check (financial_year_start_day between 1 and 28),
  allow_self_approval boolean not null default false,
  budget_control_default text not null default 'warn' check (budget_control_default in ('warn', 'block')),
  expenditure_recognition text not null check (expenditure_recognition in ('invoice_approval', 'payment')),
  request_number_format text not null default 'PR-{YYYY}-{SEQ:4}',
  date_format text not null default 'dd MMM yyyy',
  updated_at timestamptz not null default now()
);

create table departments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  code text not null check (length(trim(code)) between 1 and 32),
  name text not null check (length(trim(name)) between 1 and 120),
  parent_id uuid,
  head_member_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id),
  foreign key (org_id, parent_id) references departments(org_id, id)
);

create table organisation_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'suspended')),
  department_id uuid,
  job_title text,
  invited_by text references users(id),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id),
  unique (org_id, id),
  foreign key (org_id, department_id) references departments(org_id, id)
);
create index organisation_members_user_idx on organisation_members(user_id);
alter table departments add foreign key (org_id, head_member_id) references organisation_members(org_id, id);

create table roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (length(trim(name)) between 2 and 80),
  description text,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, key),
  unique (org_id, id)
);
create table role_permissions (
  org_id uuid not null,
  role_id uuid not null,
  permission_key text not null references permissions(key),
  primary key (role_id, permission_key),
  foreign key (org_id, role_id) references roles(org_id, id) on delete cascade
);
create table member_roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  member_id uuid not null,
  role_id uuid not null,
  scope_department_id uuid,
  created_at timestamptz not null default now(),
  foreign key (org_id, member_id) references organisation_members(org_id, id) on delete cascade,
  foreign key (org_id, role_id) references roles(org_id, id) on delete cascade,
  foreign key (org_id, scope_department_id) references departments(org_id, id)
);
create unique index member_roles_unique on member_roles(member_id, role_id, coalesce(scope_department_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_ids uuid[] not null default '{}',
  department_id uuid,
  token_hash text not null unique,
  invited_by text not null references users(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by text references users(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (org_id, department_id) references departments(org_id, id)
);
create index invitations_org_idx on invitations(org_id);

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null unique references organisations(id) on delete cascade,
  plan_id uuid not null references plans(id),
  status text not null default 'trial' check (status in ('trial', 'active', 'past_due', 'cancelled')),
  current_period_start date,
  current_period_end date,
  notes text,
  updated_at timestamptz not null default now()
);
create table org_feature_overrides (
  org_id uuid not null references organisations(id) on delete cascade,
  feature_key text not null,
  enabled boolean not null,
  reason text not null,
  set_by text not null references users(id),
  created_at timestamptz not null default now(),
  primary key (org_id, feature_key)
);
create table support_access_grants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  staff_user_id text not null references users(id),
  reason text not null check (length(trim(reason)) >= 10),
  granted_by text not null references users(id),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > starts_at and expires_at <= starts_at + interval '7 days')
);
create index support_access_grants_org_idx on support_access_grants(org_id);

-- Files: content lives in a storage driver (database table in development, private object storage in production).
create table files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  storage_key text not null unique,
  original_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  sha256 text not null,
  uploaded_by text not null references users(id),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, id)
);
create table file_blobs (
  storage_key text primary key,
  org_id uuid not null references organisations(id) on delete cascade,
  content bytea not null
);
alter table organisations add foreign key (logo_file_id) references files(id) on delete set null;

create table notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications(org_id, user_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Audit log: append-only, hash-chained per organisation (org_id null = platform events).
-- ---------------------------------------------------------------------------------------------
create table audit_logs (
  seq bigserial primary key,
  id uuid not null unique default gen_random_uuid(),
  org_id uuid references organisations(id),
  actor_user_id text references users(id),
  actor_kind text not null check (actor_kind in ('member', 'platform_staff', 'system')),
  action text not null,
  subject_type text not null,
  subject_id text,
  before jsonb,
  after jsonb,
  comment text,
  ip text,
  user_agent text,
  at timestamptz not null default clock_timestamp(),
  prev_hash text,
  hash text not null
);
create index audit_logs_org_idx on audit_logs(org_id, seq desc);
create index audit_logs_subject_idx on audit_logs(org_id, subject_type, subject_id);

create or replace function audit_logs_chain() returns trigger language plpgsql security definer set search_path = public as $$
declare prev text;
begin
  perform pg_advisory_xact_lock(hashtext('audit:' || coalesce(new.org_id::text, 'platform')));
  select hash into prev from audit_logs where org_id is not distinct from new.org_id order by seq desc limit 1;
  new.prev_hash := prev;
  new.at := clock_timestamp();
  new.hash := encode(digest(
    coalesce(prev, '') || '|' || coalesce(new.org_id::text, '') || '|' || coalesce(new.actor_user_id, '') || '|' ||
    new.actor_kind || '|' || new.action || '|' || new.subject_type || '|' || coalesce(new.subject_id, '') || '|' ||
    coalesce(new.before::text, '') || '|' || coalesce(new.after::text, '') || '|' || coalesce(new.comment, '') || '|' ||
    to_char(new.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'), 'sha256'), 'hex');
  return new;
end $$;
create trigger audit_logs_chain before insert on audit_logs for each row execute function audit_logs_chain();

create or replace function audit_logs_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end $$;
create trigger audit_logs_no_update before update or delete on audit_logs for each row execute function audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on audit_logs for each statement execute function audit_logs_immutable();

-- ---------------------------------------------------------------------------------------------
-- Edition guard: an organisation's type can only be changed in platform context.
-- ---------------------------------------------------------------------------------------------
create or replace function organisations_guard() returns trigger language plpgsql as $$
begin
  if new.type is distinct from old.type and not app_platform() then
    raise exception 'organisation type can only be changed by the platform owner' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not app_platform() then
    raise exception 'organisation status can only be changed by the platform owner' using errcode = '42501';
  end if;
  if new.is_demo is distinct from old.is_demo and not app_platform() then
    raise exception 'demo flag can only be changed by the platform owner' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger organisations_guard before update on organisations for each row execute function organisations_guard();

-- ---------------------------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------------------------
alter table organisations enable row level security;
create policy org_read on organisations for select using (
  id = app_org() or app_platform()
  or exists (select 1 from organisation_members m where m.org_id = organisations.id and m.user_id = app_user() and m.status = 'active')
);
create policy org_update on organisations for update using (id = app_org() or app_platform()) with check (id = app_org() or app_platform());

alter table organisation_members enable row level security;
create policy members_read on organisation_members for select using (org_id = app_org() or user_id = app_user() or app_platform());
create policy members_write on organisation_members for all using (org_id = app_org()) with check (org_id = app_org());

alter table audit_logs enable row level security;
create policy audit_read on audit_logs for select using (org_id = app_org() or (org_id is null and app_platform()));
create policy audit_insert on audit_logs for insert with check (org_id = app_org() or app_platform());

alter table subscriptions enable row level security;
create policy subscriptions_read on subscriptions for select using (org_id = app_org() or app_platform());
create policy subscriptions_write on subscriptions for all using (app_platform()) with check (app_platform());

alter table org_feature_overrides enable row level security;
create policy overrides_read on org_feature_overrides for select using (org_id = app_org() or app_platform());
create policy overrides_write on org_feature_overrides for all using (app_platform()) with check (app_platform());

alter table support_access_grants enable row level security;
create policy grants_read on support_access_grants for select using (org_id = app_org() or app_platform());
create policy grants_write on support_access_grants for all using (app_platform()) with check (app_platform());

-- Plain tenant tables: visible and writable only inside their organisation's context.
do $$
declare t text;
begin
  foreach t in array array['organisation_settings', 'departments', 'roles', 'role_permissions', 'member_roles',
                           'invitations', 'files', 'file_blobs', 'notifications'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I for all using (org_id = app_org()) with check (org_id = app_org())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Trusted entry points (SECURITY DEFINER): the only ways to act before an organisation context exists.
-- The application validates input and the signed-in user before calling them.
-- ---------------------------------------------------------------------------------------------
create or replace function create_organisation(
  p_user text, p_name text, p_slug text, p_type text, p_currency text, p_time_zone text, p_country text,
  p_fy_month smallint, p_plan_key text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_plan uuid;
begin
  if p_user is null or p_user <> app_user() then
    raise exception 'user mismatch' using errcode = '42501';
  end if;
  select id into v_plan from plans where key = p_plan_key and active and edition in (case when p_type = 'council' then 'council' else 'business' end, 'any');
  if v_plan is null then raise exception 'plan % not available for %', p_plan_key, p_type; end if;
  insert into organisations (name, slug, type, base_currency, time_zone, country, created_by)
    values (trim(p_name), p_slug, p_type, p_currency, p_time_zone, p_country, p_user) returning id into v_org;
  insert into organisation_settings (org_id, financial_year_start_month, expenditure_recognition)
    values (v_org, p_fy_month, case when p_type = 'council' then 'payment' else 'invoice_approval' end);
  insert into organisation_members (org_id, user_id, status) values (v_org, p_user, 'active');
  insert into subscriptions (org_id, plan_id, status) values (v_org, v_plan, 'trial');
  return v_org;
end $$;

create or replace function invitation_preview(p_token_hash text)
returns table (org_name text, email text, expired boolean, used boolean) language sql security definer set search_path = public as $$
  select o.name, i.email, i.expires_at < now(), (i.accepted_at is not null or i.revoked_at is not null)
  from invitations i join organisations o on o.id = i.org_id where i.token_hash = p_token_hash and o.status = 'active'
$$;

create or replace function accept_invitation(p_token_hash text, p_user text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_inv invitations; v_email text; v_member uuid; r uuid;
begin
  if p_user is null or p_user <> app_user() then raise exception 'user mismatch' using errcode = '42501'; end if;
  select * into v_inv from invitations where token_hash = p_token_hash for update;
  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at < now() then
    raise exception 'invitation is not valid' using errcode = 'P0001';
  end if;
  select email into v_email from users where id = p_user;
  if lower(v_email) <> lower(v_inv.email) then raise exception 'invitation was sent to a different email address' using errcode = 'P0001'; end if;
  insert into organisation_members (org_id, user_id, status, department_id, invited_by)
    values (v_inv.org_id, p_user, 'active', v_inv.department_id, v_inv.invited_by)
    on conflict (org_id, user_id) do update set status = organisation_members.status
    returning id into v_member;
  foreach r in array v_inv.role_ids loop
    insert into member_roles (org_id, member_id, role_id) select v_inv.org_id, v_member, id from roles where id = r and org_id = v_inv.org_id
      on conflict do nothing;
  end loop;
  update invitations set accepted_at = now(), accepted_by = p_user where id = v_inv.id;
  return v_inv.org_id;
end $$;

-- Organisation type lookup for edition guards in later phases (e.g. no purchase orders for councils).
create or replace function org_type(p_org uuid) returns text language sql stable security definer set search_path = public as
  $$ select type from organisations where id = p_org $$;

revoke all on function create_organisation, invitation_preview, accept_invitation, org_type from public;
