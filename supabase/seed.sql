-- Local stacks only (`supabase start` / `supabase db reset`; never pushed to
-- staging or production). Marks this database as local so campus data can be
-- written: see migration 20261020000900_production_guard.sql.
insert into app.deployment (environment) values ('local') on conflict (one_row) do nothing;
