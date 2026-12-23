-- Remove the sales module added in 0013. OceanX is a procurement management system: it records
-- what an organisation buys, not what it sells. Drops the sales tables, their triggers and
-- functions, permissions, plan features and number sequences. Councils were never affected.

drop table if exists customer_receipts cascade;
drop table if exists sales_doc_lines cascade;
drop table if exists sales_docs cascade;
drop table if exists products cascade;
drop table if exists customers cascade;
drop table if exists tax_rates cascade;

drop function if exists customer_receipts_apply();
drop function if exists sales_doc_lines_guard();
drop function if exists sales_docs_guard();

alter table organisations drop column if exists tax_tin;
alter table organisation_settings drop column if exists gst_registered;
alter table organisation_settings drop column if exists invoice_footer;

delete from role_permissions where permission_key like 'sales.%';
delete from permissions where key like 'sales.%';
delete from plan_features where feature_key = 'sales';
delete from org_feature_overrides where feature_key = 'sales';
delete from number_sequences where doc_type in ('sales_quote', 'sales_invoice', 'credit_note', 'customer_receipt');
