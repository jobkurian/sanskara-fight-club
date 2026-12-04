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
  foamClusters?: THREE.Mesh[];
  electricBlast?: THREE.Group;
  mouthOverlay?: THREE.Mesh;
}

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
    } else if (p.kind === 'shock') {
      this.buildElectricBlast(cin, att.x);
    }

    this.current = cin;
    this.deps.fx.flash();
    this.deps.audio.sfx('super');
  }

  private once(cin: ActiveCinematic, key: string, fn: () => void): void {
    if (!cin.cues.has(key)) {
      cin.cues.add(key);
      fn();
    }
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
    if (attRig.props.gauntlet) attRig.props.gauntlet.visible = t >= 1.0 && t <= 7.2;

    if (t < 1.0) {
      // 0-1s: Rapid zoom to Roy's face + bass impact
      this.once(cin, 'start', () => {
        audio.sfx('bassdrop');
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.4, 2.0, 5.6), new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0), 48);
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.45, 1.78, 1.65), new THREE.Vector3(att.x, 1.68, 0), 9, 36);
      this.pose(attRig, dt, { torsoY: -0.2 * dir, headY: 0.25 * dir, armRX: 0.2, elbowR: -0.8 });
      this.pose(defRig, dt, { torsoX: 0.08 });
    } else if (t < 3.0) {
      // 1-3s: Fist glowing + golden particles + quick orbit
      this.once(cin, 'charge', () => {
        audio.sfx('charge');
      });
      if (Math.random() < 0.45) fx.burst(att.x + dir * 0.25, 1.9, 0.25, 0xffd23f, 3, 2.5);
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
      // 3-5.1s: Jump towards opponent, low-angle tracking + brief slow-mo
      const p = (t - 3.0) / 2.1;
      const slow = t > 4.3 ? 0.45 : 1;
      att.x = THREE.MathUtils.lerp(cin.startAttX, cin.startDefX - dir * 1.05, Math.min(1, p * 1.1));
      const hop = Math.sin(p * Math.PI) * 1.65;
      camRig.moveCinematic(
        new THREE.Vector3(att.x - dir * 1.3, 0.75, 2.9),
        new THREE.Vector3(att.x + dir * 0.4, 1.2 + hop * 0.7, 0),
        10 * slow,
        46,
      );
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
    } else if (t < 7.0) {
      // 5.1-7s: Massive golden comic explosion, shockwave, opponent launched
      this.once(cin, 'impact', () => {
        audio.sfx('explosion');
        audio.sfx('bassdrop');
        fx.comicStar(def.x, 1.35, 0.3, 0xffd23f);
        fx.ringBurst(def.x, 1.15, 0.35, 0xffd23f, 1.9);
        fx.burst(def.x, 1.25, 0.3, 0xffd23f, 70, 9.5);
        fx.speedLines(def.x, 1.3, 0.3, 0xfff0a0, 28);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 1.9, 6.8), new THREE.Vector3(def.x, 1.25, 0), 50);
      });
      const impP = Math.min(1, (t - 5.1) / 0.8);
      def.x = THREE.MathUtils.clamp(cin.startDefX + dir * impP * 2.2, -4.4, 4.4);
      this.pose(attRig, dt, { hipY: 0.84, torsoX: 0.42, armRX: 0.5, kneeL: 0.45, kneeR: 0.45 });
      this.pose(defRig, dt, {
        bodyX: -1.15 * impP,
        hop: Math.sin(impP * Math.PI) * 0.7,
        armLX: 0.7,
        armRX: 0.7,
      });
    } else {
      // 7-8.2s: Enormous 3D KUDOS! text + shout + echo + confident pose
      this.once(cin, 'finisher', () => {
        audio.say('KUDOS!', att.def.voice.pitch, att.def.voice.rate);
        fx.text3D('KUDOS!', '#ffd23f', '#7a2e00', att.x, 2.3, 0.45, 2.4, 1.6);
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.1, 1.95, 5.8), new THREE.Vector3(att.x, 1.45, 0), 48);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = t < 7.7 && Math.sin(t * 28) > 0;
      this.pose(attRig, dt, { armRX: -2.85, armLX: -0.35, elbowR: -0.2, torsoX: -0.1, headX: -0.15 });
      this.pose(defRig, dt, { bodyX: -1.25, hipY: 0.55 });
    }
  }

  // ------------------------------------------------------------ 2. HM RAJAN: RAJAN SHOCK (8.2s)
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
    if (attRig.props.orbs) attRig.props.orbs.visible = t >= 0.8 && t <= 5.2;

    if (t < 1.0) {
      this.once(cin, 'start', () => {
        arena.setCinematicEnv({ flicker: 1, darkness: 0.35 });
        audio.sfx('crackle');
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.5, 2.15, 6.0), new THREE.Vector3((att.x + def.x) * 0.5, 1.4, 0), 48);
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.7, 1.75, 2.4), new THREE.Vector3(att.x, 1.5, 0), 6, 38);
      this.pose(attRig, dt, { headX: -0.1, armLX: -0.4, armRX: -0.4 });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Both hands raised, sparks, unstable lights, orbit
      this.once(cin, 'buildup', () => audio.sfx('shock'));
      if (Math.random() < 0.35) fx.electricArcs(att.x, 1.45, 0.25, 0x59d0ff);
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
      // 3-5s: Thrust hands forward, tracking camera follows electrical blast, cartoon stun
      const p = Math.min(1, (t - 3.0) / 1.4);
      const blastX = THREE.MathUtils.lerp(att.x + dir * 0.5, def.x, p);
      if (cin.electricBlast) {
        cin.electricBlast.visible = t < 4.65;
        cin.electricBlast.position.set(blastX, 1.25, 0.2);
        cin.electricBlast.rotation.z += dt * 18;
      }
      this.once(cin, 'blast', () => {
        audio.sfx('shock');
        fx.lightning(att.x, def.x, 1.25, 0x59d0ff);
      });
      camRig.moveCinematic(
        new THREE.Vector3(blastX, 1.5, 3.2),
        new THREE.Vector3(blastX + dir * 0.4, 1.25, 0),
        12,
        42,
      );
      this.pose(attRig, dt, { armLX: -1.5, armRX: -1.5, elbowL: -0.08, elbowR: -0.08, torsoX: 0.16 });
      if (t >= 4.35) {
        if (Math.random() < 0.45) fx.electricArcs(def.x, 1.25, 0.2, 0x9fe8ff);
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
      // 5-7s: Cut to Rajan's face + glitching BETSY SHORT CIRCUIT! text + voice
      this.once(cin, 'dialogue', () => {
        audio.say(att.def.power.voice, att.def.voice.pitch, att.def.voice.rate);
        audio.sfx('crackle');
        fx.overlay('glitch', 1400);
        fx.text3D('BETSY SHORT CIRCUIT!', '#7ce8ff', '#003a66', att.x, 2.25, 0.4, 2.6, 1.9, true);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 1.95, 5.8), new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0), 48);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 26) > 0;
      this.pose(attRig, dt, { headY: 0.1 * dir, armLX: -0.9, armRX: -0.9, elbowL: -1.2, elbowR: -1.2 });
      this.pose(defRig, dt, { torsoZ: Math.sin(t * 50) * 0.18 });
    } else {
      // 7-8.2s: Final electric burst pushes opponent back + flash
      this.once(cin, 'finisher', () => {
        audio.sfx('impact');
        audio.sfx('shock');
        fx.flash();
        fx.ringBurst(def.x, 1.2, 0.3, 0x9fe8ff, 1.6);
        fx.burst(def.x, 1.2, 0.3, 0x9fe8ff, 48, 8);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 2.35, 7.2), new THREE.Vector3((att.x + def.x) * 0.5, 1.3, 0), 50);
      });
      const pushP = Math.min(1, (t - 7.0) / 0.7);
      def.x = THREE.MathUtils.clamp(cin.startDefX + dir * pushP * 1.8, -4.4, 4.4);
      this.pose(attRig, dt, {});
      this.pose(defRig, dt, { torsoX: -0.35, bodyX: -0.45 * pushP });
    }
  }

  // ------------------------------------------------------------ 3. RAGEBAIT SUNITHA: RAGEBAIT FORMULA (8.2s)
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
      // 0-1s: Music stops + slow zoom
      this.once(cin, 'silence', () => {
        audio.music('none');
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.4, 2.0, 5.6), new THREE.Vector3((att.x + def.x) * 0.5, 1.4, 0), 48);
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.65, 1.72, 2.15), new THREE.Vector3(att.x, 1.62, 0), 4.5, 38);
      this.pose(attRig, dt, { headX: 0.12, torsoX: 0.05 });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Clench fists, red tint, shaking desks, red particles
      this.once(cin, 'buildup', () => {
        fx.overlay('rage', 4200);
        arena.setCinematicEnv({ tintColor: 0xff2218, deskShake: 1.4, darkness: 0.25 });
        audio.sfx('charge');
      });
      if (Math.random() < 0.45) fx.burst(att.x, 1.3, 0.2, 0xff3b30, 3, 3.2);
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
      // 3-5.2s: Extreme close-up scream "GET OUT MY CLASS!" + mouth sync + shake
      this.once(cin, 'scream', () => {
        audio.sfx('scream');
        audio.say('GET OUT MY CLASS!', att.def.voice.pitch, att.def.voice.rate);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 1.95, 5.4), new THREE.Vector3(att.x, 1.45, 0), 48);
        camRig.addTrauma(0.85);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 34) > -0.2;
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
      // 5.2-7s: Massive red shockwave + opponent pushed back + slow motion
      const slow = t < 6.1 ? 0.45 : 1;
      this.once(cin, 'explosion', () => {
        audio.sfx('explosion');
        audio.sfx('bassdrop');
        fx.ringBurst(att.x, 1.2, 0.3, 0xff3b30, 2.4);
        fx.rageRays(att.x, 1.3, 0.3, 0xff3b30);
        fx.burst(def.x, 1.2, 0.3, 0xff5040, 65, 9);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 2.3, 7.2), new THREE.Vector3(def.x, 1.2, 0), 50);
      });
      const pushP = Math.min(1, (t - 5.2) / 0.9);
      def.x = THREE.MathUtils.clamp(cin.startDefX + dir * pushP * 2.5, -4.4, 4.4);
      this.pose(attRig, dt * slow, { armLX: -1.8, armRX: -1.8, armLZ: -1.1, armRZ: 1.1 });
      this.pose(defRig, dt * slow, { bodyX: -1.0 * pushP, hop: Math.sin(pushP * Math.PI) * 0.5 });
    } else {
      // 7-8.2s: Huge 3D GET OUT MY CLASS! text + impact
      this.once(cin, 'finisher', () => {
        audio.sfx('impact');
        fx.text3D('GET OUT MY CLASS!', '#ff473d', '#4a0000', att.x, 2.25, 0.45, 2.6, 1.6);
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.1, 1.95, 5.8), new THREE.Vector3(att.x, 1.45, 0), 48);
      });
      this.pose(attRig, dt, {});
      this.pose(defRig, dt, { bodyX: -1.1, hipY: 0.6 });
    }
  }

  // ------------------------------------------------------------ 4. VALLI NEETHU: VALLI PUNCH (8.4s)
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
    if (attRig.props.phone) attRig.props.phone.visible = t >= 1.0 && t < 5.0;

    if (t < 1.0) {
      // 0-1s: Music stops, Valli casually looks towards opponent
      this.once(cin, 'pause', () => {
        audio.music('none');
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.4, 2.0, 5.6), new THREE.Vector3((att.x + def.x) * 0.5, 1.4, 0), 48);
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.6, 1.65, 2.4), new THREE.Vector3(att.x, 1.45, 0), 5, 40);
      this.pose(attRig, dt, { headY: 0.22 * dir });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Takes out smartphone, close-up on phone, unlock + ringing sound
      this.once(cin, 'phoneOut', () => {
        audio.sfx('unlock');
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.2, 1.75, 4.8), new THREE.Vector3(att.x, 1.35, 0), 46);
      });
      if (t > 1.55) {
        this.once(cin, 'ring', () => {
          audio.sfx('phone');
          fx.phoneWaves(att.x + dir * 0.2, 1.35, 0.35, 0xb56cff);
        });
      }
      this.pose(attRig, dt, { armRX: -1.15, elbowR: -1.15, headX: 0.2 });
      this.pose(defRig, dt, {});
    } else if (t < 5.0) {
      // 3-5s: Phone near ear, zoom to face, dialogue synced with mouth, serious shift
      this.once(cin, 'dialogue', () => {
        audio.say(att.def.power.voice, att.def.voice.pitch, att.def.voice.rate);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 1.85, 5.4), new THREE.Vector3(att.x, 1.45, 0), 48);
      });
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
      // 5-7s: Put phone away, bass drop, slow-mo absurdly powerful punch + comic explosion
      const slow = t >= 5.35 && t <= 6.0 ? 0.38 : 1;
      this.once(cin, 'windup', () => {
        audio.sfx('bassdrop');
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 1.95, 6.0), new THREE.Vector3(def.x, 1.3, 0), 48);
      });
      const dashP = Math.min(1, (t - 5.0) / 0.65);
      att.x = THREE.MathUtils.lerp(cin.startAttX, cin.startDefX - dir * 1.1, dashP);
      if (t >= 5.7) {
        this.once(cin, 'punchImpact', () => {
          audio.sfx('explosion');
          fx.comicStar(def.x, 1.35, 0.35, 0xb56cff);
          fx.ringBurst(def.x, 1.25, 0.35, 0xb56cff, 2.0);
          fx.burst(def.x, 1.3, 0.3, 0xb56cff, 68, 9.5);
          fx.speedLines(def.x, 1.3, 0.3, 0xffffff, 26);
        });
        const impP = Math.min(1, (t - 5.7) / 0.8);
        def.x = THREE.MathUtils.clamp(cin.startDefX + dir * impP * 2.4, -4.4, 4.4);
        this.pose(defRig, dt * slow, { bodyX: -1.2 * impP, hop: Math.sin(impP * Math.PI) * 0.65 });
      } else {
        this.pose(defRig, dt * slow, {});
      }
      this.pose(attRig, dt * slow, {
        armRX: t < 5.5 ? -0.4 : -1.72,
        elbowR: t < 5.5 ? -1.4 : -0.05,
        torsoY: -0.45 * dir,
        torsoX: 0.18,
      });
    } else {
      // 7-8.4s: Stands confidently, adjusts clothing + VALLI PUNCH! 3D text
      this.once(cin, 'finisher', () => {
        audio.sfx('impact');
        fx.text3D('VALLI PUNCH!', '#d69eff', '#3a0a66', att.x, 2.25, 0.45, 2.5, 1.6);
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.1, 1.9, 5.8), new THREE.Vector3(att.x, 1.45, 0), 48);
      });
      this.pose(attRig, dt, { armLX: -0.5, elbowL: -1.1, armRX: -0.5, elbowR: -1.1, headY: 0.1 * dir });
      this.pose(defRig, dt, { bodyX: -1.25, hipY: 0.55 });
    }
  }

  // ------------------------------------------------------------ 5. KING SWAMI: AREY BETA BRAINWASH (8.8s)
  private buildBrainwashProps(cin: ActiveCinematic, attX: number, defX: number): void {
    const brainGroup = new THREE.Group();
    const midX = (attX + defX) * 0.5;
    brainGroup.position.set(midX, 2.6, -0.5);
    brainGroup.visible = false;

    const brainMat = new THREE.MeshStandardMaterial({
      color: 0xff88cc,
      emissive: 0x551177,
      emissiveIntensity: 0.6,
      roughness: 0.45,
      metalness: 0.1,
    });

    // Two sculpted brain hemispheres + cerebellum + gyri bumps
    for (const sx of [-1, 1]) {
      const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 14), brainMat);
      lobe.scale.set(0.85, 0.92, 1.25);
      lobe.position.set(sx * 0.34, 0, 0);
      brainGroup.add(lobe);
      for (let i = 0; i < 6; i++) {
        const fold = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.075, 8, 14), brainMat);
        fold.position.set(sx * (0.28 + (i % 2) * 0.18), -0.15 + Math.floor(i / 2) * 0.24, (i - 2.5) * 0.16);
        fold.rotation.set(i * 0.5, i * 0.7, 0);
        brainGroup.add(fold);
      }
    }

    // Flowing water streams over the brain
    const waterMat = new THREE.MeshBasicMaterial({
      color: 0x4de6ff,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const waterStreams: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 1.7, 8), waterMat);
      const a = (i / 6) * Math.PI * 2;
      stream.position.set(Math.cos(a) * 0.45, 0.2, Math.sin(a) * 0.45);
      brainGroup.add(stream);
      waterStreams.push(stream);
    }

    // Soap foam clusters
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82 });
    const foamClusters: THREE.Mesh[] = [];
    for (let i = 0; i < 14; i++) {
      const foam = new THREE.Mesh(new THREE.SphereGeometry(0.11 + (i % 3) * 0.05, 8, 8), foamMat);
      const a = (i / 14) * Math.PI * 2;
      foam.position.set(Math.cos(a) * 0.65, 0.35 + (i % 3) * 0.12, Math.sin(a) * 0.65);
      brainGroup.add(foam);
      foamClusters.push(foam);
    }

    this.deps.scene.add(brainGroup);
    cin.brainGroup = brainGroup;
    cin.waterStreams = waterStreams;
    cin.foamClusters = foamClusters;
    cin.objects.push(brainGroup);
  }

  private buildElectricBlast(cin: ActiveCinematic, attX: number): void {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xbef5ff, toneMapped: false }),
    );
    group.add(core);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.42, 0.04, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0x4fd2ff, transparent: true, opacity: 0.9 }),
      );
      ring.rotation.x = i * 1.1;
      ring.rotation.y = i * 0.7;
      group.add(ring);
    }
    group.position.set(attX, 1.25, 0.2);
    group.visible = false;
    this.deps.scene.add(group);
    cin.electricBlast = group;
    cin.objects.push(group);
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
      // 0-1s: Boss activation, classroom darkens, slow zoom to Swami
      this.once(cin, 'bossStart', () => {
        arena.setCinematicEnv({ darkness: 0.85, tintColor: 0x7a3dff });
        audio.sfx('brainwash');
        camRig.cutTo(new THREE.Vector3(att.x + dir * 1.6, 2.2, 6.2), new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0), 48);
      });
      camRig.moveCinematic(new THREE.Vector3(att.x + dir * 0.85, 1.9, 2.6), new THREE.Vector3(att.x, 1.68, 0), 5, 38);
      this.pose(attRig, dt, { headY: 0.15 * dir });
      this.pose(defRig, dt, {});
    } else if (t < 3.0) {
      // 1-3s: Raises one hand, hypnotic energy, surreal brainwash dimension + purple/green particles
      this.once(cin, 'dimension', () => {
        fx.overlay('brainwash', 5800);
        arena.setCinematicEnv({ darkness: 0.92, tintColor: 0x55ff99 });
      });
      if (Math.random() < 0.5) {
        fx.burst(att.x, 1.8, 0.2, Math.random() < 0.5 ? 0x9d7bff : 0x4dff9e, 4, 3.5);
      }
      camRig.orbitAround(att.x, 1.6, 0, 2.8, 1.85, (t - 1.0) * 1.3 * dir, 42, t < 1.05);
      this.pose(attRig, dt, { armLX: -2.4, armLZ: -0.6, elbowL: -0.35, headX: -0.1 });
      this.pose(defRig, dt, {});
    } else if (t < 5.0) {
      // 3-5s: Giant animated 3D cartoon brain with flowing water, foam & soap bubbles + Swami yapping
      if (cin.brainGroup) {
        cin.brainGroup.visible = true;
        cin.brainGroup.rotation.y += dt * 1.6;
        cin.brainGroup.scale.setScalar(1 + Math.sin(t * 7) * 0.06);
        cin.waterStreams?.forEach((s, i) => {
          s.position.y = 0.25 - ((t * 2.2 + i * 0.3) % 1.0) * 0.6;
        });
        cin.foamClusters?.forEach((f, i) => {
          f.scale.setScalar(0.85 + Math.sin(t * 9 + i) * 0.28);
        });
      }
      if (Math.random() < 0.35 && cin.brainGroup) {
        fx.bubbles(cin.brainGroup.position.x, cin.brainGroup.position.y + 0.3, cin.brainGroup.position.z);
      }
      this.once(cin, 'yap', () => {
        audio.sfx('brainwash');
        audio.sfx('water');
        audio.say('Arey beta, listen carefully!', att.def.voice.pitch, 1.15);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = Math.sin(t * 30) > 0;
      const bx = cin.brainGroup?.position.x ?? 0;
      const by = cin.brainGroup?.position.y ?? 2.6;
      camRig.orbitAround(bx, by, -0.5, 3.1, by + 0.45, (t - 3.0) * 2.4, 44, t < 3.05);
      this.pose(attRig, dt, {
        armRX: -1.8 + Math.sin(t * 14) * 0.35,
        elbowR: -0.7,
        headZ: Math.sin(t * 10) * 0.16,
      });
      this.pose(defRig, dt, {});
    } else if (t < 7.0) {
      // 5-7s: Rapid cuts between Swami & glowing brain, hypnotic rings expand, opponent confused
      const cutToBrain = Math.floor((t - 5.0) * 2.5) % 2 === 1;
      if (cutToBrain && cin.brainGroup) {
        camRig.moveCinematic(
          new THREE.Vector3(cin.brainGroup.position.x, 2.7, 2.4),
          new THREE.Vector3(cin.brainGroup.position.x, 2.6, -0.5),
          14,
          40,
        );
      } else {
        camRig.moveCinematic(
          new THREE.Vector3(att.x + dir * 0.65, 1.85, 1.95),
          new THREE.Vector3(att.x, 1.75, 0),
          14,
          36,
        );
      }
      if (t >= 5.75 && Math.random() < 0.35) {
        fx.ringBurst(def.x, 1.3, 0.25, 0x9d7bff, 1.3);
        fx.bubbles(def.x, 1.4, 0.2);
      }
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
      // 7-8.8s: Cut back to Swami: "AREY BETA BRAINWASH!" + enormous 3D text + deep bass + boss pose
      if (cin.brainGroup) cin.brainGroup.visible = false;
      this.once(cin, 'bossFinisher', () => {
        audio.sfx('bassdrop');
        audio.sfx('explosion');
        audio.say('AREY BETA BRAINWASH!', att.def.voice.pitch, att.def.voice.rate);
        fx.text3D('AREY BETA BRAINWASH!', '#c9a6ff', '#2a0055', att.x, 2.45, 0.45, 2.75, 1.8);
        camRig.cutTo(new THREE.Vector3((att.x + def.x) * 0.5, 2.05, 6.4), new THREE.Vector3((att.x + def.x) * 0.5, 1.45, 0), 48);
      });
      if (cin.mouthOverlay) cin.mouthOverlay.visible = t < 8.1 && Math.sin(t * 26) > 0;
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
