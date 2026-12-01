import * as THREE from 'three';
import type { CharacterDef } from '../game/types';
import type { Fighter } from '../game/fight';
import { CHARACTERS } from '../game/roster';

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  mats: THREE.MeshStandardMaterial[];
  props: Record<string, THREE.Object3D>;
  def: CharacterDef;
  hop: number;
}

const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);
const sphere = (r: number, a = 14, b = 10): THREE.SphereGeometry => new THREE.SphereGeometry(r, a, b);

/**
 * Portrait faces live in public/portraits. They are produced by
 * `npm run portraits` from the reference photos (or the illustrated stand-ins)
 * and mapped onto a curved plate on each 3D head.
 */
const faceTextures = new Map<string, THREE.Texture>();

export async function preloadFaces(): Promise<void> {
  const loader = new THREE.TextureLoader();
  await Promise.all(
    CHARACTERS.map(
      (def) =>
        new Promise<void>((resolve) => {
          loader.load(
            `${import.meta.env.BASE_URL}portraits/${def.id}-head.webp`,
            (tex) => {
              tex.colorSpace = THREE.SRGBColorSpace;
              tex.anisotropy = 4;
              faceTextures.set(def.id, tex);
              resolve();
            },
            undefined,
            () => resolve(),
          );
        }),
    ),
  );
}

/**
 * Builds a stylised low-poly teacher out of primitives with a real joint
 * hierarchy (hips -> torso -> arms/head, hips -> legs). No external models,
 * so every character can be posed procedurally.
 */
export function buildCharacter(def: CharacterDef): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const mats: THREE.MeshStandardMaterial[] = [];
  const mk = (color: number, rough = 0.78, metal = 0.04): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    mats.push(m);
    return m;
  };

  const p = def.palette;
  const skin = mk(p.skin, 0.86);
  const shirt = mk(p.shirt, 0.84);
  const sleeve = p.vest ? mk(p.shirt2 ?? p.shirt, 0.84) : shirt;
  const vest = p.vest ? mk(p.vest, 0.8) : shirt;
  const pants = mk(p.pants, 0.88);
  const hairMat = mk(p.hair, 0.62);
  const shoeMat = mk(p.shoe, 0.6);
  const accentMat = mk(p.accent, 0.5, 0.35);
  const white = mk(0xffffff, 0.45);
  const dark = mk(0x241d1b, 0.4);
  const lipMat = mk(0x8a4438, 0.7);
  const redBindi = mk(0xcf1f16, 0.5);

  const add = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // ------------------------------------------------------------ pelvis + legs
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  body.add(hips);
  const pelvis = add(hips, new THREE.CylinderGeometry(0.17, 0.168, 0.27, 20), pants, 0, 0, 0);
  pelvis.scale.z = 0.76;

  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.05, 0);
    hips.add(hip);
    const thigh = add(hip, new THREE.CapsuleGeometry(0.088, 0.3, 6, 14), pants, 0, -0.19, 0);
    thigh.scale.z = 0.92;
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);
    const calf = add(knee, new THREE.CapsuleGeometry(0.072, 0.3, 6, 14), pants, 0, -0.19, 0);
    calf.scale.z = 0.9;
    add(knee, new THREE.CylinderGeometry(0.083, 0.076, 0.07, 12), pants, 0, -0.36, 0);
    const shoe = add(knee, new THREE.CapsuleGeometry(0.062, 0.15, 6, 12), shoeMat, 0, -0.435, 0.075);
    shoe.rotation.x = Math.PI / 2;
    shoe.scale.set(1.1, 1, 0.85);
    add(knee, new THREE.BoxGeometry(0.135, 0.032, 0.25), mk(0xece3d1, 0.72), 0, -0.468, 0.075);
    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // ------------------------------------------------------------ torso
  const torso = new THREE.Group();
  torso.position.y = 0.11;
  hips.add(torso);
  const chest = add(torso, new THREE.CylinderGeometry(0.225, 0.178, 0.56, 22), vest, 0, 0.31, 0);
  chest.scale.z = 0.64;
  const yoke = add(torso, new THREE.SphereGeometry(0.2, 22, 14), vest, 0, 0.53, 0);
  yoke.scale.set(1.08, 0.56, 0.68);
  for (const sx of [-1, 1]) {
    const shoulder = add(torso, new THREE.SphereGeometry(0.095, 16, 12), vest, sx * 0.182, 0.5, 0);
    shoulder.scale.set(1.02, 0.68, 0.72);
  }
  const hem = add(torso, new THREE.CylinderGeometry(0.205, 0.232, 0.17, 22), vest, 0, 0.03, 0);
  hem.scale.z = 0.7;

  if (def.features.vest) {
    // open collar + light shirt triangle
    add(torso, box(0.2, 0.3, 0.05), sleeve, 0, 0.44, 0.13);
    add(torso, box(0.16, 0.16, 0.03), shirt, 0, 0.5, 0.16);
    add(torso, box(0.05, 0.05, 0.02), accentMat, 0.14, 0.16, 0.15);
  } else {
    add(torso, box(0.085, 0.055, 0.02), skin, 0, 0.548, 0.118);
    add(torso, box(0.12, 0.32, 0.02), mk(0xf0efe9, 0.7), 0, 0.25, 0.126);
    for (let i = 0; i < 3; i++) add(torso, sphere(0.016, 8, 6), mk(0xdcdcd6, 0.4), 0, 0.14 + i * 0.12, 0.136);
    // shirt pocket
    add(torso, box(0.095, 0.085, 0.018), mk(0xf4f3ee, 0.7), 0.115, 0.33, 0.124);
  }

  // ------------------------------------------------------------ arms
  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.245, 0.47, 0);
    torso.add(shoulder);
    const upper = add(shoulder, new THREE.CapsuleGeometry(0.062, 0.19, 6, 12), sleeve, 0, -0.135, 0);
    upper.scale.z = 0.95;
    add(shoulder, new THREE.CylinderGeometry(0.071, 0.066, 0.06, 12), sleeve, 0, -0.255, 0);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);
    const fore = add(elbow, new THREE.CapsuleGeometry(0.05, 0.185, 6, 12), skin, 0, -0.125, 0);
    fore.scale.z = 0.92;
    const hand = add(elbow, new THREE.SphereGeometry(0.062, 12, 10), skin, 0, -0.265, 0.008);
    hand.scale.set(0.95, 1.12, 0.72);
    add(elbow, new THREE.SphereGeometry(0.024, 8, 6), skin, side * -0.048, -0.242, 0.028);
    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // ------------------------------------------------------------ head
  const neck = new THREE.Group();
  neck.position.y = 0.58;
  torso.add(neck);
  const neckMesh = add(neck, new THREE.CylinderGeometry(0.083, 0.112, 0.11, 14), skin, 0, 0.055, 0);
  neckMesh.scale.z = 0.92;
  const head = new THREE.Group();
  head.position.y = 0.315;
  neck.add(head);

  const skull = add(head, sphere(0.2, 26, 20), skin);
  skull.scale.set(0.72, 0.88, 0.62);

  // ears
  add(head, sphere(0.032, 8, 6), skin, -0.195, -0.01, 0);
  add(head, sphere(0.032, 8, 6), skin, 0.195, -0.01, 0);

  // eyes
  for (const sx of [-1, 1]) {
    const eye = add(head, sphere(0.047, 10, 8), white, sx * 0.073, 0.03, 0.165);
    eye.scale.set(1, 1, 0.6);
    add(head, sphere(0.023, 8, 6), dark, sx * 0.076, 0.03, 0.196);
    add(head, box(0.095, 0.016, 0.014), hairMat, sx * 0.075, 0.088, 0.178);
  }
  // nose, mouth, brows
  const nose = add(head, new THREE.ConeGeometry(0.036, 0.07, 7), skin, 0, -0.002, 0.2);
  nose.rotation.x = Math.PI / 2;
  add(head, box(0.078, 0.022, 0.02), lipMat, 0, -0.078, 0.19);
  if (def.features.bindi) add(head, sphere(0.021, 8, 6), redBindi, 0, 0.1, 0.182);

      // hair: a full cap that frames the photo face without covering it
  const cap = add(head, sphere(0.2, 26, 18), hairMat, 0, 0.03, -0.055);
  cap.scale.set(0.99, 1.0, 0.9);
  cap.geometry = new THREE.SphereGeometry(0.2, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.58);
  add(head, sphere(0.17, 16, 12), hairMat, 0, -0.01, -0.075).scale.set(0.94, 1.0, 0.86);

  if (def.features.bun) {
    add(head, sphere(0.1, 12, 10), hairMat, 0, 0.02, -0.22);
    add(head, sphere(0.055, 10, 8), hairMat, 0.02, 0.15, -0.14);
  }
  if (def.features.ponytail) {
    const tail = add(head, new THREE.CylinderGeometry(0.055, 0.028, 0.42, 8), hairMat, 0, -0.2, -0.19);
    tail.rotation.x = -0.35;
    add(head, sphere(0.085, 10, 8), hairMat, 0, -0.02, -0.21);
  }
  if (def.features.longHair) {
    add(head, box(0.11, 0.5, 0.17), hairMat, -0.185, -0.16, -0.06);
    add(head, box(0.11, 0.5, 0.17), hairMat, 0.185, -0.16, -0.06);
    add(head, box(0.26, 0.46, 0.14), hairMat, 0, -0.2, -0.16);
  }
  if (def.features.moustache) {
    add(head, box(0.14, 0.032, 0.035), hairMat, 0, -0.045, 0.185);
    add(head, box(0.05, 0.026, 0.03), hairMat, -0.075, -0.04, 0.18);
    add(head, box(0.05, 0.026, 0.03), hairMat, 0.075, -0.04, 0.18);
  }
  if (def.features.beard) {
    const beard = add(head, sphere(0.155, 14, 12), hairMat, 0, -0.115, 0.04);
    beard.scale.set(0.95, 0.9, 0.85);
    add(head, box(0.15, 0.035, 0.04), hairMat, 0, -0.038, 0.19);
    add(head, box(0.07, 0.045, 0.03), hairMat, 0, -0.06, 0.195);
  }
  if (def.features.glasses) {
    const frameMat = mk(0x2c2a2e, 0.35, 0.6);
    for (const sx of [-1, 1]) {
      const rim = add(head, new THREE.TorusGeometry(0.058, 0.009, 8, 18), frameMat, sx * 0.075, 0.03, 0.19);
      rim.rotation.y = 0;
      add(head, box(0.02, 0.012, 0.02), frameMat, sx * 0.145, 0.03, 0.16);
    }
    add(head, box(0.05, 0.012, 0.012), frameMat, 0, 0.032, 0.196);
  }

  // watch on the left wrist (a reference-photo detail)
  add(armL.elbow, new THREE.CylinderGeometry(0.055, 0.055, 0.045, 12), metalMatLike(mk), 0, -0.205, 0);
  for (const elbow of [armL.elbow, armR.elbow]) {
    add(elbow, box(0.132, 0.055, 0.145), sleeve, 0, 0.005, 0);
  }

  // ------------------------------------------------------------ tailoring
  // Shared staff uniform, then a personal twist for each teacher.
  for (const sx of [-1, 1]) {
    const collar = add(torso, box(0.07, 0.06, 0.022), shirt, sx * 0.048, 0.562, 0.118);
    collar.rotation.z = sx * 0.34;
    collar.rotation.y = sx * 0.18;
  }
  const belt = add(hips, new THREE.CylinderGeometry(0.183, 0.183, 0.058, 20), mk(0x4a352a, 0.62), 0, 0.035, 0);
  belt.scale.z = 0.76;
  add(hips, box(0.06, 0.04, 0.02), mk(0xc9a227, 0.35, 0.7), 0, 0.035, 0.148);

  if (def.id === 'roy') {
    // black-and-white sneakers, gold KUDOS pin
    for (const leg of [legL, legR]) {
      add(leg.knee, box(0.028, 0.055, 0.14), mk(0x111111, 0.55), 0.078, -0.435, 0.1);
      add(leg.knee, box(0.028, 0.055, 0.14), mk(0x111111, 0.55), -0.078, -0.435, 0.1);
    }
    add(torso, box(0.042, 0.042, 0.016), accentMat, -0.12, 0.36, 0.128);
  }

  if (def.id === 'rajan') {
    // staff lanyard and ID card
    const strap = mk(0x2b5fa8, 0.6);
    for (const sx of [-1, 1]) {
      const cord = add(torso, box(0.016, 0.4, 0.014), strap, sx * 0.072, 0.33, 0.131);
      cord.rotation.z = sx * 0.07;
    }
    add(torso, box(0.1, 0.125, 0.016), white, 0, 0.14, 0.135);
    add(torso, box(0.075, 0.024, 0.006), mk(0x2b5fa8, 0.5), 0, 0.175, 0.145);
    add(torso, box(0.052, 0.045, 0.006), mk(0xd8d4c4, 0.7), 0, 0.12, 0.145);
  }

  if (def.id === 'sunitha') {
    // red dupatta over the shoulder
    const cloth = mk(0xd8322a, 0.8);
    add(torso, box(0.25, 0.05, 0.055), cloth, -0.03, 0.545, 0.028);
    const drape = add(torso, box(0.12, 0.62, 0.045), cloth, -0.15, 0.26, 0.035);
    drape.rotation.z = 0.12;
    add(torso, box(0.13, 0.06, 0.05), cloth, -0.165, -0.03, 0.045);
  }

  if (def.id === 'valli') {
    // pearl necklace and a thin gold chain
    const pearl = mk(0xf7f4ea, 0.3, 0.25);
    for (let i = 0; i < 7; i++) {
      const a = -0.85 + i * 0.283;
      add(torso, sphere(0.0145, 8, 6), pearl, Math.sin(a) * 0.085, 0.5 - Math.cos(a) * 0.05, 0.126);
    }
    add(torso, box(0.018, 0.018, 0.01), accentMat, 0, 0.462, 0.13);
  }

  if (def.id === 'swami') {
    // royal gold trim on the sherwani, plus a shoulder shawl
    const gold = mk(0xffcf3f, 0.3, 0.75);
    const trim = add(torso, new THREE.CylinderGeometry(0.205, 0.178, 0.05, 20), gold, 0, 0.06, 0);
    trim.scale.z = 0.68;
    add(torso, box(0.045, 0.5, 0.02), gold, 0, 0.31, 0.11);
    const shawl = add(torso, new THREE.CylinderGeometry(0.215, 0.24, 0.13, 20), mk(0x8b1f4b, 0.75), 0, 0.54, 0);
    shawl.scale.z = 0.72;
    shawl.rotation.z = 0.03;
  }

  // Photo face shell: a sculpted, lit surface (dome, brow, nose, cheeks, chin)
  // carrying the portrait, so each head is a model rather than a flat sticker.
  const faceTex = faceTextures.get(def.id);
  if (faceTex) {
    head.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      // the portrait already carries eyes, nose, mouth and ears
      if (obj.position.z > 0.15) mesh.visible = false;
      if (Math.abs(Math.abs(obj.position.x) - 0.195) < 0.012 && Math.abs(obj.position.z) < 0.01) mesh.visible = false;
    });
    // The portrait is wrapped over a real skull shell: it covers ~220° from ear
    // to ear, so the head keeps a face from three-quarter and profile views
    // instead of being a flat card. A nose/cheek/jaw relief is pushed outward.
    const R = 0.205;
    const ARC = Math.PI * 0.61;
    const faceGeo = new THREE.SphereGeometry(R, 44, 36, Math.PI / 2 - ARC, ARC * 2, Math.PI * 0.16, Math.PI * 0.74);
    const posAttr = faceGeo.getAttribute('position') as THREE.BufferAttribute;
    const gauss = (a: number, b: number): number => Math.exp(-(a * a + b * b));
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const nx = x / R;
      const ny = y / R;
      const front = Math.max(0, z / R);
      const relief =
        0.03 * gauss(nx / 0.14, (ny + 0.16) / 0.28) +
        0.018 * gauss(nx / 0.44, (ny - 0.02) / 0.32) +
        0.026 * gauss(nx / 0.3, (ny + 0.6) / 0.26) +
        0.012 * gauss((Math.abs(nx) - 0.5) / 0.22, (ny - 0.28) / 0.16);
      const push = 1 + (relief * front) / R;
      posAttr.setXYZ(i, x * push, y * push, z * push);
    }
    faceGeo.computeVertexNormals();
    faceGeo.scale(0.95, 1.0, 0.95);
    const shell = new THREE.Mesh(
      faceGeo,
      new THREE.MeshStandardMaterial({
        map: faceTex,
        emissiveMap: faceTex,
        emissive: new THREE.Color(0x242424),
        roughness: 0.95,
        metalness: 0,
        transparent: true,
        alphaTest: 0.02,
        depthWrite: false,
      }),
    );
    shell.position.set(0, 0.0, 0.0);
    shell.renderOrder = 2;
    shell.castShadow = false;
    head.add(shell);
  }

  // Signature props: each teacher brings their own toy to the ring.
  const props: Record<string, THREE.Object3D> = {};
  const glow = (color: number, opacity = 1): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });

  if (def.id === 'roy') {
    const gauntlet = new THREE.Group();
    gauntlet.add(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 8, 18), mk(0xffd23f, 0.32, 0.55)));
    gauntlet.add(new THREE.Mesh(sphere(0.075, 12, 10), glow(0xfff0a0)));
    gauntlet.position.set(0, -0.265, 0.03);
    armR.elbow.add(gauntlet);
    gauntlet.visible = false;
    props.gauntlet = gauntlet;
  }
  if (def.id === 'rajan') {
    const orbs = new THREE.Group();
    for (const sx of [-1, 1]) {
      const orb = new THREE.Mesh(sphere(0.055, 10, 8), glow(0x9fe8ff));
      orb.position.set(sx * 0.36, 0.25, 0.15);
      orbs.add(orb);
    }
    torso.add(orbs);
    orbs.visible = false;
    props.orbs = orbs;
  }
  if (def.id === 'sunitha') {
    const mega = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 12, 1, true), mk(0xe8e2d2, 0.55, 0.25));
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = 0.1;
    mega.add(cone);
    const handle = new THREE.Mesh(box(0.035, 0.11, 0.035), mk(0x2a2a2a, 0.6));
    handle.position.set(0, -0.06, 0.02);
    mega.add(handle);
    mega.position.set(0, -0.265, 0.02);
    armL.elbow.add(mega);
    mega.visible = false;
    props.megaphone = mega;
    // small gold earrings, straight from the reference photo
    add(head, sphere(0.017, 8, 6), mk(0xffd76a, 0.35, 0.6), -0.2, -0.085, 0);
    add(head, sphere(0.017, 8, 6), mk(0xffd76a, 0.35, 0.6), 0.2, -0.085, 0);
  }
  if (def.id === 'valli') {
    const phone = new THREE.Group();
    phone.add(new THREE.Mesh(box(0.055, 0.11, 0.018), mk(0x1b1b22, 0.4, 0.55)));
    const screen = new THREE.Mesh(box(0.045, 0.085, 0.004), glow(0x8effc0));
    screen.position.z = 0.011;
    phone.add(screen);
    phone.position.set(0, -0.275, 0.05);
    phone.rotation.x = -0.4;
    armR.elbow.add(phone);
    phone.visible = false;
    props.phone = phone;
  }
  if (def.id === 'swami') {
    const crown = new THREE.Group();
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.026, 8, 20), mk(0xffcf3f, 0.3, 0.75));
    band.rotation.x = Math.PI / 2;
    crown.add(band);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.1, 6), mk(0xffcf3f, 0.3, 0.75));
      spike.position.set(Math.cos(a) * 0.16, 0.05, Math.sin(a) * 0.16);
      crown.add(spike);
    }
    crown.position.set(0, 0.2, -0.015);
    head.add(crown);
    props.crown = crown;

    const staff = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 1.15, 8), mk(0x4a2f18, 0.7));
    rod.position.y = -0.1;
    staff.add(rod);
    const orb = new THREE.Mesh(sphere(0.09, 12, 10), glow(0xb388ff));
    orb.position.y = 0.52;
    staff.add(orb);
    staff.position.set(0, -0.265, 0.04);
    armL.elbow.add(staff);
    staff.visible = false;
    props.staff = staff;
  }

  root.scale.setScalar(def.scale);
  return {
    root,
    body,
    hips,
    torso,
    head,
    armL: armL.shoulder,
    armR: armR.shoulder,
    elbowL: armL.elbow,
    elbowR: armR.elbow,
    legL: legL.hip,
    legR: legR.hip,
    kneeL: legL.knee,
    kneeR: legR.knee,
    mats,
    props,
    def,
    hop: 0,
  };
}

function metalMatLike(mk: (c: number, r?: number, m?: number) => THREE.MeshStandardMaterial): THREE.Material {
  return mk(0x8f959c, 0.35, 0.75);
}

type Pose = {
  hipY: number;
  bodyX: number;
  bodyZ: number;
  torsoX: number;
  torsoY: number;
  torsoZ: number;
  headX: number;
  headY: number;
  headZ: number;
  armLX: number;
  armLZ: number;
  armLY: number;
  elbowL: number;
  armRX: number;
  armRZ: number;
  armRY: number;
  elbowR: number;
  legLX: number;
  legRX: number;
  kneeL: number;
  kneeR: number;
  hop: number;
};

/**
 * Procedural pose animation. Every state writes a target pose and the rig
 * eases toward it, which gives cross-fade style blending between states.
 */
export function animateRig(rig: Rig, f: Fighter, time: number, dt: number): void {
  const bob = f.def.style.bob;
  const sway = f.def.style.sway;
  const anim = time;

  const pose: Pose = {
    hipY: 0.95,
    bodyX: 0,
    bodyZ: 0,
    torsoX: 0.03,
    torsoY: 0,
    torsoZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    armLX: 0.04,
    armLZ: -0.18,
    armLY: 0,
    elbowL: -0.38,
    armRX: 0.04,
    armRZ: 0.18,
    armRY: 0,
    elbowR: -0.38,
    legLX: 0.03,
    legRX: -0.03,
    kneeL: 0.05,
    kneeR: 0.05,
    hop: 0,
  };

  switch (f.state) {
    case 'idle': {
      const b = Math.sin(anim * 2.35);
      const b2 = Math.sin(anim * 1.15);
      pose.hipY = 0.95 + b * 0.013 * bob;
      pose.torsoX = 0.03 + b * 0.022;
      pose.torsoY = b2 * 0.13 * sway;
      pose.torsoZ = b * 0.02;
      pose.headY = -pose.torsoY * 0.55;
      pose.headZ = b * 0.02;
      pose.armLX = 0.05 + b * 0.07;
      pose.armRX = 0.05 - b * 0.07;
      pose.elbowL = -0.42;
      pose.elbowR = -0.42;
      break;
    }
    case 'walk': {
      const ph = anim * 8.6;
      const s = Math.sin(ph);
      pose.legLX = s * 0.58;
      pose.legRX = -s * 0.58;
      pose.kneeL = Math.max(0, -s) * 0.95 + 0.08;
      pose.kneeR = Math.max(0, s) * 0.95 + 0.08;
      pose.armLX = -s * 0.5;
      pose.armRX = s * 0.5;
      pose.elbowL = -0.5;
      pose.elbowR = -0.5;
      pose.hipY = 0.95 + Math.abs(Math.cos(ph)) * 0.022;
      pose.torsoY = s * 0.1 * sway;
      pose.torsoX = 0.06;
      break;
    }
    case 'jump': {
      pose.legLX = -0.65;
      pose.kneeL = 1.05;
      pose.legRX = -0.22;
      pose.kneeR = 0.55;
      pose.armLX = -1.05;
      pose.armRX = -1.0;
      pose.armLZ = -0.55;
      pose.armRZ = 0.55;
      pose.elbowL = -0.5;
      pose.elbowR = -0.5;
      pose.torsoX = 0.08;
      break;
    }
    case 'attack': {
      const a = f.attack;
      if (!a) break;
      const inActive = f.t >= a.startup && f.t <= a.startup + a.active;
      const wind = Math.min(1, f.t / Math.max(0.001, a.startup));
      if (a.type === 'punch') {
        pose.armRX = f.t < a.startup ? -0.55 * wind - 0.2 : inActive ? -1.58 : -1.0;
        pose.elbowR = f.t < a.startup ? -1.45 : -0.06;
        pose.armRZ = 0.1;
        pose.torsoY = -0.34;
        pose.torsoX = 0.06;
        pose.armLX = 0.5;
        pose.elbowL = -0.95;
        pose.legLX = 0.18;
        pose.legRX = -0.12;
        pose.kneeL = 0.18;
        pose.kneeR = 0.12;
      } else {
        pose.legRX = f.t < a.startup ? -0.45 : inActive ? -1.5 : -0.75;
        pose.kneeR = f.t < a.startup ? 1.0 : 0.12;
        pose.legLX = 0.12;
        pose.kneeL = 0.12;
        pose.torsoX = -0.24;
        pose.torsoY = 0.18;
        pose.armLX = 0.7;
        pose.armRX = -0.85;
        pose.elbowL = -0.85;
        pose.elbowR = -0.85;
        pose.armLZ = -0.4;
        pose.armRZ = 0.4;
        pose.hipY = 0.95 + (inActive ? 0.04 : 0.0);
      }
      break;
    }
    case 'block': {
      pose.armRX = -1.12;
      pose.armRZ = -0.32;
      pose.elbowR = -1.55;
      pose.armLX = -1.0;
      pose.armLZ = 0.28;
      pose.elbowL = -1.6;
      pose.torsoX = 0.12;
      pose.hipY = 0.92;
      pose.legLX = 0.14;
      pose.legRX = -0.14;
      pose.kneeL = 0.22;
      pose.kneeR = 0.22;
      break;
    }
    case 'hit': {
      const w = Math.min(1, f.t / 0.1);
      pose.torsoX = -0.32 * w;
      pose.headX = -0.3 * w;
      pose.armLX = 0.75;
      pose.armRX = 0.7;
      pose.armLZ = -0.5;
      pose.armRZ = 0.5;
      pose.elbowL = -0.35;
      pose.elbowR = -0.4;
      pose.bodyX = 0.12 * w;
      break;
    }
    case 'stunned': {
      const w = Math.sin(anim * 27) * 0.13;
      pose.torsoZ = w;
      pose.headZ = -w * 1.5;
      pose.headY = Math.sin(anim * 19) * 0.22;
      pose.armLX = 0.32;
      pose.armRX = 0.22;
      pose.elbowL = -0.2;
      pose.elbowR = -0.2;
      pose.hipY = 0.93;
      pose.kneeL = 0.12;
      pose.kneeR = 0.12;
      break;
    }
    case 'dodge': {
      const w = Math.sin(Math.min(1, f.t / 0.34) * Math.PI);
      pose.torsoX = -0.42 * w;
      pose.bodyZ = 0.2 * w;
      pose.armLX = 0.55;
      pose.armRX = 0.45;
      pose.kneeL = 0.3 + 0.2 * w;
      pose.kneeR = 0.1;
      break;
    }
    case 'super': {
      const pw = f.def.power;
      const st = f.superTime;
      switch (pw.kind) {
        case 'smash': {
          if (st < pw.windup * 0.45) {
            pose.hipY = 0.8;
            pose.kneeL = 0.75;
            pose.kneeR = 0.75;
            pose.armRX = 0.9;
            pose.armLX = 0.9;
            pose.elbowR = -1.45;
            pose.elbowL = -1.45;
            pose.torsoX = 0.2;
          } else {
            const t = Math.min(1, (st - pw.windup * 0.45) / (pw.windup * 0.55));
            pose.hop = Math.sin(t * Math.PI) * 0.55;
            pose.armRX = -2.85;
            pose.armLX = -0.6;
            pose.elbowR = -0.1;
            pose.torsoX = -0.16;
            pose.legLX = -0.5;
            pose.legRX = -0.3;
            pose.kneeL = 0.8;
            pose.kneeR = 0.5;
          }
          if (st > pw.windup) {
            pose.hop = Math.max(0, 0.55 - (st - pw.windup) * 2.2);
            pose.armRX = 0.5;
            pose.torsoX = 0.36;
            pose.kneeL = 0.35;
            pose.kneeR = 0.35;
            pose.hipY = 0.87;
          }
          break;
        }
        case 'shock': {
          pose.armLX = -1.35 - Math.sin(anim * 34) * 0.12;
          pose.armLZ = -0.95;
          pose.elbowL = -0.18;
          pose.armRX = -1.35 + Math.sin(anim * 34) * 0.12;
          pose.armRZ = 0.95;
          pose.elbowR = -0.18;
          pose.torsoX = -0.14;
          pose.headX = -0.18;
          pose.torsoZ = Math.sin(anim * 42) * 0.04;
          break;
        }
        case 'rage': {
          pose.armLX = -2.65;
          pose.armRX = -2.65;
          pose.armLZ = -0.62;
          pose.armRZ = 0.62;
          pose.elbowL = -0.28;
          pose.elbowR = -0.28;
          pose.torsoX = -0.26;
          pose.headX = -0.34;
          pose.torsoZ = Math.sin(anim * 38) * 0.07;
          pose.hipY = 0.97 + Math.abs(Math.sin(anim * 21)) * 0.035;
          pose.kneeL = 0.18;
          pose.kneeR = 0.18;
          break;
        }
        case 'phone': {
          if (st < pw.windup * 0.82) {
            pose.armRX = -2.35;
            pose.armRZ = 0.5;
            pose.elbowR = -1.65;
            pose.headY = -0.22;
            pose.torsoY = 0.16;
            pose.armLX = 0.2;
            pose.elbowL = -0.9;
          } else {
            pose.armRX = -1.72;
            pose.elbowR = -0.05;
            pose.torsoY = -0.44;
            pose.armLX = 0.45;
            pose.hipY = 0.9;
            pose.legLX = 0.2;
            pose.legRX = -0.15;
            pose.kneeL = 0.24;
          }
          break;
        }
        case 'brainwash': {
          const s = Math.sin(anim * 1.7);
          pose.armLX = -2.2 + s * 0.22;
          pose.armRX = -2.2 - s * 0.22;
          pose.armLZ = -0.75;
          pose.armRZ = 0.75;
          pose.elbowL = -0.5;
          pose.elbowR = -0.5;
          pose.torsoX = -0.1;
          pose.headZ = s * 0.2;
          pose.headX = -0.12;
          pose.hipY = 0.96 + Math.sin(anim * 3) * 0.012;
          break;
        }
      }
      break;
    }
    case 'ko': {
      const t = Math.min(1, f.t / 0.5);
      pose.bodyX = -1.4 * t;
      pose.bodyZ = 0.12 * t;
      pose.hipY = 0.95 - 0.5 * t;
      pose.armLX = 0.5;
      pose.armRX = 0.25;
      pose.armLZ = -0.85;
      pose.armRZ = 0.85;
      pose.elbowL = -0.25;
      pose.elbowR = -0.3;
      pose.legLX = -0.3;
      pose.legRX = -0.55;
      pose.kneeL = 0.45;
      pose.kneeR = 0.7;
      break;
    }
    case 'victory': {
      const b = Math.sin(anim * 6.2);
      pose.hop = Math.abs(Math.sin(anim * 4.6)) * 0.16;
      pose.armLX = -2.6 + b * 0.18;
      pose.armRX = -2.6 - b * 0.18;
      pose.armLZ = -0.5;
      pose.armRZ = 0.5;
      pose.elbowL = -0.3;
      pose.elbowR = -0.3;
      pose.torsoX = -0.08;
      pose.headX = -0.16;
      pose.legLX = -0.14;
      pose.legRX = 0.14;
      pose.kneeL = 0.2;
      pose.kneeR = 0.2;
      // signature win poses
      if (f.def.id === 'roy') {
        pose.hop = Math.abs(Math.sin(anim * 5.5)) * 0.26;
        pose.armLX = -2.95 + b * 0.2;
        pose.armRX = -2.95 - b * 0.2;
        pose.elbowL = -0.15;
        pose.elbowR = -0.15;
        pose.headX = -0.24;
      } else if (f.def.id === 'rajan') {
        pose.hop = 0;
        pose.armRX = -1.95;
        pose.armRZ = -0.35;
        pose.elbowR = -2.1;
        pose.armLX = 0.5;
        pose.armLZ = -0.55;
        pose.elbowL = -1.3;
        pose.headX = -0.05;
      } else if (f.def.id === 'sunitha') {
        pose.armLX = -1.95;
        pose.armRX = -1.95;
        pose.armLZ = -1.2;
        pose.armRZ = 1.2;
        pose.elbowL = -0.2;
        pose.elbowR = -0.2;
        pose.torsoX = -0.22;
        pose.headX = -0.28;
      } else if (f.def.id === 'valli') {
        pose.hop = 0;
        pose.armRX = -2.35;
        pose.armRZ = 0.5;
        pose.elbowR = -1.6;
        pose.armLX = 0.35;
        pose.elbowL = -0.4;
        pose.headY = -0.18;
      } else {
        pose.armLX = -2.4;
        pose.armRX = -2.4;
        pose.armLZ = -0.7;
        pose.armRZ = 0.7;
        pose.elbowL = -0.4;
        pose.elbowR = -0.4;
        pose.torsoX = -0.12;
        pose.headZ = Math.sin(anim * 1.5) * 0.12;
      }
      break;
    }
  }

  // ease every joint toward the target pose
  const k = Math.min(1, 1 - Math.exp(-17 * dt));
  const ease = (obj: { rotation: THREE.Euler }, axis: 'x' | 'y' | 'z', target: number): void => {
    obj.rotation[axis] += (target - obj.rotation[axis]) * k;
  };

  ease(rig.body, 'x', pose.bodyX);
  ease(rig.body, 'z', pose.bodyZ);
  ease(rig.torso, 'x', pose.torsoX);
  ease(rig.torso, 'y', pose.torsoY);
  ease(rig.torso, 'z', pose.torsoZ);
  ease(rig.head, 'x', pose.headX);
  ease(rig.head, 'y', pose.headY);
  ease(rig.head, 'z', pose.headZ);
  ease(rig.armL, 'x', pose.armLX);
  ease(rig.armL, 'y', pose.armLY);
  ease(rig.armL, 'z', pose.armLZ);
  ease(rig.elbowL, 'x', pose.elbowL);
  ease(rig.armR, 'x', pose.armRX);
  ease(rig.armR, 'y', pose.armRY);
  ease(rig.armR, 'z', pose.armRZ);
  ease(rig.elbowR, 'x', pose.elbowR);
  ease(rig.legL, 'x', pose.legLX);
  ease(rig.legR, 'x', pose.legRX);
  ease(rig.kneeL, 'x', pose.kneeL);
  ease(rig.kneeR, 'x', pose.kneeR);
  rig.hips.position.y += (pose.hipY - rig.hips.position.y) * k;

  rig.hop += (pose.hop - rig.hop) * k;
  // +0.1 sits the rig on top of the ring mat surface
  rig.root.position.y = f.y + rig.hop + 0.1;

  // Turn toward the opponent, but keep a three-quarter view so the faces stay
  // readable from the fight camera (fighters are never shown in pure profile).
  const targetYaw = f.facing === 1 ? 0.62 : -0.62;
  let yaw = rig.root.rotation.y;
  while (yaw - targetYaw > Math.PI) yaw -= Math.PI * 2;
  while (yaw - targetYaw < -Math.PI) yaw += Math.PI * 2;
  rig.root.rotation.y = yaw + (targetYaw - yaw) * Math.min(1, dt * 12);

  const superKind = f.state === 'super' ? f.def.power.kind : '';
  if (rig.props.gauntlet) rig.props.gauntlet.visible = superKind === 'smash';
  if (rig.props.orbs) rig.props.orbs.visible = superKind === 'shock';
  if (rig.props.megaphone) rig.props.megaphone.visible = superKind === 'rage';
  if (rig.props.phone) rig.props.phone.visible = superKind === 'phone';
  if (rig.props.staff) rig.props.staff.visible = superKind === 'brainwash';

  const flash = Math.min(1, f.flash);
  for (const m of rig.mats) {
    m.emissive.setRGB(flash * 0.85, flash * 0.8, flash * 0.7);
    m.emissiveIntensity = 1;
  }
}

export function disposeRig(rig: Rig): void {
  rig.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
  });
  rig.root.removeFromParent();
}
