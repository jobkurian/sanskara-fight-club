import * as THREE from 'three';
import { buildCharacter, preloadFaces, type Rig } from './characters/characterFactory';
import { createArena } from './scene/arena';
import { getCharacter } from './game/roster';
import type { FighterId } from './game/types';

const params = new URLSearchParams(window.location.search);
const IS_4K = params.get('res') === '4k';
const W = IS_4K ? 3840 : 1920;
const H = IS_4K ? 2160 : 1080;
const S = W / 1920;
const FPS = 24;
const TOTAL_DUR = 49.0;

const outCanvas = document.getElementById('teaserOut') as HTMLCanvasElement;
outCanvas.width = W;
outCanvas.height = H;
const ctx = outCanvas.getContext('2d')!;

const glCanvas = document.createElement('canvas');
glCanvas.width = W;
glCanvas.height = H;

const renderer = new THREE.WebGLRenderer({
  canvas: glCanvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
});
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0809);

const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 100);
camera.position.set(0, 1.8, 5.5);

const hemi = new THREE.HemisphereLight(0xffe8c8, 0x241612, 0.75);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xffdfb0, 1.9);
keyLight.position.set(3.5, 6.5, 5.5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
scene.add(keyLight);

const backGoldLight = new THREE.PointLight(0xffb830, 0, 18);
backGoldLight.position.set(0, 2.3, -1.6);
scene.add(backGoldLight);

const rimLight = new THREE.DirectionalLight(0xffb830, 1.0);
rimLight.position.set(-3.5, 3.5, -4.5);
scene.add(rimLight);

const arena = createArena(scene, renderer);
arena.group.visible = false;

// ---------------------------------------------------------------------------
// Scene 3 Throne Room (extension of King Swami album cover)
// ---------------------------------------------------------------------------
const throneRoom = new THREE.Group();
throneRoom.visible = false;
scene.add(throneRoom);

const goldMat = new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.35, metalness: 0.72 });
const darkGoldMat = new THREE.MeshStandardMaterial({ color: 0x8a5b14, roughness: 0.45, metalness: 0.65 });
const velvetMat = new THREE.MeshStandardMaterial({ color: 0x6e0b12, roughness: 0.88, metalness: 0.05 });
const curtainMat = new THREE.MeshStandardMaterial({ color: 0x52080d, roughness: 0.9, metalness: 0.04 });

const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
};

// Golden dais & throne
addBox(throneRoom, 3.6, 0.24, 2.6, darkGoldMat, 0, 0.12, -0.3);
addBox(throneRoom, 1.35, 0.48, 0.95, goldMat, 0, 0.48, -0.35);
addBox(throneRoom, 1.15, 0.14, 0.85, velvetMat, 0, 0.78, -0.35);
addBox(throneRoom, 1.32, 2.0, 0.22, goldMat, 0, 1.65, -0.78);
addBox(throneRoom, 1.06, 1.72, 0.12, velvetMat, 0, 1.65, -0.66);
addBox(throneRoom, 0.2, 0.72, 0.92, goldMat, -0.66, 0.85, -0.35);
addBox(throneRoom, 0.2, 0.72, 0.92, goldMat, 0.66, 0.85, -0.35);

// Glowing golden halo ring behind Swami
const haloGeo = new THREE.RingGeometry(0.68, 0.76, 48);
const haloMat = new THREE.MeshBasicMaterial({ color: 0xffd15c, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
const haloMesh = new THREE.Mesh(haloGeo, haloMat);
haloMesh.position.set(0, 1.92, -0.58);
throneRoom.add(haloMesh);

// Red curtains flanking the throne
for (const sx of [-1, 1]) {
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 5.2, 12), curtainMat);
    c.position.set(sx * (1.7 + i * 0.42), 2.3, -1.2 + i * 0.12);
    throneRoom.add(c);
  }
  addBox(throneRoom, 0.45, 3.6, 0.45, darkGoldMat, sx * 2.1, 1.8, -1.35);
}

// ---------------------------------------------------------------------------
// Load assets & rigs
// ---------------------------------------------------------------------------
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

const base = import.meta.env.BASE_URL;
let albumImg: HTMLImageElement;
let logoImg: HTMLImageElement;
let selectImg: HTMLImageElement;
const rigs: Partial<Record<FighterId, Rig>> = {};

// Particles & glass shards
interface Shard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  alpha: number;
  pts: Array<[number, number]>;
}
const shards: Shard[] = [];
for (let i = 0; i < 65; i++) {
  const a = (i / 65) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
  const spd = 220 + Math.random() * 880;
  const sz = 24 + Math.random() * 75;
  shards.push({
    x: 960 + Math.cos(a) * (40 + Math.random() * 140),
    y: 540 + Math.sin(a) * (40 + Math.random() * 140),
    vx: Math.cos(a) * spd,
    vy: Math.sin(a) * spd - 120,
    rot: Math.random() * Math.PI * 2,
    vr: (Math.random() - 0.5) * 7,
    size: sz,
    alpha: 0.75 + Math.random() * 0.25,
    pts: [
      [-sz * 0.5, -sz * 0.3],
      [sz * 0.45, -sz * 0.4],
      [sz * 0.3, sz * 0.5],
    ],
  });
}

const dust = Array.from({ length: 85 }, () => ({
  x: Math.random() * 1920,
  y: Math.random() * 1080,
  r: 1 + Math.random() * 3.2,
  vy: -(12 + Math.random() * 38),
  vx: (Math.random() - 0.5) * 18,
  a: 0.25 + Math.random() * 0.65,
}));

// ---------------------------------------------------------------------------
// Sound design engine (real tracks + synced SFX)
// ---------------------------------------------------------------------------
class TeaserAudio {
  ctx: AudioContext;
  dest: MediaStreamAudioDestinationNode;
  master: GainNode;
  bossBuf: AudioBuffer | null = null;
  brainBuf: AudioBuffer | null = null;
  fightBuf: AudioBuffer | null = null;
  bossSrc: AudioBufferSourceNode | null = null;
  bossGain: GainNode | null = null;
  fightSrc: AudioBufferSourceNode | null = null;
  fired = new Set<string>();

  constructor() {
    this.ctx = new AudioContext();
    this.dest = this.ctx.createMediaStreamDestination();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.92;
    this.master.connect(this.ctx.destination);
    this.master.connect(this.dest);
  }

  async load(): Promise<void> {
    const dec = async (url: string): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        return await this.ctx.decodeAudioData(await res.arrayBuffer());
      } catch {
        return null;
      }
    };
    [this.bossBuf, this.brainBuf, this.fightBuf] = await Promise.all([
      dec(`${base}audio/boss-bgm.mp3`),
      dec(`${base}audio/brainwash.mp3`),
      dec(`${base}audio/fight-bgm.wav`),
    ]);
  }

  private once(key: string, fn: () => void): void {
    if (this.fired.has(key)) return;
    this.fired.add(key);
    fn();
  }

  private chime(): void {
    const now = this.ctx.currentTime;
    for (const [f, off] of [[880, 0], [1174.66, 0.08]]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.001, now + off);
      g.gain.exponentialRampToValueAtTime(0.16, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.35);
      o.connect(g);
      g.connect(this.master);
      o.start(now + off);
      o.stop(now + off + 0.38);
    }
  }

  private clickSfx(): void {
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1400, now);
    o.frequency.exponentialRampToValueAtTime(320, now + 0.045);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    o.connect(g);
    g.connect(this.master);
    o.start(now);
    o.stop(now + 0.06);
  }

  private bassImpact(dur = 1.6, level = 0.72): void {
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(115, now);
    o.frequency.exponentialRampToValueAtTime(32, now + dur * 0.85);
    g.gain.setValueAtTime(level, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(now);
    o.stop(now + dur + 0.05);
  }

  private glassShatter(): void {
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.9);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.22));
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2600;
    const g = this.ctx.createGain();
    g.gain.value = 0.45;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(now);
  }

  private whisperAreyBeta(): void {
    if (!this.brainBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brainBuf;
    src.playbackRate.value = 0.74;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1050;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.55, now + 0.12);
    g.gain.linearRampToValueAtTime(0.001, now + 1.35);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(now, 0, 1.35);
  }

  private startBossTrack(offsetSec: number, gainVal: number): void {
    if (!this.bossBuf) return;
    this.stopBossTrack();
    const src = this.ctx.createBufferSource();
    src.buffer = this.bossBuf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = gainVal;
    src.connect(g);
    g.connect(this.master);
    src.start(0, offsetSec % this.bossBuf.duration);
    this.bossSrc = src;
    this.bossGain = g;
  }

  private stopBossTrack(): void {
    if (this.bossSrc) {
      try { this.bossSrc.stop(); } catch { /* ignore */ }
      this.bossSrc.disconnect();
      this.bossSrc = null;
    }
    this.bossGain = null;
  }

  update(t: number): void {
    if (t >= 1.2) this.once('chime', () => this.chime());
    if (t >= 2.4) this.once('click1', () => this.clickSfx());
    if (t >= 2.55) this.once('play1', () => this.startBossTrack(0.0, 0.55));
    if (t >= 9.0) this.once('click2', () => this.clickSfx());
    if (t >= 10.6) {
      this.once('glitch1', () => {
        if (this.bossSrc) this.bossSrc.playbackRate.value = 0.88;
        if (this.bossGain) this.bossGain.gain.value = 0.38;
      });
    }
    if (t >= 11.4) {
      this.once('glitch2', () => {
        if (this.bossSrc) this.bossSrc.playbackRate.value = 1.0;
      });
    }
    if (t >= 14.0) this.once('cutoff', () => this.stopBossTrack());
    if (t >= 14.7) this.once('whisper', () => this.whisperAreyBeta());
    if (t >= 17.0) {
      this.once('shatter', () => {
        this.bassImpact(2.0, 0.85);
        this.glassShatter();
      });
    }
    if (t >= 18.0) this.once('drop', () => this.startBossTrack(15.0, 0.88));
    if (t >= 27.0) {
      this.once('logoHit', () => {
        if (this.bossGain) this.bossGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.2);
        this.bassImpact(1.8, 0.78);
      });
    }
    if (t >= 33.0) {
      this.once('revealHit', () => {
        this.stopBossTrack();
        this.bassImpact(1.3, 0.82);
        if (this.fightBuf) {
          const s = this.ctx.createBufferSource();
          s.buffer = this.fightBuf;
          s.loop = true;
          const g = this.ctx.createGain();
          g.gain.value = 0.82;
          s.connect(g);
          g.connect(this.master);
          s.start(0, 2.0);
          this.fightSrc = s;
        }
      });
    }
    if (t >= 41.0) {
      this.once('dateHit', () => {
        if (this.fightSrc) {
          try { this.fightSrc.stop(); } catch { /* ignore */ }
          this.fightSrc = null;
        }
        this.bassImpact(2.2, 0.9);
      });
    }
    if (t >= 47.0) this.once('finalBoom', () => this.bassImpact(1.8, 0.72));
  }
}

// ---------------------------------------------------------------------------
// Helpers for 2D Canvas UI & Effects
// ---------------------------------------------------------------------------
function drawCursor(x: number, y: number, scale = 1): void {
  ctx.save();
  ctx.translate(x * S, y * S);
  ctx.scale(scale * S, scale * S);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 26);
  ctx.lineTo(7, 20);
  ctx.lineTo(13, 31);
  ctx.lineTo(17, 29);
  ctx.lineTo(11, 18);
  ctx.lineTo(20, 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSpotifyDesktop(t: number, zoom: number, glitchAmt: number, progVal: number, notifX: number, cursorX: number, cursorY: number, expandAmt: number): void {
  ctx.save();
  ctx.fillStyle = '#08090c';
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient monitor desk backlight
  const amb = ctx.createRadialGradient(W * 0.5, H * 0.48, 80 * S, W * 0.5, H * 0.5, 980 * S);
  amb.addColorStop(0, 'rgba(30, 180, 95, 0.14)');
  amb.addColorStop(1, 'rgba(0, 0, 0, 0.95)');
  ctx.fillStyle = amb;
  ctx.fillRect(0, 0, W, H);

  // Camera push-in around monitor center / album cover
  ctx.translate(W * 0.5, H * 0.48);
  ctx.scale(zoom, zoom);
  ctx.translate(-W * 0.5, -H * 0.48);

  // Monitor bezel
  const mx = 120 * S, my = 54 * S, mw = 1680 * S, mh = 955 * S;
  ctx.fillStyle = '#14161b';
  ctx.fillRect(mx - 14 * S, my - 14 * S, mw + 28 * S, mh + 28 * S);
  ctx.fillStyle = '#121212';
  ctx.fillRect(mx, my, mw, mh);

  // Sidebar
  const sw = 320 * S;
  ctx.fillStyle = '#000000';
  ctx.fillRect(mx, my, sw, mh - 104 * S);
  ctx.fillStyle = '#1db954';
  ctx.beginPath();
  ctx.arc(mx + 44 * S, my + 48 * S, 18 * S, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${22 * S}px system-ui, sans-serif`;
  ctx.fillText('Streamify', mx + 74 * S, my + 56 * S);

  const playlists = ['Liked Songs', 'Late Night Chill', 'Class 12 Vibes', 'Workout Phonk', 'Trending Now', 'Malayalam Hits'];
  ctx.font = `${17 * S}px system-ui, sans-serif`;
  playlists.forEach((p, idx) => {
    ctx.fillStyle = idx === 4 ? '#ffffff' : '#9a9a9a';
    ctx.fillText(p, mx + 34 * S, my + (125 + idx * 46) * S);
  });

  // Main player area
  const cx = mx + sw + (mw - sw) * 0.5;
  const cy = my + 390 * S;
  const baseArtSize = 370 * S * (1 + expandAmt * 0.72);

  // Subtle background glow behind album cover
  const bgGrad = ctx.createLinearGradient(mx + sw, my, mx + sw, my + mh);
  bgGrad.addColorStop(0, '#2a1814');
  bgGrad.addColorStop(0.55, '#121212');
  bgGrad.addColorStop(1, '#090909');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(mx + sw, my, mw - sw, mh - 104 * S);

  // Album cover (exact uploaded art)
  const artX = cx - baseArtSize * 0.5 + (glitchAmt > 0 ? (Math.random() - 0.5) * 14 * glitchAmt * S : 0);
  const artY = cy - baseArtSize * 0.5 + (glitchAmt > 0 ? (Math.random() - 0.5) * 8 * glitchAmt * S : 0);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 45 * S;
  ctx.drawImage(albumImg, artX, artY, baseArtSize, baseArtSize);
  ctx.restore();

  // Subtle eye glint / shift at 13.0–14.2s
  if (t >= 12.9 && t <= 14.3) {
    const pulse = Math.sin(((t - 12.9) / 1.4) * Math.PI);
    ctx.fillStyle = `rgba(255, 220, 120, ${0.45 * pulse})`;
    ctx.beginPath();
    ctx.arc(cx - 24 * S, cy - 16 * S, 4 * S, 0, Math.PI * 2);
    ctx.arc(cx + 16 * S, cy - 16 * S, 4 * S, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glitch scanlines
  if (glitchAmt > 0.05) {
    for (let i = 0; i < 8; i++) {
      const sy = my + Math.random() * mh;
      ctx.fillStyle = `rgba(255, 60, 60, ${0.14 * glitchAmt})`;
      ctx.fillRect(mx + sw, sy, mw - sw, (3 + Math.random() * 10) * S);
    }
  }

  // Track Title & Artist
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${34 * S}px system-ui, sans-serif`;
  ctx.fillText('KING SWAMI', cx, my + 635 * S);
  ctx.fillStyle = '#b3b3b3';
  ctx.font = `${20 * S}px system-ui, sans-serif`;
  ctx.fillText('A King Swami Musical · Single', cx, my + 670 * S);
  ctx.textAlign = 'left';

  // Bottom player bar
  const by = my + mh - 104 * S;
  ctx.fillStyle = '#181818';
  ctx.fillRect(mx, by, mw, 104 * S);
  ctx.drawImage(albumImg, mx + 22 * S, by + 18 * S, 68 * S, 68 * S);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${17 * S}px system-ui, sans-serif`;
  ctx.fillText('KING SWAMI', mx + 106 * S, by + 46 * S);
  ctx.fillStyle = '#9a9a9a';
  ctx.font = `${14 * S}px system-ui, sans-serif`;
  ctx.fillText('King Swami', mx + 106 * S, by + 70 * S);

  // Play button + progress bar
  const pbx = mx + mw * 0.5;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(pbx, by + 34 * S, 20 * S, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#000000';
  if (t >= 2.55 && t < 14.0) {
    ctx.fillRect(pbx - 6 * S, by + 26 * S, 4 * S, 16 * S);
    ctx.fillRect(pbx + 2 * S, by + 26 * S, 4 * S, 16 * S);
  } else {
    ctx.beginPath();
    ctx.moveTo(pbx - 4 * S, by + 25 * S);
    ctx.lineTo(pbx + 9 * S, by + 34 * S);
    ctx.lineTo(pbx - 4 * S, by + 43 * S);
    ctx.fill();
  }

  const barW = 540 * S;
  const barX = pbx - barW * 0.5;
  ctx.fillStyle = '#404040';
  ctx.fillRect(barX, by + 72 * S, barW, 5 * S);
  ctx.fillStyle = t >= 10.5 && t < 14.0 ? '#ff5555' : '#1db954';
  ctx.fillRect(barX, by + 72 * S, barW * progVal, 5 * S);

  // Volume bar
  ctx.fillStyle = '#404040';
  ctx.fillRect(mx + mw - 180 * S, by + 50 * S, 120 * S, 5 * S);
  ctx.fillStyle = '#1db954';
  ctx.fillRect(mx + mw - 180 * S, by + 50 * S, 92 * S, 5 * S);

  // Notification toast (Scene 1)
  if (notifX < 2000) {
    const nx = notifX * S, ny = 84 * S, nw = 370 * S, nh = 86 * S;
    ctx.fillStyle = 'rgba(28, 30, 36, 0.96)';
    ctx.fillRect(nx, ny, nw, nh);
    ctx.strokeStyle = '#1db954';
    ctx.lineWidth = 2 * S;
    ctx.strokeRect(nx, ny, nw, nh);
    ctx.drawImage(albumImg, nx + 12 * S, ny + 12 * S, 62 * S, 62 * S);
    ctx.fillStyle = '#1db954';
    ctx.font = `800 ${13 * S}px system-ui, sans-serif`;
    ctx.fillText('NEW TRACK JUST DROPPED!', nx + 88 * S, ny + 34 * S);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${16 * S}px system-ui, sans-serif`;
    ctx.fillText('King Swami · Play Now', nx + 88 * S, ny + 60 * S);
  }

  // Subtle monitor screen glass reflection
  const ref = ctx.createLinearGradient(mx, my, mx + mw * 0.6, my + mh * 0.6);
  ref.addColorStop(0, 'rgba(255,255,255,0.045)');
  ref.addColorStop(0.5, 'rgba(255,255,255,0.01)');
  ref.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = ref;
  ctx.fillRect(mx, my, mw, mh);

  drawCursor(cursorX, cursorY, 1.15);
  ctx.restore();

  // Monitor flicker in Scene 2
  if (glitchAmt > 0.25 && Math.sin(t * 58) > 0.72) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(0, 0, W, H);
  }

  // Whisper subtitle at 14.7–16.7s
  if (t >= 14.7 && t <= 16.8) {
    const a = Math.sin(((t - 14.7) / 2.1) * Math.PI);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(255, 232, 180, ${0.88 * a})`;
    ctx.font = `italic 600 ${34 * S}px Georgia, serif`;
    ctx.fillText('"Arey beta..."', W * 0.5, H * 0.88);
    ctx.restore();
  }
}

function drawDust(dt: number, gold = true): void {
  for (const p of dust) {
    p.y += p.vy * dt;
    p.x += p.vx * dt;
    if (p.y < -10) p.y = 1090;
    if (p.x < -10) p.x = 1930;
    if (p.x > 1930) p.x = -10;
    ctx.fillStyle = gold ? `rgba(255, 207, 86, ${p.a})` : `rgba(220, 225, 240, ${p.a * 0.6})`;
    ctx.beginPath();
    ctx.arc(p.x * S, p.y * S, p.r * S, 0, Math.PI * 2);
    ctx.fill();
  }
}

function hideAllRigs(): void {
  for (const r of Object.values(rigs)) {
    if (r) r.root.visible = false;
  }
}

function renderFrame(t: number, dt: number): void {
  // SCENE 1 & 2 (00:00 – 00:17)
  if (t < 17.0) {
    const zoom = t < 8.0 ? 1.0 : 1.0 + ((t - 8.0) / 9.0) * 1.15;
    const notifX = t < 1.0 ? 2050 : t < 3.2 ? Math.max(1430, 2050 - (t - 1.0) * 900) : 2050;
    let cx = 640, cy = 620;
    if (t >= 1.4 && t < 2.4) {
      const k = (t - 1.4) / 1.0;
      cx = 640 + (1560 - 640) * k;
      cy = 620 + (126 - 620) * k;
    } else if (t >= 2.4 && t < 8.5) {
      const k = Math.min(1, (t - 2.4) / 1.2);
      cx = 1560 + (1120 - 1560) * k;
      cy = 126 + (440 - 126) * k;
    } else if (t >= 8.5) {
      cx = 1120 + (t > 14.5 ? (Math.random() - 0.5) * 8 : 0);
      cy = 440 + (t > 14.5 ? (Math.random() - 0.5) * 8 : 0);
    }
    const glitch = t < 9.8 ? 0 : Math.min(1, (t - 9.8) / 5.5);
    const prog = t < 2.55 ? 0.02 : t < 10.5 ? 0.02 + (t - 2.55) * 0.022 : 0.195;
    const expand = t < 15.2 ? 0 : (t - 15.2) / 1.8;
    drawSpotifyDesktop(t, zoom, glitch, prog, notifX, cx, cy, expand);
    return;
  }

  // SCENE 3 — THE KING AWAKENS (00:17 – 00:27)
  if (t < 27.0) {
    const lt = t - 17.0;
    arena.group.visible = false;
    throneRoom.visible = true;
    hideAllRigs();
    const swami = rigs.swami!;
    swami.root.visible = true;
    const emerge = Math.min(1, lt / 3.4);
    swami.root.position.set(0, 0.08, -0.3 + emerge * 0.85);
    swami.root.rotation.y = Math.sin(lt * 0.7) * 0.12;
    swami.armL.rotation.set(-0.9 + emerge * 0.35, 0.2, 0.18);
    swami.armR.rotation.set(-0.9 + emerge * 0.35, -0.2, -0.18);
    swami.head.rotation.x = 0.12 - emerge * 0.14;
    backGoldLight.intensity = 2.5 + emerge * 6.5;

    const shake = lt < 2.5 ? (1 - lt / 2.5) * 0.14 : 0;
    camera.fov = 44 - emerge * 4;
    camera.updateProjectionMatrix();
    camera.position.set(Math.sin(lt * 0.55) * 0.55 + (Math.random() - 0.5) * shake, 1.55 + (Math.random() - 0.5) * shake, 4.6 - emerge * 1.15);
    camera.lookAt(0, 1.38, 0.1);
    renderer.render(scene, camera);
    ctx.drawImage(glCanvas, 0, 0);

    // Flying glass shards (slow motion)
    if (lt < 4.5) {
      const slow = lt < 1.5 ? lt * 0.55 : 0.82 + (lt - 1.5) * 0.25;
      for (const sh of shards) {
        const sx = (sh.x + sh.vx * slow * 0.45) * S;
        const sy = (sh.y + sh.vy * slow * 0.45 + 180 * slow * slow) * S;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(sh.rot + sh.vr * slow);
        ctx.fillStyle = `rgba(215, 240, 255, ${sh.alpha * Math.max(0, 1 - lt / 4.5) * 0.55})`;
        ctx.strokeStyle = `rgba(255, 220, 130, ${sh.alpha * Math.max(0, 1 - lt / 4.5)})`;
        ctx.lineWidth = 2 * S;
        ctx.beginPath();
        ctx.moveTo(sh.pts[0][0] * S, sh.pts[0][1] * S);
        ctx.lineTo(sh.pts[1][0] * S, sh.pts[1][1] * S);
        ctx.lineTo(sh.pts[2][0] * S, sh.pts[2][1] * S);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    drawDust(dt, true);

    // Dramatic white flash at start (17.0s) & end (26.5-27.0s)
    if (lt < 0.35) {
      ctx.fillStyle = `rgba(255, 255, 255, ${1 - lt / 0.35})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (lt > 9.4) {
      ctx.fillStyle = `rgba(255, 255, 255, ${(lt - 9.4) / 0.6})`;
      ctx.fillRect(0, 0, W, H);
    }
    return;
  }

  // SCENE 4 — THENGAKOLLA STUDIOS (00:27 – 00:33)
  if (t < 33.0) {
    const lt = t - 27.0;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    drawDust(dt, false);

    const fadeIn = Math.min(1, lt / 0.9);
    const fadeOut = lt > 5.2 ? Math.max(0, 1 - (lt - 5.2) / 0.8) : 1;
    const a = fadeIn * fadeOut;
    ctx.save();
    ctx.globalAlpha = a;
    const lw = 310 * S;
    ctx.drawImage(logoImg, W * 0.5 - lw * 0.5, H * 0.24, lw, lw);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f5e6c4';
    ctx.font = `900 ${46 * S}px "Arial Black", sans-serif`;
    ctx.fillText('THENGAKOLLA STUDIOS', W * 0.5, H * 0.68);
    if (lt > 2.0) {
      ctx.globalAlpha = a * Math.min(1, (lt - 2.0) / 0.8);
      ctx.fillStyle = '#d4af37';
      ctx.font = `700 ${24 * S}px system-ui, sans-serif`;
      ctx.fillText('P R E S E N T S', W * 0.5, H * 0.75);
    }
    ctx.restore();

    if (lt < 0.5) {
      ctx.fillStyle = `rgba(255, 255, 255, ${1 - lt / 0.5})`;
      ctx.fillRect(0, 0, W, H);
    }
    return;
  }

  // SCENE 5 — THE GAME REVEAL (00:33 – 00:41)
  if (t < 41.0) {
    const lt = t - 33.0;
    if (lt < 1.8) {
      ctx.fillStyle = '#050406';
      ctx.fillRect(0, 0, W, H);
      drawDust(dt, true);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffcf3f';
      ctx.font = `900 ${112 * S}px "Arial Black", Impact, sans-serif`;
      ctx.fillText('SANSKARA', W * 0.5, H * 0.46);
      ctx.fillStyle = '#e8352c';
      ctx.fillText('FIGHT CLUB', W * 0.5, H * 0.61);
      ctx.restore();
      return;
    }

    // 6 quick energetic game shots (1.03s each from 34.8 to 41.0)
    const shotIdx = Math.min(5, Math.floor((lt - 1.8) / 1.03));
    const st = (lt - 1.8) - shotIdx * 1.03;

    if (shotIdx === 1) {
      // Actual Choose Your Fighter screen
      const z = 1.0 + st * 0.08;
      ctx.save();
      ctx.translate(W * 0.5, H * 0.5);
      ctx.scale(z, z);
      ctx.drawImage(selectImg, -W * 0.5, -H * 0.5, W, H);
      ctx.restore();
      return;
    }

    throneRoom.visible = false;
    arena.group.visible = true;
    arena.setBossMode(shotIdx === 5);
    hideAllRigs();
    camera.fov = 44;
    camera.updateProjectionMatrix();

    if (shotIdx === 0) {
      camera.position.set(-2.5 + st * 4.5, 2.7, 8.5 - st * 1.2);
      camera.lookAt(0, 1.2, 0);
    } else if (shotIdx === 2) {
      const r = rigs.roy!;
      r.root.visible = true;
      r.root.position.set(-0.6, 0, 0);
      r.armR.rotation.set(-1.9 - st * 0.6, 0, -0.2);
      camera.position.set(1.2, 1.65, 3.6 - st * 0.4);
      camera.lookAt(-0.4, 1.35, 0);
    } else if (shotIdx === 3) {
      const r = rigs.rajan!;
      r.root.visible = true;
      r.root.position.set(0, 0, 0);
      r.armL.rotation.set(-2.1, 0, 0.4);
      r.armR.rotation.set(-2.1, 0, -0.4);
      camera.position.set(-0.8 + st * 1.6, 1.75, 3.8);
      camera.lookAt(0, 1.35, 0);
    } else if (shotIdx === 4) {
      rigs.sunitha!.root.visible = true;
      rigs.sunitha!.root.position.set(-1.1, 0, 0);
      rigs.valli!.root.visible = true;
      rigs.valli!.root.position.set(1.1, 0, 0);
      rigs.valli!.root.rotation.y = -0.6;
      camera.position.set(0, 1.7, 4.4 - st * 0.4);
      camera.lookAt(0, 1.3, 0);
    } else {
      const r = rigs.swami!;
      r.root.visible = true;
      r.root.position.set(0, 0, 0);
      r.root.rotation.y = 0;
      camera.position.set(0, 1.45, 3.6 - st * 0.45);
      camera.lookAt(0, 1.4, 0);
    }
    renderer.render(scene, camera);
    ctx.drawImage(glCanvas, 0, 0);
    return;
  }

  // SCENE 6 — OFFICIAL RELEASE (00:41 – 00:49)
  const lt = t - 41.0;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);
  drawDust(dt, true);

  const fadeIn = Math.min(1, lt / 0.7);
  const fadeOut = lt > 6.6 ? Math.max(0, 1 - (lt - 6.6) / 1.4) : 1;
  ctx.save();
  ctx.globalAlpha = fadeIn * fadeOut;
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(255, 207, 63, 0.45)';
  ctx.shadowBlur = 36 * S;
  ctx.fillStyle = '#ffcf3f';
  ctx.font = `900 ${126 * S}px "Arial Black", Impact, sans-serif`;
  ctx.fillText('05.12.2026', W * 0.5, H * 0.48);

  if (lt > 0.7) {
    ctx.globalAlpha = fadeIn * fadeOut * Math.min(1, (lt - 0.7) / 0.6);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${54 * S}px "Arial Black", sans-serif`;
    ctx.fillText('8:00 PM', W * 0.5, H * 0.60);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Boot & Recording Controller
// ---------------------------------------------------------------------------
async function initAssets(): Promise<void> {
  await preloadFaces();
  [albumImg, logoImg, selectImg] = await Promise.all([
    loadImage(`${base}teaser/album-art.jpg`),
    loadImage(`${base}thengakola-logo.jpg`),
    loadImage(`${base}teaser/select.png`),
  ]);
  for (const id of ['roy', 'rajan', 'sunitha', 'valli', 'swami'] as FighterId[]) {
    const r = buildCharacter(getCharacter(id));
    r.root.visible = false;
    scene.add(r.root);
    rigs[id] = r;
  }
}

const readyPromise = initAssets();
const overlay = document.getElementById('startOverlay')!;
const btnStart = document.getElementById('btnStartTeaser') as HTMLButtonElement;
const statusEl = document.getElementById('teaserStatus')!;

let running = false;

async function startTeaser(recordAndUpload = false): Promise<void> {
  if (running) return;
  running = true;
  statusEl.textContent = 'Loading assets & audio...';
  await readyPromise;

  const audio = new TeaserAudio();
  await audio.load();
  await audio.ctx.resume();

  overlay.classList.add('hidden');

  let recorder: MediaRecorder | null = null;
  const chunks: BlobPart[] = [];
  if (recordAndUpload) {
    const videoStream = outCanvas.captureStream(FPS);
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...audio.dest.stream.getAudioTracks(),
    ]);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';
    recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    recorder.start(500);
  }

  const startMs = performance.now();
  let lastT = 0;

  const loop = async () => {
    const elapsed = (performance.now() - startMs) / 1000;
    const dt = Math.max(0.001, elapsed - lastT);
    lastT = elapsed;
    const t = Math.min(TOTAL_DUR, elapsed);

    audio.update(t);
    renderFrame(t, dt);

    if (elapsed < TOTAL_DUR) {
      setTimeout(() => requestAnimationFrame(() => { void loop(); }), 1000 / FPS - 4);
    } else if (recorder) {
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        await fetch('/save-teaser', { method: 'POST', body: blob });
        await fetch('/teaser-done', { method: 'POST', body: JSON.stringify({ bytes: blob.size, duration: TOTAL_DUR }) });
      };
      recorder.stop();
    }
  };
  void loop();
}

btnStart.addEventListener('click', () => { void startTeaser(false); });
if (params.get('autostart') === '1') {
  void startTeaser(params.get('record') === '1');
}
