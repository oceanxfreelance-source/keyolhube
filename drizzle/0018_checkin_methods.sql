-- Staff check in only at the office: on the office network (Wi-Fi), by scanning the office QR code,
-- or either of the two. HR chooses. Checking in from anywhere else is not offered. The office network is recognised by the public
-- internet address the office connection uses; a browser cannot read a Wi-Fi network's name.
alter table payroll_settings
  add column checkin_method text not null default 'wifi_or_qr' check (checkin_method in ('wifi', 'qr', 'wifi_or_qr')),
  add column office_networks jsonb not null default '[]'::jsonb check (jsonb_typeof(office_networks) = 'array' and jsonb_array_length(office_networks) <= 20),
  add column qr_secret_enc text,
  add column qr_allow_printed boolean not null default false,
  add column qr_printed_version int not null default 1 check (qr_printed_version >= 1);

alter table attendance_records
  add column check_in_method text check (check_in_method in ('wifi', 'qr')),
  add column check_out_method text check (check_out_method in ('wifi', 'qr')),
  add column check_in_ip text,
  add column check_out_ip text;
