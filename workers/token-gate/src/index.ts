interface Env {
  SANSKARA_TOKENS_KV: KVNamespace;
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

const CONFIG_GATE_KEY = '__config:token_gate_enabled';

const ALLOWED_ORIGINS = new Set([
  'https://jobkurian.github.io',
  'https://s0u1ls.github.io',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
]);

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://s0u1ls.github.io';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

function parseRecord(raw: string | null): TokenRecord | null {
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

async function isAdmin(request: Request, env: Env): Promise<boolean> {
  const adminToken = (request.headers.get('X-Admin-Token') ?? '').trim();
  if (!adminToken) return false;
  const hash = await sha256Hex(adminToken);
  const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
  return record?.status === 'master';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/status') {
      const raw = await env.SANSKARA_TOKENS_KV.get(CONFIG_GATE_KEY);
      const enabled = raw !== 'false';
      return json({ ok: true, enabled }, 200, request);
    }

    if (request.method === 'GET' && url.pathname === '/leaderboard') {
      const listed = await env.SANSKARA_TOKENS_KV.list({ limit: 1000 });
      const entries: Array<{ name: string; instagram?: string; points: number }> = [];
      for (const k of listed.keys) {
        if (k.name.startsWith('__config:')) continue;
        const rec = parseRecord(await env.SANSKARA_TOKENS_KV.get(k.name));
        if (!rec || rec.status === 'master') continue;
        const pts = rec.points ?? 0;
        if (rec.status === 'used' || pts > 0) {
          entries.push({
            name: rec.name || 'Anonymous',
            instagram: rec.instagram,
            points: pts,
          });
        }
      }
      entries.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
      return json({ ok: true, entries: entries.slice(0, 50) }, 200, request);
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));

      if (record?.status === 'master') {
        return json({ ok: true, type: 'master', hash }, 200, request);
      }

      if (record?.status === 'unused') {
        const cf = (request as Request & { cf?: Record<string, unknown> }).cf ?? {};
        const updated: TokenRecord = {
          status: 'used',
          token: record.token ?? token,
          usedAt: new Date().toISOString(),
          ip: request.headers.get('CF-Connecting-IP') ?? undefined,
          city: typeof cf.city === 'string' ? cf.city : undefined,
          country: typeof cf.country === 'string' ? cf.country : undefined,
          lat: typeof cf.latitude === 'string' || typeof cf.latitude === 'number' ? String(cf.latitude) : undefined,
          lon: typeof cf.longitude === 'string' || typeof cf.longitude === 'number' ? String(cf.longitude) : undefined,
        };
        await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(updated));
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
      if (record && record.status !== 'master') {
        record.name = firstName;
        if (instagram) record.instagram = instagram;
        if (token && !record.token) record.token = token;
        await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(record));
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
      if (!record) {
        return json({ ok: false, error: 'This token has been revoked.' }, 403, request);
      }
      if (name && record.status !== 'master' && !record.name) {
        record.name = name;
      }
      record.lastSeen = new Date().toISOString();
      await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(record));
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
      if (!record) return json({ ok: false }, 404, request);
      if (name && record.status !== 'master' && !record.name) {
        record.name = name;
      }
      record.lastSeen = new Date().toISOString();
      await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(record));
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
      if (!record) return json({ ok: false, error: 'Account not found' }, 404, request);
      record.progress = {
        playerId: typeof progress.playerId === 'string' ? progress.playerId : undefined,
        roundIndex: typeof progress.roundIndex === 'number' ? progress.roundIndex : 0,
        wins: typeof progress.wins === 'number' ? progress.wins : 0,
        completed: Boolean(progress.completed),
        updatedAt: new Date().toISOString(),
      };
      await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(record));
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
      const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(hash));
      if (!record) return json({ ok: false, error: 'Account not found' }, 404, request);
      if (record.status === 'master') return json({ ok: true, points: 0, excluded: true }, 200, request);
      record.points = (record.points ?? 0) + delta;
      await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(record));
      return json({ ok: true, points: record.points }, 200, request);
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
        await env.SANSKARA_TOKENS_KV.put(CONFIG_GATE_KEY, body.enabled ? 'true' : 'false');
        return json({ ok: true, enabled: body.enabled }, 200, request);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
    }

    if (url.pathname === '/admin/list') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      const gateRaw = await env.SANSKARA_TOKENS_KV.get(CONFIG_GATE_KEY);
      const enabled = gateRaw !== 'false';
      const listed = await env.SANSKARA_TOKENS_KV.list({ limit: 1000 });
      const items = (
        await Promise.all(
          listed.keys
            .filter((k) => !k.name.startsWith('__config:'))
            .map(async (k) => {
              const rec = parseRecord(await env.SANSKARA_TOKENS_KV.get(k.name));
              return {
                hash: k.name,
                status: rec?.status ?? 'unknown',
                token: rec?.token,
                usedAt: rec?.usedAt,
                name: rec?.name,
                instagram: rec?.instagram,
                ip: rec?.ip,
                city: rec?.city,
                country: rec?.country,
                lat: rec?.lat,
                lon: rec?.lon,
                lastSeen: rec?.lastSeen,
                points: rec?.points ?? 0,
                progress: rec?.progress,
              };
            }),
        )
      );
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
      for (let i = 0; i < count; i++) {
        const token = generateToken(20);
        const hash = await sha256Hex(token);
        const record: TokenRecord = { status: 'unused', token };
        await env.SANSKARA_TOKENS_KV.put(hash, JSON.stringify(record));
        tokens.push(token);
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
        const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(body.hash));
        if (!record) {
          return json({ ok: false, error: 'Token not found' }, 404, request);
        }
        record.name = name || undefined;
        await env.SANSKARA_TOKENS_KV.put(body.hash, JSON.stringify(record));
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
        const record = parseRecord(await env.SANSKARA_TOKENS_KV.get(body.hash));
        if (!record) return json({ ok: false, error: 'Token not found' }, 404, request);
        if (record.status === 'master') return json({ ok: false, error: 'Master token is excluded' }, 400, request);
        record.points = Math.max(0, (record.points ?? 0) + Math.floor(body.delta));
        await env.SANSKARA_TOKENS_KV.put(body.hash, JSON.stringify(record));
        return json({ ok: true, points: record.points }, 200, request);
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
        const current = parseRecord(await env.SANSKARA_TOKENS_KV.get(body.hash));
        if (current?.status === 'master') {
          return json({ ok: false, error: 'Cannot delete master token' }, 400, request);
        }
        await env.SANSKARA_TOKENS_KV.delete(body.hash);
        return json({ ok: true }, 200, request);
      } catch {
        return json({ ok: false, error: 'Invalid request body' }, 400, request);
      }
    }

    return json({ ok: false, error: 'Not found' }, 404, request);
  },
};
