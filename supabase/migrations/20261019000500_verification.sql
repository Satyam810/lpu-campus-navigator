-- Volunteer verification rules (spec §7), enforced in the database.
--   2+ people confirm, nobody disagrees          -> field_verified
--   any confirm vs move/not_exists, or move vs not_exists -> disputed (+ review item)
--   2+ people agree "doesn't exist"              -> review item (never deleted automatically)
--   2+ people agree "move it"                    -> review item with proposed positions (never moved automatically)
-- One answer per person per item is enforced by a unique key on verification_answers.

create function app.verify_table(target public.verify_target) returns text
language sql immutable set search_path = '' as $$
  select case target
    when 'building' then 'buildings'
    when 'entrance' then 'entrances'
    when 'place' then 'places'
    when 'path_edge' then 'path_edges'
    when 'landmark' then 'landmarks'
    when 'qr_point' then 'qr_points'
  end
$$;

create function app.open_review(target public.verify_target, target_id text, kind public.review_kind, payload jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.review_items (target_type, target_id, kind, payload)
  values (target::text, target_id, kind, payload)
  on conflict (target_type, target_id, kind) where status = 'open' do update set payload = excluded.payload
$$;

create function app.apply_verification(target public.verify_target, item_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  tbl text := app.verify_table(target);
  confirms int;
  moves int;
  missing int;
  current_status public.verification_status;
  counts jsonb;
begin
  execute format('select verification_status from public.%I where id = $1', tbl) into current_status using item_id;
  if current_status is null then
    raise exception 'No % with id %', target, item_id using errcode = '23503';
  end if;

  select count(distinct user_id) filter (where answer = 'confirm'),
         count(distinct user_id) filter (where answer = 'move'),
         count(distinct user_id) filter (where answer = 'not_exists')
    into confirms, moves, missing
    from public.verification_answers
   where target_type = target and target_id = item_id;
  counts := jsonb_build_object('confirm', confirms, 'move', moves, 'not_exists', missing);

  if (confirms > 0 and moves + missing > 0) or (moves > 0 and missing > 0) then
    if current_status <> 'disputed' then
      execute format('update public.%I set verification_status = ''disputed'' where id = $1', tbl) using item_id;
    end if;
    perform app.open_review(target, item_id, 'disputed', counts);
  elsif confirms >= 2 then
    if current_status <> 'field_verified' then
      execute format(
        'update public.%I set verification_status = ''field_verified'', verified_at = now(), verified_by = $2 where id = $1',
        tbl
      ) using item_id, auth.uid();
    end if;
  elsif missing >= 2 then
    perform app.open_review(target, item_id, 'missing_reported', counts);
  elsif moves >= 2 then
    perform app.open_review(target, item_id, 'move_proposed', counts || jsonb_build_object(
      'proposed_points',
      (select jsonb_agg(extensions.st_asgeojson(proposed_point)::jsonb order by created_at)
         from public.verification_answers
        where target_type = target and target_id = item_id and answer = 'move')
    ));
  end if;
end
$$;

create function app.on_verification_answer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.apply_verification(new.target_type, new.target_id);
  return null;
end
$$;

create trigger apply_rules after insert on public.verification_answers
  for each row execute function app.on_verification_answer();

-- Audit: status changes made by these rules are logged as "verify".
create or replace function app.audit() returns trigger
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
  if tg_op = 'UPDATE' and diff ? 'verification_status' and pg_trigger_depth() > 1 then action := 'verify'; end if;
  if current_setting('app.importing', true) = 'on' and auth.uid() is null then action := 'import'; end if;

  insert into public.audit_log (actor, action, entity, entity_id, diff)
  values (auth.uid(), action, tg_table_name, entity_id, diff);
  return null;
end
$$;
