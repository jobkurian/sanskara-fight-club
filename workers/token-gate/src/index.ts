interface Env {
  SANSKARA_TOKENS_DB: D1Database;
  SANSKARA_TOKENS_KV?: KVNamespace;
}

interface TokenProgress {
  playerId?: string;
  roundIndex?: number;
  wins?: number;
  completed?: boolean;
  updatedAt?: string;
}

interface TokenRecord {
  status: 'master' | 'unused' | 'used';
  token?: string;
  usedAt?: string;
  name?: string;
  instagram?: string;
  ip?: string;
  city?: string;
  country?: string;
  lat?: string;
  lon?: string;
  lastSeen?: string;
  points?: number;
  progress?: TokenProgress;
}

interface TokenRow {
  hash: string;
  status: string;
  token: string | null;
  used_at: string | null;
  name: string | null;
  instagram: string | null;
  ip: string | null;
  city: string | null;
  country: string | null;
  lat: string | null;
  lon: string | null;
  last_seen: string | null;
  points: number | null;
  progress: string | null;
}

const CONFIG_GATE_KEY = 'token_gate_enabled';
const LEGACY_CONFIG_GATE_KEY = '__config:token_gate_enabled';

const ALLOWED_ORIGINS = new Set([
  'https://jobkurian.github.io',
  'https://s0u1ls.github.io',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
]);

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://jobkurian.github.io';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Token',
    'Vary': 'Origin',
  };
}

function json(body: Record<string, unknown>, status: number, request: Request): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(request),
    },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateToken(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function parseLegacyRecord(raw: string | null): TokenRecord | null {
  if (!raw) return null;
  if (raw === 'master') return { status: 'master' };
  if (raw === 'unused') return { status: 'unused' };
  if (raw.startsWith('used:')) return { status: 'used', usedAt: raw.slice(5) };
  try {
    const parsed = JSON.parse(raw) as Partial<TokenRecord>;
    if (parsed.status === 'master' || parsed.status === 'unused' || parsed.status === 'used') {
      return {
        status: parsed.status,
        token: typeof parsed.token === 'string' ? parsed.token : undefined,
        usedAt: typeof parsed.usedAt === 'string' ? parsed.usedAt : undefined,
        name: typeof parsed.name === 'string' ? parsed.name : undefined,
        instagram: typeof parsed.instagram === 'string' ? parsed.instagram : undefined,
        ip: typeof parsed.ip === 'string' ? parsed.ip : undefined,
        city: typeof parsed.city === 'string' ? parsed.city : undefined,
        country: typeof parsed.country === 'string' ? parsed.country : undefined,
        lat: typeof parsed.lat === 'string' ? parsed.lat : undefined,
        lon: typeof parsed.lon === 'string' ? parsed.lon : undefined,
        lastSeen: typeof parsed.lastSeen === 'string' ? parsed.lastSeen : undefined,
        points: typeof parsed.points === 'number' ? parsed.points : undefined,
        progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : undefined,
      };
    }
  } catch {
    // fall through
  }
  return null;
}

function parseProgress(raw: string | null): TokenProgress | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as TokenProgress) : undefined;
  } catch {
    return undefined;
  }
}

function rowToRecord(row: TokenRow): TokenRecord {
  const status = row.status === 'master' || row.status === 'unused' || row.status === 'used' ? row.status : 'used';
  return {
    status,
    token: row.token ?? undefined,
    usedAt: row.used_at ?? undefined,
    name: row.name ?? undefined,
    instagram: row.instagram ?? undefined,
    ip: row.ip ?? undefined,
    city: row.city ?? undefined,
    country: row.country ?? undefined,
    lat: row.lat ?? undefined,
    lon: row.lon ?? undefined,
    lastSeen: row.last_seen ?? undefined,
    points: row.points ?? 0,
    progress: parseProgress(row.progress),
  };
}

async function getTokenByHash(env: Env, hash: string): Promise<TokenRecord | null> {
  const row = await env.SANSKARA_TOKENS_DB.prepare('SELECT * FROM tokens WHERE hash = ?')
    .bind(hash)
    .first<TokenRow>();
  if (row) return rowToRecord(row);

  // Read-only fallback migration from legacy KV if not yet in D1
  if (env.SANSKARA_TOKENS_KV) {
    const legacy = parseLegacyRecord(await env.SANSKARA_TOKENS_KV.get(hash));
    if (legacy) {
      await env.SANSKARA_TOKENS_DB.prepare(
        `INSERT OR IGNORE INTO tokens
          (hash, status, token, used_at, name, instagram, ip, city, country, lat, lon, last_seen, points, progress)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          hash,
          legacy.status,
          legacy.token ?? null,
          legacy.usedAt ?? null,
          legacy.name ?? null,
          legacy.instagram ?? null,
          legacy.ip ?? null,
          legacy.city ?? null,
          legacy.country ?? null,
          legacy.lat ?? null,
          legacy.lon ?? null,
          legacy.lastSeen ?? null,
          legacy.points ?? 0,
          legacy.progress ? JSON.stringify(legacy.progress) : null,
        )
        .run();
      return legacy;
    }
  }
  return null;
}

async function isGateEnabled(env: Env): Promise<boolean> {
  const row = await env.SANSKARA_TOKENS_DB.prepare('SELECT value FROM config WHERE key = ?')
    .bind(CONFIG_GATE_KEY)
    .first<{ value: string }>();
  if (row) return row.value !== 'false';

  if (env.SANSKARA_TOKENS_KV) {
    const legacyVal = await env.SANSKARA_TOKENS_KV.get(LEGACY_CONFIG_GATE_KEY);
    if (legacyVal !== null) {
      await env.SANSKARA_TOKENS_DB.prepare('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)')
        .bind(CONFIG_GATE_KEY, legacyVal)
        .run();
      return legacyVal !== 'false';
    }
  }
  return true;
}

async function isAdmin(request: Request, env: Env): Promise<boolean> {
  const adminToken = (request.headers.get('X-Admin-Token') ?? '').trim();
  if (!adminToken) return false;
  const hash = await sha256Hex(adminToken);
  const record = await getTokenByHash(env, hash);
  return record?.status === 'master';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/status') {
      const enabled = await isGateEnabled(env);
      return json({ ok: true, enabled }, 200, request);
    }

    if (request.method === 'GET' && url.pathname === '/leaderboard') {
      const { results } = await env.SANSKARA_TOKENS_DB.prepare(
        `SELECT name, instagram, points
         FROM tokens
         WHERE status != 'master' AND (status = 'used' OR points > 0)
         ORDER BY points DESC, LOWER(COALESCE(name, 'Anonymous')) ASC
         LIMIT 50`,
      ).all<{ name: string | null; instagram: string | null; points: number | null }>();

      const entries = (results ?? []).map((r) => ({
        name: r.name || 'Anonymous',
        ...(r.instagram ? { instagram: r.instagram } : {}),
        points: r.points ?? 0,
      }));
      return json({ ok: true, entries }, 200, request);
    }

    if (request.method !== 'POST') {
      return json({ ok: false, error: 'Method not allowed' }, 405, request);
    }

    if (url.pathname === '/verify') {
      let token = '';
      try {
        const body = (await request.json()) as { token?: unknown };
        if (typeof body.token === 'string') {
          token = body.token.trim();
        }
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }

      if (!token) {
        return json({ ok: false, error: 'Please enter an access token.' }, 400, request);
      }

      const hash = await sha256Hex(token);
      const record = await getTokenByHash(env, hash);

      if (record?.status === 'master') {
        return json({ ok: true, type: 'master', hash }, 200, request);
      }

      if (record?.status === 'unused') {
        const cf = (request as Request & { cf?: Record<string, unknown> }).cf ?? {};
        const lat = typeof cf.latitude === 'string' || typeof cf.latitude === 'number' ? String(cf.latitude) : null;
        const lon = typeof cf.longitude === 'string' || typeof cf.longitude === 'number' ? String(cf.longitude) : null;
        const res = await env.SANSKARA_TOKENS_DB.prepare(
          `UPDATE tokens
           SET status = 'used',
               token = COALESCE(token, ?),
               used_at = ?,
               ip = ?,
               city = ?,
               country = ?,
               lat = ?,
               lon = ?
           WHERE hash = ? AND status = 'unused'`,
        )
          .bind(
            token,
            new Date().toISOString(),
            request.headers.get('CF-Connecting-IP') ?? null,
            typeof cf.city === 'string' ? cf.city : null,
            typeof cf.country === 'string' ? cf.country : null,
            lat,
            lon,
            hash,
          )
          .run();

        if ((res.meta?.changes ?? 0) === 0) {
          return json({ ok: false, error: 'This one-time token has already been used.' }, 403, request);
        }
        return json({ ok: true, type: 'one-time', hash }, 200, request);
      }

      if (record?.status === 'used') {
        return json({ ok: false, error: 'This one-time token has already been used.' }, 403, request);
      }

      return json({ ok: false, error: 'Invalid access token.' }, 403, request);
    }

    if (url.pathname === '/verify-name') {
      let token = '';
      let hashInput = '';
      let firstName = '';
      let instagram = '';
      try {
        const body = (await request.json()) as { token?: unknown; hash?: unknown; firstName?: unknown; instagram?: unknown };
        if (typeof body.token === 'string') token = body.token.trim();
        if (typeof body.hash === 'string') hashInput = body.hash.trim();
        if (typeof body.firstName === 'string') firstName = body.firstName.trim().slice(0, 80);
        if (typeof body.instagram === 'string') instagram = body.instagram.trim().replace(/^@+/, '').slice(0, 40);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }

      if ((!token && !hashInput) || !firstName) {
        return json({ ok: false, error: 'Missing token or first name' }, 400, request);
      }

      const hash = hashInput || (await sha256Hex(token));
      const record = await getTokenByHash(env, hash);
      if (record && record.status !== 'master') {
        await env.SANSKARA_TOKENS_DB.prepare(
          `UPDATE tokens
           SET name = ?,
               instagram = CASE WHEN ? != '' THEN ? ELSE instagram END,
               token = COALESCE(token, NULLIF(?, ''))
           WHERE hash = ? AND status != 'master'`,
        )
          .bind(firstName, instagram, instagram, token, hash)
          .run();
      }
      return json({ ok: true }, 200, request);
    }

    if (url.pathname === '/check') {
      let hash = '';
      let name = '';
      try {
        const body = (await request.json()) as { hash?: unknown; name?: unknown };
        if (typeof body.hash === 'string') hash = body.hash.trim();
        if (typeof body.name === 'string') name = body.name.trim().slice(0, 80);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
      if (!hash) {
        return json({ ok: false, error: 'Missing token hash' }, 403, request);
      }
      const record = await getTokenByHash(env, hash);
      if (!record) {
        return json({ ok: false, error: 'This token has been revoked.' }, 403, request);
      }

      const needsName = Boolean(name && record.status !== 'master' && !record.name);
      const lastSeenMs = record.lastSeen ? Date.parse(record.lastSeen) : 0;
      const stale = !lastSeenMs || Date.now() - lastSeenMs > 25_000;
      if (needsName || stale) {
        await env.SANSKARA_TOKENS_DB.prepare(
          `UPDATE tokens
           SET last_seen = ?,
               name = CASE WHEN ? != '' AND status != 'master' AND (name IS NULL OR name = '') THEN ? ELSE name END
           WHERE hash = ?`,
        )
          .bind(new Date().toISOString(), name, name, hash)
          .run();
      }
      return json({ ok: true }, 200, request);
    }

    if (url.pathname === '/heartbeat') {
      let hash = '';
      let name = '';
      try {
        const body = (await request.json()) as { hash?: unknown; name?: unknown };
        if (typeof body.hash === 'string') hash = body.hash.trim();
        if (typeof body.name === 'string') name = body.name.trim().slice(0, 80);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
      if (!hash) return json({ ok: false }, 400, request);
      const record = await getTokenByHash(env, hash);
      if (!record) return json({ ok: false }, 404, request);

      await env.SANSKARA_TOKENS_DB.prepare(
        `UPDATE tokens
         SET last_seen = ?,
             name = CASE WHEN ? != '' AND status != 'master' AND (name IS NULL OR name = '') THEN ? ELSE name END
         WHERE hash = ?`,
      )
        .bind(new Date().toISOString(), name, name, hash)
        .run();
      return json({ ok: true }, 200, request);
    }

    if (url.pathname === '/progress/get') {
      let hash = '';
      try {
        const body = (await request.json()) as { hash?: unknown };
        if (typeof body.hash === 'string') hash = body.hash.trim();
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
      if (!hash) return json({ ok: false, error: 'Missing hash' }, 400, request);
      const record = await getTokenByHash(env, hash);
      if (!record) return json({ ok: false, error: 'Account not found' }, 404, request);
      return json({ ok: true, name: record.name ?? null, progress: record.progress ?? null }, 200, request);
    }

    if (url.pathname === '/progress/save') {
      let hash = '';
      let progress: TokenProgress | null = null;
      try {
        const body = (await request.json()) as { hash?: unknown; progress?: unknown };
        if (typeof body.hash === 'string') hash = body.hash.trim();
        if (body.progress && typeof body.progress === 'object') {
          progress = body.progress as TokenProgress;
        }
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
      if (!hash || !progress) return json({ ok: false, error: 'Missing hash or progress' }, 400, request);
      const record = await getTokenByHash(env, hash);
      if (!record) return json({ ok: false, error: 'Account not found' }, 404, request);
      const nextProgress: TokenProgress = {
        playerId: typeof progress.playerId === 'string' ? progress.playerId : undefined,
        roundIndex: typeof progress.roundIndex === 'number' ? progress.roundIndex : 0,
        wins: typeof progress.wins === 'number' ? progress.wins : 0,
        completed: Boolean(progress.completed),
        updatedAt: new Date().toISOString(),
      };
      await env.SANSKARA_TOKENS_DB.prepare('UPDATE tokens SET progress = ? WHERE hash = ?')
        .bind(JSON.stringify(nextProgress), hash)
        .run();
      return json({ ok: true }, 200, request);
    }

    if (url.pathname === '/points/add') {
      let hash = '';
      let delta = 0;
      try {
        const body = (await request.json()) as { hash?: unknown; delta?: unknown };
        if (typeof body.hash === 'string') hash = body.hash.trim();
        if (typeof body.delta === 'number' && Number.isFinite(body.delta)) {
          delta = Math.max(0, Math.min(10, Math.floor(body.delta)));
        }
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
      if (!hash || delta <= 0) return json({ ok: false, error: 'Invalid hash or delta' }, 400, request);
      const record = await getTokenByHash(env, hash);
      if (!record) return json({ ok: false, error: 'Account not found' }, 404, request);
      if (record.status === 'master') return json({ ok: true, points: 0, excluded: true }, 200, request);
      const updated = await env.SANSKARA_TOKENS_DB.prepare(
        'UPDATE tokens SET points = COALESCE(points, 0) + ? WHERE hash = ? RETURNING points',
      )
        .bind(delta, hash)
        .first<{ points: number }>();
      return json({ ok: true, points: updated?.points ?? (record.points ?? 0) + delta }, 200, request);
    }

    if (url.pathname === '/admin/config') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      try {
        const body = (await request.json()) as { enabled?: unknown };
        if (typeof body.enabled !== 'boolean') {
          return json({ ok: false, error: 'Missing enabled boolean' }, 400, request);
        }
        await env.SANSKARA_TOKENS_DB.prepare(
          'INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
          .bind(CONFIG_GATE_KEY, body.enabled ? 'true' : 'false')
          .run();
        return json({ ok: true, enabled: body.enabled }, 200, request);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
    }

    if (url.pathname === '/admin/list') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      const enabled = await isGateEnabled(env);
      const { results } = await env.SANSKARA_TOKENS_DB.prepare('SELECT * FROM tokens').all<TokenRow>();
      const items = (results ?? []).map((row) => {
        const rec = rowToRecord(row);
        return {
          hash: row.hash,
          status: rec.status,
          token: rec.token,
          usedAt: rec.usedAt,
          name: rec.name,
          instagram: rec.instagram,
          ip: rec.ip,
          city: rec.city,
          country: rec.country,
          lat: rec.lat,
          lon: rec.lon,
          lastSeen: rec.lastSeen,
          points: rec.points ?? 0,
          progress: rec.progress,
        };
      });
      return json({ ok: true, enabled, items }, 200, request);
    }

    if (url.pathname === '/admin/generate') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      let count = 5;
      try {
        const body = (await request.json()) as { count?: unknown };
        if (typeof body.count === 'number' && Number.isFinite(body.count)) {
          count = Math.max(1, Math.min(25, Math.floor(body.count)));
        }
      } catch {
        // default 5
      }

      const tokens: string[] = [];
      const stmt = env.SANSKARA_TOKENS_DB.prepare(
        'INSERT INTO tokens (hash, status, token, points) VALUES (?, ?, ?, 0)',
      );
      const batch: D1PreparedStatement[] = [];
      for (let i = 0; i < count; i++) {
        const token = generateToken(20);
        const hash = await sha256Hex(token);
        tokens.push(token);
        batch.push(stmt.bind(hash, 'unused', token));
      }
      if (batch.length > 0) {
        await env.SANSKARA_TOKENS_DB.batch(batch);
      }
      return json({ ok: true, tokens }, 200, request);
    }

    if (url.pathname === '/admin/update-name') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      try {
        const body = (await request.json()) as { hash?: unknown; name?: unknown };
        if (typeof body.hash !== 'string' || !body.hash) {
          return json({ ok: false, error: 'Missing hash' }, 400, request);
        }
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
        const record = await getTokenByHash(env, body.hash);
        if (!record) {
          return json({ ok: false, error: 'Token not found' }, 404, request);
        }
        await env.SANSKARA_TOKENS_DB.prepare('UPDATE tokens SET name = ? WHERE hash = ?')
          .bind(name || null, body.hash)
          .run();
        return json({ ok: true }, 200, request);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
    }

    if (url.pathname === '/admin/add-points') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      try {
        const body = (await request.json()) as { hash?: unknown; delta?: unknown };
        if (typeof body.hash !== 'string' || !body.hash) {
          return json({ ok: false, error: 'Missing hash' }, 400, request);
        }
        if (typeof body.delta !== 'number' || !Number.isFinite(body.delta)) {
          return json({ ok: false, error: 'Invalid delta' }, 400, request);
        }
        const record = await getTokenByHash(env, body.hash);
        if (!record) return json({ ok: false, error: 'Token not found' }, 404, request);
        if (record.status === 'master') return json({ ok: false, error: 'Master token is excluded' }, 400, request);
        const delta = Math.floor(body.delta);
        const updated = await env.SANSKARA_TOKENS_DB.prepare(
          'UPDATE tokens SET points = MAX(0, COALESCE(points, 0) + ?) WHERE hash = ? RETURNING points',
        )
          .bind(delta, body.hash)
          .first<{ points: number }>();
        return json({ ok: true, points: updated?.points ?? Math.max(0, (record.points ?? 0) + delta) }, 200, request);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
    }

    if (url.pathname === '/admin/revoke') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      try {
        const body = (await request.json()) as { hash?: unknown };
        if (typeof body.hash !== 'string' || !body.hash) {
          return json({ ok: false, error: 'Missing hash' }, 400, request);
        }
        const current = await getTokenByHash(env, body.hash);
        if (current?.status === 'master') {
          return json({ ok: false, error: 'Cannot delete master token' }, 400, request);
        }
        await env.SANSKARA_TOKENS_DB.prepare('DELETE FROM tokens WHERE hash = ?').bind(body.hash).run();
        return json({ ok: true }, 200, request);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
    }

    return json({ ok: false, error: 'Not found' }, 404, request);
  },
};
