-- Council service letter (ވަޒީފާ އަދާކުރާކަމުގެ ލިޔުން): the Dhivehi letter a council issues when a member of
-- staff applies for another job. It lists every post held at the council, permanent or temporary, with its
-- dates and duties, on the council's own letterhead. The letter number comes from the government's letter
-- register (GEMS), so HR types it in; we only remember the last one to prefill the next.

-- The employee's name and permanent address as written in Dhivehi.
alter table employees add column full_name_dv text check (length(full_name_dv) <= 120);
alter table employees add column address_dv text check (length(address_dv) <= 200);

-- Posts held, newest first on the letter. No end date = the post they hold now.
create table employee_posts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  title_dv text not null check (length(trim(title_dv)) between 2 and 120),
  appointment text not null default 'permanent' check (appointment in ('permanent', 'temporary')),
  start_date date not null,
  end_date date,
  duties_dv text not null default '' check (length(duties_dv) <= 6000),
  created_by text not null references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  check (end_date is null or end_date >= start_date)
);
create index employee_posts_employee on employee_posts(org_id, employee_id, start_date desc);

-- Dhivehi letter settings: who signs, an optional Thaana font uploaded by the council (e.g. Faruma),
-- the last letter number used, and a day adjustment for the Hijri date (local moon sighting).
alter table org_letterhead add column dv_signatory_name text check (length(dv_signatory_name) <= 120);
alter table org_letterhead add column dv_signatory_title text check (length(dv_signatory_title) <= 120);
alter table org_letterhead add column dv_font_file_id uuid references files(id);
alter table org_letterhead add column dv_last_ref text check (length(dv_last_ref) <= 80);
alter table org_letterhead add column dv_hijri_offset int not null default -1 check (dv_hijri_offset between -2 and 2);

alter table employee_posts enable row level security;
create policy tenant_isolation on employee_posts for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update, delete on employee_posts to procure_app;
