#!/usr/bin/env bash
# Starts the local PostgreSQL 16 cluster and creates the development and test databases.
set -euo pipefail
if ! pg_lsclusters | grep -q "16 *main.*online"; then
  pg_ctlcluster 16 main start
fi
su postgres -c "psql -v ON_ERROR_STOP=1 -q" <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'procure_owner') then
    create role procure_owner login password 'procure_owner_dev' createdb createrole;
  end if;
end $$;
alter role procure_owner createrole;
SQL
for db in procure procure_test; do
  su postgres -c "psql -tAc \"select 1 from pg_database where datname='$db'\"" | grep -q 1 || su postgres -c "createdb -O procure_owner $db"
  su postgres -c "psql -q -d $db -c 'create extension if not exists pgcrypto; create extension if not exists btree_gist;'"
done
echo "Local PostgreSQL ready (databases: procure, procure_test)."
