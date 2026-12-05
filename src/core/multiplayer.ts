import type { FighterId, InputState } from '../game/types';
import type { Fighter, MatchEvent } from '../game/fight';

const LOBBY_HTTP = 'https://sanskara-lobby.ishaanroshanvt.workers.dev';
const LOBBY_WS = 'wss://sanskara-lobby.ishaanroshanvt.workers.dev';

export interface FighterSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  moveVel: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  kazhap: number;
  state: Fighter['state'];
  t: number;
  hitKind: Fighter['hitKind'];
  stun: number;
  attackType?: 'punch' | 'kick';
  flash: number;
  comboCount: number;
  comboTimer: number;
}

export interface MatchSnapshot {
  seq: number;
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
  | { type: 'select'; fighterId: FighterId; name?: string; instagram?: string }
  | { type: 'ready'; ready: boolean }
  | { type: 'start'; p1: FighterId; p2: FighterId; p1Label?: string; p2Label?: string }
  | { type: 'input'; input: InputState }
  | { type: 'state'; snapshot: MatchSnapshot }
  | { type: 'events'; events: MatchEvent[]; f0x: number; f1x: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'rematch' }
  | { type: 'rtc-offer'; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc-answer'; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc-ice'; candidate: RTCIceCandidateInit };

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

function packWire(msg: LobbyMessage): string {
  if (msg.type === 'input') {
    const inp = msg.input;
    const mask =
      (inp.left ? 1 : 0) |
      (inp.right ? 2 : 0) |
      (inp.jump ? 4 : 0) |
      (inp.block ? 8 : 0) |
      (inp.punch ? 16 : 0) |
      (inp.kick ? 32 : 0) |
      (inp.super ? 64 : 0) |
      (inp.dodge ? 128 : 0);
    return `["i",${mask}]`;
  }
  if (msg.type === 'state') {
    const s = msg.snapshot;
    const pf = (f: FighterSnapshot) => [
      f.x, f.y, f.vx, f.vy, f.moveVel, f.facing, f.hp, f.maxHp, f.kazhap,
      f.state, f.t, f.hitKind, f.stun, f.attackType ?? '', f.flash, f.comboCount, f.comboTimer,
    ];
    return JSON.stringify([
      's', s.seq, s.time, s.phase === 'fight' ? 0 : s.phase === 'ko' ? 1 : 2,
      s.winner ?? -1, s.reason === 'ko' ? 0 : 1, s.hitstop, s.koTime,
      pf(s.fighters[0]), pf(s.fighters[1]),
    ]);
  }
  return JSON.stringify(msg);
}

function unpackWire(raw: string): LobbyMessage | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      if (parsed[0] === 'i') {
        const m = parsed[1] as number;
        return {
          type: 'input',
          input: {
            left: (m & 1) !== 0,
            right: (m & 2) !== 0,
            jump: (m & 4) !== 0,
            block: (m & 8) !== 0,
            punch: (m & 16) !== 0,
            kick: (m & 32) !== 0,
            super: (m & 64) !== 0,
            dodge: (m & 128) !== 0,
          },
        };
      }
      if (parsed[0] === 's') {
        const uf = (a: unknown[]): FighterSnapshot => ({
          x: a[0] as number,
          y: a[1] as number,
          vx: a[2] as number,
          vy: a[3] as number,
          moveVel: a[4] as number,
          facing: a[5] as 1 | -1,
          hp: a[6] as number,
          maxHp: a[7] as number,
          kazhap: a[8] as number,
          state: a[9] as Fighter['state'],
          t: a[10] as number,
          hitKind: a[11] as Fighter['hitKind'],
          stun: a[12] as number,
          attackType: (a[13] as string) ? (a[13] as 'punch' | 'kick') : undefined,
          flash: a[14] as number,
          comboCount: a[15] as number,
          comboTimer: a[16] as number,
        });
        const p = parsed[3] as number;
        const w = parsed[4] as number;
        return {
          type: 'state',
          snapshot: {
            seq: parsed[1] as number,
            time: parsed[2] as number,
            phase: p === 0 ? 'fight' : p === 1 ? 'ko' : 'over',
            winner: w === 0 || w === 1 ? w : null,
            reason: (parsed[5] as number) === 0 ? 'ko' : 'time',
            hitstop: parsed[6] as number,
            koTime: parsed[7] as number,
            fighters: [uf(parsed[8] as unknown[]), uf(parsed[9] as unknown[])],
          },
        };
      }
      return null;
    }
    return parsed as LobbyMessage;
  } catch {
    return null;
  }
}

export class LobbyClient {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private fastDc: RTCDataChannel | null = null;
  public role: 'host' | 'guest' = 'host';
  public code = '';

  constructor(private readonly onMessage: (msg: LobbyMessage) => void) {}

  get p2pConnected(): boolean {
    return this.fastDc !== null && this.fastDc.readyState === 'open';
  }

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

  private setupPeerConnection(isInitiator: boolean): void {
    this.closeRtc();
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      const pc = new RTCPeerConnection(ICE_CONFIG);
      this.pc = pc;

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          this.sendWs({ type: 'rtc-ice', candidate: evt.candidate.toJSON() });
        }
      };

      const bindDc = (dc: RTCDataChannel) => {
        this.fastDc = dc;
        dc.onmessage = (evt) => {
          if (typeof evt.data !== 'string') return;
          const msg = unpackWire(evt.data);
          if (msg) this.onMessage(msg);
        };
        dc.onclose = () => {
          if (this.fastDc === dc) this.fastDc = null;
        };
      };

      if (isInitiator) {
        // Unordered, zero-retransmit channel for ultra-low-latency input/state frames
        const dc = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
        bindDc(dc);
        void pc.createOffer().then(async (offer) => {
          await pc.setLocalDescription(offer);
          this.sendWs({ type: 'rtc-offer', sdp: offer });
        }).catch(() => {});
      } else {
        pc.ondatachannel = (evt) => {
          if (evt.channel.label === 'fast') bindDc(evt.channel);
        };
      }
    } catch {
      this.closeRtc();
    }
  }

  private async handleRtcSignal(msg: LobbyMessage): Promise<void> {
    try {
      if (msg.type === 'rtc-offer' && this.role === 'guest') {
        this.setupPeerConnection(false);
        if (!this.pc) return;
        await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.sendWs({ type: 'rtc-answer', sdp: answer });
      } else if (msg.type === 'rtc-answer' && this.role === 'host' && this.pc) {
        await this.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      } else if (msg.type === 'rtc-ice' && this.pc) {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      }
    } catch {
      // ignore ICE/SDP race errors; WebSocket relay remains active
    }
  }

  private connectWs(code: string, role: 'host' | 'guest'): Promise<void> {
    this.close();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${LOBBY_WS}/lobby/ws?code=${encodeURIComponent(code)}&role=${role}`);
      this.ws = ws;
      let settled = false;

      ws.addEventListener('message', (evt) => {
        if (typeof evt.data !== 'string') return;
        const msg = unpackWire(evt.data);
        if (!msg) return;
        if (msg.type === 'rtc-offer' || msg.type === 'rtc-answer' || msg.type === 'rtc-ice') {
          void this.handleRtcSignal(msg);
          return;
        }
        if (msg.type === 'peer_joined' && this.role === 'host') {
          this.setupPeerConnection(true);
        } else if (msg.type === 'joined' && msg.role === 'host' && msg.hasPeer) {
          this.setupPeerConnection(true);
        } else if (msg.type === 'peer_left') {
          this.closeRtc();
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

  private sendWs(msg: LobbyMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(packWire(msg));
    }
  }

  /** Fast send: prefers unreliable P2P DataChannel for input/state, falls back to WebSocket. */
  send(msg: LobbyMessage): void {
    if ((msg.type === 'input' || msg.type === 'state') && this.fastDc && this.fastDc.readyState === 'open') {
      try {
        // Avoid backing up DataChannel buffer if congested
        if (this.fastDc.bufferedAmount < 4096) {
          this.fastDc.send(packWire(msg));
          return;
        }
      } catch {
        // fall through to WS
      }
    }
    this.sendWs(msg);
  }

  /** Reliable send for events, lobby state transitions, and super triggers. */
  sendReliable(msg: LobbyMessage): void {
    this.sendWs(msg);
  }

  private closeRtc(): void {
    if (this.fastDc) {
      try { this.fastDc.close(); } catch { /* ignore */ }
      this.fastDc = null;
    }
    if (this.pc) {
      try { this.pc.close(); } catch { /* ignore */ }
      this.pc = null;
    }
  }

  close(): void {
    this.closeRtc();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
