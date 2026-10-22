/**
 * Labels and admin sign-in, all through our own /api/sb (src/server/sb-proxy.ts).
 * The server decides everything that matters: Row-Level Security lets only
 * admins write, and status/source are fixed by the database. This client
 * never sends them, so it cannot claim a label is verified.
 */
import type { LngLat } from '../../core/geo/distance';
import type { CampusLabels, LabelCategory } from './apply-labels';

const BASE = '/api/sb';
const SESSION_KEY = 'labels.session';

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
  email?: string;
  isAdmin: boolean;
}

export interface LabelInput {
  osmId: string;
  blockNo: string | null;
  name: string | null;
  category: LabelCategory;
  aliases: string[];
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const EMPTY: CampusLabels = { buildings: [], entrances: [] };

async function errorText(res: Response) {
  try {
    const body = (await res.json()) as {
      error_description?: string;
      message?: string;
      msg?: string;
    };
    return body.error_description ?? body.message ?? body.msg ?? `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

export function createLabelsApi(
  fetcher: typeof fetch = fetch,
  store: Store | null = safeSession(),
) {
  let session: Session | null = read();

  function read(): Session | null {
    try {
      const raw = store?.getItem(SESSION_KEY);
      const s = raw ? (JSON.parse(raw) as Session) : null;
      return s && s.expiresAt > Date.now() ? s : null;
    } catch {
      return null;
    }
  }
  function write(s: Session | null) {
    session = s;
    try {
      if (s) store?.setItem(SESSION_KEY, JSON.stringify(s));
      else store?.removeItem(SESSION_KEY);
    } catch {
      /* private mode: stay signed in for this page only */
    }
  }
  const authed = (init: RequestInit = {}): RequestInit => {
    if (!session) throw new Error('Sign in first.');
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${session.accessToken}`);
    if (init.body) headers.set('content-type', 'application/json');
    return { ...init, headers };
  };
  async function send(path: string, init: RequestInit) {
    const res = await fetcher(`${BASE}/${path}`, authed(init));
    if (res.status === 401) {
      write(null);
      throw new Error('Your session ended. Sign in again.');
    }
    if (!res.ok) throw new Error(await errorText(res));
    // "return=minimal" answers 201/204 with no body.
    const text = await res.text();
    return text ? (JSON.parse(text) as unknown) : null;
  }

  return {
    session: () => session,

    async fetchLabels(): Promise<CampusLabels> {
      try {
        const res = await fetcher(`${BASE}/rest/v1/rpc/campus_labels`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        });
        if (!res.ok) return EMPTY;
        const body = (await res.json()) as Partial<CampusLabels>;
        // Only well-formed labels; never anything claiming to be more than approximate.
        const ok = (x: { status?: unknown; source?: unknown }) =>
          x.status === 'approximate' && x.source === 'admin_memory';
        return {
          buildings: (Array.isArray(body.buildings) ? body.buildings : []).filter(
            (b) => typeof b.osmId === 'string' && ok(b),
          ),
          entrances: (Array.isArray(body.entrances) ? body.entrances : []).filter(
            (e) => typeof e.buildingOsmId === 'string' && Array.isArray(e.point) && ok(e),
          ),
        };
      } catch {
        return EMPTY;
      }
    },

    async signIn(email: string, password: string): Promise<Session> {
      const res = await fetcher(`${BASE}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error(await errorText(res));
      const t = (await res.json()) as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        user: { id: string; email?: string };
      };
      const s: Session = {
        accessToken: t.access_token,
        refreshToken: t.refresh_token,
        expiresAt: Date.now() + t.expires_in * 1000,
        userId: t.user.id,
        ...(t.user.email !== undefined && { email: t.user.email }),
        isAdmin: false,
      };
      write(s);
      const roles = (await send(
        `rest/v1/profiles?select=role&user_id=eq.${encodeURIComponent(s.userId)}`,
        {
          method: 'GET',
        },
      )) as { role: string | null }[];
      const full = { ...s, isAdmin: roles[0]?.role === 'admin' };
      write(full);
      return full;
    },

    async signOut() {
      if (session) {
        await fetcher(`${BASE}/auth/v1/logout`, authed({ method: 'POST' })).catch(() => undefined);
      }
      write(null);
    },

    async saveLabel(l: LabelInput) {
      await send('rest/v1/building_labels?on_conflict=osm_id', {
        method: 'POST',
        headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          osm_id: l.osmId,
          block_no: l.blockNo,
          name: l.name,
          category: l.category,
          aliases: l.aliases,
        }),
      });
    },

    async deleteLabel(osmId: string) {
      await send(`rest/v1/building_labels?osm_id=eq.${encodeURIComponent(osmId)}`, {
        method: 'DELETE',
      });
    },

    async addEntrance(buildingOsmId: string, [lng, lat]: LngLat): Promise<string> {
      const rows = (await send('rest/v1/entrance_labels?select=id', {
        method: 'POST',
        headers: { prefer: 'return=representation' },
        body: JSON.stringify({
          building_osm_id: buildingOsmId,
          point: `SRID=4326;POINT(${lng} ${lat})`,
        }),
      })) as { id: string }[];
      const id = rows[0]?.id;
      if (!id) throw new Error('The entrance was not saved.');
      return id;
    },

    async deleteEntrance(id: string) {
      await send(`rest/v1/entrance_labels?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
  };
}

export type LabelsApi = ReturnType<typeof createLabelsApi>;

function safeSession(): Store | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}
