-- Resolve an organisation id from its slug for a user who has a membership row in it (active or
-- suspended), so a suspended member can be told their access is suspended instead of "not found".
-- Returns nothing for organisations the user has never belonged to.
create or replace function organisations_by_slug(p_slug text) returns table (id uuid)
language sql stable security definer set search_path = public as $$
  select o.id from organisations o
  where o.slug = p_slug and exists (select 1 from organisation_members m where m.org_id = o.id and m.user_id = app_user())
$$;
revoke all on function organisations_by_slug(text) from public;
grant execute on function organisations_by_slug(text) to procure_app;
