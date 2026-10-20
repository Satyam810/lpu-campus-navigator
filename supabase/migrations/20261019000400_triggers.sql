-- Automatic bookkeeping: profiles for new users, timestamps, locked fields after
-- manual edits (the OSM import never overwrites them), audit log, and a guard so
-- only admins (or our own server-side rules) change verification status.

-- A profile row (no role) for every new sign-up.
create function app.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.on_auth_user_created();

/**
 * Server-side changes: the database owner, the service role and imports run
 * without a signed-in user; our own rules run as nested triggers. Neither can
 * be faked by an API user (a setting could be).
 */
create function app.is_server_change() returns boolean
language sql stable set search_path = '' as $$
  select auth.uid() is null or pg_trigger_depth() > 1
$$;

-- Before update on campus data: timestamps, verification guard, field locking.
-- TG_ARGV: the fields that a manual edit locks.
create function app.before_campus_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  changed text[] := '{}';
  field text;
  n jsonb := to_jsonb(new);
  o jsonb := to_jsonb(old);
begin
  new.last_updated_at := now();
  new.updated_by := auth.uid();

  if (new.verification_status, new.verified_at, new.verified_by)
       is distinct from (old.verification_status, old.verified_at, old.verified_by)
     and not app.is_server_change() and not app.has_role('admin') then
    raise exception 'Only admins can change verification status directly'
      using errcode = '42501';
  end if;

  if not app.is_server_change() then
    foreach field in array tg_argv loop
      if n -> field is distinct from o -> field and not field = any (new.locked_fields) then
        changed := changed || field;
      end if;
    end loop;
    new.locked_fields := new.locked_fields || changed;
  end if;
  return new;
end
$$;

create trigger before_update before update on public.buildings for each row
  execute function app.before_campus_update('name', 'name_hi', 'block_no', 'aliases', 'category', 'footprint', 'height_m', 'floors');
create trigger before_update before update on public.entrances for each row
  execute function app.before_campus_update('point', 'kind', 'access', 'step_free', 'building_id', 'node_id');
create trigger before_update before update on public.places for each row
  execute function app.before_campus_update('name', 'name_hi', 'aliases', 'category', 'point', 'building_id', 'floor', 'room_from', 'room_to');
create trigger before_update before update on public.path_edges for each row
  execute function app.before_campus_update('kind', 'length_m', 'one_way', 'step_free', 'access', 'from_node', 'to_node');
create trigger before_update before update on public.landmarks for each row
  execute function app.before_campus_update('name', 'name_hi', 'point');
create trigger before_update before update on public.qr_points for each row
  execute function app.before_campus_update('label', 'point', 'heading_deg', 'node_id');

-- Audit log for every change to campus data and roles.
create function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  diff jsonb := '{}';
  key text;
  action text := lower(tg_op);
  entity_id text;
begin
  if tg_op = 'UPDATE' then
    for key in select jsonb_object_keys(n) loop
      if key not in ('last_updated_at', 'updated_by') and n -> key is distinct from o -> key then
        diff := diff || jsonb_build_object(key, jsonb_build_array(o -> key, n -> key));
      end if;
    end loop;
    if diff = '{}' then return null; end if;
  else
    diff := coalesce(n, o);
  end if;

  if tg_table_name = 'profiles' then
    entity_id := coalesce(n ->> 'user_id', o ->> 'user_id');
    if tg_op = 'UPDATE' and diff ? 'role' then action := 'role_change'; end if;
  else
    entity_id := coalesce(n ->> 'id', o ->> 'id');
  end if;
  if current_setting('app.importing', true) = 'on' and auth.uid() is null then action := 'import'; end if;

  insert into public.audit_log (actor, action, entity, entity_id, diff)
  values (auth.uid(), action, tg_table_name, entity_id, diff);
  return null;
end
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'buildings', 'entrances', 'places', 'path_nodes', 'path_edges', 'landmarks',
                           'qr_points', 'schedules', 'schedule_exceptions', 'closures', 'room_formats',
                           'search_dictionary', 'campus_settings', 'zones', 'zone_assignments'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit()', t);
  end loop;
end
$$;
