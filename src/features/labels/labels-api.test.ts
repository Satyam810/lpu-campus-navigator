import { describe, expect, it, vi } from 'vitest';
import { createLabelsApi } from './labels-api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function api(responses: Response[]) {
  const fetchMock = vi.fn(async () => responses.shift() ?? json({}));
  const storage = new Map<string, string>();
  const store = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  };
  return { a: createLabelsApi(fetchMock as unknown as typeof fetch, store), fetchMock, storage };
}
const call = (m: ReturnType<typeof vi.fn>, i = 0) =>
  m.mock.calls[i] as unknown as [string, RequestInit];

describe('labels API (all through our own /api/sb)', () => {
  it('reads all labels for everyone', async () => {
    const { a, fetchMock } = api([json({ buildings: [], entrances: [] })]);
    expect(await a.fetchLabels()).toEqual({ buildings: [], entrances: [] });
    expect(call(fetchMock)[0]).toBe('/api/sb/rest/v1/rpc/campus_labels');
  });

  it('a missing or broken label service just means no labels (the map still works)', async () => {
    const { a } = api([new Response('Not configured', { status: 503 })]);
    expect(await a.fetchLabels()).toEqual({ buildings: [], entrances: [] });
  });

  it('signs in with email and password and checks the admin role', async () => {
    const { a, fetchMock } = api([
      json({
        access_token: 'jwt',
        refresh_token: 'r',
        expires_in: 3600,
        user: { id: 'u1', email: 'a@b.c' },
      }),
      json([{ role: 'admin' }]),
    ]);
    const s = await a.signIn('a@b.c', 'pw');
    expect(s).toMatchObject({ userId: 'u1', isAdmin: true });
    const [url, init] = call(fetchMock);
    expect(url).toBe('/api/sb/auth/v1/token?grant_type=password');
    expect(JSON.parse(String(init.body))).toEqual({ email: 'a@b.c', password: 'pw' });
    expect(call(fetchMock, 1)[0]).toBe('/api/sb/rest/v1/profiles?select=role&user_id=eq.u1');
  });

  it('a wrong password is a clear error, not a crash', async () => {
    const { a } = api([json({ error_description: 'Invalid login credentials' }, 400)]);
    await expect(a.signIn('a@b.c', 'bad')).rejects.toThrow('Invalid login credentials');
  });

  it('saves a label as an upsert, never sending status or source (the database sets them)', async () => {
    const { a, fetchMock } = api([
      json({ access_token: 'jwt', refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } }),
      json([{ role: 'admin' }]),
      json([{}]),
    ]);
    await a.signIn('a@b.c', 'pw');
    await a.saveLabel({
      osmId: 'way/1',
      blockNo: '34',
      name: null,
      category: 'academic',
      aliases: ['x'],
    });
    const [url, init] = call(fetchMock, 2);
    expect(url).toBe('/api/sb/rest/v1/building_labels?on_conflict=osm_id');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe('Bearer jwt');
    expect(headers.get('prefer')).toMatch(/resolution=merge-duplicates/);
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      osm_id: 'way/1',
      block_no: '34',
      name: null,
      category: 'academic',
      aliases: ['x'],
    });
    expect(body).not.toHaveProperty('status');
    expect(body).not.toHaveProperty('source');
  });

  it('a save answered "201 Created" with an empty body (what Supabase sends) succeeds', async () => {
    const { a } = api([
      json({ access_token: 'jwt', refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } }),
      json([{ role: 'admin' }]),
      new Response(null, { status: 201 }),
    ]);
    await a.signIn('a@b.c', 'pw');
    await expect(
      a.saveLabel({ osmId: 'way/1', blockNo: '34', name: null, category: 'academic', aliases: [] }),
    ).resolves.toBeUndefined();
  });

  it('deletes by OSM id, encoded', async () => {
    const { a, fetchMock } = api([
      json({ access_token: 'jwt', refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } }),
      json([{ role: 'admin' }]),
      new Response(null, { status: 204 }),
    ]);
    await a.signIn('a@b.c', 'pw');
    await a.deleteLabel('way/1');
    expect(call(fetchMock, 2)[0]).toBe('/api/sb/rest/v1/building_labels?osm_id=eq.way%2F1');
    expect(call(fetchMock, 2)[1].method).toBe('DELETE');
  });

  it('adds an entrance as a point on the building', async () => {
    const { a, fetchMock } = api([
      json({ access_token: 'jwt', refresh_token: 'r', expires_in: 3600, user: { id: 'u1' } }),
      json([{ role: 'admin' }]),
      json([{ id: 'e1' }]),
    ]);
    await a.signIn('a@b.c', 'pw');
    expect(await a.addEntrance('way/1', [75.7, 31.25])).toBe('e1');
    expect(JSON.parse(String(call(fetchMock, 2)[1].body))).toEqual({
      building_osm_id: 'way/1',
      point: 'SRID=4326;POINT(75.7 31.25)',
    });
  });

  it('refuses to write when not signed in', async () => {
    const { a, fetchMock } = api([]);
    await expect(a.deleteLabel('way/1')).rejects.toThrow(/sign in/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
