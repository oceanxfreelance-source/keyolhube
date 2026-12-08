-- Plans and plan features: everyone may read them; only platform context may change them.
alter table plans enable row level security;
create policy plans_read on plans for select using (true);
create policy plans_write on plans for insert with check (app_platform());
create policy plans_update on plans for update using (app_platform()) with check (app_platform());
create policy plans_delete on plans for delete using (app_platform());
alter table plan_features enable row level security;
create policy plan_features_read on plan_features for select using (true);
create policy plan_features_write on plan_features for insert with check (app_platform());
create policy plan_features_delete on plan_features for delete using (app_platform());
