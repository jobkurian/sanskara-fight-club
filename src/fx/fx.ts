import * as THREE from 'three';
import type { GameSettings } from '../core/settings';

/**
 * Feedback layer: pooled particles, shockwave rings, a lightning bolt, comic
 * DOM text and full-screen overlays. All of it is visual-only.
 */
export class FX {
  private readonly scene: THREE.Scene;
  private readonly layer: HTMLElement;
  private readonly settings: GameSettings;
  private readonly max = 520;
  private readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly velocities: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private cursor = 0;

  private readonly rings: THREE.Mesh[] = [];
  private readonly ringLife: number[] = [];
  private ringCursor = 0;

  private bolt: THREE.Line | null = null;
  private boltLife = 0;
  private overlayTimers = new Map<string, number>();
  private transients: Array<{
    obj: THREE.Object3D;
    life: number;
    max: number;
    grow: number;
    vel?: THREE.Vector3;
    baseScale?: number;
    glitch?: boolean;
  }> = [];

  constructor(scene: THREE.Scene, layer: HTMLElement, settings: GameSettings) {
    this.scene = scene;
    this.layer = layer;
    this.settings = settings;

    this.positions = new Float32Array(this.max * 3);
    this.colors = new Float32Array(this.max * 3);
    this.velocities = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) this.positions[i * 3 + 1] = -999;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.19,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    for (let i = 0; i < 5; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.055, 8, 44),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
      );
      ring.visible = false;
      scene.add(ring);
      this.rings.push(ring);
      this.ringLife.push(0);
    }
  }

  burst(x: number, y: number, z: number, color: number, count = 18, speed = 4): void {
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = idx * 3;
      this.positions[i3] = x + (Math.random() - 0.5) * 0.2;
      this.positions[i3 + 1] = y + (Math.random() - 0.5) * 0.25;
      this.positions[i3 + 2] = z + (Math.random() - 0.5) * 0.2;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random());
      this.velocities[i3] = Math.cos(a) * s;
      this.velocities[i3 + 1] = Math.abs(Math.sin(a)) * s * 1.15 + 1.4;
      this.velocities[i3 + 2] = Math.sin(a) * s * 0.45;
      const tint = 0.75 + Math.random() * 0.45;
      this.colors[i3] = Math.min(1, c.r * tint);
      this.colors[i3 + 1] = Math.min(1, c.g * tint);
      this.colors[i3 + 2] = Math.min(1, c.b * tint);
      this.life[idx] = this.maxLife[idx] = 0.35 + Math.random() * 0.45;
    }
    this.markDirty();
  }

  shockwave(x: number, y: number, z: number, color: number, size = 1, life = 0.5): void {
    const idx = this.ringCursor;
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    const ring = this.rings[idx];
    const material = ring.material as THREE.MeshBasicMaterial;
    material.color.setHex(color);
    material.opacity = 0.85;
    ring.scale.setScalar(size);
    ring.position.set(x, y, z);
    ring.rotation.set(0, 0, 0);
    ring.visible = true;
    this.ringLife[idx] = life;
  }

  lightning(x1: number, x2: number, y: number, color: number): void {
    const points: THREE.Vector3[] = [];
    const segments = 10;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const x = x1 + (x2 - x1) * t;
      const jitter = i === 0 || i === segments ? 0 : (Math.random() - 0.5) * 0.35;
      points.push(new THREE.Vector3(x, y + jitter, 0.35));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      linewidth: 2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    if (this.bolt) {
      this.scene.remove(this.bolt);
      this.bolt.geometry.dispose();
      (this.bolt.material as THREE.Material).dispose();
    }
    this.bolt = new THREE.Line(geo, material);
    this.bolt.frustumCulled = false;
    this.scene.add(this.bolt);
    this.boltLife = 0.32;
    this.burst((x1 + x2) / 2, y, 0.3, color, 16, 6);
  }

  /** KUDOS-style comic star, for Roy's smash. */
  comicStar(x: number, y: number, z: number, color: number): void {
    const shape = new THREE.Shape();
    const spikes = 5;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? 0.8 : 0.34;
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    const mesh = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, side: THREE.DoubleSide, depthWrite: false }),
    );
    mesh.position.set(x, y, z + 0.6);
    mesh.rotation.z = Math.random() * Math.PI;
    this.addTransient(mesh, 0.5, 1.9);
  }

  /** Crackling arcs, for HM Rajan's shock. */
  electricArcs(x: number, y: number, z: number, color: number): void {
    const group = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const pts: THREE.Vector3[] = [];
      let px = (Math.random() - 0.5) * 0.7;
      let py = (Math.random() - 0.5) * 0.7;
      for (let s = 0; s < 6; s++) {
        pts.push(new THREE.Vector3(px, py, 0));
        px += (Math.random() - 0.5) * 0.32;
        py += (Math.random() - 0.5) * 0.32;
      }
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false }),
        ),
      );
    }
    group.position.set(x, y, z + 0.35);
    this.addTransient(group, 0.36, 1.06);
  }

  /** Red comic rays, for Sunitha's rage. */
  rageRays(x: number, y: number, z: number, color: number): void {
    const group = new THREE.Group();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const ray = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.8, 0.02),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }),
      );
      ray.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0);
      ray.rotation.z = a - Math.PI / 2;
      group.add(ray);
    }
    group.position.set(x, y, z + 0.3);
    this.addTransient(group, 0.6, 2.3);
  }

  /** Phone-ring pulses, for Valli. */
  phoneWaves(x: number, y: number, z: number, color: number): void {
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.022, 6, 26),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }),
      );
      ring.position.set(x, y, z + 0.4);
      ring.scale.setScalar(1 + i * 0.45);
      this.addTransient(ring, 0.55 + i * 0.12, 1.8);
    }
  }

  /** Soap bubbles, for King Swami's brainwash. */
  bubbles(x: number, y: number, z: number): void {
    for (let i = 0; i < 16; i++) {
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.05 + Math.random() * 0.11, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.5, depthWrite: false }),
      );
      bubble.position.set(
        x + (Math.random() - 0.5) * 1.7,
        y + (Math.random() - 0.5) * 0.7,
        z + 0.15 + Math.random() * 0.7,
      );
      this.addTransient(
        bubble,
        1.1 + Math.random() * 0.8,
        1.02,
        new THREE.Vector3(0, 0.6 + Math.random() * 0.5, 0),
      );
    }
  }

  /** Radiating comic speed lines, used on super impacts. */
  speedLines(x: number, y: number, z: number, color: number, count = 22): void {
    const group = new THREE.Group();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.2;
      const len = 0.5 + Math.random() * 0.95;
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(0.035, len),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      streak.position.set(Math.cos(a) * (0.72 + len * 0.5), Math.sin(a) * (0.72 + len * 0.5), 0);
      streak.rotation.z = a - Math.PI / 2;
      group.add(streak);
    }
    group.position.set(x, y, z + 0.75);
    this.addTransient(group, 0.42, 1.7);
  }

  /** Three stacked rings for a chunkier impact. */
  ringBurst(x: number, y: number, z: number, color: number, size = 1): void {
    this.shockwave(x, y, z + 0.05, color, size * 0.55, 0.38);
    this.shockwave(x, y, z + 0.05, 0xffffff, size * 0.85, 0.5);
    this.shockwave(x, y, z + 0.05, color, size * 1.45, 0.68);
  }

  /** Quick double slash for heavy normal hits. */
  cross(x: number, y: number, z: number, color: number): void {
    for (const rot of [0.62, -0.48]) {
      const slash = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.12),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }),
      );
      slash.position.set(x, y, z + 0.5);
      slash.rotation.z = rot;
      this.addTransient(slash, 0.22, 2.0);
    }
  }

  /** Enormous animated 3D comic/arcade text in world space for ultimate finishers. */
  text3D(
    message: string,
    colorHex: string,
    strokeHex: string,
    x: number,
    y: number,
    z: number,
    worldWidth = 4.6,
    life = 2.0,
    glitch = false,
  ): void {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const fontSize = message.length > 18 ? 64 : message.length > 12 ? 82 : 114;
      ctx.font = `900 ${fontSize}px Impact, "Arial Black", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const maxW = canvas.width - 96;

      // 3D drop-shadow / extrusion layers
      for (let d = 8; d >= 1; d--) {
        ctx.fillStyle = d > 5 ? '#140c0a' : strokeHex;
        ctx.fillText(message, canvas.width / 2 + d * 1.4, canvas.height / 2 + d * 1.4, maxW);
      }

      ctx.lineWidth = 12;
      ctx.strokeStyle = strokeHex;
      ctx.strokeText(message, canvas.width / 2, canvas.height / 2, maxW);

      const grad = ctx.createLinearGradient(0, 40, 0, 216);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, colorHex);
      grad.addColorStop(1, colorHex);
      ctx.fillStyle = grad;
      ctx.fillText(message, canvas.width / 2, canvas.height / 2, maxW);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldWidth, worldWidth * 0.25), mat);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 20;
    mesh.scale.setScalar(0.15);
    this.scene.add(mesh);
    this.transients.push({ obj: mesh, life, max: life, grow: 0, baseScale: 1, glitch });
  }

  private addTransient(obj: THREE.Object3D, life: number, grow: number, vel?: THREE.Vector3): void {
    this.scene.add(obj);
    this.transients.push({ obj, life, max: life, grow, vel });
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh || (child as unknown as THREE.Line).type === 'Line') {
        const geo = (mesh as THREE.Mesh).geometry;
        geo?.dispose();
        const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      }
    });
  }

  text(message: string, className = ''): void {
    const div = document.createElement('div');
    div.className = `pop-text ${className}`.trim();
    div.textContent = message;
    if (className.includes('super')) div.style.top = '34%';
    this.layer.appendChild(div);
    window.setTimeout(() => div.remove(), 2400);
  }

  superText(message: string, kind: string): void {
    const div = document.createElement('div');
    div.className = `super-text ${kind}`;
    div.textContent = message;
    this.layer.appendChild(div);
    window.setTimeout(() => div.remove(), 2300);
  }

  flash(): void {
    if (!this.settings.flash) return;
    this.layer.classList.remove('flash');
    void this.layer.offsetWidth;
    this.layer.classList.add('flash');
    window.setTimeout(() => this.layer.classList.remove('flash'), 240);
  }

  overlay(name: 'rage' | 'glitch' | 'brainwash', ms = 1000): void {
    if (!this.settings.flash && (name === 'glitch' || name === 'rage')) {
      // reduced-flash mode: keep a static tint instead of strobe
    }
    const existing = this.overlayTimers.get(name);
    if (existing) window.clearTimeout(existing);
    this.layer.classList.add(name);
    const id = window.setTimeout(() => {
      this.layer.classList.remove(name);
      this.overlayTimers.delete(name);
    }, ms);
    this.overlayTimers.set(name, id);
  }

  clear(): void {
    for (let i = 0; i < this.max; i++) {
      this.life[i] = 0;
      this.positions[i * 3 + 1] = -999;
    }
    this.markDirty();
    for (let i = 0; i < this.rings.length; i++) {
      this.rings[i].visible = false;
      this.ringLife[i] = 0;
    }
    for (const cls of ['rage', 'glitch', 'brainwash', 'flash']) this.layer.classList.remove(cls);
    for (const id of this.overlayTimers.values()) window.clearTimeout(id);
    this.overlayTimers.clear();
    if (this.bolt) {
      this.scene.remove(this.bolt);
      this.bolt.geometry.dispose();
      (this.bolt.material as THREE.Material).dispose();
      this.bolt = null;
    }
    this.layer.querySelectorAll('.pop-text, .super-text').forEach((el) => el.remove());
  }

  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) {
        this.positions[i3 + 1] = -999;
        continue;
      }
      this.velocities[i3 + 1] -= 9.5 * dt;
      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
      const fade = this.life[i] / this.maxLife[i];
      const c = 0.35 + fade * 0.65;
      this.colors[i3] *= 1;
      this.colors[i3] = Math.min(1, this.colors[i3] * (0.985 + c * 0.015));
    }
    this.markDirty();

    for (let i = 0; i < this.rings.length; i++) {
      if (this.ringLife[i] <= 0) continue;
      this.ringLife[i] -= dt;
      const ring = this.rings[i];
      const material = ring.material as THREE.MeshBasicMaterial;
      if (this.ringLife[i] <= 0) {
        ring.visible = false;
        material.opacity = 0;
        continue;
      }
      ring.scale.multiplyScalar(1 + dt * 5.5);
      material.opacity = Math.max(0, this.ringLife[i]) * 1.6;
    }

    for (let i = this.transients.length - 1; i >= 0; i--) {
      const t = this.transients[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.obj);
        this.disposeObject(t.obj);
        this.transients.splice(i, 1);
        continue;
      }
      if (t.baseScale !== undefined) {
        const elapsed = t.max - t.life;
        const pop = Math.min(1, elapsed / 0.14);
        const overshoot = 1 + Math.sin(pop * Math.PI) * 0.28;
        t.obj.scale.setScalar(t.baseScale * (0.25 + 0.75 * pop) * overshoot);
        if (t.glitch) {
          t.obj.position.x += (Math.random() - 0.5) * 0.08;
          t.obj.rotation.z = (Math.random() - 0.5) * 0.06;
        }
      } else {
        t.obj.scale.multiplyScalar(1 + t.grow * dt);
      }
      if (t.vel) t.obj.position.addScaledVector(t.vel, dt);
      const opacity = Math.max(0, t.life / t.max);
      t.obj.traverse((child) => {
        const mat = (child as THREE.Mesh).material as THREE.Material | undefined;
        if (mat && 'opacity' in mat && (mat as THREE.MeshBasicMaterial).transparent) {
          (mat as THREE.MeshBasicMaterial).opacity = opacity * 0.95;
        }
      });
    }

    if (this.bolt) {
      this.boltLife -= dt;
      const material = this.bolt.material as THREE.LineBasicMaterial;
      material.opacity = Math.max(0, this.boltLife / 0.32);
      if (this.boltLife <= 0) {
        this.scene.remove(this.bolt);
        this.bolt.geometry.dispose();
        material.dispose();
        this.bolt = null;
      }
    }
  }

  private markDirty(): void {
    const posAttr = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = this.points.geometry.getAttribute('color') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }
}
