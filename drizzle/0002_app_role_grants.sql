-- The application role: can read and write tenant tables (subject to RLS), can only append to the
-- audit log, and can call the trusted entry-point functions. It cannot alter the schema.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'procure_app') then
    create role procure_app login nobypassrls;
  end if;
end $$;

grant usage on schema public to procure_app;
grant select, insert, update, delete on
  users, sessions, accounts, verifications, rate_limits,
  organisations, organisation_settings, organisation_members, departments, roles, role_permissions,
  member_roles, invitations, subscriptions, org_feature_overrides, support_access_grants,
  files, file_blobs, notifications
to procure_app;
grant select on permissions, plans, plan_features, platform_staff to procure_app;
-- Platform plan management happens in platform context through the app role:
grant insert, update, delete on plans, plan_features to procure_app;
grant select, insert on audit_logs to procure_app;
grant usage, select on all sequences in schema public to procure_app;
grant execute on function app_org(), app_user(), app_platform(),
  create_organisation(text, text, text, text, text, text, text, smallint, text),
  invitation_preview(text), accept_invitation(text, text), org_type(uuid)
to procure_app;
