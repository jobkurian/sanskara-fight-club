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
  | 'explosion';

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
  private audioTrackSource: AudioBufferSourceNode | null = null;
  private audioTrackLoading: TrackName | null = null;

  constructor(settings: GameSettings) {
    this.settings = settings;
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      for (const [key, file] of [
        ['brainwash', 'audio/brainwash.mp3'],
        ['get-out', 'audio/get-out.mp3'],
        ['kudos', 'audio/kudos.mp3'],
        ['adipoli', 'audio/adipoli.mp3'],
        ['thirich-verum', 'audio/thirich-verum.mp3'],
        ['theorem', 'audio/theorem.wav'],
        ['boss-bgm', 'audio/boss-bgm.mp3'],
        ['fight-bgm', 'audio/fight-bgm.wav'],
      ] as const) {
        const p = fetch(`${import.meta.env.BASE_URL}${file}`)
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null);
        this.rawClips.set(key, p);
      }
    }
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
    this.applySettings(this.settings);

    const len = Math.floor(ctx.sampleRate * 1.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    window.speechSynthesis?.getVoices();
    void this.decodeAllClips();
  }

  private async getClip(key: string): Promise<AudioBuffer | null> {
    const existing = this.decodedClips.get(key);
    if (existing) return existing;
    const ctx = this.ctx;
    const rawPromise = this.rawClips.get(key);
    if (!ctx || !rawPromise) return null;
    try {
      const raw = await rawPromise;
      if (!raw) return null;
      const buf = await ctx.decodeAudioData(raw.slice(0));
      this.decodedClips.set(key, buf);
      return buf;
    } catch {
      return null;
    }
  }

  private async decodeAllClips(): Promise<void> {
    await Promise.all(
      ['brainwash', 'get-out', 'kudos', 'adipoli', 'thirich-verum', 'theorem', 'boss-bgm', 'fight-bgm'].map((k) =>
        this.getClip(k),
      ),
    );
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
    env.connect(opts.dest ?? this.sfxBus ?? ctx.destination);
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
    env.connect(dest ?? this.sfxBus ?? ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  // ------------------------------------------------------------ effects
  sfx(name: SfxName, _opts?: { pan?: number; level?: number }): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.001;
    const vary = 0.94 + Math.random() * 0.12;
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
        this.tone(t, 1046, 0.7, 'sine', 0.24, { slideTo: 1040 });
        this.tone(t + 0.02, 1568, 0.6, 'sine', 0.16, { slideTo: 1560 });
        this.tone(t, 523, 0.8, 'triangle', 0.12);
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
        break;
    }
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

  say(text: string, pitch: number, _rate: number): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.voice <= 0.02) return;

    const lower = text.toLowerCase();
    const clipKey = lower.includes('brainwash')
      ? 'brainwash'
      : lower.includes('get out')
        ? 'get-out'
        : lower.includes('kudos')
          ? 'kudos'
          : lower.includes('adipoli')
            ? 'adipoli'
            : lower.includes('thirich')
              ? 'thirich-verum'
              : lower.includes('theorem')
                ? 'theorem'
                : null;

    if (clipKey) {
      void this.getClip(clipKey).then((buf) => {
        if (!buf || !this.ctx || !this.voiceBus || this.settings.muted || this.settings.voice <= 0.02) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = 1.15;
        src.connect(g);
        g.connect(this.voiceBus);
        src.start();
        this.duckMusic(Math.max(1.1, buf.duration + 0.15));
      });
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

  // ------------------------------------------------------------ music
  music(name: TrackName): void {
    if (this.track === name) return;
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
    this.music('none');
  }
}
