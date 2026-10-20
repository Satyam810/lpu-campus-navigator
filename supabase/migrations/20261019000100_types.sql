-- Types shared by the campus data tables (spec §6).
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

-- Private helpers for security policies live here (not exposed through the API).
create schema if not exists app;
revoke all on schema app from public;

create type public.verification_status as enum ('unverified', 'field_verified', 'disputed');
create type public.data_source as enum ('osm', 'manual', 'volunteer', 'university');
create type public.access_level as enum ('public', 'students', 'staff', 'restricted');
create type public.entrance_kind as enum ('main', 'side', 'gate', 'service');
create type public.edge_kind as enum (
  'road', 'footway', 'covered', 'stairs', 'ramp', 'lift', 'indoor_corridor', 'floor_transition'
);
create type public.app_role as enum ('verifier', 'editor', 'reviewer', 'publisher', 'admin');
create type public.exception_kind as enum ('closed', 'open', 'special_hours');
create type public.closure_target as enum ('building', 'entrance', 'edge', 'place');
create type public.closure_reliability as enum ('confirmed', 'reported');
create type public.dictionary_kind as enum ('alias', 'nickname', 'hinglish', 'abbrev');
create type public.dictionary_target as enum ('building', 'place', 'landmark', 'category');
create type public.verify_target as enum ('building', 'entrance', 'place', 'path_edge', 'landmark', 'qr_point');
create type public.verify_answer as enum ('confirm', 'move', 'not_exists');
create type public.review_kind as enum (
  'disputed', 'move_proposed', 'missing_reported', 'import_changed', 'missing_in_osm'
);
create type public.review_status as enum ('open', 'resolved', 'dismissed');
create type public.pack_status as enum ('live', 'previous', 'rolled_back');
create type public.report_status as enum ('new', 'fixed', 'rejected');
