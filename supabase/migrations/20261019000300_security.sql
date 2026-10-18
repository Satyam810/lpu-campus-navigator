-- Security (spec §11): Row-Level Security on every table, checked by the database.
--   anon (signed out):   no table access at all; the public app reads only the published pack.
--   signed in, no role:  own profile only.
--   verifier:            campus items inside their assigned zones; may add answers there.
--   editor:              read and edit campus data.
--   reviewer:            editor's reading + verification answers and review items.
--   publisher:           pack history (publishing itself only through the publish function).
--   admin:               everything above, roles, audit log, metrics, reports.
-- Nobody writes pack_versions, audit_log or metrics directly: only server code does.

-- ---------- privileges ----------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon, public;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- The private helper schema: usable inside policies by signed-in users, closed to anon,
-- and never exposed through the API (not listed in supabase/config.toml [api] schemas).
grant usage on schema app to authenticated, service_role;

-- ---------- helper functions (security definer: they read tables the caller cannot) ----------

create function app.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where user_id = auth.uid()
$$;

/** True when the caller has this role, or is admin (admin holds every role). */
create function app.has_role(wanted public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() in (wanted, 'admin'), false)
$$;

/** Roles that may read all campus data. */
create function app.can_read_all() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() in ('editor', 'reviewer', 'publisher', 'admin'), false)
$$;

create function app.in_my_zones(g extensions.geometry) returns boolean
language sql stable security definer set search_path = '' as $$
  select g is not null and exists (
    select 1
    from public.zone_assignments za
    join public.zones z on z.id = za.zone_id
    where za.user_id = auth.uid() and extensions.st_intersects(z.area, g)
  )
$$;

create function app.edge_geom(from_id text, to_id text) returns extensions.geometry
language sql stable security definer set search_path = '' as $$
  select extensions.st_makeline(a.point, b.point)
  from public.path_nodes a, public.path_nodes b
  where a.id = from_id and b.id = to_id
$$;

create function app.target_geom(target public.verify_target, target_id text) returns extensions.geometry
language plpgsql stable security definer set search_path = '' as $$
begin
  return case target
    when 'building' then (select footprint from public.buildings where id = target_id)
    when 'entrance' then (select point from public.entrances where id = target_id)
    when 'place' then (select point from public.places where id = target_id)
    when 'landmark' then (select point from public.landmarks where id = target_id)
    when 'qr_point' then (select point from public.qr_points where id = target_id)
    when 'path_edge' then (select app.edge_geom(from_node, to_node) from public.path_edges where id = target_id)
  end;
end
$$;

create function app.verifier_sees(g extensions.geometry) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_read_all() or (app.has_role('verifier') and app.in_my_zones(g))
$$;

grant execute on all functions in schema app to authenticated, service_role;

-- ---------- Row-Level Security ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$$;

-- profiles
create policy "own profile or admin" on public.profiles for select to authenticated
  using (user_id = auth.uid() or app.has_role('admin'));
create policy "admin manages roles" on public.profiles for update to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));
create policy "admin deletes profiles" on public.profiles for delete to authenticated
  using (app.has_role('admin'));

-- campus data with a location: verifiers see their zones, editors see all, editors write
create policy "read by zone or role" on public.buildings for select to authenticated using (app.verifier_sees(footprint));
create policy "read by zone or role" on public.entrances for select to authenticated using (app.verifier_sees(point));
create policy "read by zone or role" on public.places for select to authenticated using (app.verifier_sees(point));
create policy "read by zone or role" on public.path_nodes for select to authenticated using (app.verifier_sees(point));
create policy "read by zone or role" on public.landmarks for select to authenticated using (app.verifier_sees(point));
create policy "read by zone or role" on public.qr_points for select to authenticated using (app.verifier_sees(point));
create policy "read by zone or role" on public.path_edges for select to authenticated
  using (app.verifier_sees(app.edge_geom(from_node, to_node)));

do $$
declare t text;
begin
  foreach t in array array['buildings', 'entrances', 'places', 'path_nodes', 'landmarks', 'qr_points', 'path_edges',
                           'schedules', 'schedule_exceptions', 'closures', 'room_formats', 'search_dictionary'] loop
    execute format('create policy "editors insert" on public.%I for insert to authenticated with check (app.has_role(''editor''))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated using (app.has_role(''editor'')) with check (app.has_role(''editor''))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated using (app.has_role(''editor''))', t);
  end loop;
end
$$;

-- supporting data without a location: anyone with a role may read
create policy "any role reads" on public.schedules for select to authenticated using (app.my_role() is not null);
create policy "any role reads" on public.schedule_exceptions for select to authenticated using (app.my_role() is not null);
create policy "any role reads" on public.closures for select to authenticated using (app.my_role() is not null);
create policy "any role reads" on public.room_formats for select to authenticated using (app.my_role() is not null);
create policy "any role reads" on public.search_dictionary for select to authenticated using (app.my_role() is not null);
create policy "any role reads" on public.campus_settings for select to authenticated using (app.my_role() is not null);
create policy "admin writes" on public.campus_settings for all to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));

-- zones
create policy "assigned or staff reads" on public.zones for select to authenticated using (
  app.can_read_all() or exists (select 1 from public.zone_assignments za where za.zone_id = id and za.user_id = auth.uid())
);
create policy "admin writes" on public.zones for all to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));
create policy "own assignments or admin" on public.zone_assignments for select to authenticated
  using (user_id = auth.uid() or app.has_role('admin'));
create policy "admin writes" on public.zone_assignments for all to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));

-- verification answers: permanent record; one per person per item (unique key)
create policy "own answers or reviewers" on public.verification_answers for select to authenticated
  using (user_id = auth.uid() or app.has_role('reviewer'));
create policy "verifiers answer in their zones" on public.verification_answers for insert to authenticated
  with check (
    user_id = auth.uid()
    and app.has_role('verifier')
    and (app.has_role('admin') or app.in_my_zones(app.target_geom(target_type, target_id)))
  );
create policy "admin clears answers" on public.verification_answers for delete to authenticated
  using (app.has_role('admin'));

-- review queue
create policy "reviewers read" on public.review_items for select to authenticated using (app.has_role('reviewer'));
create policy "reviewers resolve" on public.review_items for update to authenticated
  using (app.has_role('reviewer')) with check (app.has_role('reviewer'));

-- admin-only reading; writes only by server code (no insert/update/delete policies)
create policy "admin reads" on public.audit_log for select to authenticated using (app.has_role('admin'));
create policy "admin reads" on public.metrics_daily for select to authenticated using (app.has_role('admin'));
create policy "admin reads" on public.reports for select to authenticated using (app.has_role('admin'));
create policy "admin handles" on public.reports for update to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));
create policy "publishers read" on public.pack_versions for select to authenticated using (app.has_role('publisher'));
