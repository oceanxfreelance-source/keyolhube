-- Letter requests: an employee (or their supervisor, for someone in their team) asks HR for a letter
-- from the app instead of on paper. HR issues it: the generated letter, or a signed and stamped scan,
-- is stored and the employee downloads it from the app. Declined requests carry the reason.
create table letter_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  employee_id uuid not null,
  requested_by text not null references users(id),
  kind text not null check (kind in ('job', 'bank', 'service_dv')),
  addressed_to text check (length(addressed_to) <= 200),
  note text check (length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'issued', 'declined', 'cancelled')),
  reference text check (length(reference) <= 80),
  file_id uuid references files(id),
  decided_by text references users(id),
  decided_at timestamptz,
  decline_reason text check (length(decline_reason) <= 300),
  created_at timestamptz not null default now(),
  foreign key (org_id, employee_id) references employees(org_id, id) on delete cascade,
  check (status <> 'issued' or file_id is not null)
);
create index letter_requests_status on letter_requests(org_id, status, created_at desc);
create index letter_requests_employee on letter_requests(org_id, employee_id, created_at desc);

alter table letter_requests enable row level security;
create policy tenant_isolation on letter_requests for all using (org_id = app_org()) with check (org_id = app_org());
grant select, insert, update on letter_requests to procure_app;
