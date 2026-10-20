-- Our Supabase projects have "auto-expose new tables" OFF, so Supabase does not
-- grant the API roles any access to new tables. Grant exactly what the app
-- needs here instead of relying on defaults. Row-Level Security policies
-- (20261019000300_security.sql) still decide which rows each user may touch.

grant usage on schema public to anon, authenticated, service_role;

-- Signed-in users: table access, filtered row by row by RLS.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Server code (Edge Functions with the service role): full access.
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Signed-out users: still nothing, except the health check.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant execute on function public.health_check() to anon, authenticated, service_role;

-- Policy helpers in the private app schema (never exposed through the API).
grant execute on all functions in schema app to authenticated, service_role;
-- …except the ones only our own server code and triggers may run.
revoke execute on function app.record_metric(text, text) from authenticated;
revoke execute on function app.apply_verification(public.verify_target, text) from authenticated;
revoke execute on function app.open_review(public.verify_target, text, public.review_kind, jsonb) from authenticated;
