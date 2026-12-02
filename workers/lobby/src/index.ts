import { DurableObject } from 'cloudflare:workers';

interface Env {
  LOBBY_ROOM: DurableObjectNamespace<LobbyRoom>;
}

const ALLOWED_ORIGINS = new Set([
  'https://jobkurian.github.io',
  'https://s0u1ls.github.io',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
]);

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://jobkurian.github.io';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

function generateCode(len = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export class LobbyRoom extends DurableObject<Env> {
  private host: WebSocket | null = null;
  private guest: WebSocket | null = null;

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }

    const url = new URL(request.url);
    const role = url.searchParams.get('role');
    if (role !== 'host' && role !== 'guest') {
      return new Response('Invalid role', { status: 400 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    if (role === 'host') {
      if (this.host && this.host.readyState === WebSocket.OPEN) {
        this.host.close(1000, 'Replaced by new host');
      }
      this.host = server;
      server.send(JSON.stringify({ type: 'joined', role: 'host', hasPeer: Boolean(this.guest) }));
      if (this.guest && this.guest.readyState === WebSocket.OPEN) {
        this.guest.send(JSON.stringify({ type: 'peer_joined' }));
      }
    } else {
      if (!this.host || this.host.readyState !== WebSocket.OPEN) {
        server.send(JSON.stringify({ type: 'error', error: 'Lobby not found or host is not connected.' }));
        server.close(1008, 'Lobby not found');
        return new Response(null, { status: 101, webSocket: client });
      }
      if (this.guest && this.guest.readyState === WebSocket.OPEN) {
        server.send(JSON.stringify({ type: 'error', error: 'Lobby is already full.' }));
        server.close(1008, 'Lobby full');
        return new Response(null, { status: 101, webSocket: client });
      }
      this.guest = server;
      server.send(JSON.stringify({ type: 'joined', role: 'guest', hasPeer: true }));
      this.host.send(JSON.stringify({ type: 'peer_joined' }));
    }

    server.addEventListener('message', (evt) => {
      const peer = role === 'host' ? this.guest : this.host;
      if (peer && peer.readyState === WebSocket.OPEN && typeof evt.data === 'string') {
        peer.send(evt.data);
      }
    });

    server.addEventListener('close', () => {
      if (role === 'host' && this.host === server) {
        this.host = null;
        if (this.guest && this.guest.readyState === WebSocket.OPEN) {
          this.guest.send(JSON.stringify({ type: 'peer_left' }));
        }
      } else if (role === 'guest' && this.guest === server) {
        this.guest = null;
        if (this.host && this.host.readyState === WebSocket.OPEN) {
          this.host.send(JSON.stringify({ type: 'peer_left' }));
        }
      }
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/lobby/create') {
      const code = generateCode(6);
      return new Response(JSON.stringify({ ok: true, code }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(request) },
      });
    }

    if (url.pathname === '/lobby/ws') {
      const code = (url.searchParams.get('code') ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{4,10}$/.test(code)) {
        return new Response('Invalid lobby code', { status: 400 });
      }
      const id = env.LOBBY_ROOM.idFromName(code);
      const stub = env.LOBBY_ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
