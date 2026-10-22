/**
 * A stand-in for our /api/sb proxy that behaves like the database for labels
 * (only admins can write; status and source are always set by the "database").
 * Used by the label E2E tests and the label-mode screenshots; RLS itself is
 * tested against a real Postgres in tests/db/labels.test.ts.
 */
import type { Page, Route } from '@playwright/test';

export interface Fake {
  role: 'admin' | 'editor';
  buildings: Record<string, unknown>[];
  entrances: Record<string, unknown>[];
  writes: { method: string; path: string; body: unknown }[];
}

export async function fakeSupabase(page: Page, fake: Fake) {
  await page.route('**/api/sb/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/sb/', '');
    const method = req.method();
    const raw = req.postData();
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const json = (status: number, b: unknown) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (path === 'rest/v1/rpc/campus_labels')
      return json(200, { buildings: fake.buildings, entrances: fake.entrances });
    if (path === 'auth/v1/token') {
      if (body?.password !== 'right')
        return json(400, { error_description: 'Invalid login credentials' });
      return json(200, {
        access_token: 'jwt',
        refresh_token: 'r',
        expires_in: 3600,
        user: { id: 'u1', email: body.email },
      });
    }
    if (path === 'auth/v1/logout') return route.fulfill({ status: 204 });
    if (path === 'rest/v1/profiles') return json(200, [{ role: fake.role }]);
    fake.writes.push({ method, path: `${path}${url.search}`, body });
    if (fake.role !== 'admin')
      return json(403, { message: 'new row violates row-level security policy' });
    if (path === 'rest/v1/building_labels' && method === 'POST') {
      const b = body as {
        osm_id: string;
        block_no: string | null;
        name: string | null;
        category: string;
        aliases: string[];
      };
      fake.buildings = fake.buildings.filter((x) => x.osmId !== b.osm_id);
      fake.buildings.push({
        osmId: b.osm_id,
        blockNo: b.block_no,
        name: b.name,
        category: b.category,
        aliases: b.aliases,
        status: 'approximate',
        source: 'admin_memory',
        updatedAt: new Date().toISOString(),
      });
      return route.fulfill({ status: 201 });
    }
    if (path === 'rest/v1/building_labels' && method === 'DELETE') {
      const id = decodeURIComponent((url.searchParams.get('osm_id') ?? '').replace('eq.', ''));
      fake.buildings = fake.buildings.filter((x) => x.osmId !== id);
      fake.entrances = fake.entrances.filter((x) => x.buildingOsmId !== id);
      return route.fulfill({ status: 204 });
    }
    if (path === 'rest/v1/entrance_labels' && method === 'POST') {
      const e = body as { building_osm_id: string; point: string };
      const m = /POINT\(([-\d.]+) ([-\d.]+)\)/.exec(e.point);
      const id = `e${fake.entrances.length + 1}`;
      fake.entrances.push({
        id,
        buildingOsmId: e.building_osm_id,
        point: [Number(m?.[1]), Number(m?.[2])],
        status: 'approximate',
        source: 'admin_memory',
      });
      return json(201, [{ id }]);
    }
    if (path === 'rest/v1/entrance_labels' && method === 'DELETE') {
      const id = (url.searchParams.get('id') ?? '').replace('eq.', '');
      fake.entrances = fake.entrances.filter((x) => x.id !== id);
      return route.fulfill({ status: 204 });
    }
    return json(404, {});
  });
}
