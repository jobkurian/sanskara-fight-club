import * as THREE from 'three';
import type { GameSettings } from '../core/settings';

interface Transient {
  obj: THREE.Object3D;
  life: number;
  max: number;
  grow: number;
  delay?: number;
  vel?: THREE.Vector3;
  baseScale?: number;
  glitch?: boolean;
  spin?: number;
  pulse?: number;
  hold?: boolean;
  script?: (obj: THREE.Object3D, elapsed: number, k: number) => void;
}

export interface BurstOptions {
  gravity?: number;
  spread?: number;
  rise?: number;
  life?: number;
}

/**
 * Feedback layer: pooled particles, shockwave rings and domes, real 3D tube
 * lightning, volumetric auras, comic DOM text and full-screen overlays.
 * Everything here is visual-only and self-cleaning.
 */
export class FX {
  private readonly scene: THREE.Scene;
  private readonly layer: HTMLElement;
  private readonly settings: GameSettings;
  private readonly max = 720;
  private readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly velocities: Float32Array;
  private readonly gravity: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private cursor = 0;
  private readonly glowTex: THREE.Texture;

  private readonly rings: THREE.Mesh[] = [];
  private readonly ringLife: number[] = [];
  private ringCursor = 0;

  private overlayTimers = new Map<string, number>();
  private transients: Transient[] = [];

  constructor(scene: THREE.Scene, layer: HTMLElement, settings: GameSettings) {
    this.scene = scene;
    this.layer = layer;
    this.settings = settings;
    this.glowTex = this.makeGlowTexture();

    this.positions = new Float32Array(this.max * 3);
    this.colors = new Float32Array(this.max * 3);
    this.velocities = new Float32Array(this.max * 3);
    this.gravity = new Float32Array(this.max);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) {
      this.positions[i * 3 + 1] = -999;
      this.gravity[i] = 9.5;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    for (let i = 0; i < 7; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.05, 8, 52),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      ring.visible = false;
      scene.add(ring);
      this.rings.push(ring);
      this.ringLife.push(0);
    }
  }

  // ------------------------------------------------------------ textures
  private makeGlowTexture(): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.22, 'rgba(255,255,255,0.62)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.18)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private glowSprite(color: number, size: number, opacity: number): THREE.Sprite {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    sprite.scale.setScalar(size);
    return sprite;
  }

  // ------------------------------------------------------------ particles
  burst(x: number, y: number, z: number, color: number, count = 18, speed = 4, opts: BurstOptions = {}): void {
    const c = new THREE.Color(color);
    const spread = opts.spread ?? 0.2;
    const rise = opts.rise ?? 1.4;
    const grav = opts.gravity ?? 9.5;
    const lifeBase = opts.life ?? 0.4;
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = idx * 3;
      this.positions[i3] = x + (Math.random() - 0.5) * spread;
      this.positions[i3 + 1] = y + (Math.random() - 0.5) * spread * 1.25;
      this.positions[i3 + 2] = z + (Math.random() - 0.5) * spread;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random());
      this.velocities[i3] = Math.cos(a) * s;
      this.velocities[i3 + 1] = Math.abs(Math.sin(a)) * s * 1.1 + rise;
      this.velocities[i3 + 2] = Math.sin(a) * s * 0.45;
      const tint = 0.75 + Math.random() * 0.45;
      this.colors[i3] = Math.min(1, c.r * tint);
      this.colors[i3 + 1] = Math.min(1, c.g * tint);
      this.colors[i3 + 2] = Math.min(1, c.b * tint);
      this.gravity[idx] = grav;
      this.life[idx] = this.maxLife[idx] = lifeBase + Math.random() * lifeBase * 1.2;
    }
    this.markDirty();
  }

  /** Slow, drifting classroom dust / chalk powder. */
  dustPuff(x: number, y: number, z: number, color = 0xe9e4d6, count = 26): void {
    this.burst(x, y, z, color, count, 1.7, { gravity: 2.2, spread: 0.9, rise: 0.5, life: 0.85 });
  }

  /** Tiny upward embers, for auras. */
  embers(x: number, y: number, z: number, color: number, count = 3): void {
    this.burst(x, y, z, color, count, 0.55, { gravity: -1.8, spread: 0.5, rise: 1.4, life: 0.8 });
  }

  // ------------------------------------------------------------ rings
  shockwave(x: number, y: number, z: number, color: number, size = 1, life = 0.5): void {
    const idx = this.ringCursor;
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    const ring = this.rings[idx];
    const material = ring.material as THREE.MeshBasicMaterial;
    material.color.setHex(color);
    material.opacity = 0.9;
    ring.scale.setScalar(size);
    ring.position.set(x, y, z);
    ring.rotation.set(0, 0, 0);
    ring.visible = true;
    this.ringLife[idx] = life;
  }

  /** Ground-facing ring, for shockwaves rolling along the classroom floor. */
  floorRing(x: number, z: number, color: number, size = 1, life = 0.7): void {
    const idx = this.ringCursor;
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    const ring = this.rings[idx];
    const material = ring.material as THREE.MeshBasicMaterial;
    material.color.setHex(color);
    material.opacity = 0.85;
    ring.scale.setScalar(size);
    ring.position.set(x, 0.07, z);
    ring.rotation.set(Math.PI / 2, 0, 0);
    ring.visible = true;
    this.ringLife[idx] = life;
  }

  ringBurst(x: number, y: number, z: number, color: number, size = 1): void {
    this.shockwave(x, y, z + 0.05, color, size * 0.55, 0.38);
    this.shockwave(x, y, z + 0.05, 0xffffff, size * 0.85, 0.5);
    this.shockwave(x, y, z + 0.05, color, size * 1.45, 0.68);
    this.floorRing(x, z + 0.1, color, size * 0.8, 0.7);
  }

  /** Half-sphere blast dome with a wireframe skin — reads as a real 3D blast. */
  dome(x: number, y: number, z: number, color: number, size = 1, life = 0.6): void {
    const group = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(1, 30, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const wire = new THREE.Mesh(
      new THREE.SphereGeometry(1.01, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color,
        wireframe: true,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.03, 6, 44),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    rim.rotation.x = Math.PI / 2;
    group.add(shell, wire, rim);
    group.position.set(x, y, z);
    group.scale.setScalar(size * 0.28);
    group.renderOrder = 4;
    this.addTransient(group, life, 7.5);
  }

  /** Expanding hypnotic rings, staggered over time. */
  hypnoRings(x: number, y: number, z: number, color: number, count = 5): void {
    for (let i = 0; i < count; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.9, 0.02 + Math.random() * 0.02, 6, 48),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? color : 0x9dffd6,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      ring.position.set(x, y, z + (i % 3) * 0.12);
      ring.rotation.set(Math.random() * 0.9 - 0.45, Math.random() * 0.9 - 0.45, Math.random() * Math.PI);
      this.addTransient(ring, 1.1 + i * 0.12, 2.1, undefined, { delay: i * 0.11, spin: 0.6 });
    }
  }

  // ------------------------------------------------------------ auras & lights
  /**
   * Volumetric aura: nested additive shells, billboard halos and an actual
   * point light so it really illuminates the character. NOT auto-added to the
   * scene — the caller owns it (usually the cinematic) so it can follow a fist.
   */
  auraAt(x: number, y: number, z: number, color: number, size = 0.4): THREE.Group {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(size * 0.5, 20, 16),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(size, 22, 16),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.16,
        side: THREE.BackSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    group.add(core, shell);
    group.add(this.glowSprite(color, size * 6.2, 0.34));
    group.add(this.glowSprite(0xffffff, size * 2.6, 0.42));

    const shardMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c0,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const shards: THREE.Mesh[] = [];
    for (let i = 0; i < 12; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.075 + Math.random() * size * 0.05), shardMat);
      const a = (i / 12) * Math.PI * 2;
      const r = size * (1.35 + Math.random() * 0.8);
      shard.position.set(Math.cos(a) * r, (Math.random() - 0.5) * size * 1.8, Math.sin(a) * r * 0.6);
      shard.userData.phase = a;
      shard.userData.radius = r;
      shards.push(shard);
      group.add(shard);
    }
    group.userData.shards = shards;

    const light = new THREE.PointLight(color, 2.4, 5.5, 2);
    group.add(light);
    group.userData.light = light;

    group.position.set(x, y, z);
    group.renderOrder = 8;
    return group;
  }

  /** Animate an aura created with auraAt. */
  animateAura(aura: THREE.Group, t: number, intensity = 1): void {
    const light = aura.userData.light as THREE.PointLight | undefined;
    if (light) light.intensity = (2 + Math.sin(t * 14) * 0.7) * intensity;
    const shards = aura.userData.shards as THREE.Mesh[] | undefined;
    if (shards) {
      for (const shard of shards) {
        const a = (shard.userData.phase as number) + t * 3.4;
        const r = shard.userData.radius as number;
        shard.position.set(Math.cos(a) * r, shard.position.y + Math.sin(t * 9 + a) * 0.002, Math.sin(a) * r * 0.6);
        shard.rotation.x += 0.12;
        shard.rotation.y += 0.18;
      }
    }
    aura.scale.setScalar(0.94 + Math.sin(t * 11) * 0.06 + (intensity - 1) * 0.12);
  }

  /** Free-standing light flare with a decaying intensity. */
  light(x: number, y: number, z: number, color: number, intensity = 6, life = 0.5): void {
    const point = new THREE.PointLight(color, intensity, 8, 2);
    point.position.set(x, y, z);
    this.scene.add(point);
    this.transients.push({
      obj: point,
      life,
      max: life,
      grow: 0,
      hold: true,
      script: (obj, _elapsed, k) => {
        (obj as THREE.PointLight).intensity = intensity * Math.max(0, 1 - k) ** 2;
      },
    });
  }

  // ------------------------------------------------------------ lightning
  private makeBolt(
    from: THREE.Vector3,
    to: THREE.Vector3,
    color: number,
    radius = 0.028,
    branches = 2,
  ): THREE.Group {
    const group = new THREE.Group();
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len < 0.001) return group;
    const n = dir.clone().normalize();
    const ref = Math.abs(n.y) > 0.88 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const ax = new THREE.Vector3().crossVectors(n, ref).normalize();
    const ay = new THREE.Vector3().crossVectors(n, ax).normalize();

    const segs = 11;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const p = from.clone().addScaledVector(dir, f);
      const wob = Math.sin(Math.PI * f) * len * 0.07;
      p.addScaledVector(ax, (Math.random() - 0.5) * wob * 2);
      p.addScaledVector(ay, (Math.random() - 0.5) * wob * 2);
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    group.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, 30, radius, 6, false),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      ),
    );
    group.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, 30, radius * 0.34, 5, false),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      ),
    );

    for (let b = 0; b < branches; b++) {
      const startF = 0.2 + Math.random() * 0.6;
      const start = pts[Math.round(startF * segs)].clone();
      const out = new THREE.Vector3()
        .addScaledVector(ax, Math.random() - 0.5)
        .addScaledVector(ay, Math.random() - 0.5)
        .addScaledVector(n, 0.25 + Math.random() * 0.5)
        .normalize()
        .multiplyScalar(len * (0.18 + Math.random() * 0.24));
      const bpts: THREE.Vector3[] = [start];
      for (let s = 1; s <= 3; s++) {
        const p = start.clone().addScaledVector(out, s / 3);
        p.addScaledVector(ax, (Math.random() - 0.5) * len * 0.05);
        p.addScaledVector(ay, (Math.random() - 0.5) * len * 0.05);
        bpts.push(p);
      }
      const bcurve = new THREE.CatmullRomCurve3(bpts);
      group.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(bcurve, 12, radius * 0.55, 5, false),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.8,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          }),
        ),
      );
    }
    group.add(this.glowSprite(color, len * 0.55, 0.4));
    return group;
  }

  /** A single jagged 3D arc that cleans itself up. */
  bolt(from: THREE.Vector3, to: THREE.Vector3, color: number, radius = 0.028, branches = 2, life = 0.22): THREE.Group {
    const group = this.makeBolt(from, to, color, radius, branches);
    this.scene.add(group);
    this.transients.push({
      obj: group,
      life,
      max: life,
      grow: 0,
      hold: true,
      script: (obj, _elapsed, k) => {
        obj.scale.setScalar(1 + k * 0.06);
        const fade = 1 - k;
        obj.traverse((child) => {
          const mat = (child as THREE.Mesh).material as THREE.Material | undefined;
          if (mat && 'opacity' in mat) {
            const base = (mat.userData.baseOpacity as number | undefined) ?? 1;
            (mat as THREE.MeshBasicMaterial).opacity = base * fade;
          }
        });
      },
    });
    return group;
  }

  /** Electric cage: arcs criss-crossing a body plus a grounding ring. */
  cage(x: number, y: number, z: number, radius: number, color: number): void {
    const group = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const from = new THREE.Vector3(
        x + (Math.random() - 0.5) * radius * 1.7,
        y + (Math.random() - 0.5) * radius * 1.9,
        z + (Math.random() - 0.5) * radius * 0.7,
      );
      const to = new THREE.Vector3(
        x + (Math.random() - 0.5) * radius * 1.7,
        y + (Math.random() - 0.5) * radius * 1.9,
        z + (Math.random() - 0.5) * radius * 0.7,
      );
      group.add(this.makeBolt(from, to, color, 0.016, 1));
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const from = new THREE.Vector3(x + Math.cos(a) * radius * 0.9, y + radius * 0.9, z + Math.sin(a) * radius * 0.35);
      const to = new THREE.Vector3(x + Math.cos(a) * radius * 0.5, y - radius * 1.15, z + Math.sin(a) * radius * 0.2);
      group.add(this.makeBolt(from, to, color, 0.011, 0));
    }
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.1, 0.022, 6, 40),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y - radius * 1.1, z);
    group.add(ring);
    group.add(this.glowSprite(color, radius * 3.2, 0.24));
    this.addTransient(group, 0.42, 0.6);
  }

  /** Classic crackling arcs around a point (chest sparks, hand discharge). */
  electricArcs(x: number, y: number, z: number, color: number): void {
    const group = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const from = new THREE.Vector3(x + (Math.random() - 0.5) * 0.5, y + (Math.random() - 0.5) * 0.5, z + 0.25);
      const to = new THREE.Vector3(
        from.x + (Math.random() - 0.5) * 0.6,
        from.y + (Math.random() - 0.5) * 0.6,
        from.z + (Math.random() - 0.5) * 0.4,
      );
      group.add(this.makeBolt(from, to, color, 0.012, 1));
    }
    this.addTransient(group, 0.3, 1.05);
  }

  /** Fist-mounted pressure cone for a slow-motion wind-up. */
  shockCone(x: number, y: number, z: number, dir: number, color: number): void {
    const group = new THREE.Group();
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 0.85, 22, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    cone.rotation.z = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    const wire = new THREE.Mesh(
      new THREE.ConeGeometry(0.35, 0.86, 12, 2, true),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        wireframe: true,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    wire.rotation.z = cone.rotation.z;
    group.add(cone, wire);
    group.position.set(x, y, z);
    this.addTransient(group, 0.42, 2.4);
  }

  // ------------------------------------------------------------ comic pieces
  /** KUDOS-style comic star: two rotated star plates, rays and glow. */
  comicStar(x: number, y: number, z: number, color: number): void {
    const group = new THREE.Group();
    const star = (spikes: number, inner: number, outer: number): THREE.Shape => {
      const shape = new THREE.Shape();
      for (let i = 0; i < spikes * 2; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      }
      shape.closePath();
      return shape;
    };
    const outer = new THREE.Mesh(
      new THREE.ShapeGeometry(star(9, 0.42, 1.05)),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const inner = new THREE.Mesh(
      new THREE.ShapeGeometry(star(9, 0.24, 0.6)),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    inner.position.z = 0.01;
    group.add(outer, inner);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const ray = new THREE.Mesh(
        new THREE.PlaneGeometry(0.05, 0.5 + Math.random() * 0.6),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      ray.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, -0.01);
      ray.rotation.z = a - Math.PI / 2;
      group.add(ray);
    }
    group.add(this.glowSprite(color, 3.4, 0.55));
    group.position.set(x, y, z + 0.6);
    group.rotation.z = Math.random() * Math.PI;
    group.renderOrder = 6;
    this.addTransient(group, 0.62, 1.4, undefined, { spin: 0.35 });
  }

  /** Radiating comic speed lines. */
  speedLines(x: number, y: number, z: number, color: number, count = 22): void {
    const group = new THREE.Group();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.2;
      const len = 0.55 + Math.random() * 1.1;
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(0.032, len),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      streak.position.set(Math.cos(a) * (0.72 + len * 0.5), Math.sin(a) * (0.72 + len * 0.5), 0);
      streak.rotation.z = a - Math.PI / 2;
      group.add(streak);
    }
    group.position.set(x, y, z + 0.75);
    this.addTransient(group, 0.4, 1.9);
  }

  /** Golden motion streaks trailing a leaping fighter. */
  speedStreak(x: number, y: number, z: number, dir: number, color: number, count = 5): void {
    const group = new THREE.Group();
    for (let i = 0; i < count; i++) {
      const len = 0.7 + Math.random() * 1.5;
      const streak = new THREE.Mesh(
        new THREE.PlaneGeometry(len, 0.028 + Math.random() * 0.03),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.55 + Math.random() * 0.35,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      streak.position.set(-dir * len * 0.5, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.4);
      group.add(streak);
    }
    group.position.set(x, y, z);
    this.addTransient(group, 0.26, 0, new THREE.Vector3(-dir * 3.4, 0, 0));
  }

  /** Red comic rays, for Sunitha's rage. */
  rageRays(x: number, y: number, z: number, color: number): void {
    const group = new THREE.Group();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const ray = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.9, 0.02),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      ray.position.set(Math.cos(a) * 0.5, Math.sin(a) * 0.5, 0);
      ray.rotation.z = a - Math.PI / 2;
      group.add(ray);
    }
    group.position.set(x, y, z + 0.3);
    this.addTransient(group, 0.62, 2.4, undefined, { spin: 0.4 });
  }

  /** Phone-ring pulses. */
  phoneWaves(x: number, y: number, z: number, color: number): void {
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.02, 6, 30),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      ring.position.set(x, y, z + 0.4);
      ring.scale.setScalar(1 + i * 0.45);
      this.addTransient(ring, 0.55 + i * 0.12, 1.8, undefined, { delay: i * 0.08 });
    }
  }

  /** Soap bubbles, for King Swami's brainwash. */
  bubbles(x: number, y: number, z: number): void {
    for (let i = 0; i < 16; i++) {
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(0.05 + Math.random() * 0.11, 10, 8),
        new THREE.MeshBasicMaterial({
          color: 0xbfe8ff,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      bubble.position.set(
        x + (Math.random() - 0.5) * 1.7,
        y + (Math.random() - 0.5) * 0.7,
        z + 0.15 + Math.random() * 0.7,
      );
      this.addTransient(bubble, 1.1 + Math.random() * 0.8, 1.02, new THREE.Vector3(0, 0.6 + Math.random() * 0.5, 0));
    }
  }

  /** Iridescent rising bubbles with a soft highlight. */
  iridescentBubbles(x: number, y: number, z: number, count = 14): void {
    const colors = [0xa8e6ff, 0xd2b6ff, 0xa5ffd8, 0xfff0b8];
    for (let i = 0; i < count; i++) {
      const r = 0.05 + Math.random() * 0.1;
      const group = new THREE.Group();
      const bubble = new THREE.Mesh(
        new THREE.SphereGeometry(r, 12, 10),
        new THREE.MeshBasicMaterial({
          color: colors[i % colors.length],
          transparent: true,
          opacity: 0.32,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      const shine = this.glowSprite(0xffffff, r * 4, 0.5);
      group.add(bubble, shine);
      group.position.set(
        x + (Math.random() - 0.5) * 1.9,
        y + (Math.random() - 0.5) * 0.9,
        z + 0.1 + Math.random() * 0.8,
      );
      this.addTransient(group, 1.3 + Math.random(), 0.15, new THREE.Vector3(0, 0.55 + Math.random() * 0.6, 0));
    }
  }

  /** Quick double slash for heavy normal hits. */
  cross(x: number, y: number, z: number, color: number): void {
    for (const rot of [0.62, -0.48]) {
      const slash = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.12),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      slash.position.set(x, y, z + 0.5);
      slash.rotation.z = rot;
      this.addTransient(slash, 0.22, 2.0);
    }
  }

  // ------------------------------------------------------------ 3D text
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
    canvas.width = 2048;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const fontSize = message.length > 20 ? 132 : message.length > 14 ? 168 : message.length > 9 ? 210 : 250;
      const font = `900 ${fontSize}px Impact, "Arial Black", "Haettenschweiler", sans-serif`;
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const maxW = canvas.width - 140;
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;

      // Comic sunburst behind the letters.
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 24; i++) {
        ctx.rotate((Math.PI * 2) / 24);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-26, -canvas.height * 0.95);
        ctx.lineTo(26, -canvas.height * 0.95);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
        ctx.fill();
      }
      ctx.restore();

      // Chromatic split for glitched callouts.
      if (glitch) {
        ctx.font = font;
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = '#00e0ff';
        ctx.fillText(message, cx - 9, cy, maxW);
        ctx.fillStyle = '#ff2d95';
        ctx.fillText(message, cx + 9, cy, maxW);
        ctx.globalAlpha = 1;
      }

      // Hard extrusion layers.
      for (let d = 16; d >= 1; d--) {
        ctx.fillStyle = d > 10 ? '#0b0705' : strokeHex;
        ctx.fillText(message, cx + d * 1.5, cy + d * 1.7, maxW);
      }

      // Outer ink outline.
      ctx.lineJoin = 'round';
      ctx.lineWidth = 26;
      ctx.strokeStyle = strokeHex;
      ctx.strokeText(message, cx, cy, maxW);

      // Glowing rim.
      ctx.save();
      ctx.shadowColor = colorHex;
      ctx.shadowBlur = 46;
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(message, cx, cy, maxW);
      ctx.restore();

      // Gradient face.
      ctx.font = font;
      const grad = ctx.createLinearGradient(0, 60, 0, 440);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, colorHex);
      grad.addColorStop(0.72, colorHex);
      grad.addColorStop(1, strokeHex);
      ctx.fillStyle = grad;
      ctx.fillText(message, cx, cy, maxW);

      // Specular sweep.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height * 0.42);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillText(message, cx, cy, maxW);
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldWidth, worldWidth * 0.25), mat);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 20;
    mesh.scale.setScalar(0.15);
    this.scene.add(mesh);
    this.transients.push({
      obj: mesh,
      life,
      max: life,
      grow: 0,
      baseScale: 1,
      glitch,
      hold: true,
      script: (obj, elapsed, k) => {
        const pop = Math.min(1, elapsed / 0.16);
        const overshoot = 1 + Math.sin(pop * Math.PI) * 0.3;
        const settle = 0.25 + 0.75 * pop;
        const breathe = 1 + Math.sin(elapsed * 7) * 0.02;
        obj.scale.setScalar(Math.max(0.001, settle * overshoot * breathe));
        if (glitch && Math.random() < 0.55) {
          obj.position.x = x + (Math.random() - 0.5) * 0.16;
          obj.rotation.z = (Math.random() - 0.5) * 0.07;
          ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.random() * 0.45;
        } else if (glitch) {
          obj.position.x = x;
          ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1;
        }
        if (k > 0.82) {
          ((obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - k) / 0.18);
        }
      },
    });
  }

  // ------------------------------------------------------------ transient plumbing
  private addTransient(
    obj: THREE.Object3D,
    life: number,
    grow: number,
    vel?: THREE.Vector3,
    extra: Partial<Transient> = {},
  ): void {
    obj.traverse((child) => {
      const node = child as THREE.Mesh;
      if (!node.material) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (m.userData.baseOpacity === undefined && 'opacity' in m) {
          m.userData.baseOpacity = (m as THREE.MeshBasicMaterial).opacity;
        }
      }
    });
    if (extra.delay) obj.visible = false;
    this.transients.push({ obj, life, max: life, grow, vel, ...extra });
    if (!this.transients[this.transients.length - 1].obj.parent) this.scene.add(obj);
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      const anyChild = child as unknown as { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
      anyChild.geometry?.dispose();
      const mat = anyChild.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
  }

  // ------------------------------------------------------------ DOM bits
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
    const existing = this.overlayTimers.get(name);
    if (existing) window.clearTimeout(existing);
    this.layer.classList.add(name);
    const id = window.setTimeout(() => {
      this.layer.classList.remove(name);
      this.overlayTimers.delete(name);
    }, ms);
    this.overlayTimers.set(name, id);
  }

  /** Stop a running overlay early (used when a cinematic is aborted). */
  clearOverlay(name: 'rage' | 'glitch' | 'brainwash'): void {
    const id = this.overlayTimers.get(name);
    if (id) window.clearTimeout(id);
    this.overlayTimers.delete(name);
    this.layer.classList.remove(name);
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
    for (const t of this.transients) {
      this.scene.remove(t.obj);
      this.disposeObject(t.obj);
    }
    this.transients = [];
    this.layer.querySelectorAll('.pop-text, .super-text').forEach((el) => el.remove());
  }

  // ------------------------------------------------------------ frame update
  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) {
        this.positions[i3 + 1] = -999;
        continue;
      }
      this.velocities[i3 + 1] -= this.gravity[i] * dt;
      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
      const fade = this.life[i] / this.maxLife[i];
      const c = 0.35 + fade * 0.65;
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
      const tr = this.transients[i];
      if (tr.delay && tr.delay > 0) {
        tr.delay -= dt;
        if (tr.delay > 0) continue;
        tr.obj.visible = true;
      }
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.obj);
        this.disposeObject(tr.obj);
        this.transients.splice(i, 1);
        continue;
      }
      const elapsed = tr.max - tr.life;
      const k = 1 - tr.life / tr.max;
      if (tr.script) tr.script(tr.obj, elapsed, Math.min(1, k));
      else if (tr.baseScale !== undefined) {
        const pop = Math.min(1, elapsed / 0.14);
        const overshoot = 1 + Math.sin(pop * Math.PI) * 0.28;
        tr.obj.scale.setScalar(tr.baseScale * (0.25 + 0.75 * pop) * overshoot);
        if (tr.glitch) {
          tr.obj.position.x += (Math.random() - 0.5) * 0.08;
          tr.obj.rotation.z = (Math.random() - 0.5) * 0.06;
        }
      } else {
        tr.obj.scale.multiplyScalar(1 + tr.grow * dt);
      }
      if (tr.spin) tr.obj.rotation.z += tr.spin * dt;
      if (tr.vel) tr.obj.position.addScaledVector(tr.vel, dt);
      if (!tr.hold) {
        const opacity = Math.max(0, tr.life / tr.max);
        tr.obj.traverse((child) => {
          const node = child as THREE.Mesh;
          const mats = node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : [];
          for (const mat of mats) {
            if (!('opacity' in mat) || !mat.transparent) continue;
            const base = (mat.userData.baseOpacity as number | undefined) ?? 0.95;
            (mat as THREE.MeshBasicMaterial).opacity = base * opacity;
          }
        });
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
