-- Gate and entrance rules (Satyam: LPU has six entry gates with different rules
-- for students, visitors and vehicles).
--   name            e.g. "Gate 1"; expected for gates.
--   access          (existing) who may WALK through: public = visitors, students
--                   and staff; students = students and staff with ID; staff; restricted.
--   vehicle_access  none / allowed / only (vehicles only, no walking);
--                   null = unknown (never guessed from OSM).
-- "Main gates" (campus_settings.main_gate_ids) must be gates visitors may walk
-- through: enforced by validation before every publish.

create type public.vehicle_access as enum ('none', 'allowed', 'only');

alter table public.entrances
  add column name text check (char_length(name) between 1 and 80),
  add column vehicle_access public.vehicle_access;

comment on column public.entrances.access is
  'Who may walk through: public = visitors, students and staff; students = students and staff (ID); staff; restricted';
comment on column public.entrances.vehicle_access is
  'none / allowed / only (vehicles only, no walking); null = unknown';

-- Manual edits of the new fields lock them too (the OSM import never overwrites them).
drop trigger before_update on public.entrances;
create trigger before_update before update on public.entrances for each row
  execute function app.before_campus_update(
    'point', 'kind', 'access', 'step_free', 'building_id', 'node_id', 'name', 'vehicle_access'
  );
