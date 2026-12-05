import * as THREE from 'three';
import type { Match } from '../game/fight';
import type { PowerKind } from '../game/types';
import type { Rig } from '../characters/characterFactory';
import type { CameraRig } from './cameraRig';
import type { Arena } from './arena';
import type { FX } from '../fx/fx';
import type { AudioEngine, TrackName } from '../audio/audio';

export interface CinematicDeps {
  scene: THREE.Scene;
  camRig: CameraRig;
  arena: Arena;
  fx: FX;
  audio: AudioEngine;
}

interface ActiveCinematic {
  by: 0 | 1;
  kind: PowerKind;
  t: number;
  duration: number;
  impactAt: number;
  impactFired: boolean;
  startAttX: number;
  startDefX: number;
  prevTrack: TrackName;
  cues: Set<string>;
  objects: THREE.Object3D[];
  brainGroup?: THREE.Group;
  waterStreams?: THREE.Mesh[];
  foamClusters?: THREE.Object3D[];
  aura?: THREE.Group;
  phone?: THREE.Group;
  mouthOverlay?: THREE.Mesh;
}

const clampX = (v: number): number => THREE.MathUtils.clamp(v, -4.4, 4.4);

/**
 * Reusable Cinematic Sequence Controller:
 * - Freezes normal gameplay during character ultimates (< 10s each).
 * - Drives character-specific camera cuts, orbits, tracking shots, slow-mo & shake.
 * - Poses both attacker & defender rigs directly for dramatic expressions/actions.
 * - Triggers damage at the exact impact timestamp and always restores gameplay cleanly.
 */
export class CinematicDirector {
  private readonly deps: CinematicDeps;
  private current: ActiveCinematic | null = null;

  constructor(deps: CinematicDeps) {
    this.deps = deps;
  }

  get active(): boolean {
    return this.current !== null;
  }

  start(by: 0 | 1, match: Match, rigs: [Rig, Rig]): void {
    this.abort(match);
    const att = match.fighters[by];
    const def = match.fighters[by === 0 ? 1 : 0];
    const p = att.def.power;
    const duration = Math.min(9.6, p.cinematicDuration);
    const prevTrack = this.deps.audio.getTrack();

    const cin: ActiveCinematic = {
      by,
      kind: p.kind,
      t: 0,
      duration,
      impactAt: Math.min(duration - 1.2, p.cinematicImpactAt),
      impactFired: false,
      startAttX: att.x,
      startDefX: def.x,
      prevTrack,
      cues: new Set(),
      objects: [],
    };

    // Ensure rigs face each other cleanly
    att.facing = def.x >= att.x ? 1 : -1;
    def.facing = att.x >= def.x ? 1 : -1;

    // Attach temporary mouth/expression indicator on attacker head for synced dialogue
    const mouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.025, 0.03),
      new THREE.MeshBasicMaterial({ color: 0x3b1212 }),
    );
    mouth.position.set(0, -0.078, 0.195);
    mouth.visible = false;
    rigs[by].head.add(mouth);
    cin.mouthOverlay = mouth;
    cin.objects.push(mouth);

    if (p.kind === 'brainwash') {
      this.buildBrainwashProps(cin, att.x, def.x);
    } else if (p.kind === 'phone') {
      if (rigs[by].props.phone) rigs[by].props.phone.visible = false;
      this.buildPhoneProp(cin, rigs[by]);
    }

    this.current = cin;
    this.deps.fx.flash();
    this.deps.audio.sfx('super', { level: 0.8 });
  }

  private once(cin: ActiveCinematic, key: string, fn: () => void): void {
    if (!cin.cues.has(key)) {
      cin.cues.add(key);
      fn();
    }
  }

  /** Fires once per 1/hz second bucket, for repeated cues. */
  private tick(cin: ActiveCinematic, key: string, t: number, hz: number): boolean {
    const k = `${key}:${Math.floor(t * hz)}`;
    if (cin.cues.has(k)) return false;
    cin.cues.add(k);
    return true;
  }

  private handPos(rig: Rig, side: 'L' | 'R', out = new THREE.Vector3()): THREE.Vector3 {
    rig.root.updateMatrixWorld(true);
    const joint = side === 'L' ? rig.handL : rig.handR;
    return joint.getWorldPosition(out);
  }

  update(dt: number, match: Match, rigs: [Rig, Rig]): void {
    const cin = this.current;
    if (!cin) return;

    cin.t += dt;
    const t = cin.t;
    const att = match.fighters[cin.by];
    const def = match.fighters[cin.by === 0 ? 1 : 0];
    const attRig = rigs[cin.by];
    const defRig = rigs[cin.by === 0 ? 1 : 0];
    const dir = cin.startDefX >= cin.startAttX ? 1 : -1;

    // Fire exact impact damage once
    if (!cin.impactFired && t >= cin.impactAt) {
      cin.impactFired = true;
      const hit = match.resolveSuperHit(cin.by);
      if (hit) {
        this.deps.camRig.addTrauma(0.95);
        this.deps.fx.flash();
      }
    }

    // Dispatch character-specific choreography
    switch (cin.kind) {
      case 'smash':
        this.updateSmash(cin, t, dt, att, def, attRig, defRig, dir);
        break;
      case 'shock':
        this.updateShock(cin, t, dt, att, def, attRig, defRig, dir);
        break;
      case 'rage':
        this.updateRage(cin, t, dt, att, def, attRig, defRig, dir);
        break;
      case 'phone':
        this.updatePhone(cin, t, dt, att, def, attRig, defRig, dir);
        break;
      case 'brainwash':
        this.updateBrainwash(cin, t, dt, att, def, attRig, defRig, dir);
        break;
    }

    // Update rig world positions & visual flash
    attRig.root.position.x = att.x;
    defRig.root.position.x = def.x;
    att.flash = Math.max(0, att.flash - dt * 4);
    def.flash = Math.max(0, def.flash - dt * 4);
    for (const m of defRig.mats) {
      const f = Math.min(1, def.flash);
      m.emissive.setRGB(f * 0.85, f * 0.8, f * 0.7);
    }

    if (t >= cin.duration) {
      this.finish(match);
    }
  }

  private pose(
    rig: Rig,
    dt: number,
    p: Partial<{
      hipY: number;
      bodyX: number;
      bodyZ: number;
      waistY: number;
      torsoX: number;
      torsoY: number;
      torsoZ: number;
      headX: number;
      headY: number;
      headZ: number;
      armLX: number;
      armLZ: number;
      elbowL: number;
      armRX: number;
      armRZ: number;
      elbowR: number;
      legLX: number;
      legRX: number;
      kneeL: number;
      kneeR: number;
      footL: number;
      footR: number;
      hop: number;
    }>,
    speed = 14,
  ): void {
    const k = Math.min(1, 1 - Math.exp(-speed * dt));
    const ease = (obj: THREE.Object3D, axis: 'x' | 'y' | 'z', v = 0) => {
      obj.rotation[axis] += (v - obj.rotation[axis]) * k;
    };
    ease(rig.body, 'x', p.bodyX ?? 0);
    ease(rig.body, 'z', p.bodyZ ?? 0);
    ease(rig.waist, 'y', p.waistY ?? 0);
    ease(rig.torso, 'x', p.torsoX ?? 0);
    ease(rig.torso, 'y', p.torsoY ?? 0);
    ease(rig.torso, 'z', p.torsoZ ?? 0);
    ease(rig.head, 'x', p.headX ?? 0);
    ease(rig.head, 'y', p.headY ?? 0);
    ease(rig.head, 'z', p.headZ ?? 0);
    ease(rig.armL, 'x', p.armLX ?? -0.25);
    ease(rig.armL, 'z', p.armLZ ?? -0.2);
    ease(rig.elbowL, 'x', p.elbowL ?? -0.9);
    ease(rig.armR, 'x', p.armRX ?? -0.25);
    ease(rig.armR, 'z', p.armRZ ?? 0.2);
    ease(rig.elbowR, 'x', p.elbowR ?? -0.9);
    ease(rig.legL, 'x', p.legLX ?? -0.08);
    ease(rig.legR, 'x', p.legRX ?? 0.08);
    ease(rig.kneeL, 'x', p.kneeL ?? 0.14);
    ease(rig.kneeR, 'x', p.kneeR ?? 0.14);
    ease(rig.footL, 'x', p.footL ?? 0);
    ease(rig.footR, 'x', p.footR ?? 0);
    rig.hips.position.y += ((p.hipY ?? 0.94) - rig.hips.position.y) * k;
    rig.hop += ((p.hop ?? 0) - rig.hop) * k;
    rig.root.position.y = rig.hop + 0.1;
    rig.shadow.position.y = -rig.hop - 0.082;
    const kick = Math.max(0, -rig.legL.rotation.x, -rig.legR.rotation.x);
    if (rig.cloth.pleats) rig.cloth.pleats.rotation.x = THREE.MathUtils.clamp(-kick * 0.5, -0.65, 0.15);
    if (rig.cloth.pallu) rig.cloth.pallu.rotation.x = 0.16 + Math.min(0.4, rig.hop * 0.35);
    if (rig.cloth.dupattaL) rig.cloth.dupattaL.rotation.x = 0.16 + Math.min(0.4, rig.hop * 0.35);
    if (rig.cloth.dupattaR) rig.cloth.dupattaR.rotation.x = 0.16 + Math.min(0.4, rig.hop * 0.35);
    if (rig.cloth.kurtaSkirt) rig.cloth.kurtaSkirt.rotation.x = THREE.MathUtils.clamp(-kick * 0.35, -0.45, 0.2);
    if (rig.cloth.tie) rig.cloth.tie.rotation.x = -0.1 - Math.min(0.3, rig.hop * 0.25);
    if (rig.cloth.hairTail) rig.cloth.hairTail.rotation.x = 0.1 + Math.min(0.35, rig.hop * 0.3);
  }

  // ------------------------------------------------------------ 1. ROY ANNAN: KUDOS SMASH (8.2s)
  private updateSmash(
    cin: ActiveCinematic,
    t: number,
    dt: number,
    att: Match['fighters'][0],
    def: Match['fighters'][0],
    attRig: Rig,
    defRig: Rig,
    dir: number,
  ): void {
    const { camRig, fx, audio } = this.deps;
    if (attRig.props.gauntlet) attRig.props.gauntlet.visible = t >= 0.9 && t <= 7.3;
    const hand = this.handPos(attRig, 'R');

    if (t < 1.0) {
      // 0-1s: Rapid zoom to Roy's face + bass impact
      this.once(cin, 'start', () => {
        audio.sfx('bassdrop');
        audio.sfx('aura', { level: 0.5 });
        fx.light(att.x + dir * 0.4, 1.75, 0.4, 0xffc44d, 3.2, 1.1);
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.4, 2.0, 5.6),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0),
          48,
        );
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.45, 1.78, 1.65), new THREE.Vector3(att.x, 1.68, 0), 9, 36);
      this.pose(attRig, dt, { torsoY: -0.2 * dir, headY: 0.25 * dir, armRX: 0.2, elbowR: -0.8 });
      this.pose(defRig, dt, { torsoX: 0.08 });
    } else if (t < 3.0) {
      // 1-3s: Volumetric golden aura on the fist + motes + slow orbit
      this.once(cin, 'charge', () => {
        audio.sfx('aura');
        audio.sfx('charge', { level: 0.6 });
        const aura = fx.auraAt(hand.x, hand.y, hand.z, 0xffd23f, 0.4);
        this.deps.scene.add(aura);
        cin.aura = aura;
        cin.objects.push(aura);
      });
      if (cin.aura) {
        cin.aura.position.copy(hand);
        fx.animateAura(cin.aura, t, 1 + (t - 1) * 0.7);
        const light = cin.aura.userData.light as THREE.PointLight | undefined;
        if (light) light.intensity = 2.6 + (t - 1) * 4.4;
      }
      if (this.tick(cin, 'motes', t, 9)) fx.embers(hand.x, hand.y, hand.z, 0xffd23f, 2);
      if (this.tick(cin, 'halo', t, 3)) fx.shockwave(hand.x, hand.y, hand.z, 0xffe27a, 0.22, 0.45);
      const angle = (t - 1.0) * 1.45;
      camRig.orbitAround(att.x, 1.45, 0, 2.4, 1.65, angle * dir, 40, t < 1.05);
      this.pose(attRig, dt, {
        hipY: 0.88,
        kneeL: 0.35,
        kneeR: 0.35,
        armRX: -2.75,
        elbowR: -0.25,
        armLX: -0.5,
        torsoX: -0.15,
      });
      this.pose(defRig, dt, { armLX: -0.8, armRX: -0.8, elbowL: -1.1, elbowR: -1.1 });
    } else if (t < 5.1) {
      // 3-5.1s: Leap with golden speed streaks, low-angle tracking + slow-mo
      const p = (t - 3.0) / 2.1;
      const slow = t > 4.3 ? 0.42 : 1;
      this.once(cin, 'leap', () => {
        audio.sfx('leap');
        audio.sfx('bassdrop', { level: 0.8 });
      });
      att.x = THREE.MathUtils.lerp(cin.startAttX, cin.startDefX - dir * 1.05, Math.min(1, p * 1.1));
      const hop = Math.sin(p * Math.PI) * 1.65;
      camRig.moveCinematic(
        new THREE.Vector3(att.x - dir * 1.3, 0.75, 2.9),
        new THREE.Vector3(att.x + dir * 0.4, 1.2 + hop * 0.7, 0),
        10 * slow,
        46,
      );
      if (cin.aura) {
        cin.aura.position.copy(hand);
        fx.animateAura(cin.aura, t, 1.6);
      }
      if (p > 0.1 && this.tick(cin, 'trail', t, 11)) {
        fx.speedStreak(att.x - dir * 0.55, 1.15 + hop * 0.65, 0.15, dir, 0xffd23f, 4);
      }
      this.pose(
        attRig,
        dt * slow,
        {
          hop,
          armRX: p < 0.6 ? -2.9 : -1.2,
          elbowR: -0.15,
          torsoX: p < 0.6 ? -0.2 : 0.38,
          legLX: -0.45,
          kneeL: 0.85,
        },
        16,
      );
      this.pose(defRig, dt, { torsoX: -0.12, armLX: -1.1, armRX: -1.1, elbowL: -1.3, elbowR: -1.3 });
    } else if (t < 7.05) {
      // 5.1-7s: Comic starburst + dome + rings + streaks, opponent launched
      this.once(cin, 'impact', () => {
        audio.sfx('punchboom');
        audio.sfx('explosion', { level: 0.85 });
        audio.sfx('bassdrop');
        audio.sfx('rumble', { level: 0.7 });
        fx.comicStar(def.x, 1.4, 0.35, 0xffd23f);
        fx.dome(def.x, 0.55, 0.2, 0xffd23f, 1.35, 0.7);
        fx.ringBurst(def.x, 1.2, 0.35, 0xffd23f, 2.1);
        fx.speedLines(def.x, 1.3, 0.3, 0xfff0a0, 34);
        fx.burst(def.x, 1.25, 0.3, 0xffd23f, 92, 11);
        fx.dustPuff(def.x, 0.22, 0.2, 0xd9d2c2, 30);
        fx.light(def.x, 1.35, 0.4, 0xffe27a, 14, 0.6);
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 1.9, 6.8),
          new THREE.Vector3(def.x, 1.25, 0),
          50,
        );
        camRig.addTrauma(1.05);
      });
      const impP = Math.min(1, (t - 5.1) / 0.8);
      def.x = clampX(cin.startDefX + dir * impP * 2.2);
      if (cin.aura) cin.aura.visible = t < 5.7;
      this.pose(attRig, dt, { hipY: 0.84, torsoX: 0.42, armRX: 0.5, kneeL: 0.45, kneeR: 0.45 });
      this.pose(defRig, dt, {
        bodyX: -1.15 * impP,
        hop: Math.sin(impP * Math.PI) * 0.7,
        armLX: 0.7,
        armRX: 0.7,
      });
    } else {
      // 7-8.2s: Bold animated 3D KUDOS! + shout + echo + confetti
      this.once(cin, 'finisher', () => {
        audio.say('KUDOS!', att.def.voice.pitch, att.def.voice.rate);
        audio.echoSay('KUDOS!', att.def.voice.pitch, 0.3, 0.5);
        audio.sfx('kudosEcho', { level: 0.75 });
        fx.text3D('KUDOS!', '#ffd23f', '#7a2e00', att.x, 2.35, 0.5, 3.4, 2.1);
        fx.burst(att.x, 2.5, 0.4, 0xffd23f, 54, 5.5, { gravity: 3.4, spread: 1.7, rise: 1.3, life: 0.75 });
        fx.ringBurst(att.x, 1.5, 0.3, 0xffd23f, 1.1);
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.1, 1.95, 5.8),
          new THREE.Vector3(att.x, 1.45, 0),
          48,
        );
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = t < 7.7 && Math.sin(t * 28) > 0;
      if (cin.aura) cin.aura.visible = false;
      this.pose(attRig, dt, { armRX: -2.85, armLX: -0.35, elbowR: -0.2, torsoX: -0.1, headX: -0.15 });
      this.pose(defRig, dt, { bodyX: -1.25, hipY: 0.55 });
    }
  }

  // ------------------------------------------------------------ 2. HM RAJAN: BETSCY SHORT CIRCUIT (8.2s)
  private updateShock(
    cin: ActiveCinematic,
    t: number,
    dt: number,
    att: Match['fighters'][0],
    def: Match['fighters'][0],
    attRig: Rig,
    defRig: Rig,
    dir: number,
  ): void {
    const { camRig, fx, audio, arena } = this.deps;
    if (attRig.props.orbs) attRig.props.orbs.visible = t >= 0.7 && t <= 5.4;
    const handL = this.handPos(attRig, 'L');
    const handR = this.handPos(attRig, 'R');

    if (t < 1.0) {
      this.once(cin, 'start', () => {
        arena.setCinematicEnv({ flicker: 0.9, darkness: 0.38 });
        audio.sfx('volt', { level: 0.85 });
        audio.sfx('crackle', { level: 0.7 });
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.5, 2.15, 6.0),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.4, 0),
          48,
        );
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.7, 1.75, 2.4), new THREE.Vector3(att.x, 1.5, 0), 6, 38);
      if (this.tick(cin, 'flick', t, 13)) {
        arena.setCinematicEnv({ flicker: 0.2 + Math.random() * 1.1, darkness: 0.3 + Math.random() * 0.25 });
      }
      this.pose(attRig, dt, { headX: -0.1, armLX: -0.4, armRX: -0.4 });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: 3D arcs between her hands and around her body, unstable lights
      this.once(cin, 'buildup', () => {
        audio.sfx('volt', { level: 0.9 });
      });
      if (this.tick(cin, 'arc', t, 10)) {
        fx.bolt(handL, handR, 0x7ce8ff, 0.02, 2, 0.2);
      }
      if (this.tick(cin, 'bodyArc', t, 7)) {
        const from = new THREE.Vector3(att.x + (Math.random() - 0.5) * 0.8, 1.05 + Math.random() * 0.95, 0.2);
        const to = new THREE.Vector3(att.x + (Math.random() - 0.5) * 0.9, 0.95 + Math.random() * 1.2, -0.15);
        fx.bolt(from, to, 0x9fe8ff, 0.013, 1, 0.16);
      }
      if (this.tick(cin, 'zapSfx', t, 5)) {
        audio.sfx('zap', { level: 0.45, pan: (Math.random() - 0.5) * 0.8 });
      }
      if (this.tick(cin, 'flick', t, 12)) {
        arena.setCinematicEnv({ flicker: 0.3 + Math.random() * 1.2, darkness: 0.3 + Math.random() * 0.2 });
      }
      if (this.tick(cin, 'spark', t, 8)) {
        fx.electricArcs(att.x + (Math.random() - 0.5) * 0.6, 1.45, 0.25, 0x59d0ff);
      }
      camRig.orbitAround(att.x, 1.45, 0, 2.5, 1.65, (t - 1.0) * 1.7 * -dir, 40, t < 1.05);
      this.pose(attRig, dt, {
        armLX: -2.4,
        armRX: -2.4,
        armLZ: -0.7,
        armRZ: 0.7,
        elbowL: -0.35,
        elbowR: -0.35,
        torsoZ: Math.sin(t * 40) * 0.04,
      });
      this.pose(defRig, dt, {});
    } else if (t < 5.0) {
      // 3-5s: Branching bolt strikes the opponent + shock cage + cartoon stun sparks
      const p = Math.min(1, (t - 3.0) / 1.4);
      const blastX = THREE.MathUtils.lerp(att.x + dir * 0.5, def.x, p);
      this.once(cin, 'blast', () => {
        audio.sfx('zap', { level: 1.1 });
        audio.sfx('volt', { level: 0.7 });
        audio.sfx('shock', { level: 0.7 });
        camRig.addTrauma(0.4);
      });
      const chest = new THREE.Vector3(def.x, 1.25, 0.2);
      if (this.tick(cin, 'chain', t, 12)) {
        fx.bolt(handR, chest, 0x59d0ff, 0.023, 3, 0.16);
      }
      if (this.tick(cin, 'cage', t, 4)) {
        fx.cage(def.x, 1.15, 0.2, 0.95, 0x8fe4ff);
      }
      if (this.tick(cin, 'arc2', t, 9)) {
        fx.electricArcs(blastX, 1.25, 0.25, 0x9fe8ff);
      }
      if (this.tick(cin, 'zapSfx', t, 6)) {
        audio.sfx('zap', { level: 0.5, pan: dir * 0.3 });
      }
      if (this.tick(cin, 'flick', t, 15)) {
        arena.setCinematicEnv({ flicker: 0.5 + Math.random() * 1.4, darkness: 0.25 });
      }
      camRig.moveCinematic(
        new THREE.Vector3(blastX, 1.5, 3.2),
        new THREE.Vector3(blastX + dir * 0.4, 1.25, 0),
        12,
        42,
      );
      this.pose(attRig, dt, { armLX: -1.5, armRX: -1.5, elbowL: -0.08, elbowR: -0.08, torsoX: 0.16 });
      if (t >= 4.35) {
        this.pose(defRig, dt, {
          torsoZ: Math.sin(t * 55) * 0.22,
          headZ: Math.cos(t * 62) * 0.25,
          armLX: -1.1,
          armRX: -1.1,
        });
      } else {
        this.pose(defRig, dt, {});
      }
    } else if (t < 7.0) {
      // 5-7s: Glitching 3D callout, stun buzz, arcing face
      this.once(cin, 'dialogue', () => {
        audio.say(att.def.power.voice, att.def.voice.pitch, att.def.voice.rate);
        audio.echoSay(att.def.power.voice, att.def.voice.pitch, 0.42, 0.45);
        audio.sfx('stun', { level: 0.85 });
        audio.sfx('crackle', { level: 0.8 });
        fx.overlay('glitch', 1400);
        fx.text3D('BETSCY SHORT CIRCUIT!', '#7ce8ff', '#003a66', att.x, 2.3, 0.42, 3.2, 2.0, true);
        fx.light(att.x, 1.9, 0.4, 0x7ce8ff, 5, 1.2);
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 1.95, 5.8),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0),
          48,
        );
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 26) > 0;
      if (this.tick(cin, 'sparkHead', t, 7)) {
        fx.electricArcs(att.x, 1.7, 0.3, 0x9fe8ff);
        fx.bolt(handR, new THREE.Vector3(def.x, 1.2, 0.2), 0x59d0ff, 0.014, 1, 0.14);
      }
      if (this.tick(cin, 'buzz', t, 3)) audio.sfx('stun', { level: 0.3, pan: (Math.random() - 0.5) });
      this.pose(attRig, dt, { headY: 0.1 * dir, armLX: -0.9, armRX: -0.9, elbowL: -1.2, elbowR: -1.2 });
      this.pose(defRig, dt, { torsoZ: Math.sin(t * 50) * 0.18 });
    } else {
      // 7-8.2s: Overload discharge + lights power down
      this.once(cin, 'finisher', () => {
        audio.sfx('zap', { level: 1.3 });
        audio.sfx('impact', { level: 0.9 });
        audio.sfx('powerdown', { level: 0.9 });
        fx.flash();
        fx.ringBurst(def.x, 1.2, 0.3, 0x9fe8ff, 1.7);
        fx.dome(def.x, 0.5, 0.2, 0x59d0ff, 1.2, 0.6);
        fx.burst(def.x, 1.2, 0.3, 0x9fe8ff, 60, 9);
        arena.setCinematicEnv({ flicker: 0.2, darkness: 0.2 });
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 2.35, 7.2),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.3, 0),
          50,
        );
        camRig.addTrauma(0.8);
      });
      const pushP = Math.min(1, (t - 7.0) / 0.7);
      def.x = clampX(cin.startDefX + dir * pushP * 1.8);
      if (this.tick(cin, 'lastArc', t, 5)) fx.electricArcs(def.x, 1.15, 0.25, 0x9fe8ff);
      this.pose(attRig, dt, {});
      this.pose(defRig, dt, { torsoX: -0.35, bodyX: -0.45 * pushP });
    }
  }

  // ------------------------------------------------------------ 3. RAGEBAIT SUNITHA: GET OUT MY CLASS! (8.2s)
  private updateRage(
    cin: ActiveCinematic,
    t: number,
    dt: number,
    att: Match['fighters'][0],
    def: Match['fighters'][0],
    attRig: Rig,
    defRig: Rig,
    dir: number,
  ): void {
    const { camRig, fx, audio, arena } = this.deps;
    if (attRig.props.megaphone) attRig.props.megaphone.visible = t >= 2.8 && t <= 5.5;

    if (t < 1.0) {
      // 0-1s: Abrupt music cut, dead-silence zoom
      this.once(cin, 'silence', () => {
        audio.music('none');
        audio.sfx('musiccut');
        audio.sfx('tension', { level: 0.95 });
        arena.setCinematicEnv({ darkness: 0.3, deskShake: 0.2 });
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.4, 2.0, 5.6),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.4, 0),
          48,
        );
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.65, 1.72, 2.15), new THREE.Vector3(att.x, 1.62, 0), 4.5, 38);
      this.pose(attRig, dt, { headX: 0.12, torsoX: 0.05 });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Crimson rage aura, pulsing vignette, shaking desks, chalk dust
      this.once(cin, 'buildup', () => {
        fx.overlay('rage', 4600);
        arena.setCinematicEnv({ tintColor: 0xff2218, deskShake: 1.1, darkness: 0.28 });
        audio.sfx('charge', { level: 0.9 });
        audio.sfx('heartbeat', { level: 0.9 });
        const aura = fx.auraAt(att.x, 1.3, 0.1, 0xff2a1a, 0.6);
        this.deps.scene.add(aura);
        cin.aura = aura;
        cin.objects.push(aura);
      });
      if (cin.aura) {
        cin.aura.position.set(att.x, 1.32 + Math.sin(t * 5) * 0.04, 0.1);
        fx.animateAura(cin.aura, t * 1.6, 1 + (t - 1) * 0.85);
      }
      if (this.tick(cin, 'embers', t, 7)) fx.embers(att.x, 1.1, 0.15, 0xff3b30, 3);
      if (this.tick(cin, 'heart', t, 1.1)) audio.sfx('heartbeat', { level: 0.55 });
      if (this.tick(cin, 'dust', t, 2)) fx.dustPuff(att.x + (Math.random() - 0.5) * 2.4, 0.9, 0.3, 0xe9e4d6, 8);
      if (this.tick(cin, 'shake', t, 8)) {
        arena.setCinematicEnv({
          tintColor: 0xff2218,
          deskShake: 0.9 + (t - 1) * 0.7,
          darkness: 0.28,
        });
      }
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.5, 1.75, 1.65), new THREE.Vector3(att.x, 1.66, 0), 6, 33);
      this.pose(attRig, dt, {
        armLX: -0.9,
        armRX: -0.9,
        elbowL: -1.7,
        elbowR: -1.7,
        torsoX: -0.1,
        torsoZ: Math.sin(t * 45) * 0.05,
      });
      this.pose(defRig, dt, { torsoZ: Math.sin(t * 32) * 0.03 });
    } else if (t < 5.2) {
      // 3-5.2s: Piercing scream with synced mouth + crimson shockwave rings
      this.once(cin, 'scream', () => {
        audio.sfx('roar');
        audio.say('GET OUT MY CLASS!', att.def.voice.pitch, att.def.voice.rate);
        audio.sfx('rumble', { level: 0.8 });
        arena.setCinematicEnv({ tintColor: 0xff2218, deskShake: 2.2, darkness: 0.22 });
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 1.95, 5.2),
          new THREE.Vector3(att.x, 1.45, 0),
          48,
        );
        camRig.addTrauma(0.9);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 34) > -0.2;
      if (this.tick(cin, 'wave', t, 2.2)) {
        fx.dome(att.x, 0.45, 0.15, 0xff3b30, 0.9 + (t - 3) * 0.3, 0.55);
        fx.shockwave(att.x, 1.35, 0.25, 0xff5040, 0.5, 0.5);
      }
      if (this.tick(cin, 'dust2', t, 4)) fx.dustPuff(att.x + (Math.random() - 0.5) * 3, 1.1, 0.4, 0xf0e6d2, 10);
      if (this.tick(cin, 'shake2', t, 9)) camRig.addTrauma(0.35);
      if (cin.aura) fx.animateAura(cin.aura, t * 1.8, 1.6);
      this.pose(attRig, dt, {
        headX: -0.22,
        torsoX: -0.2,
        armLX: -2.4,
        armRX: -2.4,
        armLZ: -0.6,
        armRZ: 0.6,
        torsoZ: Math.sin(t * 50) * 0.06,
      });
      this.pose(defRig, dt, {});
    } else if (t < 7.0) {
      // 5.2-7s: Earth-shaking boom, desks thrown, slow motion
      const slow = t < 6.1 ? 0.42 : 1;
      this.once(cin, 'explosion', () => {
        audio.sfx('shockboom');
        audio.sfx('explosion', { level: 0.9 });
        audio.sfx('bassdrop');
        arena.setCinematicEnv({ tintColor: 0xff2218, deskShake: 2.8, darkness: 0.18 });
        fx.ringBurst(att.x, 1.2, 0.3, 0xff3b30, 2.4);
        fx.dome(att.x, 0.5, 0.2, 0xff3b30, 2.2, 0.85);
        fx.rageRays(att.x, 1.3, 0.3, 0xff3b30);
        fx.burst(def.x, 1.2, 0.3, 0xff5040, 78, 9);
        fx.dustPuff(def.x, 0.5, 0.3, 0xf0e6d2, 34);
        fx.light(att.x, 1.4, 0.4, 0xff3b30, 10, 0.7);
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 2.3, 7.2),
          new THREE.Vector3(def.x, 1.2, 0),
          50,
        );
        camRig.addTrauma(1.1);
      });
      const pushP = Math.min(1, (t - 5.2) / 0.9);
      def.x = clampX(cin.startDefX + dir * pushP * 2.5);
      if (cin.aura) cin.aura.visible = t < 6.2;
      this.pose(attRig, dt * slow, { armLX: -1.8, armRX: -1.8, armLZ: -1.1, armRZ: 1.1 });
      this.pose(defRig, dt * slow, { bodyX: -1.0 * pushP, hop: Math.sin(pushP * Math.PI) * 0.5 });
    } else {
      // 7-8.2s: Slamming 3D GET OUT MY CLASS! + rage echo
      this.once(cin, 'finisher', () => {
        audio.sfx('impact', { level: 0.9 });
        audio.echoSay('GET OUT MY CLASS!', att.def.voice.pitch, 0.26, 0.5);
        fx.text3D('GET OUT MY CLASS!', '#ff473d', '#4a0000', att.x, 2.3, 0.46, 3.2, 1.9);
        fx.rageRays(att.x, 1.4, 0.35, 0xff3b30);
        fx.burst(att.x, 1.8, 0.35, 0xff3b30, 40, 5);
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.1, 1.95, 5.8),
          new THREE.Vector3(att.x, 1.45, 0),
          48,
        );
        camRig.addTrauma(0.5);
      });
      this.pose(attRig, dt, { armLX: -2.2, armRX: -2.2, torsoX: -0.12 });
      this.pose(defRig, dt, { bodyX: -1.1, hipY: 0.6 });
    }
  }

  // ------------------------------------------------------------ 4. VALLI NEETHU: NINAK NJN KAANICH THEOREM (8.4s)
  private updatePhone(
    cin: ActiveCinematic,
    t: number,
    dt: number,
    att: Match['fighters'][0],
    def: Match['fighters'][0],
    attRig: Rig,
    defRig: Rig,
    dir: number,
  ): void {
    const { camRig, fx, audio } = this.deps;
    if (cin.phone) cin.phone.visible = t >= 1.0 && t < 5.0;
    const hand = this.handPos(attRig, 'R');

    if (t < 1.0) {
      // 0-1s: Music stops, Valli casually looks towards opponent
      this.once(cin, 'pause', () => {
        audio.music('none');
        audio.sfx('musiccut', { level: 0.9 });
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.4, 2.0, 5.6),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.4, 0),
          48,
        );
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.6, 1.65, 2.4), new THREE.Vector3(att.x, 1.45, 0), 5, 40);
      this.pose(attRig, dt, { headY: 0.22 * dir });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Smartphone out, glowing screen, unlock chime + DTMF ring
      this.once(cin, 'phoneOut', () => {
        audio.sfx('unlock');
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.1, 1.72, 4.4),
          new THREE.Vector3(att.x + dir * 0.12, 1.4, 0),
          46,
        );
      });
      if (t > 1.5) {
        this.once(cin, 'ring', () => {
          audio.sfx('phone');
          fx.phoneWaves(hand.x, hand.y, hand.z, 0xb56cff);
          fx.light(hand.x, hand.y, hand.z + 0.1, 0x7fd0ff, 2.2, 1.4);
        });
        if (this.tick(cin, 'ringPulse', t, 2)) fx.phoneWaves(hand.x, hand.y, hand.z, 0xb56cff);
      }
      this.pose(attRig, dt, { armRX: -1.15, elbowR: -1.15, headX: 0.2 });
      this.pose(defRig, dt, {});
    } else if (t < 5.0) {
      // 3-5s: Phone to ear, theorem dialogue, sudden serious snap
      this.once(cin, 'dialogue', () => {
        audio.say(att.def.power.voice, att.def.voice.pitch, att.def.voice.rate);
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 1.85, 5.4),
          new THREE.Vector3(att.x, 1.45, 0),
          48,
        );
      });
      if (t > 4.4) {
        this.once(cin, 'serious', () => {
          audio.sfx('bassdrop', { level: 0.45 });
          camRig.cutTo(
            new THREE.Vector3(att.x + dir * 0.55, 1.85, 1.9),
            new THREE.Vector3(att.x, 1.72, 0),
            34,
          );
          fx.flash();
        });
      }
      if (cin.mouthOverlay) cin.mouthOverlay.visible = t < 4.5 && Math.sin(t * 25) > 0;
      this.pose(attRig, dt, {
        armRX: -2.35,
        armRZ: 0.5,
        elbowR: -1.65,
        headY: t > 4.4 ? 0.25 * dir : -0.15,
        headX: t > 4.4 ? 0.12 : 0,
      });
      this.pose(defRig, dt, {});
    } else if (t < 7.0) {
      // 5-7s: Slow-mo wind-up + pressure cone, then an absurd comic explosion
      const slow = t >= 5.2 && t <= 6.0 ? 0.36 : 1;
      this.once(cin, 'windup', () => {
        audio.sfx('bassdrop');
        audio.sfx('whoosh', { level: 0.7 });
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 1.95, 6.0),
          new THREE.Vector3(def.x, 1.3, 0),
          48,
        );
        const aura = fx.auraAt(hand.x, hand.y, hand.z, 0xb56cff, 0.36);
        this.deps.scene.add(aura);
        cin.aura = aura;
        cin.objects.push(aura);
      });
      const dashP = Math.min(1, (t - 5.0) / 0.65);
      att.x = THREE.MathUtils.lerp(cin.startAttX, cin.startDefX - dir * 1.1, dashP);
      if (cin.aura) {
        cin.aura.position.copy(hand);
        fx.animateAura(cin.aura, t * 1.4, 1.5);
      }
      if (t < 5.7 && this.tick(cin, 'cone', t, 6)) {
        fx.shockCone(hand.x + dir * 0.2, hand.y, hand.z + 0.1, dir, 0xb56cff);
      }
      if (t < 5.7 && this.tick(cin, 'trail', t, 10)) {
        fx.speedStreak(att.x - dir * 0.4, 1.2, 0.2, dir, 0xb56cff, 4);
      }
      if (t >= 5.7) {
        this.once(cin, 'punchImpact', () => {
          audio.sfx('punchboom');
          audio.sfx('explosion', { level: 1 });
          audio.sfx('bassdrop', { level: 0.9 });
          fx.flash();
          fx.comicStar(def.x, 1.45, 0.35, 0xb56cff);
          fx.dome(def.x, 0.5, 0.25, 0xb56cff, 1.6, 0.8);
          fx.ringBurst(def.x, 1.25, 0.35, 0xb56cff, 2.5);
          fx.speedLines(def.x, 1.3, 0.3, 0xffffff, 32);
          fx.burst(def.x, 1.3, 0.3, 0xb56cff, 100, 12);
          fx.dustPuff(def.x, 0.3, 0.2, 0xe6dcff, 28);
          fx.light(def.x, 1.4, 0.4, 0xc9a0ff, 14, 0.7);
          camRig.addTrauma(1.15);
        });
        if (cin.aura) cin.aura.visible = t < 6.1;
        const impP = Math.min(1, (t - 5.7) / 0.8);
        def.x = clampX(cin.startDefX + dir * impP * 2.4);
        this.pose(defRig, dt * slow, { bodyX: -1.2 * impP, hop: Math.sin(impP * Math.PI) * 0.65 });
      } else {
        this.pose(defRig, dt * slow, {});
      }
      this.pose(attRig, dt * slow, {
        armRX: t < 5.6 ? -0.4 : -1.72,
        elbowR: t < 5.6 ? -1.4 : -0.05,
        torsoY: -0.45 * dir,
        torsoX: 0.18,
      });
    } else {
      // 7-8.4s: Confident pose + VALLI PUNCH! callout
      this.once(cin, 'finisher', () => {
        audio.sfx('impact', { level: 0.9 });
        audio.sfx('kudosEcho', { level: 0.5 });
        fx.text3D('VALLI PUNCH!', '#d69eff', '#3a0a66', att.x, 2.3, 0.46, 3.2, 1.9);
        fx.burst(att.x, 1.9, 0.35, 0xd69eff, 44, 5);
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.1, 1.9, 5.8),
          new THREE.Vector3(att.x, 1.45, 0),
          48,
        );
      });
      if (cin.phone) cin.phone.visible = false;
      if (cin.aura) cin.aura.visible = false;
      this.pose(attRig, dt, { armLX: -0.5, elbowL: -1.1, armRX: -0.5, elbowR: -1.1, headY: 0.1 * dir });
      this.pose(defRig, dt, { bodyX: -1.25, hipY: 0.55 });
    }
  }

  // ------------------------------------------------------------ 5. KING SWAMI: AREY BETA BRAINWASH (8.8s)
  private buildPhoneProp(cin: ActiveCinematic, rig: Rig): void {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.082, 0.158, 0.014),
      new THREE.MeshStandardMaterial({ color: 0x151a24, roughness: 0.3, metalness: 0.75 }),
    );
    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.074, 0.14, 0.002),
      new THREE.MeshStandardMaterial({ color: 0x05080e, roughness: 0.4, metalness: 0.3 }),
    );
    bezel.position.z = 0.0075;
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x081226,
      emissive: 0x63c8ff,
      emissiveIntensity: 1.7,
      roughness: 0.12,
      metalness: 0.15,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.126), screenMat);
    screen.position.z = 0.0095;
    const notch = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.004, 0.0015),
      new THREE.MeshBasicMaterial({ color: 0x05070c }),
    );
    notch.position.set(0, 0.068, 0.0102);
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(0.15, 0.24),
      new THREE.MeshBasicMaterial({
        color: 0x5fc4ff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    halo.position.z = 0.012;
    const light = new THREE.PointLight(0x6fc8ff, 1.6, 1.8, 2);
    light.position.set(0, 0, 0.09);
    group.add(body, bezel, screen, notch, halo, light);
    group.userData.screen = screen;
    group.position.set(0, -0.015, 0.07);
    group.rotation.set(-0.5, 0.12, 0.14);
    rig.handR.add(group);
    cin.phone = group;
    cin.objects.push(group);
  }

  private buildBrainwashProps(cin: ActiveCinematic, attX: number, defX: number): void {
    const brainGroup = new THREE.Group();
    const midX = (attX + defX) * 0.5;
    brainGroup.position.set(midX, 2.55, -0.35);
    brainGroup.visible = false;

    const brainMat = new THREE.MeshStandardMaterial({
      color: 0xff7fb8,
      emissive: 0x7a1a55,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.05,
    });
    const grooveMat = new THREE.MeshStandardMaterial({
      color: 0xd94b8e,
      emissive: 0x5a0a33,
      emissiveIntensity: 0.5,
      roughness: 0.45,
      metalness: 0.05,
    });

    // Hemispheres + individual gyri tubes following the surface.
    for (const sx of [-1, 1]) {
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.6, 26, 20), brainMat);
      lobe.scale.set(0.9, 0.95, 1.2);
      lobe.position.set(sx * 0.33, 0, 0);
      brainGroup.add(lobe);
      for (let i = 0; i < 20; i++) {
        const phi = Math.random() * Math.PI * 2;
        const theta = 0.3 + Math.random() * 1.85;
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s < 6; s++) {
          const th = theta + s * 0.2;
          const ph = phi + s * 0.34;
          pts.push(
            new THREE.Vector3(
              sx * 0.33 + Math.sin(th) * Math.cos(ph) * 0.55,
              Math.cos(th) * 0.57,
              Math.sin(th) * Math.sin(ph) * 0.72,
            ),
          );
        }
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.028, 5, false),
          brainMat,
        );
        brainGroup.add(tube);
      }
    }

    const fissure = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.82, 1.12), grooveMat);
    fissure.position.set(0, 0.04, 0);
    const cerebellum = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 14), brainMat);
    cerebellum.position.set(0, -0.42, -0.55);
    cerebellum.scale.set(1.15, 0.68, 0.8);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.42, 10), brainMat);
    stem.position.set(0, -0.72, -0.26);
    stem.rotation.x = 0.2;

    const glowShell = new THREE.Mesh(
      new THREE.SphereGeometry(1.28, 24, 18),
      new THREE.MeshBasicMaterial({
        color: 0xffa6d8,
        transparent: true,
        opacity: 0.13,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    glowShell.scale.set(0.95, 0.82, 1.05);

    brainGroup.add(fissure, cerebellum, stem, glowShell);

    // Flowing water ribbons spiralling over the brain.
    const waterMat = new THREE.MeshBasicMaterial({
      color: 0x5ce6ff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const waterStreams: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const phase = (i / 8) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 16; s++) {
        const f = s / 16;
        const a = phase + f * Math.PI * 1.7;
        const radius = 0.62 * Math.sin(Math.PI * Math.min(1, f * 1.1)) + 0.24;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0.86 - f * 1.75, Math.sin(a) * radius * 0.85));
      }
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.026, 6, false),
        waterMat.clone(),
      );
      brainGroup.add(tube);
      waterStreams.push(tube);
    }

    // Soap foam clusters.
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const foamClusters: THREE.Object3D[] = [];
    for (let i = 0; i < 18; i++) {
      const cluster = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        const r = (0.06 + Math.random() * 0.05) * (0.7 + Math.random() * 0.6);
        const bubble = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 8), foamMat);
        bubble.position.set((Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14);
        cluster.add(bubble);
      }
      const a = Math.random() * Math.PI * 2;
      cluster.position.set(Math.cos(a) * 0.95, (Math.random() - 0.5) * 1.15, Math.sin(a) * 0.82);
      brainGroup.add(cluster);
      foamClusters.push(cluster);
    }

    this.deps.scene.add(brainGroup);
    cin.brainGroup = brainGroup;
    cin.waterStreams = waterStreams;
    cin.foamClusters = foamClusters;
    cin.objects.push(brainGroup);
  }

  private updateBrainwash(
    cin: ActiveCinematic,
    t: number,
    dt: number,
    att: Match['fighters'][0],
    def: Match['fighters'][0],
    attRig: Rig,
    defRig: Rig,
    dir: number,
  ): void {
    const { camRig, fx, audio, arena } = this.deps;
    if (attRig.props.staff) attRig.props.staff.visible = true;

    if (t < 1.0) {
      // 0-1s: Surreal dimension shift begins, deep boss drone
      this.once(cin, 'bossStart', () => {
        arena.setCinematicEnv({ darkness: 0.85, tintColor: 0x7a3dff });
        audio.sfx('bossdrone');
        // No full-screen purple wash: the brainwash reads through the scene itself.
        fx.light(att.x, 1.8, 0.4, 0x9d7bff, 6, 1.4);
        camRig.cutTo(
          new THREE.Vector3(att.x + dir * 1.9, 2.35, 7.9),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0),
          48,
        );
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.95, 1.95, 3.7), new THREE.Vector3(att.x, 1.62, 0), 5, 39);
      this.pose(attRig, dt, { headY: 0.15 * dir });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Hypnotic rings, rising bubbles, purple/green dimension
      this.once(cin, 'dimension', () => {
        arena.setCinematicEnv({ darkness: 0.9, tintColor: 0x55ff99 });
        audio.sfx('hypno');
        audio.sfx('bubblesfx', { level: 0.8 });
        fx.hypnoRings(att.x, 1.5, 0.2, 0x9d7bff, 4);
      });
      if (this.tick(cin, 'rings', t, 1.4)) fx.hypnoRings(att.x, 1.5, 0.2, 0x9d7bff, 3);
      if (this.tick(cin, 'bubbles', t, 3)) fx.iridescentBubbles(att.x, 1.5, 0.3, 10);
      if (this.tick(cin, 'sparkle', t, 6)) {
        fx.burst(
          att.x + (Math.random() - 0.5),
          1.2 + Math.random() * 0.9,
          0.2,
          Math.random() < 0.5 ? 0x9d7bff : 0x4dff9e,
          3,
          2.4,
        );
      }
      if (this.tick(cin, 'hypnoSfx', t, 0.8)) audio.sfx('hypno', { level: 0.45 });
      camRig.orbitAround(att.x, 1.6, 0, 3.9, 2.05, (t - 1.0) * 1.3 * dir, 42, t < 1.05);
      this.pose(attRig, dt, { armLX: -2.4, armLZ: -0.6, elbowL: -0.35, headX: -0.1 });
      this.pose(defRig, dt, {});
    } else if (t < 5.0) {
      // 3-5s: Animated 3D brain with water ribbons, foam & soap bubbles
      if (cin.brainGroup) {
        cin.brainGroup.visible = true;
        cin.brainGroup.rotation.y += dt * 1.5;
        cin.brainGroup.scale.setScalar(1 + Math.sin(t * 7) * 0.05);
        cin.brainGroup.position.y = 2.55 + Math.sin(t * 3.4) * 0.06;
        cin.waterStreams?.forEach((s, i) => {
          s.rotation.y = t * 2.4 + i * 0.4;
          const mat = s.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.32 + Math.abs(Math.sin(t * 3 + i)) * 0.35;
        });
        cin.foamClusters?.forEach((f, i) => {
          f.scale.setScalar(0.85 + Math.sin(t * 9 + i) * 0.3);
          f.position.y = Math.sin(t * 4 + i) * 0.16 + (i % 3) * 0.2 - 0.2;
        });
      }
      if (this.tick(cin, 'bubbleCloud', t, 3)) {
        const bx = cin.brainGroup?.position.x ?? att.x;
        fx.iridescentBubbles(bx, 2.9, -0.3, 12);
        audio.sfx('bubblesfx', { level: 0.35 });
      }
      this.once(cin, 'yap', () => {
        audio.sfx('brainwash', { level: 0.8 });
        audio.sfx('water', { level: 0.9 });
        audio.say('Arey beta, listen carefully!', att.def.voice.pitch, 1.15);
        fx.light(cin.brainGroup?.position.x ?? att.x, 2.6, 0.2, 0xffa6d8, 8, 1.6);
      });
      if (this.tick(cin, 'waterSfx', t, 1.2)) audio.sfx('water', { level: 0.4 });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 30) > 0;
      const bx = cin.brainGroup?.position.x ?? 0;
      const by = cin.brainGroup?.position.y ?? 2.6;
      camRig.orbitAround(bx, by, -0.5, 4.4, by + 0.25, (t - 3.0) * 2.4, 44, t < 3.05);
      this.pose(attRig, dt, {
        armRX: -1.8 + Math.sin(t * 14) * 0.35,
        elbowR: -0.7,
        headZ: Math.sin(t * 10) * 0.16,
      });
      this.pose(defRig, dt, {});
    } else if (t < 7.0) {
      // 5-7s: Hypnotic assault — rings, bubbles, brainwash wave, confusion
      const cutToBrain = Math.floor((t - 5.0) * 2.5) % 2 === 1;
      if (cutToBrain && cin.brainGroup) {
        camRig.moveCinematic(
          new THREE.Vector3(cin.brainGroup.position.x, 2.85, 3.9),
          new THREE.Vector3(cin.brainGroup.position.x, 2.55, -0.5),
          14,
          40,
        );
      } else {
        camRig.moveCinematic(
          new THREE.Vector3(att.x + dir * 0.8, 1.95, 3.0),
          new THREE.Vector3(att.x, 1.7, 0),
          14,
          37,
        );
      }
      this.once(cin, 'wave', () => {
        audio.sfx('shockboom', { level: 0.85 });
        audio.sfx('bossdrone', { level: 0.7 });
        fx.dome(def.x, 0.5, 0.2, 0x9d7bff, 1.4, 0.75);
        fx.hypnoRings(def.x, 1.3, 0.2, 0x9d7bff, 4);
        fx.burst(def.x, 1.3, 0.3, 0xa8ffd6, 50, 7);
        camRig.addTrauma(0.8);
      });
      if (this.tick(cin, 'confuseRings', t, 1.6)) {
        fx.hypnoRings(def.x, 1.35, 0.2, 0x9d7bff, 2);
        fx.iridescentBubbles(def.x, 1.5, 0.2, 7);
      }
      if (this.tick(cin, 'swirlSfx', t, 1)) audio.sfx('hypno', { level: 0.4 });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 28) > 0;
      this.pose(attRig, dt, {
        armLX: -2.2 + Math.sin(t * 12) * 0.3,
        armRX: -2.2 - Math.sin(t * 12) * 0.3,
        headZ: Math.sin(t * 11) * 0.18,
      });
      if (t >= 5.8) {
        this.pose(defRig, dt, {
          torsoZ: Math.sin(t * 22) * 0.16,
          headZ: -Math.sin(t * 22) * 0.24,
          headY: Math.sin(t * 15) * 0.28,
        });
      }
    } else {
      // 7-8.8s: Massive AREY BETA BRAINWASH! callout + sub-bass wave
      if (cin.brainGroup) cin.brainGroup.visible = false;
      this.once(cin, 'bossFinisher', () => {
        audio.sfx('bassdrop');
        audio.sfx('shockboom', { level: 0.9 });
        audio.sfx('explosion', { level: 0.8 });
        audio.say('AREY BETA BRAINWASH!', att.def.voice.pitch, att.def.voice.rate);
        audio.echoSay('AREY BETA BRAINWASH!', att.def.voice.pitch, 0.4, 0.45);
        fx.text3D('AREY BETA BRAINWASH!', '#c9a6ff', '#2a0055', att.x, 2.5, 0.46, 3.4, 2.0);
        fx.hypnoRings(att.x, 1.7, 0.25, 0x9d7bff, 4);
        fx.dome(att.x, 0.5, 0.2, 0x9d7bff, 1.5, 0.7);
        fx.light(att.x, 1.8, 0.4, 0xb98cff, 10, 0.9);
        camRig.cutTo(
          new THREE.Vector3((att.x + def.x) * 0.5, 2.1, 7.4),
          new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0),
          48,
        );
        camRig.addTrauma(0.7);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = t < 8.1 && Math.sin(t * 26) > 0;
      if (this.tick(cin, 'finalBubbles', t, 3)) fx.iridescentBubbles(att.x, 1.7, 0.25, 8);
      this.pose(attRig, dt, { armLX: -2.4, armRX: -2.4, armLZ: -0.75, armRZ: 0.75, torsoX: -0.1 });
      this.pose(defRig, dt, { torsoZ: Math.sin(t * 18) * 0.15, headY: Math.sin(t * 12) * 0.2 });
    }
  }

  private finish(match: Match): void {
    const cin = this.current;
    if (!cin) return;
    if (!cin.impactFired) {
      match.resolveSuperHit(cin.by);
    }
    const by = cin.by;
    const prevTrack = cin.prevTrack;
    this.cleanupObjects(cin);
    this.current = null;
    this.deps.arena.setCinematicEnv(null);
    this.deps.fx.clearOverlay('rage');
    this.deps.fx.clearOverlay('glitch');
    this.deps.fx.clearOverlay('brainwash');
    this.deps.camRig.resetGameplay();
    if (prevTrack !== 'none' && this.deps.audio.getTrack() === 'none') {
      this.deps.audio.music(prevTrack);
    }
    match.finishSuper(by);
  }

  abort(match?: Match): void {
    if (!this.current) return;
    const cin = this.current;
    this.cleanupObjects(cin);
    this.current = null;
    this.deps.arena.setCinematicEnv(null);
    this.deps.fx.clearOverlay('rage');
    this.deps.fx.clearOverlay('glitch');
    this.deps.fx.clearOverlay('brainwash');
    this.deps.camRig.resetGameplay();
    if (cin.prevTrack !== 'none' && this.deps.audio.getTrack() === 'none') {
      this.deps.audio.music(cin.prevTrack);
    }
    if (match) match.finishSuper(cin.by);
  }

  private cleanupObjects(cin: ActiveCinematic): void {
    for (const obj of cin.objects) {
      obj.removeFromParent();
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const mat = mesh.material as THREE.Material | THREE.Material[];
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      });
    }
    cin.objects = [];
  }
}
