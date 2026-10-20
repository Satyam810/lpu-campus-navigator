-- Operations: pack storage bucket, health check, anonymous metrics.

-- Public bucket for packs and the manifest. No storage policies are added for
-- API users, so only server code (service role) can write here.
insert into storage.buckets (id, name, public) values ('packs', 'packs', true)
on conflict (id) do nothing;

/**
 * Called every 30 minutes by the health-check workflow with the publishable
 * key. It runs a real database query, which also keeps free Supabase projects
 * from pausing. Returns nothing sensitive.
 */
create function public.health_check() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'ok', true,
    'at', now(),
    'liveVersion', (select version from public.pack_versions where status = 'live')
  )
$$;
revoke execute on function public.health_check() from public;
grant execute on function public.health_check() to anon, authenticated, service_role;

/** Daily counters (spec §14). Only server code may call this. */
create function app.record_metric(metric_name text, dimension_value text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if metric_name not in ('app_open', 'search', 'search_no_result', 'search_result_tap',
                    'route_requested', 'route_failed', 'pack_download_failed') then
    raise exception 'unknown metric %', metric_name using errcode = '22023';
  end if;
  insert into public.metrics_daily (day, metric, dimension, value)
  values ((now() at time zone 'Asia/Kolkata')::date, metric_name, left(coalesce(dimension_value, ''), 60), 1)
  on conflict (day, metric, dimension) do update set value = public.metrics_daily.value + 1;
end
$$;
revoke execute on function app.record_metric(text, text) from public, anon, authenticated;
grant execute on function app.record_metric(text, text) to service_role;
