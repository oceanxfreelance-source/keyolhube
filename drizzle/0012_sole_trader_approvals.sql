-- Phase 10: Sole trader edition and the owner's "approvals on/off" switch.
-- Councils are unchanged: they can never switch approvals off (enforced below).

-- 1. New organisation type.
alter table organisations drop constraint if exists organisations_type_check;
alter table organisations add constraint organisations_type_check check (type in ('council', 'business', 'sole_trader', 'other'));

-- 2. Approvals switch. On by default; councils always on.
alter table organisation_settings add column if not exists approvals_required boolean not null default true;

create or replace function organisation_settings_guard() returns trigger language plpgsql as $$
begin
  if not new.approvals_required and org_type(new.org_id) = 'council' then
    raise exception 'Councils cannot switch approvals off' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists organisation_settings_guard on organisation_settings;
create trigger organisation_settings_guard before insert or update on organisation_settings for each row execute function organisation_settings_guard();

create or replace function approvals_required(p_org uuid) returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select approvals_required from organisation_settings where org_id = p_org), true) $$;
revoke all on function approvals_required(uuid) from public;
grant execute on function approvals_required(uuid) to procure_app;

-- 3. When approvals are off, the owner's own decision stands in for a second person's approval.
--    The separation-of-duties checks still apply to every document that was not waived.
alter table purchase_orders add column if not exists approval_waived boolean not null default false;
alter table invoices add column if not exists approval_waived boolean not null default false;

alter table purchase_orders drop constraint if exists purchase_orders_check;
alter table purchase_orders add constraint purchase_orders_sod_check check (approved_by is null or approved_by <> created_by or approval_waived);
alter table invoices drop constraint if exists invoices_check;
alter table invoices add constraint invoices_sod_check check (approved_by is null or approved_by <> entered_by or approval_waived);

-- A document can only be marked "approval waived" while the organisation has approvals switched off.
create or replace function approval_waiver_guard() returns trigger language plpgsql as $$
begin
  if new.approval_waived and (tg_op = 'INSERT' or not old.approval_waived) and approvals_required(new.org_id) then
    raise exception 'Approvals are required for this organisation' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists purchase_orders_waiver_guard on purchase_orders;
create trigger purchase_orders_waiver_guard before insert or update on purchase_orders for each row execute function approval_waiver_guard();
drop trigger if exists invoices_waiver_guard on invoices;
create trigger invoices_waiver_guard before insert or update on invoices for each row execute function approval_waiver_guard();

-- 4. Organisation registration: sole traders start with approvals off (the owner can switch them on).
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
  insert into organisation_settings (org_id, financial_year_start_month, expenditure_recognition, approvals_required)
    values (v_org, p_fy_month, case when p_type = 'council' then 'payment' else 'invoice_approval' end, p_type <> 'sole_trader');
  insert into organisation_members (org_id, user_id, status) values (v_org, p_user, 'active');
  insert into subscriptions (org_id, plan_id, status) values (v_org, v_plan, 'trial');
  return v_org;
end $$;
revoke all on function create_organisation from public;
grant execute on function create_organisation to procure_app;
