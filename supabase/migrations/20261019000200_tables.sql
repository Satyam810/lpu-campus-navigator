-- Campus data tables (spec §6.2), plus what Verify mode and publishing need:
-- zones, zone_assignments, verification_answers, review_items, campus_settings.
-- Ids are text so they map 1:1 to campus pack ids ([A-Za-z0-9_-], ≤ 64).

create domain public.record_id as text
  check (value ~ '^[A-Za-z0-9_-]{1,64}$');

-- ---------- people ----------

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role public.app_role,
  display_name text check (char_length(display_name) <= 80),
  created_at timestamptz not null default now()
);
comment on column public.profiles.role is 'null = signed up but no access yet; admin holds every role';

-- ---------- campus ----------

create table public.campus_settings (
  id boolean primary key default true check (id),
  name text not null check (char_length(name) between 1 and 120),
  bounds extensions.geometry(Polygon, 4326) not null,
  -- The main gates for the ground-truth rule (spec §6.3), chosen on campus. Entrance ids.
  main_gate_ids text[] not null default '{}' check (cardinality(main_gate_ids) <= 3),
  allowed_island_node_ids text[] not null default '{}'
);

create table public.schedules (
  id public.record_id primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 1 and 120),
  weekly jsonb not null default '{}',
  timezone text not null default 'Asia/Kolkata' check (timezone = 'Asia/Kolkata'),
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  data_source public.data_source not null default 'manual',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now()
);

create table public.schedule_exceptions (
  id uuid primary key default gen_random_uuid(),
  schedule_id public.record_id not null references public.schedules (id) on delete cascade,
  date_from date not null,
  date_to date not null,
  kind public.exception_kind not null,
  hours jsonb,
  reason text not null check (char_length(reason) between 1 and 200),
  check (date_from <= date_to)
);

-- Shared provenance columns (spec §6.1) are repeated per table for clarity.
create table public.buildings (
  id public.record_id primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 1 and 120),
  name_hi text check (char_length(name_hi) <= 120),
  block_no text check (char_length(block_no) <= 16),
  aliases text[] not null default '{}',
  category text not null default 'building' check (char_length(category) between 1 and 40),
  footprint extensions.geometry(Polygon, 4326) not null,
  height_m numeric check (height_m > 0 and height_m <= 300),
  floors int check (floors between 0 and 80),
  schedule_id public.record_id references public.schedules (id) on delete set null,
  description text check (char_length(description) <= 1000),
  photo_url text,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  data_source public.data_source not null default 'manual',
  osm_id text unique,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table public.path_nodes (
  id public.record_id primary key default gen_random_uuid()::text,
  point extensions.geometry(Point, 4326) not null,
  level int not null default 0,
  osm_id text unique
);

create table public.entrances (
  id public.record_id primary key default gen_random_uuid()::text,
  building_id public.record_id references public.buildings (id) on delete cascade,
  node_id public.record_id not null references public.path_nodes (id),
  point extensions.geometry(Point, 4326) not null,
  kind public.entrance_kind not null,
  step_free boolean,
  access public.access_level not null default 'public',
  schedule_id public.record_id references public.schedules (id) on delete set null,
  photo_url text,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  data_source public.data_source not null default 'manual',
  osm_id text unique,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check ((kind = 'gate') = (building_id is null))
);

create table public.places (
  id public.record_id primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 1 and 120),
  name_hi text check (char_length(name_hi) <= 120),
  aliases text[] not null default '{}',
  category text not null check (char_length(category) between 1 and 40),
  point extensions.geometry(Point, 4326) not null,
  building_id public.record_id references public.buildings (id) on delete set null,
  node_id public.record_id references public.path_nodes (id),
  floor int check (floor between -5 and 80),
  room_from text check (char_length(room_from) <= 16),
  room_to text check (char_length(room_to) <= 16),
  schedule_id public.record_id references public.schedules (id) on delete set null,
  indoor_navigable boolean not null default false check (not indoor_navigable),
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  data_source public.data_source not null default 'manual',
  osm_id text unique,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (building_id is not null or node_id is not null)
);

create table public.path_edges (
  id public.record_id primary key default gen_random_uuid()::text,
  from_node public.record_id not null references public.path_nodes (id),
  to_node public.record_id not null references public.path_nodes (id),
  kind public.edge_kind not null default 'footway',
  length_m numeric not null check (length_m > 0 and length_m <= 5000),
  one_way boolean not null default false,
  step_free boolean,
  surface text check (char_length(surface) <= 30),
  width_m numeric check (width_m > 0 and width_m <= 100),
  access public.access_level not null default 'public',
  schedule_id public.record_id references public.schedules (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  data_source public.data_source not null default 'manual',
  osm_id text unique,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (from_node <> to_node)
);

create table public.landmarks (
  id public.record_id primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 1 and 120),
  name_hi text check (char_length(name_hi) <= 120),
  point extensions.geometry(Point, 4326) not null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  data_source public.data_source not null default 'manual',
  osm_id text unique,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table public.qr_points (
  id text primary key check (id ~ '^[A-Z0-9]{3,12}$'),
  label text not null check (char_length(label) between 1 and 120),
  point extensions.geometry(Point, 4326) not null,
  heading_deg numeric not null check (heading_deg >= 0 and heading_deg < 360),
  building_id public.record_id references public.buildings (id) on delete set null,
  node_id public.record_id not null references public.path_nodes (id),
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  data_source public.data_source not null default 'manual',
  osm_id text unique,
  locked_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

create table public.closures (
  id public.record_id primary key default gen_random_uuid()::text,
  target_type public.closure_target not null,
  target_id text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  reason text not null check (char_length(reason) between 1 and 200),
  reliability public.closure_reliability not null,
  check (ends_at is null or ends_at > starts_at)
);

create table public.room_formats (
  id public.record_id primary key,
  template text not null check (char_length(template) <= 40),
  description text not null check (char_length(description) <= 200),
  example text not null check (char_length(example) <= 32),
  source text not null check (char_length(source) <= 200)
);

create table public.search_dictionary (
  term text not null check (char_length(term) between 1 and 60),
  maps_to_type public.dictionary_target not null,
  maps_to_id text not null,
  kind public.dictionary_kind not null,
  verification_status public.verification_status not null default 'unverified',
  primary key (term, maps_to_type, maps_to_id)
);

-- ---------- Verify mode ----------

create table public.zones (
  id public.record_id primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 1 and 80),
  area extensions.geometry(Polygon, 4326) not null
);

create table public.zone_assignments (
  zone_id public.record_id not null references public.zones (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (zone_id, user_id)
);

create table public.verification_answers (
  id uuid primary key default gen_random_uuid(),
  target_type public.verify_target not null,
  target_id text not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  answer public.verify_answer not null,
  proposed_point extensions.geometry(Point, 4326),
  photo_path text check (char_length(photo_path) <= 300),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  -- Spec §7: two INDEPENDENT confirmations. One person, one answer per item.
  unique (target_type, target_id, user_id),
  check ((answer = 'move') = (proposed_point is not null))
);

create table public.review_items (
  id uuid primary key default gen_random_uuid(),
  target_type text not null,
  target_id text not null,
  kind public.review_kind not null,
  payload jsonb not null default '{}',
  status public.review_status not null default 'open',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null
);
create unique index review_items_one_open
  on public.review_items (target_type, target_id, kind)
  where status = 'open';

-- ---------- feedback, audit, publishing, metrics ----------

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  target_type text,
  target_id text,
  category text not null check (char_length(category) <= 40),
  message text not null check (char_length(message) <= 1000),
  status public.report_status not null default 'new',
  handled_by uuid references auth.users (id) on delete set null
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null check (action in ('insert', 'update', 'delete', 'verify', 'publish', 'rollback', 'role_change', 'import')),
  entity text not null,
  entity_id text,
  diff jsonb
);

create table public.pack_versions (
  version int primary key check (version > 0),
  schema_version int not null,
  file text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes int not null check (size_bytes > 0),
  published_at timestamptz not null default now(),
  published_by uuid references auth.users (id) on delete set null,
  change_summary jsonb not null default '{}',
  status public.pack_status not null
);
create unique index pack_versions_one_live on public.pack_versions (status) where status = 'live';

create table public.metrics_daily (
  day date not null,
  metric text not null,
  dimension text not null default '' check (char_length(dimension) <= 60),
  value bigint not null default 0,
  primary key (day, metric, dimension)
);

-- ---------- indexes ----------
create index buildings_footprint_idx on public.buildings using gist (footprint);
create index entrances_point_idx on public.entrances using gist (point);
create index places_point_idx on public.places using gist (point);
create index path_nodes_point_idx on public.path_nodes using gist (point);
create index landmarks_point_idx on public.landmarks using gist (point);
create index zones_area_idx on public.zones using gist (area);
create index entrances_building_idx on public.entrances (building_id);
create index path_edges_from_idx on public.path_edges (from_node);
create index path_edges_to_idx on public.path_edges (to_node);
create index verification_answers_target_idx on public.verification_answers (target_type, target_id);
