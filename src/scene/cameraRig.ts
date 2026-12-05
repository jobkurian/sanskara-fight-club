import * as THREE from 'three';

/**
 * Camera rig: smooth follow framing plus trauma-based shake, boss cinematics
 * and menu orbit. Shake writes a visual offset only, never gameplay state.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3(0, 3.4, 9);
  private look = new THREE.Vector3(0, 1.4, 0);
  private targetPos = this.pos.clone();
  private targetLook = this.look.clone();
  private targetFov = 44;
  private lerpSpeed = 5.5;
  private trauma = 0;
  private time = 0;
  shakeScale = 1;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(44, aspect, 0.1, 220);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /**
   * Side-on fight framing that keeps both fighters visible, tracks action smoothly,
   * adjusts distance for spacing/jumps, and adds subtle dynamic push-in on heavy strikes.
   */
  fightView(midX: number, spread: number, jumping: number, heavyBias = 0): void {
    const pull = Math.min(2.4, Math.max(0, spread - 1.8) * 0.34);
    const pushIn = heavyBias * 0.55;
    const baseZ = Math.max(5.6, 7.6 + pull - pushIn);
    const tanHalfV = Math.tan((44 * Math.PI) / 360);
    const tanHalfH = tanHalfV * Math.max(0.35, this.camera.aspect);
    const fitZ = (spread * 0.5 + 1.85) / tanHalfH;
    const z = Math.min(18.5, Math.max(baseZ, fitZ));
    const narrow = this.camera.aspect < 1.05;
    this.targetPos.set(
      THREE.MathUtils.clamp(midX * (narrow ? 0.92 : 0.44), -3.2, 3.2),
      Math.max(2.35, 3.15 + jumping * 0.36 - heavyBias * 0.32 + Math.max(0, z - 10) * 0.14),
      z,
    );
    this.targetLook.set(
      THREE.MathUtils.clamp(midX * (narrow ? 0.95 : 0.56), -3.2, 3.2),
      1.38 + jumping * 0.22,
      0,
    );
    this.targetFov = 44 - heavyBias * 3.0;
    this.lerpSpeed = 6.2;
  }

  /** Push in on one fighter for a super or a boss entrance. */
  focusOn(x: number, y = 1.2, distance = 4.2, height = 2.2): void {
    this.targetPos.set(x * 0.7 + 0.9, height, distance);
    this.targetLook.set(x * 0.8, y, 0);
    this.targetFov = 44;
    this.lerpSpeed = 6.5;
  }

  /** Instant camera cut (no interpolation) for dramatic fight-game shot changes. */
  cutTo(pos: THREE.Vector3, look: THREE.Vector3, fov = 44): void {
    this.pos.copy(pos);
    this.look.copy(look);
    this.targetPos.copy(pos);
    this.targetLook.copy(look);
    this.targetFov = fov;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Smooth cinematic camera move with custom speed & FOV. */
  moveCinematic(pos: THREE.Vector3, look: THREE.Vector3, speed = 7.5, fov = 44): void {
    this.targetPos.copy(pos);
    this.targetLook.copy(look);
    this.lerpSpeed = speed;
    this.targetFov = fov;
  }

  /** Orbit around a world point. */
  orbitAround(centerX: number, centerY: number, centerZ: number, radius: number, height: number, angle: number, fov = 42, snap = false): void {
    const p = new THREE.Vector3(
      centerX + Math.sin(angle) * radius,
      height,
      centerZ + Math.cos(angle) * radius,
    );
    const l = new THREE.Vector3(centerX, centerY, centerZ);
    if (snap) this.cutTo(p, l, fov);
    else this.moveCinematic(p, l, 12, fov);
  }

  /** Reset FOV and lerp speed back to gameplay defaults. */
  resetGameplay(): void {
    this.targetFov = 44;
    this.lerpSpeed = 6.5;
  }

  /** Slow orbit over the classroom for menus. */
  menuOrbit(t: number): void {
    const a = t * 0.14;
    this.targetPos.set(Math.sin(a) * 8.4, 3.9 + Math.sin(t * 0.33) * 0.25, Math.cos(a) * 8.4);
    this.targetLook.set(0, 2.4, -2.4);
  }

  /** Character-select framing: a three-quarter close-up on the showcase model. */
  selectView(t: number): void {
    const a = Math.sin(t * 0.5) * 0.55;
    this.targetPos.set(1.5 + a, 1.95, 3.9);
    this.targetLook.set(0, 1.05, 0);
  }

  cinematic(pos: THREE.Vector3, look: THREE.Vector3): void {
    this.targetPos.copy(pos);
    this.targetLook.copy(look);
  }

  update(dt: number): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const k = 1 - Math.exp(-this.lerpSpeed * dt);
    this.pos.lerp(this.targetPos, k);
    this.look.lerp(this.targetLook, k);

    if (Math.abs(this.camera.fov - this.targetFov) > 0.05) {
      this.camera.fov += (this.targetFov - this.camera.fov) * k;
      this.camera.updateProjectionMatrix();
    }

    const amt = this.trauma * this.trauma * this.shakeScale;
    const sx = (Math.sin(this.time * 47.3) * 0.32 + Math.sin(this.time * 29.1) * 0.18) * amt;
    const sy = (Math.cos(this.time * 53.7) * 0.26 + Math.cos(this.time * 37.4) * 0.14) * amt;
    const safeY = Math.max(0.68, this.pos.y + sy);
    this.camera.position.set(this.pos.x + sx, safeY, this.pos.z);
    this.camera.lookAt(this.look.x + sx * 0.5, this.look.y + sy * 0.5, this.look.z);
    this.camera.rotateZ(Math.sin(this.time * 41.2) * 0.035 * amt);
  }
}
