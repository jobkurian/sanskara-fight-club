import type { GameSettings } from '../core/settings';

export type TrackName = 'none' | 'menu' | 'fight' | 'boss' | 'ending' | 'victory';

export type SfxName =
  | 'punch'
  | 'kick'
  | 'block'
  | 'jump'
  | 'step'
  | 'land'
  | 'whoosh'
  | 'impact'
  | 'ko'
  | 'bell'
  | 'ui'
  | 'charge'
  | 'super'
  | 'shock'
  | 'phone'
  | 'scream'
  | 'brainwash'
  | 'win'
  | 'lose'
  | 'crowd'
  | 'bassdrop'
  | 'unlock'
  | 'crackle'
  | 'dodge'
  | 'whiff'
  | 'combo'
  | 'countdown'
  | 'water'
  | 'explosion'
  | 'aura'
  | 'leap'
  | 'kudosEcho'
  | 'volt'
  | 'zap'
  | 'powerdown'
  | 'stun'
  | 'musiccut'
  | 'tension'
  | 'heartbeat'
  | 'roar'
  | 'shockboom'
  | 'bossdrone'
  | 'hypno'
  | 'bubblesfx'
  | 'punchboom'
  | 'rumble';

interface TrackDef {
  bpm: number;
  drums: boolean;
  bass: number[];
  lead: number[];
}

const TRACKS: Record<Exclude<TrackName, 'none'>, TrackDef> = {
  menu: {
    bpm: 104,
    drums: false,
    bass: [45, -1, 45, -1, 41, -1, 41, -1, 43, -1, 43, -1, 40, -1, 40, -1],
    lead: [69, 72, 76, 72, 65, 69, 72, 69, 67, 71, 74, 71, 64, 67, 71, 67],
  },
  fight: {
    bpm: 146,
    drums: true,
    bass: [45, 45, 52, 45, 43, 43, 50, 43, 41, 41, 48, 41, 40, 40, 47, 40],
    lead: [69, 76, 72, 76, 71, 74, 79, 74, 69, 72, 76, 79, 76, 72, 69, 64],
  },
  boss: {
    bpm: 154,
    drums: true,
    bass: [38, 38, 45, 38, 39, 39, 46, 39, 36, 36, 43, 36, 34, 34, 41, 34],
    lead: [62, 65, 69, 74, 63, 67, 70, 75, 60, 63, 67, 72, 58, 62, 65, 70],
  },
  ending: {
    bpm: 100,
    drums: true,
    bass: [45, -1, 48, -1, 50, -1, 52, -1, 45, -1, 48, -1, 52, -1, 55, -1],
    lead: [81, 79, 76, 72, 74, 76, 79, 84, 81, 79, 76, 72, 69, 72, 76, 79],
  },
  victory: {
    bpm: 132,
    drums: true,
    bass: [48, 48, 55, 48, 50, 50, 57, 50, 52, 52, 59, 52, 53, 53, 60, 53],
    lead: [72, 76, 79, 84, 74, 78, 81, 86, 76, 79, 83, 88, 77, 81, 84, 89],
  },
};

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

/**
 * Audio engine: Master -> {Music, SFX, Voice} into a limiter. Sliders map to
 * perceptual gain (squared linear), music ducks under voice lines, and every
 * sound is synthesised in the browser so the game has no audio assets to load.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private settings: GameSettings;
  private track: TrackName = 'none';
  private step = 0;
  private nextTime = 0;
  private timer: number | null = null;
  private readonly rawClips = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly decodedClips = new Map<string, AudioBuffer>();
  private readonly decodingClips = new Map<string, Promise<AudioBuffer | null>>();
  private static readonly CLIP_FILES: Record<string, string> = {
    brainwash: 'audio/brainwash.mp3',
    'get-out': 'audio/get-out.mp3',
    kudos: 'audio/kudos.mp3',
    adipoli: 'audio/adipoli.mp3',
    'thirich-verum': 'audio/thirich-verum.mp3',
    theorem: 'audio/theorem.wav',
    'betsy-short-circuit': 'audio/betsy-short-circuit.mp3',
    'boss-bgm': 'audio/boss-bgm.mp3',
    'fight-bgm': 'audio/fight-bgm.wav',
    'next-season': 'audio/next-season-teaser.mp3',
  };
  private audioTrackSource: AudioBufferSourceNode | null = null;
  private audioTrackLoading: TrackName | null = null;
  private roomSend: GainNode | null = null;
  private routeDest: AudioNode | null = null;
  private stingerSource: AudioBufferSourceNode | null = null;
  private stingerToken = 0;

  constructor(settings: GameSettings) {
    this.settings = settings;
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      // Eagerly fetch only fight-bgm so boot stays lightweight; prefetch others lazily.
      this.fetchClip('fight-bgm');
    }
  }

  private fetchClip(key: string): Promise<ArrayBuffer | null> {
    const existing = this.rawClips.get(key);
    if (existing) return existing;
    const file = AudioEngine.CLIP_FILES[key];
    if (!file || typeof fetch !== 'function') return Promise.resolve(null);
    const p = fetch(`${import.meta.env.BASE_URL}${file}`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    this.rawClips.set(key, p);
    return p;
  }

  get unlocked(): boolean {
    return this.ctx !== null;
  }

  unlock(): void {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => this.resumePending());
    } else {
      this.resumePending();
    }
  }

  private init(): void {
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;

    const master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    const music = ctx.createGain();
    const sfx = ctx.createGain();
    const voice = ctx.createGain();
    music.connect(master);
    sfx.connect(master);
    voice.connect(master);
    master.connect(limiter);
    limiter.connect(ctx.destination);

    this.master = master;
    this.musicBus = music;
    this.sfxBus = sfx;
    this.voiceBus = voice;

    // Small synthetic room so transients sit in a space instead of sounding dry.
    const room = ctx.createConvolver();
    room.buffer = this.makeImpulse(ctx);
    const roomReturn = ctx.createGain();
    roomReturn.gain.value = 0.5;
    const roomSend = ctx.createGain();
    roomSend.gain.value = 0.24;
    roomSend.connect(room);
    room.connect(roomReturn);
    roomReturn.connect(master);
    this.roomSend = roomSend;

    this.applySettings(this.settings);

    const len = Math.floor(ctx.sampleRate * 1.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    window.speechSynthesis?.getVoices();
    void this.decodeAllClips();
  }

  private makeImpulse(ctx: AudioContext): AudioBuffer {
    const seconds = 1.5;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const x = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, 2.7) * (i < 32 ? i / 32 : 1);
      }
    }
    return buf;
  }

  private async getClip(key: string): Promise<AudioBuffer | null> {
    const existing = this.decodedClips.get(key);
    if (existing) return existing;
    const inFlight = this.decodingClips.get(key);
    if (inFlight) return inFlight;
    const ctx = this.ctx;
    if (!ctx) return null;
    const p = (async () => {
      try {
        const raw = await this.fetchClip(key);
        if (!raw) return null;
        const buf = await ctx.decodeAudioData(raw.slice(0));
        this.decodedClips.set(key, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.decodingClips.delete(key);
      }
    })();
    this.decodingClips.set(key, p);
    return p;
  }

  private async decodeAllClips(): Promise<void> {
    await this.getClip('fight-bgm');
    const rest = ['kudos', 'get-out', 'betsy-short-circuit', 'theorem', 'brainwash', 'adipoli', 'thirich-verum', 'boss-bgm', 'next-season'];
    for (const k of rest) {
      await new Promise((r) => setTimeout(r, 450));
      if (!this.ctx) break;
      await this.getClip(k);
    }
  }

  private stopAudioTrack(): void {
    this.audioTrackLoading = null;
    if (this.audioTrackSource) {
      try {
        this.audioTrackSource.stop();
      } catch {
        // already stopped
      }
      this.audioTrackSource.disconnect();
      this.audioTrackSource = null;
    }
  }

  private startAudioTrack(track: 'boss' | 'fight' | 'menu', clipKey: 'boss-bgm' | 'fight-bgm', gainLevel: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || this.audioTrackSource || this.audioTrackLoading === track) return;
    const cached = this.decodedClips.get(clipKey);
    if (cached) {
      const src = ctx.createBufferSource();
      src.buffer = cached;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = gainLevel;
      src.connect(gain);
      gain.connect(this.musicBus);
      src.start();
      this.audioTrackSource = src;
      return;
    }
    this.audioTrackLoading = track;
    void this.getClip(clipKey).then((buf) => {
      if (this.audioTrackLoading === track) this.audioTrackLoading = null;
      if (buf && this.track === track) this.startAudioTrack(track, clipKey, gainLevel);
    });
  }

  applySettings(s: GameSettings): void {
    this.settings = s;
    if (!this.ctx || !this.master || !this.musicBus || !this.sfxBus || !this.voiceBus) return;
    const now = this.ctx.currentTime;
    const g = (v: number) => (s.muted ? 0 : Math.pow(Math.max(0, Math.min(1, v)), 2));
    this.master.gain.setTargetAtTime(g(s.master), now, 0.03);
    this.musicBus.gain.setTargetAtTime(g(s.music) * 0.9, now, 0.05);
    this.sfxBus.gain.setTargetAtTime(g(s.sfx), now, 0.03);
    this.voiceBus.gain.setTargetAtTime(g(s.voice), now, 0.03);
    if (s.muted && this.ctx.state === 'running') {
      window.speechSynthesis?.cancel();
    }
  }

  // ------------------------------------------------------------ primitives
  private tone(
    start: number,
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    opts: { slideTo?: number; dest?: AudioNode } = {},
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (opts.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), start + dur);
    }
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + Math.min(0.015, dur * 0.3));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env);
    env.connect(opts.dest ?? this.routeDest ?? this.sfxBus ?? ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  private noise(
    start: number,
    dur: number,
    freq: number,
    gain: number,
    q = 1,
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + Math.min(0.02, dur * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(dest ?? this.routeDest ?? this.sfxBus ?? ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  /** Band-passed noise that sweeps between two frequencies. */
  private sweepNoise(
    start: number,
    dur: number,
    from: number,
    to: number,
    gain: number,
    q = 0.9,
    dest?: AudioNode,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, from), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + Math.min(0.02, dur * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(dest ?? this.routeDest ?? this.sfxBus ?? ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  /** Low rumble bed (filtered noise + slow tremolo). */
  private rumble(start: number, dur: number, gain: number, freq = 120): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.45 + Math.random() * 0.2;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    filter.Q.value = 1.6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    const trem = ctx.createOscillator();
    const tremGain = ctx.createGain();
    trem.frequency.value = 3.2 + Math.random() * 2.4;
    tremGain.gain.value = gain * 0.45;
    trem.connect(tremGain);
    tremGain.connect(env.gain);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.routeDest ?? this.sfxBus ?? ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.03);
    trem.start(start);
    trem.stop(start + dur + 0.03);
  }

  /** Rapid random electrical ticks. */
  private crackle(start: number, dur: number, density: number, gain: number): void {
    const ticks = Math.max(1, Math.floor(dur * density));
    for (let i = 0; i < ticks; i++) {
      const at = start + Math.random() * dur;
      const f = 2600 + Math.random() * 5200;
      this.noise(at, 0.018 + Math.random() * 0.03, f, gain * (0.5 + Math.random() * 0.6), 2.4);
      if (Math.random() < 0.4) this.tone(at, 900 + Math.random() * 2200, 0.02, 'square', gain * 0.25);
    }
  }

  // ------------------------------------------------------------ effects
  sfx(name: SfxName, opts?: { pan?: number; level?: number }): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.001;
    const vary = 0.94 + Math.random() * 0.12;

    const level = Math.max(0.05, Math.min(1.6, opts?.level ?? 1));
    const out = ctx.createGain();
    out.gain.value = level;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, opts?.pan ?? 0));
    out.connect(panner);
    if (this.sfxBus) panner.connect(this.sfxBus);
    if (this.roomSend) panner.connect(this.roomSend);
    const previous = this.routeDest;
    this.routeDest = out;
    window.setTimeout(() => {
      try {
        out.disconnect();
        panner.disconnect();
      } catch {
        // already gone
      }
    }, 6000);

    switch (name) {
      case 'punch':
        this.noise(t, 0.075, 1500 * vary, 0.35, 0.9);
        this.tone(t, 170, 0.09, 'sine', 0.34, { slideTo: 70 });
        break;
      case 'kick':
        this.noise(t, 0.11, 900 * vary, 0.4, 0.8);
        this.tone(t, 110, 0.14, 'sine', 0.42, { slideTo: 45 });
        break;
      case 'block':
        this.noise(t, 0.05, 3200 * vary, 0.22, 1.4);
        this.tone(t, 900, 0.05, 'square', 0.1, { slideTo: 600 });
        break;
      case 'jump':
        this.tone(t, 260, 0.14, 'sine', 0.14, { slideTo: 640 });
        break;
      case 'whoosh':
        this.noise(t, 0.2, 700 * vary, 0.16, 2.2);
        break;
      case 'impact':
        this.noise(t, 0.3, 400, 0.5, 0.6);
        this.tone(t, 90, 0.32, 'sawtooth', 0.34, { slideTo: 35 });
        break;
      case 'ko':
        this.tone(t, 220, 0.7, 'sawtooth', 0.32, { slideTo: 45 });
        this.noise(t, 0.5, 600, 0.3, 0.7);
        this.tone(t + 0.05, 110, 0.9, 'sine', 0.3, { slideTo: 40 });
        break;
      case 'bell':
        this.tone(t, 1046, 1.7, 'sine', 0.22, { slideTo: 1038 });
        this.tone(t + 0.02, 1568, 1.5, 'sine', 0.13, { slideTo: 1556 });
        this.tone(t, 523, 2.1, 'triangle', 0.11, { slideTo: 518 });
        this.tone(t + 0.05, 2093, 1.2, 'sine', 0.05, { slideTo: 2084 });
        this.tone(t + 0.1, 3140, 0.9, 'sine', 0.03);
        this.noise(t, 0.05, 4200, 0.12, 1.3);
        break;
      case 'ui':
        this.tone(t, 720, 0.07, 'square', 0.1, { slideTo: 960 });
        break;
      case 'charge':
        this.tone(t, 160, 0.55, 'sawtooth', 0.16, { slideTo: 1200 });
        this.noise(t, 0.5, 2600, 0.08, 0.8);
        break;
      case 'super':
        this.noise(t, 0.45, 2200, 0.35, 0.6);
        this.tone(t, 140, 0.5, 'square', 0.26, { slideTo: 900 });
        this.tone(t + 0.05, 300, 0.5, 'sawtooth', 0.2, { slideTo: 1400 });
        break;
      case 'shock':
        this.tone(t, 120, 0.42, 'sawtooth', 0.26, { slideTo: 88 });
        this.tone(t, 610, 0.42, 'square', 0.12, { slideTo: 120 });
        this.noise(t, 0.45, 4200, 0.24, 1.2);
        break;
      case 'phone':
        for (let i = 0; i < 4; i++) {
          this.tone(t + i * 0.16, 880, 0.09, 'square', 0.1);
          this.tone(t + i * 0.16 + 0.08, 660, 0.07, 'square', 0.1);
        }
        break;
      case 'scream':
        this.tone(t, 520, 0.6, 'sawtooth', 0.2, { slideTo: 300 });
        this.tone(t + 0.03, 700, 0.5, 'square', 0.1, { slideTo: 420 });
        this.noise(t, 0.55, 1800, 0.24, 1.1);
        break;
      case 'brainwash':
        for (let i = 0; i < 5; i++) {
          const f = 220 * Math.pow(2, i / 5);
          this.tone(t + i * 0.09, f, 1.1, 'sine', 0.09);
        }
        this.noise(t, 0.9, 900, 0.12, 3);
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((f, i) => {
          this.tone(t + i * 0.11, f, 0.28, 'triangle', 0.18);
          this.tone(t + i * 0.11, f * 2, 0.2, 'sine', 0.06);
        });
        break;
      case 'lose':
        [349, 311, 277, 220].forEach((f, i) => {
          this.tone(t + i * 0.14, f, 0.32, 'sawtooth', 0.18);
        });
        this.tone(t + 0.42, 110, 0.5, 'sine', 0.24);
        break;
      case 'crowd':
        this.noise(t, 1.1, 1400, 0.18, 0.5);
        this.noise(t + 0.1, 0.9, 2400, 0.1, 0.4);
        break;
      case 'bassdrop':
        this.tone(t, 140, 0.65, 'sine', 0.55, { slideTo: 32 });
        this.tone(t, 90, 0.5, 'triangle', 0.4, { slideTo: 28 });
        this.noise(t, 0.18, 350, 0.28, 0.7);
        break;
      case 'unlock':
        this.tone(t, 1200, 0.05, 'sine', 0.16);
        this.tone(t + 0.06, 1650, 0.07, 'sine', 0.18);
        break;
      case 'crackle':
        for (let i = 0; i < 5; i++) {
          this.noise(t + i * 0.08, 0.045, 3800 + i * 350, 0.24, 1.8);
          this.tone(t + i * 0.08, 420 + (i % 2) * 280, 0.04, 'square', 0.1);
        }
        break;
      case 'dodge':
        this.noise(t, 0.14, 1400 * vary, 0.22, 1.8);
        this.tone(t, 380, 0.12, 'sine', 0.16, { slideTo: 780 });
        break;
      case 'whiff':
        this.noise(t, 0.09, 950 * vary, 0.14, 2.4);
        break;
      case 'combo':
        this.tone(t, 520, 0.08, 'triangle', 0.16, { slideTo: 780 });
        this.tone(t + 0.05, 780, 0.1, 'sine', 0.14, { slideTo: 1040 });
        break;
      case 'countdown':
        this.tone(t, 660, 0.12, 'square', 0.14);
        this.tone(t + 0.02, 880, 0.1, 'sine', 0.08);
        break;
      case 'water':
        this.noise(t, 0.65, 1100, 0.16, 2.2);
        for (let i = 0; i < 6; i++) {
          this.tone(t + i * 0.09, 320 + Math.random() * 480, 0.07, 'sine', 0.09, { slideTo: 720 });
        }
        break;
      case 'explosion':
        this.noise(t, 0.55, 280, 0.52, 0.55);
        this.tone(t, 120, 0.45, 'sawtooth', 0.36, { slideTo: 30 });
        this.tone(t + 0.04, 80, 0.5, 'sine', 0.38, { slideTo: 24 });
        this.sweepNoise(t, 0.7, 1600, 140, 0.26, 0.8);
        this.tone(t + 0.12, 52, 0.9, 'sine', 0.24, { slideTo: 20 });
        break;
      // ------------------------------------------------ ultimate SFX
      case 'aura':
        this.sweepNoise(t, 1.35, 420, 3600, 0.11, 1.1);
        this.tone(t, 96, 1.4, 'sawtooth', 0.12, { slideTo: 480 });
        this.tone(t + 0.05, 192, 1.3, 'triangle', 0.09, { slideTo: 960 });
        for (let i = 0; i < 6; i++) {
          this.tone(t + i * 0.14, 660 + i * 220, 0.5, 'sine', 0.045, { slideTo: 1320 + i * 240 });
        }
        this.rumble(t, 1.5, 0.09, 220);
        break;
      case 'leap':
        this.sweepNoise(t, 0.42, 260, 4200, 0.34, 0.7);
        this.tone(t, 130, 0.3, 'sawtooth', 0.16, { slideTo: 340 });
        this.noise(t + 0.06, 0.2, 5200, 0.16, 1.6);
        break;
      case 'kudosEcho':
        this.tone(t, 1046, 0.6, 'sine', 0.2);
        this.tone(t + 0.01, 1568, 0.45, 'sine', 0.14);
        this.tone(t + 0.02, 2093, 0.32, 'sine', 0.08);
        this.noise(t, 0.14, 3400, 0.2, 1.2);
        this.tone(t + 0.18, 784, 0.75, 'triangle', 0.1, { slideTo: 392 });
        this.tone(t + 0.34, 523, 0.9, 'sine', 0.07, { slideTo: 262 });
        break;
      case 'volt':
        this.rumble(t, 1.25, 0.1, 380);
        this.tone(t, 118, 1.2, 'sawtooth', 0.11, { slideTo: 96 });
        this.tone(t + 0.01, 236, 1.1, 'square', 0.045);
        this.crackle(t, 1.15, 26, 0.16);
        this.sweepNoise(t, 1.1, 6800, 2800, 0.1, 0.7);
        break;
      case 'zap':
        this.sweepNoise(t, 0.14, 8200, 1600, 0.42, 1.8);
        this.tone(t, 1500 * vary, 0.09, 'square', 0.12, { slideTo: 260 });
        this.crackle(t, 0.12, 40, 0.2);
        break;
      case 'powerdown':
        this.tone(t, 240, 1.0, 'sawtooth', 0.18, { slideTo: 38 });
        this.tone(t + 0.02, 120, 1.2, 'sine', 0.22, { slideTo: 28 });
        this.sweepNoise(t, 0.95, 3400, 180, 0.12, 0.8);
        this.noise(t + 0.92, 0.08, 900, 0.14, 1.2);
        break;
      case 'stun':
        this.tone(t, 88, 0.95, 'square', 0.1, { slideTo: 74 });
        this.tone(t + 0.01, 176, 0.9, 'triangle', 0.07, { slideTo: 150 });
        this.crackle(t, 0.9, 22, 0.1);
        for (let i = 0; i < 5; i++) {
          this.noise(t + i * 0.17, 0.05, 4700, 0.1, 2.2);
        }
        break;
      case 'musiccut':
        this.sweepNoise(t, 0.38, 4200, 180, 0.32, 0.6);
        this.tone(t, 360, 0.45, 'sawtooth', 0.22, { slideTo: 30 });
        this.tone(t, 72, 0.5, 'sine', 0.3, { slideTo: 26 });
        break;
      case 'tension':
        this.tone(t, 55, 2.6, 'sawtooth', 0.13, { slideTo: 92 });
        this.tone(t + 0.05, 82.5, 2.5, 'sawtooth', 0.09, { slideTo: 138 });
        this.tone(t + 0.1, 110, 2.3, 'sine', 0.08, { slideTo: 184 });
        this.sweepNoise(t, 2.5, 220, 2400, 0.08, 0.5);
        this.rumble(t, 2.4, 0.12, 140);
        break;
      case 'heartbeat':
        this.tone(t, 62, 0.2, 'sine', 0.34, { slideTo: 28 });
        this.tone(t + 0.34, 58, 0.24, 'sine', 0.26, { slideTo: 26 });
        break;
      case 'roar':
        this.tone(t, 300 * vary, 1.05, 'sawtooth', 0.2, { slideTo: 118 });
        this.tone(t + 0.02, 430, 0.95, 'sawtooth', 0.14, { slideTo: 168 });
        this.tone(t + 0.04, 570, 0.8, 'square', 0.09, { slideTo: 210 });
        this.sweepNoise(t, 1.15, 1100, 380, 0.28, 0.7);
        this.noise(t + 0.1, 0.9, 2400, 0.14, 0.9);
        this.tone(t, 74, 1.2, 'sine', 0.26, { slideTo: 32 });
        break;
      case 'shockboom':
        this.tone(t, 72, 1.45, 'sine', 0.62, { slideTo: 21 });
        this.tone(t + 0.02, 46, 1.6, 'triangle', 0.45, { slideTo: 18 });
        this.noise(t, 0.75, 210, 0.5, 0.5);
        this.sweepNoise(t, 0.85, 1400, 90, 0.3, 0.5);
        this.rumble(t + 0.05, 1.4, 0.16, 90);
        break;
      case 'bossdrone':
        this.tone(t, 41, 3.6, 'sine', 0.3);
        this.tone(t + 0.02, 55, 3.4, 'triangle', 0.18, { slideTo: 49 });
        this.tone(t + 0.04, 82.5, 3.2, 'sawtooth', 0.07);
        this.rumble(t, 3.4, 0.15, 130);
        this.sweepNoise(t, 3.2, 160, 620, 0.06, 0.4);
        break;
      case 'hypno':
        [0, 3, 7, 10, 12, 10, 7, 3].forEach((semi, i) => {
          const f = 220 * Math.pow(2, semi / 12);
          this.tone(t + i * 0.13, f, 0.32, 'triangle', 0.07);
          this.tone(t + i * 0.13 + 0.02, f * 2, 0.18, 'sine', 0.03);
        });
        this.sweepNoise(t, 1.1, 700, 2800, 0.05, 1.4);
        break;
      case 'bubblesfx':
        for (let i = 0; i < 12; i++) {
          const at = t + Math.random() * 0.85;
          const f = 180 + Math.random() * 520;
          this.tone(at, f, 0.06, 'sine', 0.07, { slideTo: f * 2.6 });
        }
        this.sweepNoise(t, 0.9, 900, 2600, 0.04, 2.4);
        break;
      case 'punchboom':
        this.noise(t, 0.07, 3600, 0.45, 0.9);
        this.tone(t, 165, 0.5, 'sine', 0.52, { slideTo: 44 });
        this.tone(t + 0.02, 82, 1.05, 'triangle', 0.42, { slideTo: 24 });
        this.sweepNoise(t, 0.42, 1300, 180, 0.24, 0.7);
        this.rumble(t + 0.05, 0.9, 0.12, 110);
        break;
      case 'rumble':
        this.rumble(t, 2.0, 0.2, 110);
        this.tone(t, 42, 2.1, 'sine', 0.2);
        break;
    }

    this.routeDest = previous;
  }

  private crowdTimer: number | null = null;

  startCrowdCheer(): void {
    if (this.crowdTimer !== null) return;
    this.sfx('crowd');
    this.crowdTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      this.sfx('crowd');
    }, 3200);
  }

  stopCrowdCheer(): void {
    if (this.crowdTimer !== null) {
      window.clearInterval(this.crowdTimer);
      this.crowdTimer = null;
    }
  }

  powerSound(kind: 'smash' | 'shock' | 'rage' | 'phone' | 'brainwash'): void {
    switch (kind) {
      case 'smash':
        this.sfx('charge');
        this.sfx('super');
        break;
      case 'shock':
        this.sfx('shock');
        break;
      case 'rage':
        this.sfx('scream');
        this.sfx('impact');
        break;
      case 'phone':
        this.sfx('phone');
        break;
      case 'brainwash':
        this.sfx('brainwash');
        break;
    }
  }

  voiceGrunt(gender: 'male' | 'female', kind: 'attack' | 'heavy' | 'hit' | 'ko' | 'dodge', pan = 0): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime;
    const isMale = gender === 'male';
    const base = isMale ? 128 : 245;
    const jitter = 1 + (Math.random() - 0.5) * 0.14;
    const f0 = base * jitter;

    const pannedOut = ctx.createStereoPanner();
    pannedOut.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
    pannedOut.connect(this.sfxBus);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = isMale ? 'sawtooth' : 'triangle';
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isMale ? 540 : 960, t);
    filter.Q.setValueAtTime(2.4, t);

    let dur = 0.1;
    let endFreq = f0 * 0.8;
    let peak = 0.14;

    if (kind === 'heavy') {
      dur = 0.16;
      endFreq = f0 * 0.72;
      peak = 0.18;
    } else if (kind === 'hit') {
      dur = 0.14;
      osc.frequency.setValueAtTime(f0 * 1.15, t);
      endFreq = f0 * 0.65;
      peak = 0.16;
    } else if (kind === 'ko') {
      dur = 0.36;
      osc.frequency.setValueAtTime(f0 * 1.1, t);
      endFreq = f0 * 0.45;
      peak = 0.22;
    } else if (kind === 'dodge') {
      dur = 0.08;
      osc.frequency.setValueAtTime(f0 * 1.05, t);
      endFreq = f0 * 1.2;
      peak = 0.09;
    } else {
      osc.frequency.setValueAtTime(f0, t);
    }

    if (kind === 'attack' || kind === 'heavy') {
      osc.frequency.setValueAtTime(f0, t);
    }
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(pannedOut);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private clipKeyFor(text: string): string | null {
    const lower = text.toLowerCase();
    if (lower.includes('brainwash')) return 'brainwash';
    if (lower.includes('get out')) return 'get-out';
    if (lower.includes('kudos')) return 'kudos';
    if (lower.includes('adipoli')) return 'adipoli';
    if (lower.includes('thirich')) return 'thirich-verum';
    if (lower.includes('theorem')) return 'theorem';
    if (lower.includes('short circuit')) return 'betsy-short-circuit';
    return null;
  }

  private playVoiceClip(key: string, rate: number, gain: number, delay: number, pan: number): void {
    void this.getClip(key).then((buf) => {
      const ctx = this.ctx;
      if (!buf || !ctx || !this.voiceBus || this.settings.muted || this.settings.voice <= 0.02) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = rate < 1 ? 1900 : 12000;
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(filter);
      filter.connect(panner);
      panner.connect(g);
      g.connect(this.voiceBus);
      src.start(ctx.currentTime + Math.max(0, delay));
      this.duckMusic(Math.max(1.1, buf.duration + 0.15 + delay));
    });
  }

  /** A filtered, pitched-down repeat of the last callout — a real echo, not a second shout. */
  echoSay(text: string, pitch: number, delay = 0.3, gain = 0.55): void {
    const key = this.clipKeyFor(text);
    if (!key) return;
    void pitch;
    this.playVoiceClip(key, 0.84, gain * 1.2, delay, -0.55);
    this.playVoiceClip(key, 0.74, gain * 0.6, delay + 0.22, 0.6);
  }

  say(text: string, pitch: number, _rate: number): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.voice <= 0.02) return;

    const clipKey = this.clipKeyFor(text);

    if (clipKey) {
      this.playVoiceClip(clipKey, 1, 1.55, 0, 0);
      return;
    }

    // Expressive arcade synth callout fallback for other voice lines
    const t = ctx.currentTime + 0.005;
    const base = 220 * Math.max(0.5, Math.min(2, pitch));
    const dest = this.voiceBus ?? undefined;
    this.tone(t, base, 0.16, 'triangle', 0.22, { slideTo: base * 1.35, dest });
    this.tone(t + 0.11, base * 1.35, 0.24, 'sawtooth', 0.12, { slideTo: base * 0.9, dest });
    this.duckMusic(0.9);
  }

  private duckMusic(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const base = Math.pow(this.settings.music, 2) * 0.9;
    const now = ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(base, now);
    this.musicBus.gain.linearRampToValueAtTime(base * 0.32, now + 0.1);
    this.musicBus.gain.setValueAtTime(base * 0.32, now + Math.max(0.3, seconds - 0.5));
    this.musicBus.gain.linearRampToValueAtTime(base, now + seconds);
  }

  getTrack(): TrackName {
    return this.track;
  }

  /** One-shot full-length music cue on the music bus (used for the next-season teaser). */
  playStinger(key: string, gain = 1): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    this.stopStinger();
    const token = this.stingerToken;
    void this.getClip(key).then((buf) => {
      if (!buf || token !== this.stingerToken || !this.ctx || !this.musicBus || this.settings.muted) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.45);
      src.connect(g);
      g.connect(this.musicBus);
      src.start(t);
      this.stingerSource = src;
    });
  }

  stopStinger(): void {
    this.stingerToken++;
    if (!this.stingerSource) return;
    try {
      this.stingerSource.stop();
    } catch {
      // already stopped
    }
    this.stingerSource.disconnect();
    this.stingerSource = null;
  }

  // ------------------------------------------------------------ music
  music(name: TrackName): void {
    if (this.track === name) return;
    this.stopStinger();
    this.track = name;
    this.step = 0;
    this.stopAudioTrack();
    if (!this.ctx || this.ctx.state !== 'running') {
      if (name !== 'none') this.pendingTrack = name;
      return;
    }
    this.nextTime = this.ctx.currentTime + 0.08;
    if (name === 'none') {
      if (this.timer !== null) {
        window.clearInterval(this.timer);
        this.timer = null;
      }
      return;
    }
    if (name === 'boss' || name === 'fight' || name === 'menu') {
      if (this.timer !== null) {
        window.clearInterval(this.timer);
        this.timer = null;
      }
      this.startAudioTrack(name, name === 'boss' ? 'boss-bgm' : 'fight-bgm', name === 'boss' ? 0.85 : 0.72);
      return;
    }
    this.timer ??= window.setInterval(() => this.schedule(), 45);
  }

  private pendingTrack: TrackName = 'none';

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || this.track === 'none') return;
    const def = TRACKS[this.track];
    const stepDur = 60 / def.bpm / 4;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.16) {
      this.playStep(def, this.step % 16, this.nextTime);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(def: TrackDef, i: number, t: number): void {
    const bus = this.musicBus ?? undefined;
    if (def.drums) {
      if (i % 4 === 0) this.tone(t, 58, 0.17, 'sine', 0.34, { slideTo: 34, dest: bus });
      if (i % 8 === 4) this.noise(t, 0.12, 2100, 0.13, 0.8, bus);
      if (i % 2 === 1) this.noise(t, 0.025, 7200, 0.035, 1.4, bus);
    }
    const bass = def.bass[i];
    if (bass >= 0) this.tone(t, midi(bass), 0.2, 'triangle', 0.15, { dest: bus });
    if (i % 2 === 0) {
      const lead = def.lead[i];
      if (lead >= 0) this.tone(t, midi(lead), 0.16, 'square', 0.035, { dest: bus });
    }
  }

  resumePending(): void {
    if (this.pendingTrack !== 'none' && this.ctx && this.ctx.state === 'running') {
      const t = this.pendingTrack;
      this.pendingTrack = 'none';
      this.track = 'none';
      this.music(t);
    }
  }

  stopAll(): void {
    window.speechSynthesis?.cancel();
    this.stopStinger();
    this.music('none');
  }
}
