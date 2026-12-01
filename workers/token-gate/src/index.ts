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
    'Access-Control-Allow-Headers': 'Content-Type',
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/verify') {
      return json({ ok: false, error: 'Not found' }, 404, request);
    }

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
  },
};
