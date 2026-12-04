import * as THREE from 'three';
import { createArena } from './scene/arena';
import { buildCharacter, preloadFaces, type Rig } from './characters/characterFactory';
import { CHARACTERS, getCharacter } from './game/roster';
import type { FighterId } from './game/types';

const W = 1080;
const H = 1920;

const outCanvas = document.getElementById('trailerOut') as HTMLCanvasElement;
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
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x140f12);
scene.fog = new THREE.Fog(0x140f12, 16, 42);

const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 100);
camera.position.set(0, 2.2, 6.5);

// Lighting matching main game
const hemi = new THREE.HemisphereLight(0xfff5e4, 0x3b2a22, 0.85);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff1d6, 1.85);
sun.position.set(4.5, 9.5, 6.0);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 28;
sun.shadow.camera.left = -8;
sun.shadow.camera.right = 8;
sun.shadow.camera.top = 8;
sun.shadow.camera.bottom = -8;
scene.add(sun);

const rimLight = new THREE.DirectionalLight(0xffcf3f, 0.9);
rimLight.position.set(-4, 4, -5);
scene.add(rimLight);

const auraLight = new THREE.PointLight(0xe8352c, 0, 14);
auraLight.position.set(0, 2.2, 1.5);
scene.add(auraLight);

const arena = createArena(scene, renderer);

// Principal desk prop for Scene 2
const deskGroup = new THREE.Group();
const deskWood = new THREE.MeshStandardMaterial({ color: 0x4b2d18, roughness: 0.65 });
const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd8, roughness: 0.9 });
const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.1), deskWood);
deskTop.position.set(0, 0.95, 0.85);
deskTop.castShadow = true;
deskTop.receiveShadow = true;
deskGroup.add(deskTop);
const deskFront = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 0.95), deskWood);
deskFront.position.set(0, 0.45, 0.85);
deskGroup.add(deskFront);
// Complaint paper stacks
for (let i = 0; i < 3; i++) {
  const stack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14 + i * 0.06, 0.45), paperMat);
  stack.position.set(-0.65 + i * 0.52, 1.08 + i * 0.02, 0.92);
  stack.rotation.y = (i - 1) * 0.18;
  deskGroup.add(stack);
}
deskGroup.visible = false;
scene.add(deskGroup);

const rigs: Record<FighterId, Rig> = {} as Record<FighterId, Rig>;
const portraits: Record<string, HTMLImageElement> = {};

function resetPose(rig: Rig) {
  rig.root.visible = false;
  rig.root.position.set(0, 0, 0);
  rig.root.rotation.set(0, 0, 0);
  rig.hips.position.set(0, 1.0, 0);
  rig.hips.rotation.set(0, 0, 0);
  rig.waist.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.neck.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.armL.rotation.set(0, 0, 0.12);
  rig.armR.rotation.set(0, 0, -0.12);
  rig.elbowL.rotation.set(-0.15, 0, 0);
  rig.elbowR.rotation.set(-0.15, 0, 0);
  rig.handL.rotation.set(0, 0, 0);
  rig.handR.rotation.set(0, 0, 0);
  rig.legL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
  rig.kneeL.rotation.set(0, 0, 0);
  rig.kneeR.rotation.set(0, 0, 0);
  rig.footL.rotation.set(0, 0, 0);
  rig.footR.rotation.set(0, 0, 0);
  rig.browL.position.y = 0.08;
  rig.browR.position.y = 0.08;
  rig.browL.rotation.z = 0;
  rig.browR.rotation.z = 0;
  rig.mouthObj.scale.set(1, 1, 1);
}

function setFightStance(rig: Rig, t: number, facing = 1, punch = 0, kick = 0) {
  rig.root.rotation.y = facing > 0 ? Math.PI * 0.35 : -Math.PI * 0.35;
  const bob = Math.sin(t * 7) * 0.03;
  rig.hips.position.y = 0.96 + bob;
  rig.torso.rotation.y = Math.sin(t * 3.5) * 0.08;
  rig.armL.rotation.set(-1.15 - punch * 0.4, 0.25, 0.35);
  rig.elbowL.rotation.set(-1.35 + punch * 1.25, 0, 0);
  rig.armR.rotation.set(-1.05, -0.25, -0.35);
  rig.elbowR.rotation.set(-1.45, 0, 0);
  rig.legL.rotation.set(-0.22 - kick * 1.15, 0, 0.08);
  rig.kneeL.rotation.set(0.32 - kick * 0.25, 0, 0);
  rig.legR.rotation.set(0.24, 0, -0.08);
  rig.kneeR.rotation.set(0.18, 0, 0);
}

// ------------------------------------------------------------ 2D HUD & Typography Helpers
function drawStrokeText(
  text: string,
  x: number,
  y: number,
  font: string,
  fill: string,
  stroke = '#1a1113',
  lineWidth = 10,
  align: CanvasTextAlign = 'center',
) {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawSubtitles(line: string, y = H - 230) {
  if (!line) return;
  ctx.save();
  ctx.font = '800 34px system-ui, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const metrics = ctx.measureText(line);
  const bw = Math.min(W - 80, metrics.width + 52);
  ctx.fillStyle = 'rgba(20, 12, 14, 0.84)';
  ctx.strokeStyle = '#ffcf3f';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(W / 2 - bw / 2, y - 34, bw, 68, 16);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff5df';
  ctx.fillText(line, W / 2, y, W - 110);
  ctx.restore();
}

function drawFighterBanner(name: string, tag: string, tagline: string, superName: string, callout: string, accent: string, localT: number) {
  const slide = Math.min(1, localT / 0.25);
  const ease = 1 - Math.pow(1 - slide, 3);
  const ox = (1 - ease) * -500;

  // Top arcade badge
  ctx.save();
  ctx.translate(ox, 0);
  ctx.fillStyle = '#1a1113';
  ctx.beginPath();
  ctx.roundRect(54, 150, 440, 56, 12);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.font = '900 28px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 78, 178);

  drawStrokeText(name, 54, 265, '900 74px "Arial Black", Impact, sans-serif', '#fff5df', '#1a1113', 14, 'left');
  drawStrokeText(tagline, 56, 338, '900 36px "Arial Black", Impact, sans-serif', '#ffcf3f', '#1a1113', 9, 'left');
  ctx.restore();

  // Super reveal banner near bottom
  if (localT > 1.8) {
    const s2 = Math.min(1, (localT - 1.8) / 0.2);
    ctx.save();
    ctx.globalAlpha = s2;
    ctx.translate(W / 2, H - 360);
    ctx.rotate(-0.03);
    ctx.fillStyle = accent;
    ctx.strokeStyle = '#1a1113';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(-430, -68, 860, 136, 18);
    ctx.fill();
    ctx.stroke();
    drawStrokeText(`SUPER: ${superName}`, 0, -20, '900 40px "Arial Black", Impact, sans-serif', '#fff5df', '#1a1113', 10);
    drawStrokeText(`"${callout}"`, 0, 30, '900 32px "Arial Black", Impact, sans-serif', '#ffcf3f', '#1a1113', 8);
    ctx.restore();
  }
}

function drawGameHUD(p1Id: FighterId, p2Id: FighterId, p1Hp: number, p2Hp: number, kazhap: number, combo: number) {
  const p1 = getCharacter(p1Id);
  const p2 = getCharacter(p2Id);

  // Left bar
  ctx.save();
  ctx.fillStyle = '#1a1113';
  ctx.beginPath();
  ctx.roundRect(36, 90, 440, 118, 14);
  ctx.fill();
  ctx.fillStyle = '#fff5df';
  ctx.font = '900 26px "Arial Black", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(p1.name, 118, 124);
  // HP
  ctx.fillStyle = '#2d1e20';
  ctx.fillRect(118, 138, 336, 26);
  ctx.fillStyle = '#e8352c';
  ctx.fillRect(118, 138, 336 * Math.max(0, p1Hp), 26);
  // Kazhap
  ctx.fillStyle = '#261b30';
  ctx.fillRect(118, 172, 336, 20);
  ctx.fillStyle = kazhap >= 1 ? '#ffcf3f' : '#a06bff';
  ctx.fillRect(118, 172, 336 * Math.min(1, kazhap), 20);
  if (portraits[p1Id]) ctx.drawImage(portraits[p1Id], 46, 102, 62, 62);

  // Right bar
  ctx.fillStyle = '#1a1113';
  ctx.beginPath();
  ctx.roundRect(W - 476, 90, 440, 118, 14);
  ctx.fill();
  ctx.fillStyle = '#fff5df';
  ctx.textAlign = 'right';
  ctx.fillText(p2.name, W - 118, 124);
  ctx.fillStyle = '#2d1e20';
  ctx.fillRect(W - 454, 138, 336, 26);
  ctx.fillStyle = '#35b6ff';
  ctx.fillRect(W - 454 + 336 * (1 - Math.max(0, p2Hp)), 138, 336 * Math.max(0, p2Hp), 26);
  ctx.fillStyle = '#261b30';
  ctx.fillRect(W - 454, 172, 336, 20);
  ctx.fillStyle = '#a06bff';
  ctx.fillRect(W - 454, 172, 336 * 0.72, 20);
  if (portraits[p2Id]) ctx.drawImage(portraits[p2Id], W - 108, 102, 62, 62);

  // Center timer
  ctx.fillStyle = '#ffcf3f';
  ctx.strokeStyle = '#1a1113';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(W / 2 - 44, 92, 88, 72, 14);
  ctx.fill();
  ctx.stroke();
  drawStrokeText('42', W / 2, 128, '900 42px "Arial Black", sans-serif', '#1a1113', '#ffcf3f', 0);

  if (combo > 1) {
    drawStrokeText(`COMBO x${combo}!`, 170, 270, '900 44px "Arial Black", Impact, sans-serif', '#ffcf3f', '#1a1113', 10, 'left');
  }
  ctx.restore();
}

function drawSparks(cx: number, cy: number, color: string, t: number, count = 16) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + t * 2.4;
    const r1 = 90 + ((t * 400 + i * 37) % 140);
    const r2 = r1 + 65;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }
  ctx.restore();
}

function renderTrailerFrame(t: number) {
  for (const c of CHARACTERS) resetPose(rigs[c.id]);
  deskGroup.visible = false;
  auraLight.intensity = 0;

  let subtitle = '';
  let shakeX = 0;
  let shakeY = 0;
  let flashAlpha = 0;

  // SCENE 1: THE GOOD OLD DAYS (0 - 8s)
  if (t < 8.0) {
    arena.setBossMode(false);
    arena.setCinematicEnv(null);
    sun.color.setHex(0xffe4a8);
    sun.intensity = 2.05;
    hemi.intensity = 1.0;

    const swami = rigs.swami;
    swami.root.visible = true;
    swami.root.traverse((o) => {
      if (o.name.toLowerCase().includes('crown') || (o as THREE.Mesh).material && o.position.y > 0.22 && o.parent === swami.head) {
        // Keep hair/glasses/ears, hide crown in peaceful & office scenes
      }
    });
    if (swami.props?.crown) swami.props.crown.visible = false;
    swami.root.position.set(0, 0, 0.5);
    swami.hips.position.y = 1.0 + Math.sin(t * 2.5) * 0.02;
    swami.armR.rotation.set(-2.3, 0, -0.35 + Math.sin(t * 6) * 0.28);
    swami.elbowR.rotation.set(-0.4, 0, 0);
    swami.mouthObj.scale.set(1.2, 0.7, 1);

    // Friendly challengers in background
    rigs.roy.root.visible = true;
    rigs.roy.root.position.set(-1.9, 0, -1.6);
    rigs.valli.root.visible = true;
    rigs.valli.root.position.set(1.9, 0, -1.6);

    camera.position.set(Math.sin(t * 0.4) * 0.6, 1.9, 5.2 - t * 0.14);
    camera.lookAt(0, 1.45, 0.4);

    subtitle =
      t < 4.5
        ? 'Pandu... Sanskara-yil oru nalla principal undayirunnu.'
        : 'He loved his students. He loved discipline.';
  }
  // SCENE 2: THE TRANSFORMATION (8 - 17s)
  else if (t < 17.0) {
    const lt = t - 8.0;
    const flicker = lt > 4.0 ? (Math.sin(lt * 34) > 0.2 ? 0.8 : 0.15) : 0.15;
    arena.setBossMode(false);
    arena.setCinematicEnv({ darkness: 0.72 + flicker * 0.15, flicker });
    sun.intensity = 0.55;
    hemi.intensity = 0.35;
    deskGroup.visible = true;

    const swami = rigs.swami;
    swami.root.visible = true;
    swami.root.position.set(0, 0, 0);
    swami.hips.position.y = 0.88;
    swami.torso.rotation.x = 0.14;
    swami.head.rotation.x = 0.18 - Math.min(0.25, lt * 0.03);
    swami.armL.rotation.set(-0.9, 0.2, 0.15);
    swami.elbowL.rotation.set(-1.1, 0, 0);
    swami.armR.rotation.set(-0.9, -0.2, -0.15);
    swami.elbowR.rotation.set(-1.1, 0, 0);
    swami.browL.rotation.z = -0.35;
    swami.browR.rotation.z = 0.35;

    camera.position.set(0, 1.65 - lt * 0.02, 4.4 - lt * 0.22);
    camera.lookAt(0, 1.45, 0.3);

    subtitle = lt < 4.3 ? 'Pakshe... kaalangal kazhinjappol... Avan maari.' : 'Discipline... obsession aayi. Authority... dictatorship aayi.';
    if (lt > 8.85) flashAlpha = 0.85;
  }
  // SCENE 3: KING SWAMI IS BORN (17 - 25s)
  else if (t < 25.0) {
    const lt = t - 17.0;
    arena.setBossMode(true);
    arena.setCinematicEnv({ darkness: 0.62, deskShake: 1, tintColor: 0xe8352c });
    sun.intensity = 1.1;
    auraLight.color.setHex(0xe8352c);
    auraLight.intensity = 5.5 + Math.sin(lt * 10) * 1.5;

    const swami = rigs.swami;
    swami.root.visible = true;
    if (swami.props?.crown) swami.props.crown.visible = true;
    swami.root.position.set(0, 0, 0);
    swami.torso.rotation.x = -0.08;
    swami.armL.rotation.set(-0.6, 0, 0.55);
    swami.armR.rotation.set(-0.6, 0, -0.55);
    swami.browL.rotation.z = -0.45;
    swami.browR.rotation.z = 0.45;

    // Low-angle hero shot clear of overhead arena banner
    camera.position.set(Math.sin(lt * 0.6) * 0.65, 1.38 + lt * 0.04, 4.65 - lt * 0.06);
    camera.lookAt(0, 1.55, 0);
    if (lt < 0.6) {
      shakeX = (Math.random() - 0.5) * 26;
      shakeY = (Math.random() - 0.5) * 26;
    }
    subtitle = 'ഇനി ഇത് സ്കൂൾ അല്ല... ഇത് അവന്റെ സാമ്രാജ്യമാണ്.';
  }
  // SCENE 4: THE FOUR CHALLENGERS (25 - 42s)
  else if (t < 42.0) {
    const lt = t - 25.0;
    const idx = Math.min(3, Math.floor(lt / 4.25));
    const segT = lt - idx * 4.25;
    const ids: FighterId[] = ['roy', 'rajan', 'sunitha', 'valli'];
    const id = ids[idx];
    const rig = rigs[id];

    arena.setBossMode(true);
    arena.setCinematicEnv({ darkness: 0.4, tintColor: getCharacter(id).palette.accent });
    sun.intensity = 1.6;
    auraLight.color.setHex(getCharacter(id).power.color);
    auraLight.intensity = segT > 1.8 ? 5.0 : 1.5;

    rig.root.visible = true;
    rig.root.position.set(0, 0, 0);
    const punch = segT > 1.9 ? Math.sin((segT - 1.9) * 12) * 0.5 + 0.5 : 0;
    setFightStance(rig, segT, 1, punch, 0);
    rig.root.rotation.y = Math.sin(segT * 1.4) * 0.45;

    camera.position.set(0.35 * Math.sin(segT * 2), 1.55, 3.6 - Math.min(0.6, segT * 0.15));
    camera.lookAt(0, 1.35, 0);

    if (id === 'sunitha' && segT > 1.8 && segT < 2.6) {
      shakeX = (Math.random() - 0.5) * 32;
      shakeY = (Math.random() - 0.5) * 32;
    }
    if (segT < 0.15) flashAlpha = 0.6;
  }
  // SCENE 5: THE FINAL BOSS (42 - 52s)
  else if (t < 52.0) {
    const lt = t - 42.0;
    if (lt < 2.6) {
      // 4 challengers together, lights go out
      arena.setBossMode(true);
      arena.setCinematicEnv({ darkness: Math.min(0.95, 0.3 + lt * 0.32) });
      const xs = [-1.6, -0.55, 0.55, 1.6];
      (['roy', 'rajan', 'sunitha', 'valli'] as FighterId[]).forEach((fid, i) => {
        const r = rigs[fid];
        r.root.visible = true;
        r.root.position.set(xs[i], 0, 0.4);
        setFightStance(r, lt, 1, 0, 0);
        r.root.rotation.y = Math.PI; // facing arena back
      });
      camera.position.set(0, 1.8, 5.2);
      camera.lookAt(0, 1.3, 0);
    } else {
      // King Swami walks forward & raises hand for AREY BETA BRAINWASH
      const wt = lt - 2.6;
      const isBrainwash = wt > 5.0;
      arena.setBossMode(true);
      arena.setCinematicEnv({
        darkness: isBrainwash ? 0.85 : 0.72,
        tintColor: isBrainwash ? 0xff1e1e : 0x6b21a8,
        deskShake: isBrainwash ? 1 : 0,
      });
      auraLight.color.setHex(isBrainwash ? 0xff1e1e : 0x9d7bff);
      auraLight.intensity = isBrainwash ? 11.0 : 3.5;

      const swami = rigs.swami;
      swami.root.visible = true;
      const walkZ = Math.min(0.6, -2.5 + wt * 0.85);
      swami.root.position.set(0, 0, walkZ);
      if (!isBrainwash && walkZ < 0.58) {
        swami.legL.rotation.x = Math.sin(wt * 6) * 0.45;
        swami.legR.rotation.x = -Math.sin(wt * 6) * 0.45;
        swami.hips.position.y = 1.0 + Math.abs(Math.sin(wt * 6)) * 0.05;
      } else {
        swami.armR.rotation.set(-2.7, 0, -0.2);
        swami.elbowR.rotation.set(-0.2, 0, 0);
      }
      if (Math.sin(wt * 6) > 0.92 && walkZ < 0.58) {
        shakeY = 14;
      }
      if (isBrainwash) {
        shakeX = (Math.random() - 0.5) * 28;
        shakeY = (Math.random() - 0.5) * 28;
      }

      camera.position.set(0, 1.35, 3.8);
      camera.lookAt(0, 1.65, walkZ);
      subtitle = isBrainwash
        ? 'AREY BETA BRAINWASH!'
        : 'AREY BETA... ningalkku enne tholppikkan pattumennu vicharicho?';
    }
  }
  // SCENE 6: GAMEPLAY MONTAGE & TITLE REVEAL (52 - 58.5s)
  else {
    const lt = t - 52.0;
    arena.setBossMode(true);
    arena.setCinematicEnv({ darkness: lt > 4.0 ? 0.78 : 0.25 });
    sun.intensity = 1.65;

    if (lt < 4.0) {
      const pairs: Array<[FighterId, FighterId]> = [
        ['roy', 'swami'],
        ['sunitha', 'rajan'],
        ['valli', 'swami'],
        ['rajan', 'roy'],
      ];
      const pi = Math.min(3, Math.floor(lt));
      const [f1, f2] = pairs[pi];
      const r1 = rigs[f1];
      const r2 = rigs[f2];
      r1.root.visible = true;
      r2.root.visible = true;
      r1.root.position.set(-0.95, 0, 0);
      r2.root.position.set(0.95, 0, 0);
      setFightStance(r1, lt * 1.4, 1, Math.sin(lt * 18) > 0 ? 1 : 0, 0);
      setFightStance(r2, lt * 1.4 + 1, -1, 0, Math.cos(lt * 14) > 0.2 ? 0.8 : 0);
      camera.position.set(0, 1.75, 4.4);
      camera.lookAt(0, 1.35, 0);
      shakeX = (Math.random() - 0.5) * 14;
      shakeY = (Math.random() - 0.5) * 14;
    } else {
      // Final logo pose
      const xs = [-1.55, -0.55, 0.55, 1.55];
      (['roy', 'rajan', 'sunitha', 'valli'] as FighterId[]).forEach((fid, i) => {
        const r = rigs[fid];
        r.root.visible = true;
        r.root.position.set(xs[i], 0, 0.5);
        setFightStance(r, lt, 1, 0, 0);
        r.root.rotation.y = 0;
      });
      rigs.swami.root.visible = true;
      rigs.swami.root.position.set(0, 0.2, -1.6);
      rigs.swami.armL.rotation.set(-2.4, 0, 0.5);
      rigs.swami.armR.rotation.set(-2.4, 0, -0.5);
      camera.position.set(0, 1.9, 5.6);
      camera.lookAt(0, 1.5, -0.3);
      if (lt < 4.25) flashAlpha = 0.9;
    }
  }

  arena.update(1 / 30);
  renderer.render(scene, camera);

  // Composite WebGL onto final 1080x1920 canvas with camera shake
  ctx.fillStyle = '#0b0809';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(glCanvas, shakeX, shakeY, W, H);

  // Cinematic letterbox bars
  ctx.fillStyle = '#0b0809';
  ctx.fillRect(0, 0, W, 64);
  ctx.fillRect(0, H - 64, W, 64);

  // Scene-specific 2D overlays matching game UI
  if (t >= 17.0 && t < 25.0) {
    drawStrokeText('THE PRINCIPAL HAS FALLEN.', W / 2, 260, '900 54px "Arial Black", Impact, sans-serif', '#fff5df', '#1a1113', 12);
    drawStrokeText('THE KING HAS RISEN.', W / 2, 338, '900 62px "Arial Black", Impact, sans-serif', '#e8352c', '#1a1113', 14);
  } else if (t >= 25.0 && t < 42.0) {
    const lt = t - 25.0;
    const idx = Math.min(3, Math.floor(lt / 4.25));
    const segT = lt - idx * 4.25;
    const meta = [
      { name: 'ROY ANNAN', tag: 'THE KUDOS KID', line: 'THE MAIN CHARACTER.', sup: 'KUDOS SMASH', call: 'KUDOS!', col: '#ffcf3f' },
      { name: 'HM RAJAN', tag: 'THE STRICT ONE', line: 'NO SECOND CHANCES.', sup: 'RAJAN SHOCK', call: 'BETSY SHORT CIRCUIT!', col: '#35b6ff' },
      { name: 'RAGEBAIT SUNITHA', tag: 'THE LOUD ONE', line: 'SILENCE IS NOT AN OPTION.', sup: 'RAGEBAIT FORMULA', call: 'GET OUT MY CLASS!', col: '#e8352c' },
      { name: 'VALLI NEETHU', tag: 'THE THEOREM', line: 'MATHEMATICALLY UNDEFEATED.', sup: 'VALLI PUNCH', call: 'NINAK NJN KAANICH THEOREM!', col: '#a06bff' },
    ][idx];
    if (segT > 1.8) drawSparks(W / 2, H / 2 - 40, meta.col, segT, 18);
    drawFighterBanner(meta.name, meta.tag, meta.line, meta.sup, meta.call, meta.col, segT);
  } else if (t >= 49.6 && t < 52.0) {
    ctx.fillStyle = 'rgba(232, 53, 44, 0.28)';
    ctx.fillRect(0, 0, W, H);
    drawSparks(W / 2, H / 2, '#ffcf3f', t, 24);
    drawStrokeText('AREY BETA BRAINWASH!', W / 2, 320, '900 66px "Arial Black", Impact, sans-serif', '#ffcf3f', '#1a1113', 14);
  } else if (t >= 52.0 && t < 56.0) {
    const lt = t - 52.0;
    const pairs: Array<[FighterId, FighterId]> = [
      ['roy', 'swami'],
      ['sunitha', 'rajan'],
      ['valli', 'swami'],
      ['rajan', 'roy'],
    ];
    const [f1, f2] = pairs[Math.min(3, Math.floor(lt))];
    drawGameHUD(f1, f2, 0.72 - (lt % 1) * 0.22, 0.58 - (lt % 1) * 0.3, 1.0, 2 + Math.floor(lt));
  } else if (t >= 56.0) {
    ctx.fillStyle = 'rgba(11, 8, 9, 0.55)';
    ctx.fillRect(0, 0, W, H);
    drawStrokeText('SANSKARA', W / 2, 420, '900 132px "Arial Black", Impact, sans-serif', '#fff5df', '#1a1113', 20);
    drawStrokeText('FIGHT CLUB', W / 2, 560, '900 144px "Arial Black", Impact, sans-serif', '#e8352c', '#1a1113', 22);
    drawStrokeText('ONE SCHOOL. FOUR CHALLENGERS. ONE TYRANT.', W / 2, 1380, '900 34px "Arial Black", sans-serif', '#ffcf3f', '#1a1113', 9);
    drawStrokeText('COMING SOON.', W / 2, 1480, '900 54px "Arial Black", Impact, sans-serif', '#fff5df', '#1a1113', 12);
    drawStrokeText('ARE YOU READY TO FIGHT?', W / 2, 1560, '900 44px "Arial Black", Impact, sans-serif', '#e8352c', '#1a1113', 10);
  }

  if (subtitle) drawSubtitles(subtitle);

  if (flashAlpha > 0) {
    ctx.fillStyle = `rgba(255, 245, 223, ${flashAlpha})`;
    ctx.fillRect(0, 0, W, H);
  }
}

declare global {
  interface Window {
    __trailerReady?: boolean;
    __renderFrame?: (t: number) => string;
  }
}

async function init() {
  await preloadFaces();
  for (const def of CHARACTERS) {
    const rig = buildCharacter(def);
    rig.root.visible = false;
    scene.add(rig.root);
    rigs[def.id] = rig;

    const img = new Image();
    img.src = `${import.meta.env.BASE_URL}portraits/${def.id}-card.webp`;
    await new Promise<void>((res) => {
      img.onload = () => res();
      img.onerror = () => res();
    });
    portraits[def.id] = img;
  }

  window.__renderFrame = (t: number) => {
    renderTrailerFrame(t);
    return outCanvas.toDataURL('image/jpeg', 0.92);
  };
  window.__trailerReady = true;
  renderTrailerFrame(18.5);
}

init();
