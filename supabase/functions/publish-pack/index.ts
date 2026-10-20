// POST /functions/v1/publish-pack  {"action":"publish"} | {"action":"rollback","toVersion":3}
// Caller: a signed-in user. The publisher/admin role is checked here, server-side.
import { canPublish, publishPack, rollbackPack } from '../_shared/server.bundle.js';
import { admin, db, gunzip, gzip, json, packStorage, sha256Hex } from '../_shared/platform.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'Sign in first.' });
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return json(401, { error: 'Your session is not valid. Sign in again.' });
  if (!(await canPublish(db, data.user.id))) {
    return json(403, { error: 'Only publishers can publish or roll back.' });
  }

  const body = (await req.json().catch(() => ({}))) as { action?: string; toVersion?: unknown };
  const deps = { db, storage: packStorage, gzip, gunzip, sha256Hex, now: () => new Date() };
  if (body.action === 'rollback') {
    const result = await rollbackPack(deps, {
      actor: data.user.id,
      toVersion: Number(body.toVersion),
    });
    return json(result.ok ? 200 : 409, result);
  }
  if (body.action !== undefined && body.action !== 'publish')
    return json(400, { error: 'Unknown action.' });
  const result = await publishPack(deps, { actor: data.user.id });
  const status = result.ok
    ? 200
    : result.reason === 'invalid'
      ? 422
      : result.reason === 'locked'
        ? 423
        : 503;
  return json(status, result);
});
