interface Env {
  SANSKARA_TOKENS_KV: KVNamespace;
}

const ALLOWED_ORIGINS = new Set([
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

async function isAdmin(request: Request, env: Env): Promise<boolean> {
  const adminToken = (request.headers.get('X-Admin-Token') ?? '').trim();
  if (!adminToken) return false;
  const hash = await sha256Hex(adminToken);
  const val = await env.SANSKARA_TOKENS_KV.get(hash);
  return val === 'master';
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (request.method !== 'POST') {
      return json({ ok: false, error: 'Method not allowed' }, 405, request);
    }

    const url = new URL(request.url);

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
      const status = await env.SANSKARA_TOKENS_KV.get(hash);

      if (status === 'master') {
        return json({ ok: true, type: 'master' }, 200, request);
      }

      if (status === 'unused') {
        await env.SANSKARA_TOKENS_KV.put(hash, `used:${new Date().toISOString()}`);
        return json({ ok: true, type: 'one-time' }, 200, request);
      }

      if (status && status.startsWith('used')) {
        return json({ ok: false, error: 'This one-time token has already been used.' }, 403, request);
      }

      return json({ ok: false, error: 'Invalid access token.' }, 403, request);
    }

    if (url.pathname === '/admin/list') {
      if (!(await isAdmin(request, env))) {
        return json({ ok: false, error: 'Unauthorized' }, 401, request);
      }
      const listed = await env.SANSKARA_TOKENS_KV.list({ limit: 1000 });
      const items = await Promise.all(
        listed.keys.map(async (k) => ({
          hash: k.name,
          status: (await env.SANSKARA_TOKENS_KV.get(k.name)) ?? 'unknown',
        })),
      );
      return json({ ok: true, items }, 200, request);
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
        await env.SANSKARA_TOKENS_KV.put(hash, 'unused');
        tokens.push(token);
      }
      return json({ ok: true, tokens }, 200, request);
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
        const current = await env.SANSKARA_TOKENS_KV.get(body.hash);
        if (current === 'master') {
          return json({ ok: false, error: 'Cannot revoke master token' }, 400, request);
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
