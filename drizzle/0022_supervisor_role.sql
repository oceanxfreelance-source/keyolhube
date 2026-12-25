-- Supervisors: HR gives an employee the Supervisor role, and leave from the people they supervise
-- (employees whose "Supervisor" is set to them) goes to them for approval.
insert into permissions (key, module, description) values
  ('leave.approve_team', 'HR', 'Approve or reject leave for the employees they supervise')
on conflict (key) do nothing;

insert into roles (org_id, key, name, description, is_system)
select id, 'supervisor', 'Supervisor', 'Approves leave for the employees they supervise', true from organisations
on conflict (org_id, key) do nothing;

-- Roles that could already approve their team's leave keep that ability.
insert into role_permissions (org_id, role_id, permission_key)
select r.org_id, r.id, 'leave.approve_team' from roles r
where r.is_system and r.key in ('owner', 'hr_manager', 'manager', 'department_head', 'supervisor')
on conflict do nothing;
