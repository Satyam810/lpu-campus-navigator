import { describe, expect, it, vi } from 'vitest';
import { proxySupabase } from './sb-proxy';

const env = {
  SUPABASE_URL: 'https://staging.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
};
const ok = () =>
  new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
const call = (path: string, init: RequestInit = {}, e: Partial<typeof env> = env) => {
  const fetchImpl = vi.fn(async () => ok());
  const res = proxySupabase(new Request(`https://site.example/api/sb/${path}`, init), e, fetchImpl);
  return { res, fetchImpl };
};

describe('own-origin Supabase proxy', () => {
  it.each([
    ['POST', 'rest/v1/rpc/campus_labels'],
    ['POST', 'auth/v1/token?grant_type=password'],
    ['POST', 'auth/v1/token?grant_type=refresh_token'],
    ['GET', 'auth/v1/user'],
    ['POST', 'auth/v1/logout'],
    ['GET', 'rest/v1/profiles?select=role&user_id=eq.00000000-0000-0000-0000-000000000000'],
    ['POST', 'rest/v1/building_labels?on_conflict=osm_id'],
    ['PATCH', 'rest/v1/building_labels?osm_id=eq.way%2F1'],
    ['DELETE', 'rest/v1/building_labels?osm_id=eq.way%2F1'],
    ['POST', 'rest/v1/entrance_labels'],
    ['DELETE', 'rest/v1/entrance_labels?id=eq.abc'],
  ])('passes %s %s to the configured project with the public key', async (method, path) => {
    const { res, fetchImpl } = call(path, {
      method,
      body: method === 'GET' || method === 'DELETE' ? null : '{}',
    });
    expect((await res).status).toBe(200);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://staging.supabase.co/${path}`);
    expect(new Headers(init.headers).get('apikey')).toBe('sb_publishable_test');
  });

  it.each([
    ['GET', 'rest/v1/buildings'],
    ['POST', 'rest/v1/profiles'],
    ['PATCH', 'rest/v1/profiles?user_id=eq.x'],
    ['POST', 'rest/v1/rpc/apply_verification'],
    ['POST', 'auth/v1/signup'],
    ['GET', 'storage/v1/object/public/packs/x'],
    ['GET', 'functions/v1/publish-pack'],
    ['GET', '../etc/passwd'],
  ])('refuses anything else: %s %s', async (method, path) => {
    const { res, fetchImpl } = call(path, { method });
    expect((await res).status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("forwards the signed-in user's token, never cookies", async () => {
    const { res, fetchImpl } = call('rest/v1/building_labels', {
      method: 'POST',
      body: '{}',
      headers: {
        authorization: 'Bearer user-jwt',
        cookie: 'session=1',
        prefer: 'return=representation',
      },
    });
    await res;
    const headers = new Headers(
      (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].headers,
    );
    expect(headers.get('authorization')).toBe('Bearer user-jwt');
    expect(headers.get('prefer')).toBe('return=representation');
    expect(headers.get('cookie')).toBeNull();
  });

  it('answers 503 when this deployment is not configured, without contacting anything', async () => {
    const { res, fetchImpl } = call(
      'rest/v1/rpc/campus_labels',
      { method: 'POST', body: '{}' },
      {},
    );
    expect((await res).status).toBe(503);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('is never cached', async () => {
    const { res } = call('rest/v1/rpc/campus_labels', { method: 'POST', body: '{}' });
    expect((await res).headers.get('cache-control')).toBe('no-store');
  });
});
