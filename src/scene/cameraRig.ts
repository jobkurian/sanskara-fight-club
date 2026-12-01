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

  /** Side-on fight framing that follows the midpoint and pulls back for distance. */
  fightView(midX: number, spread: number, jumping: number): void {
    const pull = Math.min(2.2, Math.max(0, spread - 2) * 0.28);
    this.targetPos.set(midX * 0.36, 3.55 + jumping * 0.3, 7.9 + pull);
    this.targetLook.set(midX * 0.5, 1.5 + jumping * 0.2, 0);
  }

  /** Push in on one fighter for a super or a boss entrance. */
  focusOn(x: number, y = 1.2, distance = 4.2, height = 2.2): void {
    this.targetPos.set(x * 0.7 + 0.9, height, distance);
    this.targetLook.set(x * 0.8, y, 0);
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
    const k = 1 - Math.exp(-5.5 * dt);
    this.pos.lerp(this.targetPos, k);
    this.look.lerp(this.targetLook, k);

    const amt = this.trauma * this.trauma * this.shakeScale;
    const sx = (Math.sin(this.time * 47.3) * 0.32 + Math.sin(this.time * 29.1) * 0.18) * amt;
    const sy = (Math.cos(this.time * 53.7) * 0.26 + Math.cos(this.time * 37.4) * 0.14) * amt;
    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z);
    this.camera.lookAt(this.look.x + sx * 0.5, this.look.y + sy * 0.5, this.look.z);
    this.camera.rotateZ(Math.sin(this.time * 41.2) * 0.035 * amt);
  }
}
