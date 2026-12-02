import type { FighterId, FighterState, InputState } from '../game/types';

const LOBBY_HTTP = 'https://sanskara-lobby.ishaanroshanvt.workers.dev';
const LOBBY_WS = 'wss://sanskara-lobby.ishaanroshanvt.workers.dev';

export interface FighterSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  kazhap: number;
  state: FighterState;
  stateTime: number;
  flash: number;
  comboCount: number;
  comboTimer: number;
  blocking: boolean;
  dodging: boolean;
}

export interface MatchSnapshot {
  time: number;
  phase: 'fight' | 'ko' | 'over';
  winner: 0 | 1 | null;
  reason: 'ko' | 'time';
  hitstop: number;
  koTime: number;
  fighters: [FighterSnapshot, FighterSnapshot];
}

export type LobbyMessage =
  | { type: 'joined'; role: 'host' | 'guest'; hasPeer: boolean }
  | { type: 'peer_joined' }
  | { type: 'peer_left' }
  | { type: 'error'; error: string }
  | { type: 'select'; fighterId: FighterId }
  | { type: 'ready'; ready: boolean }
  | { type: 'start'; p1: FighterId; p2: FighterId }
  | { type: 'input'; input: InputState }
  | { type: 'state'; snapshot: MatchSnapshot }
  | { type: 'rematch' };

export class LobbyClient {
  private ws: WebSocket | null = null;
  public role: 'host' | 'guest' = 'host';
  public code = '';

  constructor(private readonly onMessage: (msg: LobbyMessage) => void) {}

  async createLobby(): Promise<string> {
    const res = await fetch(`${LOBBY_HTTP}/lobby/create`, { method: 'POST' });
    const data = (await res.json()) as { ok?: boolean; code?: string };
    if (!res.ok || !data.ok || !data.code) {
      throw new Error('Failed to create lobby.');
    }
    this.code = data.code;
    this.role = 'host';
    await this.connectWs(this.code, 'host');
    return this.code;
  }

  async joinLobby(code: string): Promise<void> {
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,10}$/.test(clean)) {
      throw new Error('Invalid lobby code.');
    }
    this.code = clean;
    this.role = 'guest';
    await this.connectWs(clean, 'guest');
  }

  private connectWs(code: string, role: 'host' | 'guest'): Promise<void> {
    this.close();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${LOBBY_WS}/lobby/ws?code=${encodeURIComponent(code)}&role=${role}`);
      this.ws = ws;
      let settled = false;

      ws.addEventListener('message', (evt) => {
        if (typeof evt.data !== 'string') return;
        let msg: LobbyMessage;
        try {
          msg = JSON.parse(evt.data) as LobbyMessage;
        } catch {
          return;
        }
        if (!settled) {
          if (msg.type === 'joined') {
            settled = true;
            this.onMessage(msg);
            resolve();
            return;
          }
          if (msg.type === 'error') {
            settled = true;
            ws.close();
            reject(new Error(msg.error));
            return;
          }
        }
        this.onMessage(msg);
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('Could not connect to lobby server.'));
        }
      });

      ws.addEventListener('close', () => {
        if (!settled) {
          settled = true;
          reject(new Error('Lobby connection closed.'));
        }
      });
    });
  }

  send(msg: LobbyMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  close(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
