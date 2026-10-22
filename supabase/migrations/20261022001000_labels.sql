-- Admin label mode (decisions log 2026-10-22). OpenStreetMap gives the building
-- shapes; an admin adds what OSM lacks (block number, name, category,
-- nicknames, entrances) from memory. These labels are an overlay keyed by the
-- OSM id, separate from the verified campus tables, and can never be verified:
-- source and status are fixed by check constraints. Only admins write them;
-- everyone may read them through public.campus_labels(); production refuses
-- writes until backups work (production guard, migration 0900).

create table public.building_labels (
  osm_id text primary key check (osm_id ~ '^(way|relation)/[0-9]{1,15}$'),
  block_no text check (char_length(block_no) between 1 and 16),
  name text check (char_length(name) between 1 and 120),
  category text not null
    check (category in ('academic', 'hostel', 'food', 'office', 'sports', 'gate', 'other')),
  aliases text[] not null default '{}' check (cardinality(aliases) <= 10),
  source text not null default 'admin_memory' check (source = 'admin_memory'),
  status text not null default 'approximate' check (status = 'approximate'),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id),
  updated_at timestamptz not null default now(),
  check (block_no is not null or name is not null)
);

create table public.entrance_labels (
  id uuid primary key default gen_random_uuid(),
  building_osm_id text not null references public.building_labels (osm_id) on delete cascade,
  point extensions.geometry(Point, 4326) not null,
  source text not null default 'admin_memory' check (source = 'admin_memory'),
  status text not null default 'approximate' check (status = 'approximate'),
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);
create index entrance_labels_building on public.entrance_labels (building_osm_id);

-- Who changed a label last, and when (set by the server, not the caller).
create function app.touch_label() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end
$$;
create trigger touch before update on public.building_labels
  for each row execute function app.touch_label();

-- Row-Level Security: admins only for writes; no direct table reads for anyone
-- but admins (the public reads through campus_labels()).
alter table public.building_labels enable row level security;
alter table public.entrance_labels enable row level security;
create policy "admin reads" on public.building_labels for select to authenticated
  using (app.has_role('admin'));
create policy "admin writes" on public.building_labels for all to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));
create policy "admin reads" on public.entrance_labels for select to authenticated
  using (app.has_role('admin'));
create policy "admin writes" on public.entrance_labels for all to authenticated
  using (app.has_role('admin')) with check (app.has_role('admin'));

grant select, insert, update, delete on public.building_labels, public.entrance_labels to authenticated;
grant all on public.building_labels, public.entrance_labels to service_role;
revoke all on public.building_labels, public.entrance_labels from anon;

/** All labels as JSON for the map (approximate, from memory). Returns nothing private. */
create function public.campus_labels() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'buildings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'osmId', l.osm_id, 'blockNo', l.block_no, 'name', l.name, 'category', l.category,
        'aliases', l.aliases, 'status', l.status, 'source', l.source, 'updatedAt', l.updated_at
      ) order by l.osm_id)
      from public.building_labels l), '[]'::jsonb),
    'entrances', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'buildingOsmId', e.building_osm_id,
        'point', jsonb_build_array(extensions.st_x(e.point), extensions.st_y(e.point)),
        'status', e.status, 'source', e.source
      ) order by e.created_at)
      from public.entrance_labels e), '[]'::jsonb)
  )
$$;
revoke execute on function public.campus_labels() from public;
grant execute on function public.campus_labels() to anon, authenticated, service_role;

-- Production stays locked (migration 0900).
create trigger production_guard before insert or update or delete or truncate on public.building_labels
  for each statement execute function app.guard_campus_write();
create trigger production_guard before insert or update or delete or truncate on public.entrance_labels
  for each statement execute function app.guard_campus_write();
