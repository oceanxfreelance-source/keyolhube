-- Pay period: each organisation chooses the day its pay period starts. With 16, January's payroll
-- covers 16 December to 15 January. 1 means the calendar month (the old behaviour).
alter table payroll_settings add column pay_period_start_day integer not null default 1
  check (pay_period_start_day between 1 and 28);

-- Each run keeps the dates it was calculated for, so changing the setting never alters past payslips.
alter table payroll_runs add column period_from date, add column period_to date;
-- Backfill existing runs with their calendar month. The guard trigger blocks every change to paid
-- runs, so it is paused for this one statement only (inside the migration's transaction).
alter table payroll_runs disable trigger payroll_run_guard;
update payroll_runs set period_from = period_start, period_to = (period_start + interval '1 month' - interval '1 day')::date
  where period_from is null;
alter table payroll_runs enable trigger payroll_run_guard;
alter table payroll_runs alter column period_from set not null, alter column period_to set not null,
  add constraint payroll_runs_period_order check (period_to >= period_from);

-- A run's dates are fixed once it is created.
create or replace function payroll_period_guard() returns trigger language plpgsql as $$
begin
  if old.period_from <> new.period_from or old.period_to <> new.period_to then
    raise exception 'The payroll period cannot change' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger payroll_runs_period_guard before update on payroll_runs for each row execute function payroll_period_guard();
