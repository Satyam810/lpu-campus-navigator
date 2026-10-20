-- Production stays empty until backups work (decisions log 2026-10-20).
--
-- Each database carries one marker row saying what it is. The deploy workflow
-- marks staging and production; supabase/seed.sql marks local stacks. Campus
-- data and pack versions cannot be written:
--   * on a database with no marker (fail closed), or
--   * on production until the nightly backup workflow has made one backup,
--     restored it into a fresh database and recorded `backup_verified_at`.
-- Only the database owner (deploy and backup workflows) can change the marker.

create table app.deployment (
  one_row boolean primary key default true check (one_row),
  environment text not null check (environment in ('local', 'staging', 'production')),
  backup_verified_at timestamptz
);
revoke all on app.deployment from public, anon, authenticated;

/** Null when campus data may be written here, otherwise the reason it may not. */
create function app.campus_writes_blocked() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  d app.deployment;
begin
  select * into d from app.deployment;
  if not found then
    return 'This database is not marked as local, staging or production, so campus data '
      'cannot be written (see docs/runbook.md).';
  end if;
  if d.environment = 'production' and d.backup_verified_at is null then
    return 'Production is locked until backups are set up (runbook step A) and one backup '
      '+ restore test has succeeded. Publish and import on staging until then.';
  end if;
  return null;
end
$$;

create function app.assert_campus_writes_allowed() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  reason text := app.campus_writes_blocked();
begin
  if reason is not null then
    raise exception '%', reason using errcode = 'P0001';
  end if;
end
$$;

create function app.guard_campus_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_campus_writes_allowed();
  return null;
end
$$;

revoke execute on function app.campus_writes_blocked() from public, anon, authenticated;
revoke execute on function app.assert_campus_writes_allowed() from public, anon, authenticated;
revoke execute on function app.guard_campus_write() from public, anon, authenticated;
grant execute on function app.campus_writes_blocked() to service_role;
grant execute on function app.assert_campus_writes_allowed() to service_role;

-- Everything that ends up in a campus pack, plus the pack versions themselves.
do $$
declare
  t text;
begin
  foreach t in array array[
    'campus_settings', 'schedules', 'schedule_exceptions', 'buildings', 'path_nodes',
    'entrances', 'places', 'path_edges', 'landmarks', 'qr_points', 'closures',
    'room_formats', 'search_dictionary', 'pack_versions'
  ] loop
    execute format(
      'create trigger production_guard before insert or update or delete or truncate on public.%I '
      'for each statement execute function app.guard_campus_write()', t);
  end loop;
end
$$;
