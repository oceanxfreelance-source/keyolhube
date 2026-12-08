-- Inside an organisation context, only that organisation's memberships and organisation row are visible.
-- A user's own memberships elsewhere (for the organisation switcher) are visible only when no
-- organisation is selected.
drop policy members_read on organisation_members;
create policy members_read on organisation_members for select using (
  org_id = app_org()
  or (app_org() is null and (user_id = app_user() or app_platform()))
);
drop policy org_read on organisations;
create policy org_read on organisations for select using (
  id = app_org()
  or (app_org() is null and (
    app_platform()
    or exists (select 1 from organisation_members m where m.org_id = organisations.id and m.user_id = app_user() and m.status = 'active')
  ))
);
