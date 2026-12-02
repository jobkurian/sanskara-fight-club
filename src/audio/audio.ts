import type { GameSettings } from '../core/settings';

export type TrackName = 'none' | 'menu' | 'fight' | 'boss' | 'ending' | 'victory';

export type SfxName =
  | 'punch'
  | 'kick'
  | 'block'
  | 'jump'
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
  | 'crowd'
  | 'bassdrop'
  | 'unlock'
  | 'crackle'
  | 'dodge'
  | 'whiff'
  | 'combo'
  | 'countdown'
  | 'water'
  | 'step'
  | 'land'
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
  private roomIn: GainNode | null = null;
  private out: AudioNode | null = null;
  private settings: GameSettings;
  private track: TrackName = 'none';
  private step = 0;
  private nextTime = 0;
  private timer: number | null = null;

  constructor(settings: GameSettings) {
    this.settings = settings;
  }

  get unlocked(): boolean {
    return this.ctx !== null;
  }

  unlock(): void {
    const fresh = this.ctx === null;
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    if (fresh) this.resumePending();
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

    // Small synthetic room so impacts and crowd noise have a tail instead of dying dry.
    const room = ctx.createConvolver();
    room.buffer = this.impulseResponse(ctx, 0.62);
    const roomIn = ctx.createGain();
    roomIn.gain.value = 0.55;
    roomIn.connect(room);
    room.connect(master);
    this.roomIn = roomIn;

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
    env.connect(opts.dest ?? this.out ?? this.sfxBus ?? ctx.destination);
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
    env.connect(dest ?? this.out ?? this.sfxBus ?? ctx.destination);
    src.start(start);
    src.stop(start + dur + 0.03);
  }

  private impulseResponse(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const decay = Math.pow(1 - i / len, 3.2);
        data[i] = (Math.random() * 2 - 1) * decay * 0.55;
      }
    }
    return buf;
  }

  private dest(): AudioNode {
    return this.out ?? this.sfxBus ?? this.ctx?.destination ?? this.ctx!.destination;
  }

  private sendRoom(node: AudioNode, amount: number): void {
    if (!this.ctx || !this.roomIn) return;
    const send = this.ctx.createGain();
    send.gain.value = amount;
    node.connect(send);
    send.connect(this.roomIn);
  }

  /** Filtered noise transient: the "skin / cloth / air" layer of an impact. */
  private burst(
    start: number,
    dur: number,
    opts: {
      f0: number;
      f1?: number;
      q?: number;
      type?: BiquadFilterType;
      gain: number;
      attack?: number;
      room?: number;
    },
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.85 + Math.random() * 0.35;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(Math.max(30, opts.f0), start);
    if (opts.f1) filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.f1), start + dur);
    filter.Q.value = opts.q ?? 1;
    const env = ctx.createGain();
    const atk = Math.max(0.002, opts.attack ?? 0.004);
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, opts.gain), start + Math.min(atk, dur * 0.5));
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.dest());
    if (opts.room) this.sendRoom(env, opts.room);
    src.start(start, Math.random() * 0.4);
    src.stop(start + dur + 0.02);
  }

  /** Pitched body layer: the weight underneath a hit, bell or sub drop. */
  private thump(
    start: number,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    type: OscillatorType = 'sine',
    room = 0,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, gain), start + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(env);
    env.connect(this.dest());
    if (room) this.sendRoom(env, room);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  // ------------------------------------------------------------ effects
  sfx(name: SfxName, opts: { pan?: number; level?: number } = {}): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.001;
    const vary = 0.94 + Math.random() * 0.12;

    // Per-trigger output stage: level trim plus stereo placement on the SFX bus.
    const levelNode = ctx.createGain();
    levelNode.gain.value = Math.max(0, opts.level ?? 1);
    const bus = this.sfxBus ?? ctx.destination;
    if (opts.pan !== undefined) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
      levelNode.connect(panner);
      panner.connect(bus);
    } else {
      levelNode.connect(bus);
    }
    const previousOut = this.out;
    this.out = levelNode;

    switch (name) {
      case 'punch':
        // knuckle crack, skin slap, body weight underneath
        this.burst(t, 0.035, { f0: 3600 * vary, q: 0.7, gain: 0.5, type: 'highpass' });
        this.burst(t, 0.09, { f0: 2000 * vary, f1: 520, q: 1.1, gain: 0.32, room: 0.12 });
        this.thump(t, 150, 58, 0.13, 0.4, 'sine', 0.06);
        break;
      case 'kick':
        this.burst(t, 0.045, { f0: 2400 * vary, q: 0.6, gain: 0.45, type: 'highpass' });
        this.burst(t, 0.14, { f0: 700, f1: 240, gain: 0.2, type: 'lowpass' });
        this.thump(t, 104, 40, 0.22, 0.52, 'sine', 0.08);
        break;
      case 'block':
        // guard absorbs the blow: wooden knock plus a short metallic ring
        this.burst(t, 0.03, { f0: 2600, q: 2.2, gain: 0.3 });
        this.burst(t, 0.06, { f0: 5200, q: 3, gain: 0.14 });
        this.thump(t, 420, 300, 0.1, 0.16, 'triangle');
        break;
      case 'jump':
        this.burst(t, 0.16, { f0: 1800 * vary, f1: 500, q: 0.9, gain: 0.16 });
        this.burst(t, 0.07, { f0: 600, f1: 200, gain: 0.1, type: 'lowpass' });
        break;
      case 'whoosh':
        this.burst(t, 0.26, { f0: 380 * vary, f1: 2100, q: 0.7, gain: 0.22, room: 0.08 });
        break;
      case 'impact':
        this.burst(t, 0.02, { f0: 4200, gain: 0.3 });
        this.burst(t, 0.28, { f0: 900, f1: 180, gain: 0.34, type: 'lowpass' });
        this.thump(t, 92, 30, 0.34, 0.55, 'sine', 0.18);
        break;
      case 'ko':
        this.burst(t, 0.05, { f0: 3000, gain: 0.35 });
        this.burst(t, 0.6, { f0: 1200, f1: 200, gain: 0.3, type: 'lowpass' });
        this.thump(t, 140, 26, 0.95, 0.6, 'sine', 0.25);
        break;
      case 'bell':
        // boxing bell: inharmonic partials with a long decay
        for (let i = 0; i < 4; i++) {
          const ratio = [1, 2.76, 5.4, 8.1][i];
          this.thump(t, 1046 * ratio * vary, 1040 * ratio * vary, 0.95 - i * 0.14, 0.2 / (i + 1), 'sine', 0.35);
        }
        this.burst(t, 0.03, { f0: 5200, gain: 0.12 });
        break;
      case 'ui':
        this.burst(t, 0.025, { f0: 3400, q: 1.6, gain: 0.2 });
        this.thump(t, 760 * vary, 620 * vary, 0.05, 0.1, 'sine');
        break;
      case 'charge':
        this.burst(t, 0.62, { f0: 260, f1: 2600, q: 1.4, gain: 0.14, attack: 0.22, room: 0.1 });
        this.thump(t, 160, 900, 0.62, 0.1, 'sine', 0.1);
        break;
      case 'super':
        this.burst(t, 0.38, { f0: 300, f1: 3000, q: 0.8, gain: 0.3, room: 0.15 });
        this.thump(t, 120, 1200, 0.4, 0.18, 'triangle');
        this.thump(t + 0.04, 90, 34, 0.5, 0.4, 'sine', 0.2);
        break;
      case 'shock':
        for (let i = 0; i < 5; i++) {
          this.burst(t + i * 0.035 + Math.random() * 0.02, 0.06, { f0: 3800 + Math.random() * 1500, q: 2.5, gain: 0.2 });
        }
        this.thump(t, 180, 60, 0.35, 0.22, 'sawtooth', 0.08);
        break;
      case 'phone':
        // real DTMF dial tones instead of beeps
        {
          const rows = [697, 770, 852, 941];
          const cols = [1209, 1336, 1477];
          for (let i = 0; i < 4; i++) {
            const at = t + i * 0.17;
            this.thump(at, rows[i], rows[i], 0.09, 0.09, 'sine');
            this.thump(at, cols[(i + 1) % 3], cols[(i + 1) % 3], 0.09, 0.07, 'sine');
          }
        }
        break;
      case 'scream':
        this.thump(t, 620, 300, 0.55, 0.18, 'sawtooth', 0.12);
        this.burst(t, 0.5, { f0: 1500, f1: 700, q: 2.4, gain: 0.2, room: 0.14 });
        break;
      case 'brainwash':
        [220, 277, 330].forEach((f, i) => this.thump(t + i * 0.02, f * vary, f * vary, 1.2, 0.07, 'sine', 0.4));
        this.burst(t, 0.9, { f0: 900, f1: 1800, q: 3, gain: 0.07, attack: 0.3 });
        break;
      case 'win':
        [523, 659, 784].forEach((f, i) => {
          this.thump(t + i * 0.02, f * vary, f * vary, 0.7, 0.12, 'sawtooth', 0.22);
          this.burst(t + i * 0.02, 0.09, { f0: f * 2, q: 3, gain: 0.05 });
        });
        this.thump(t + 0.36, 1046, 1046, 0.8, 0.1, 'triangle', 0.3);
        break;
      case 'crowd':
        this.burst(t, 1.6, { f0: 900, f1: 1400, q: 0.5, gain: 0.16, attack: 0.25, room: 0.3 });
        this.burst(t + 0.12, 1.3, { f0: 2200, f1: 1600, q: 0.6, gain: 0.1, attack: 0.2 });
        this.burst(t, 1.4, { f0: 300, q: 0.4, gain: 0.08, attack: 0.3 });
        break;
      case 'bassdrop':
        this.burst(t, 0.2, { f0: 300, f1: 120, gain: 0.25, type: 'lowpass' });
        this.thump(t, 130, 28, 0.7, 0.6, 'sine', 0.15);
        break;
      case 'unlock':
        this.burst(t, 0.02, { f0: 4500, gain: 0.1 });
        this.thump(t, 1180, 1180, 0.07, 0.14, 'sine');
        this.thump(t + 0.07, 1650, 1650, 0.09, 0.12, 'sine', 0.1);
        break;
      case 'crackle':
        for (let i = 0; i < 6; i++) {
          this.burst(t + i * 0.07 + Math.random() * 0.04, 0.04, { f0: 3000 + Math.random() * 3000, q: 1.8, gain: 0.2 });
        }
        break;
      case 'dodge':
        this.burst(t, 0.16, { f0: 700 * vary, f1: 2400, q: 0.9, gain: 0.2 });
        this.burst(t + 0.02, 0.1, { f0: 1600, f1: 700, gain: 0.1, type: 'lowpass' });
        break;
      case 'whiff':
        this.burst(t, 0.1, { f0: 900 * vary, f1: 2200, q: 1.6, gain: 0.12 });
        break;
      case 'combo':
        this.burst(t, 0.02, { f0: 5200, q: 2, gain: 0.16 });
        this.thump(t, 780, 1040, 0.09, 0.1, 'triangle', 0.1);
        break;
      case 'countdown':
        this.burst(t, 0.02, { f0: 4000, gain: 0.1 });
        this.thump(t, 700 * vary, 700 * vary, 0.12, 0.12, 'sine');
        break;
      case 'water':
        this.burst(t, 0.5, { f0: 1500, f1: 600, q: 2, gain: 0.12, attack: 0.02 });
        for (let i = 0; i < 5; i++) {
          this.thump(t + 0.1 + i * 0.1, 500 + Math.random() * 700, 900, 0.06, 0.06, 'sine');
        }
        break;
      case 'step':
        // trainer on canvas: dull heel contact plus a small scuff
        this.burst(t, 0.07, { f0: 900 * vary, f1: 300, gain: 0.1, type: 'lowpass' });
        this.burst(t + 0.005, 0.03, { f0: 2400, q: 1.4, gain: 0.05 });
        break;
      case 'land':
        this.burst(t, 0.14, { f0: 800, f1: 200, gain: 0.16, type: 'lowpass' });
        this.thump(t, 120, 42, 0.18, 0.3, 'sine', 0.08);
        break;
      case 'explosion':
        this.burst(t, 0.5, { f0: 600, f1: 120, gain: 0.35, type: 'lowpass' });
        this.thump(t, 110, 26, 0.6, 0.6, 'sine', 0.2);
        for (let i = 0; i < 4; i++) {
          this.burst(t + 0.1 + i * 0.06, 0.05, { f0: 2500, q: 1.5, gain: 0.08 });
        }
        break;
    }

    this.out = previousOut;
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

  say(_text: string, pitch: number, _rate: number): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || this.settings.muted || this.settings.voice <= 0.02) return;
    // Expressive arcade synth callout (replaces robotic browser TTS)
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
    if (!this.ctx) {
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
    if (this.pendingTrack !== 'none' && this.track !== this.pendingTrack) {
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
