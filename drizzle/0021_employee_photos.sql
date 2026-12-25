-- Employee profile photos (for the employee cards and profile page).
alter table employees add column photo_file_id uuid;
alter table employees add constraint employees_photo_fk foreign key (org_id, photo_file_id) references files (org_id, id);
