import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterDef } from '../game/types';
import type { Fighter } from '../game/fight';
import { CHARACTERS } from '../game/roster';
import {
  churidarTexture,
  contactShadowTexture,
  fabricBumpTexture,
  sareeTexture,
  suitWoolTexture,
  tieTexture,
  whiteCottonTexture,
} from '../scene/textures';

export interface ClothParts {
  pleats?: THREE.Group;
  pallu?: THREE.Group;
  dupattaL?: THREE.Group;
  dupattaR?: THREE.Group;
  kurtaSkirt?: THREE.Group;
  tie?: THREE.Group;
  hairTail?: THREE.Group;
}

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  hips: THREE.Group;
  waist: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  handL: THREE.Group;
  handR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  footL: THREE.Group;
  footR: THREE.Group;
  browL: THREE.Mesh;
  browR: THREE.Mesh;
  mouthObj: THREE.Mesh;
  shadow: THREE.Mesh;
  cloth: ClothParts;
  clothLagX: number;
  clothLagY: number;
  mats: THREE.MeshStandardMaterial[];
  props: Record<string, THREE.Object3D>;
  def: CharacterDef;
  hop: number;
}

const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);
const sphere = (r: number, a = 14, b = 10): THREE.SphereGeometry => new THREE.SphereGeometry(r, a, b);

const faceTextures = new Map<string, THREE.Texture>();
const glbModels = new Map<string, THREE.Group>();
const GLB_FIGHTERS = ['roy', 'valli'];

export async function preloadFaces(): Promise<void> {
  const loader = new THREE.TextureLoader();
  const gltfLoader = new GLTFLoader();
  await Promise.all([
    ...CHARACTERS.map(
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
    ...GLB_FIGHTERS.map(
      (id) =>
        new Promise<void>((resolve) => {
          gltfLoader.load(
            `${import.meta.env.BASE_URL}models/${id}.glb`,
            (gltf) => {
              glbModels.set(id, gltf.scene);
              resolve();
            },
            undefined,
            () => resolve(),
          );
        }),
    ),
  ]);
}

function buildGlbRig(def: CharacterDef, template: THREE.Group): Rig {
  const root = template.clone(true);
  const mats: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.material instanceof THREE.MeshStandardMaterial) {
        const cloned = obj.material.clone();
        obj.material = cloned;
        mats.push(cloned);
      }
    }
  });

  const getGroup = (name: string): THREE.Group => {
    const found = root.getObjectByName(name);
    if (found instanceof THREE.Group) return found;
    const fallback = new THREE.Group();
    fallback.name = name;
    root.add(fallback);
    return fallback;
  };

  const body = getGroup('Body');
  const hips = getGroup('Hips');
  const waist = getGroup('Waist');
  const torso = getGroup('Torso');
  const neck = getGroup('Neck');
  const head = getGroup('Head');
  const armL = getGroup('Shoulder_L');
  const armR = getGroup('Shoulder_R');
  const elbowL = getGroup('Elbow_L');
  const elbowR = getGroup('Elbow_R');
  const handL = getGroup('Hand_L');
  const handR = getGroup('Hand_R');
  const legL = getGroup('Hip_L');
  const legR = getGroup('Hip_R');
  const kneeL = getGroup('Knee_L');
  const kneeR = getGroup('Knee_R');
  const footL = getGroup('Foot_L');
  const footR = getGroup('Foot_R');

  const hiddenExpr = new THREE.Group();
  hiddenExpr.visible = false;
  head.add(hiddenExpr);
  const dummyGeo = new THREE.BoxGeometry(0.001, 0.001, 0.001);
  const dummyMat = new THREE.MeshStandardMaterial({ color: 0x000000 });
  const browL = new THREE.Mesh(dummyGeo, dummyMat);
  const browR = new THREE.Mesh(dummyGeo, dummyMat);
  const mouthObj = new THREE.Mesh(dummyGeo, dummyMat);
  hiddenExpr.add(browL, browR, mouthObj);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowTexture(),
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.008;
  root.add(shadow);

  return {
    root,
    body,
    hips,
    waist,
    torso,
    neck,
    head,
    armL,
    armR,
    elbowL,
    elbowR,
    handL,
    handR,
    legL,
    legR,
    kneeL,
    kneeR,
    footL,
    footR,
    browL,
    browR,
    mouthObj,
    shadow,
    cloth: {},
    clothLagX: 0,
    clothLagY: 0,
    mats,
    props: {},
    def,
    hop: 0,
  };
}

/**
 * Builds an articulated 3D fighting-game character rig with tailored outfit
 * geometry, procedural textile materials, secondary cloth bones, and full
 * joint hierarchy (hips -> waist -> torso -> neck -> head, arms/hands, legs/feet).
 */
export function buildCharacter(def: CharacterDef): Rig {
  const glbTemplate = glbModels.get(def.id);
  if (glbTemplate) {
    return buildGlbRig(def, glbTemplate);
  }

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const bump = fabricBumpTexture();
  const mats: THREE.MeshStandardMaterial[] = [];
  const mk = (
    color: number,
    rough = 0.78,
    metal = 0.04,
    extra: THREE.MeshStandardMaterialParameters = {},
  ): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
    mats.push(m);
    return m;
  };

  const p = def.palette;
  const skin = mk(p.skin, 0.78, 0.02);
  const hairMat = mk(p.hair, 0.65, 0.05);
  const shoeMat = mk(p.shoe, 0.42, 0.12);
  const accentMat = mk(p.accent, 0.35, 0.65);
  const white = mk(0xffffff, 0.45);
  const dark = mk(0x241d1b, 0.4);
  const lipMat = mk(0x8a4438, 0.68);
  const redBindi = mk(0xcf1f16, 0.45);

  // Character-specific outfit materials with fabric bump & weave textures
  let topMat: THREE.MeshStandardMaterial;
  let sleeveMat: THREE.MeshStandardMaterial;
  let legMat: THREE.MeshStandardMaterial;
  let clothMat: THREE.MeshStandardMaterial;

  if (def.id === 'roy') {
    topMat = mk(0xffffff, 0.72, 0.02, { map: whiteCottonTexture(), bumpMap: bump, bumpScale: 0.01 });
    sleeveMat = topMat;
    legMat = mk(0x9d9da2, 0.88, 0.02, { bumpMap: bump, bumpScale: 0.02 });
    clothMat = topMat;
  } else if (def.id === 'rajan') {
    // Betsy: Silk teal & antique gold saree + maroon contrast blouse
    const sTex = sareeTexture('#11747d', '#e6b84c', '#9c1d4c');
    topMat = mk(p.shirt, 0.56, 0.06, { bumpMap: bump, bumpScale: 0.01 });
    sleeveMat = topMat;
    clothMat = mk(0xffffff, 0.46, 0.08, { map: sTex, bumpMap: bump, bumpScale: 0.014, side: THREE.DoubleSide });
    legMat = mk(0x0d5c63, 0.54, 0.06, { bumpMap: bump, bumpScale: 0.01 });
  } else if (def.id === 'sunitha') {
    // Sunitha: Blue churidar + matching blue/silver dupatta
    const blueTex = churidarTexture('blue', '#1e63bd', '#13407d', '#dcebff');
    topMat = mk(0xffffff, 0.7, 0.03, { map: blueTex, bumpMap: bump, bumpScale: 0.014, side: THREE.DoubleSide });
    sleeveMat = mk(0x1b5bb0, 0.72, 0.03, { bumpMap: bump, bumpScale: 0.012 });
    legMat = mk(0x154484, 0.74, 0.02, { bumpMap: bump, bumpScale: 0.012 });
    clothMat = mk(0x3f84d9, 0.62, 0.05, { map: blueTex, bumpMap: bump, bumpScale: 0.01, transparent: true, opacity: 0.96, side: THREE.DoubleSide });
  } else if (def.id === 'valli') {
    // Neethu: Pink churidar + matching pink/gold dupatta
    const pinkTex = churidarTexture('pink', '#dd3f7d', '#9e2152', '#f7d27a');
    topMat = mk(0xffffff, 0.68, 0.04, { map: pinkTex, bumpMap: bump, bumpScale: 0.014, side: THREE.DoubleSide });
    sleeveMat = mk(0xd83b78, 0.7, 0.04, { bumpMap: bump, bumpScale: 0.012 });
    legMat = mk(0xb3295e, 0.74, 0.02, { bumpMap: bump, bumpScale: 0.012 });
    clothMat = mk(0xf47eae, 0.6, 0.05, { map: pinkTex, bumpMap: bump, bumpScale: 0.01, transparent: true, opacity: 0.96, side: THREE.DoubleSide });
  } else {
    // King Swami: Premium formal suit + crimson/gold tie
    const woolTex = suitWoolTexture();
    topMat = mk(0xffffff, 0.72, 0.05, { map: woolTex, bumpMap: bump, bumpScale: 0.014, side: THREE.DoubleSide });
    sleeveMat = topMat;
    legMat = topMat;
    clothMat = mk(0xffffff, 0.36, 0.12, { map: tieTexture() });
  }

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

  // Ground contact shadow disc (stays on ring mat beneath fighter)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.75),
    new THREE.MeshBasicMaterial({
      map: contactShadowTexture(),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0);
  root.add(shadow);

  const cloth: ClothParts = {};

  // ------------------------------------------------------------ pelvis + legs + feet
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  body.add(hips);
  const pelvis = add(hips, new THREE.CylinderGeometry(0.175, 0.172, 0.24, 24), legMat, 0, 0, 0);
  pelvis.scale.z = 0.72;

  const isChuridar = def.id === 'sunitha' || def.id === 'valli';
  const isSaree = def.id === 'rajan';
  const isFormalMale = def.id === 'roy' || def.id === 'swami';

  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.05, 0);
    hips.add(hip);
    const thighRadius = isChuridar ? 0.089 : isSaree ? 0.086 : 0.092;
    const thigh = add(hip, new THREE.CapsuleGeometry(thighRadius, 0.31, 8, 16), legMat, 0, -0.19, 0);
    thigh.scale.z = 0.94;

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);
    const calfRadius = isChuridar ? 0.071 : 0.078;
    const calf = add(knee, new THREE.CapsuleGeometry(calfRadius, 0.31, 8, 16), legMat, 0, -0.19, 0);
    calf.scale.z = 0.92;

    if (isChuridar) {
      // Churidar ankle gathers (churis)
      for (let c = 0; c < 3; c++) {
        add(knee, new THREE.TorusGeometry(0.064, 0.012, 8, 16), legMat, 0, -0.31 - c * 0.032, 0).rotation.x = Math.PI / 2;
      }
    } else if (isFormalMale) {
      // Crisp trouser cuff
      add(knee, new THREE.CylinderGeometry(0.084, 0.082, 0.09, 16), legMat, 0, -0.37, 0);
    }

    const foot = new THREE.Group();
    foot.position.y = -0.42;
    knee.add(foot);

    if (def.id === 'roy') {
      // Roy Paul: black low-top sneakers with thick white sole, white side stripe & toe bumper
      add(foot, new THREE.CylinderGeometry(0.05, 0.055, 0.06, 14), shoeMat, 0, 0.01, 0.004);
      const upper = add(foot, new THREE.CapsuleGeometry(0.057, 0.15, 8, 14), shoeMat, 0, -0.014, 0.074);
      upper.rotation.x = Math.PI / 2;
      upper.scale.set(1.05, 1, 0.76);
      // White laces across the instep
      for (let li = 0; li < 3; li++) {
        add(foot, box(0.062, 0.007, 0.013), mk(0xf4f3ee, 0.68), 0, 0.028 - li * 0.007, 0.045 + li * 0.031);
      }
      // White side stripe on the outer and inner panels
      for (const sx of [-1, 1]) {
        const stripe = add(foot, box(0.006, 0.042, 0.14), white, sx * 0.058, -0.012, 0.062);
        stripe.rotation.x = -0.14;
      }
      // White rubber toe bumper
      add(foot, sphere(0.05, 12, 10), white, 0, -0.03, 0.145).scale.set(1.05, 0.52, 0.62);
      // Thick white midsole over a dark outsole edge
      add(foot, box(0.118, 0.03, 0.275), white, 0, -0.05, 0.068);
      add(foot, box(0.114, 0.012, 0.268), mk(0x2a2a2c, 0.6), 0, -0.066, 0.068);
    } else if (isFormalMale) {
      // Formal leather Oxford shoes (King Swami black)
      add(foot, new THREE.CylinderGeometry(0.052, 0.052, 0.04, 12), shoeMat, 0, 0.005, 0.005);
      const shoeBody = add(foot, new THREE.CapsuleGeometry(0.056, 0.16, 8, 14), shoeMat, 0, -0.02, 0.075);
      shoeBody.rotation.x = Math.PI / 2;
      shoeBody.scale.set(1.06, 1, 0.68);
      // Stacked dress heel & welt sole
      add(foot, box(0.12, 0.022, 0.255), mk(0x19120e, 0.45), 0, -0.048, 0.072);
      add(foot, box(0.11, 0.022, 0.08), mk(0x140d0a, 0.5), 0, -0.055, -0.012);
    } else {
      // Traditional juttis / embellished ethnic sandals (Betsy, Sunitha, Neethu)
      add(foot, new THREE.CylinderGeometry(0.046, 0.048, 0.035, 12), skin, 0, 0.008, 0.01);
      const jutti = add(foot, new THREE.CapsuleGeometry(0.05, 0.135, 8, 12), shoeMat, 0, -0.026, 0.068);
      jutti.rotation.x = Math.PI / 2;
      jutti.scale.set(1.04, 1, 0.56);
      // Gold/accent toe strap or embellishment
      add(foot, new THREE.TorusGeometry(0.046, 0.01, 6, 14, Math.PI), accentMat, 0, -0.016, 0.085);
      add(foot, box(0.105, 0.016, 0.22), mk(0x3a281c, 0.7), 0, -0.048, 0.068);
    }
    return { hip, knee, foot };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // ------------------------------------------------------------ waist + torso (zero gap!)
  const waist = new THREE.Group();
  waist.position.y = 0.03;
  hips.add(waist);

  const torso = new THREE.Group();
  torso.position.y = 0.01;
  waist.add(torso);

  const isWoman = def.id === 'rajan' || def.id === 'sunitha' || def.id === 'valli';
  const chestTop = isWoman ? 0.205 : def.id === 'swami' ? 0.245 : 0.228;
  const chestBot = isWoman ? 0.16 : def.id === 'swami' ? 0.19 : 0.175;

  // Solid waist connector overlapping pelvis and torso so bending/kicking never shows a gap
  const waistJoiner = add(
    waist,
    new THREE.CylinderGeometry(chestBot * 1.01, 0.172, 0.18, 22),
    isSaree ? skin : topMat,
    0,
    0.04,
    0,
  );
  waistJoiner.scale.z = 0.7;

  if (isSaree) {
    // Betsy: Fitted saree blouse + seamless waist + draped saree skirt + layered pleats + shoulder pallu
    const blouse = add(torso, new THREE.CylinderGeometry(chestTop, 0.16, 0.36, 24), topMat, 0, 0.41, 0);
    blouse.scale.z = 0.65;
    const midSkin = add(torso, new THREE.CylinderGeometry(0.158, 0.168, 0.24, 22), skin, 0, 0.14, 0);
    midSkin.scale.z = 0.66;
    const yoke = add(torso, sphere(chestTop * 0.88, 22, 14), topMat, 0, 0.525, 0);
    yoke.scale.set(1.06, 0.52, 0.68);
    for (const sx of [-1, 1]) {
      const sh = add(torso, sphere(0.088, 16, 12), topMat, sx * (chestTop * 0.8), 0.5, 0);
      sh.scale.set(1.0, 0.68, 0.72);
    }

    // Saree waist tuck & draped wrap
    const waistWrap = add(hips, new THREE.CylinderGeometry(0.185, 0.215, 0.26, 26), clothMat, 0, -0.02, 0);
    waistWrap.scale.z = 0.76;

    // Split wrap lower saree skirt around hips (allows wide kicks without clipping)
    const skirtBack = add(
      hips,
      new THREE.CylinderGeometry(0.195, 0.235, 0.66, 24, 1, true, Math.PI * 0.45, Math.PI * 1.1),
      clothMat,
      0,
      -0.46,
      0,
    );
    skirtBack.scale.z = 0.78;

    // Articulated front saree pleats (5 folded layers)
    const pleats = new THREE.Group();
    pleats.position.set(0, -0.08, 0.125);
    hips.add(pleats);
    for (let i = -2; i <= 2; i++) {
      const fold = add(pleats, new THREE.CylinderGeometry(0.028, 0.042, 0.72, 10), clothMat, i * 0.036, -0.36, 0.01 - Math.abs(i) * 0.008);
      fold.scale.z = 0.45;
    }
    // Gold zari strip at bottom of front pleats
    add(pleats, box(0.21, 0.085, 0.025), accentMat, 0, -0.69, 0.012);
    cloth.pleats = pleats;

    // Diagonal torso saree drape across chest over left shoulder
    const chestDrape = add(torso, new THREE.CylinderGeometry(0.218, 0.178, 0.54, 24, 1, true, -0.4, Math.PI * 1.15), clothMat, 0, 0.26, 0.015);
    chestDrape.scale.z = 0.68;
    chestDrape.rotation.z = -0.38;

    // Trailing saree pallu behind left shoulder
    const pallu = new THREE.Group();
    pallu.position.set(-0.17, 0.55, -0.07);
    torso.add(pallu);
    const palluCloth = add(pallu, box(0.22, 0.66, 0.022), clothMat, -0.02, -0.32, -0.04);
    palluCloth.rotation.x = 0.16;
    palluCloth.rotation.z = -0.08;
    add(pallu, box(0.225, 0.075, 0.025), accentMat, -0.04, -0.62, -0.09).rotation.x = 0.16;
    cloth.pallu = pallu;
  } else {
    const chest = add(torso, new THREE.CylinderGeometry(chestTop, chestBot, 0.58, 24), topMat, 0, 0.29, 0);
    chest.scale.z = 0.66;
    const yoke = add(torso, sphere(chestTop * 0.9, 22, 14), topMat, 0, 0.525, 0);
    yoke.scale.set(1.08, 0.55, 0.68);
    for (const sx of [-1, 1]) {
      const sh = add(torso, sphere(0.092, 16, 12), topMat, sx * (chestTop * 0.8), 0.5, 0);
      sh.scale.set(1.02, 0.68, 0.72);
    }

    if (def.id === 'roy') {
      // Roy Paul (scan reference): crisp white shirt, open collar, rolled sleeves, untucked hem
      add(torso, box(0.082, 0.062, 0.024), skin, 0, 0.545, 0.116);
      // Button placket + white shirt buttons
      add(torso, box(0.04, 0.46, 0.014), mk(0xf1efe8, 0.74), 0, 0.28, 0.129);
      const buttonMat = mk(0xeae7de, 0.5);
      for (let i = 0; i < 5; i++) {
        add(torso, sphere(0.0095, 8, 6), buttonMat, 0, 0.46 - i * 0.085, 0.139);
      }
      // Open pointed collar wings lifting off the chest
      for (const sx of [-1, 1]) {
        const collar = add(torso, box(0.072, 0.055, 0.02), topMat, sx * 0.053, 0.563, 0.12);
        collar.rotation.z = sx * 0.42;
        collar.rotation.y = sx * 0.24;
      }
      // Soft untucked shirt hem resting over the trouser waistband
      const hem = add(hips, new THREE.CylinderGeometry(0.196, 0.19, 0.13, 22), topMat, 0, 0.05, 0);
      hem.scale.z = 0.76;
      // Relaxed mid-section from the reference turnaround
      const belly = add(torso, sphere(0.135, 20, 14), topMat, 0, 0.1, 0.045);
      belly.scale.set(1.02, 0.92, 0.62);
    } else if (isChuridar) {
      // Sunitha (Blue) & Neethu (Pink) Churidars: tailored kurta bodice + slit flared skirt + dupatta
      const neckTrim = mk(def.id === 'sunitha' ? 0xd8e8ff : 0xf6c96b, 0.45, 0.25);
      if (def.id === 'valli') {
        // Neethu: South Indian churidar kurta - mandarin collar, button placket, gold piping
        const collar = add(torso, new THREE.CylinderGeometry(0.083, 0.095, 0.075, 18, 1, true), topMat, 0, 0.625, 0);
        collar.scale.z = 0.92;
        add(torso, new THREE.CylinderGeometry(0.085, 0.085, 0.012, 18, 1, true), neckTrim, 0, 0.664, 0).scale.z = 0.92;
        add(torso, box(0.034, 0.3, 0.012), neckTrim, 0, 0.45, 0.127);
        const buttonMat = mk(0xf7d98a, 0.28, 0.7);
        for (let bi = 0; bi < 4; bi++) {
          add(torso, sphere(0.011, 8, 6), buttonMat, 0, 0.56 - bi * 0.08, 0.135);
        }
      } else {
        add(torso, box(0.09, 0.11, 0.02), neckTrim, 0, 0.48, 0.125);
        add(torso, box(0.06, 0.06, 0.022), skin, 0, 0.545, 0.118);
      }

      // Articulated split kurta skirt (overlaps waist cleanly with zero gap)
      const kurtaSkirt = new THREE.Group();
      kurtaSkirt.position.set(0, 0.09, 0);
      hips.add(kurtaSkirt);
      const flareLen = def.id === 'valli' ? 0.58 : 0.36;
      const hemRadius = def.id === 'valli' ? 0.255 : 0.215;
      const frontPanel = add(
        kurtaSkirt,
        new THREE.CylinderGeometry(0.172, hemRadius, flareLen, 20, 1, true, -Math.PI * 0.38, Math.PI * 0.76),
        topMat,
        0,
        -flareLen * 0.5,
        0.01,
      );
      frontPanel.scale.z = 0.78;
      const backPanel = add(
        kurtaSkirt,
        new THREE.CylinderGeometry(0.172, hemRadius, flareLen, 20, 1, true, Math.PI * 0.62, Math.PI * 0.76),
        topMat,
        0,
        -flareLen * 0.5,
        -0.01,
      );
      backPanel.scale.z = 0.78;
      if (def.id === 'valli') {
        // Gold border along the kurta hem; the side slits stay open for kicks
        for (const [phi, zOff] of [[-Math.PI * 0.38, 0.01], [Math.PI * 0.62, -0.01]] as const) {
          const band = add(
            kurtaSkirt,
            new THREE.CylinderGeometry(hemRadius + 0.002, hemRadius + 0.005, 0.04, 20, 1, true, phi, Math.PI * 0.76),
            neckTrim,
            0,
            -flareLen + 0.019,
            zOff,
          );
          band.scale.z = 0.78;
        }
      }
      cloth.kurtaSkirt = kurtaSkirt;

      if (def.id === 'sunitha') {
        // Sunitha: symmetrical U-draped blue dupatta over both shoulders + 2 trailing tails
        const frontU = add(torso, new THREE.TorusGeometry(0.145, 0.028, 8, 18, Math.PI), clothMat, 0, 0.46, 0.105);
        frontU.rotation.z = Math.PI;
        frontU.scale.set(1.05, 1.35, 0.55);

        const dupL = new THREE.Group();
        dupL.position.set(-0.15, 0.54, -0.04);
        torso.add(dupL);
        add(dupL, box(0.095, 0.62, 0.018), clothMat, 0, -0.31, -0.05).rotation.x = 0.12;
        add(dupL, box(0.098, 0.05, 0.02), neckTrim, 0, -0.6, -0.085);
        cloth.dupattaL = dupL;

        const dupR = new THREE.Group();
        dupR.position.set(0.15, 0.54, -0.04);
        torso.add(dupR);
        add(dupR, box(0.095, 0.62, 0.018), clothMat, 0, -0.31, -0.05).rotation.x = 0.12;
        add(dupR, box(0.098, 0.05, 0.02), neckTrim, 0, -0.6, -0.085);
        cloth.dupattaR = dupR;
      } else {
        // Neethu (Valli): distinct diagonal one-shoulder pink & gold dupatta + flowing back drape
        const sash = new THREE.Group();
        sash.position.set(-0.055, 0.33, 0.118);
        sash.rotation.z = -0.62;
        torso.add(sash);
        add(sash, box(0.16, 0.6, 0.022), clothMat, 0, 0, 0);
        add(sash, box(0.166, 0.035, 0.024), neckTrim, 0, -0.275, 0.001);
        add(sash, box(0.166, 0.035, 0.024), neckTrim, 0, 0.275, 0.001);
        const dupL = new THREE.Group();
        dupL.position.set(-0.16, 0.54, -0.05);
        torso.add(dupL);
        add(dupL, box(0.2, 0.72, 0.02), clothMat, -0.01, -0.36, -0.05).rotation.x = 0.14;
        add(dupL, box(0.206, 0.055, 0.024), neckTrim, -0.01, -0.71, -0.105);
        cloth.dupattaL = dupL;
      }
    } else {
      // King Swami: Premium Tailored Formal Suit + White Dress Shirt + Crimson/Gold Silk Tie + Coat Skirt
      const whiteShirt = mk(0xf6f6f4, 0.65);
      // White shirt V-bib
      add(torso, box(0.13, 0.34, 0.025), whiteShirt, 0, 0.42, 0.125);
      // Silk tie (knot + articulated hanging tie blade)
      add(torso, box(0.036, 0.036, 0.028), clothMat, 0, 0.525, 0.142);
      const tieGroup = new THREE.Group();
      tieGroup.position.set(0, 0.51, 0.145);
      torso.add(tieGroup);
      add(tieGroup, box(0.044, 0.28, 0.012), clothMat, 0, -0.14, 0);
      cloth.tie = tieGroup;

      // Structured notch suit lapels
      for (const sx of [-1, 1]) {
        const lapel = add(torso, box(0.068, 0.34, 0.024), topMat, sx * 0.075, 0.41, 0.135);
        lapel.rotation.z = sx * -0.19;
      }
      // Suit buttons & pocket square
      for (let i = 0; i < 2; i++) {
        add(torso, sphere(0.015, 8, 6), mk(0x0c0e14, 0.3, 0.5), 0, 0.12 + i * 0.11, 0.148);
      }
      add(torso, box(0.058, 0.022, 0.012), accentMat, 0.125, 0.39, 0.135);

      // Split formal suit jacket skirt (allows kicking without clipping)
      const suitSkirt = new THREE.Group();
      suitSkirt.position.set(0, 0.04, 0);
      hips.add(suitSkirt);
      const sBack = add(
        suitSkirt,
        new THREE.CylinderGeometry(0.195, 0.215, 0.26, 20, 1, true, Math.PI * 0.35, Math.PI * 1.3),
        topMat,
        0,
        -0.13,
        -0.01,
      );
      sBack.scale.z = 0.75;
      cloth.kurtaSkirt = suitSkirt;
    }
  }

  // ------------------------------------------------------------ arms + elbows + hands
  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (chestTop + 0.024), 0.47, 0);
    torso.add(shoulder);
    const upper = add(shoulder, new THREE.CapsuleGeometry(0.06, 0.19, 8, 12), sleeveMat, 0, -0.135, 0);
    upper.scale.z = 0.94;
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);

    if (def.id === 'roy') {
      // Roy Paul (scan reference): shirt sleeves rolled up just below the elbow, bare forearms
      const rolled = add(elbow, new THREE.CylinderGeometry(0.066, 0.062, 0.085, 16), sleeveMat, 0, -0.045, 0);
      rolled.scale.z = 0.96;
      // Thick fabric fold of the rolled-up cuff
      add(elbow, new THREE.TorusGeometry(0.062, 0.013, 8, 18), sleeveMat, 0, -0.086, 0).rotation.x = Math.PI / 2;
      const fore = add(elbow, new THREE.CapsuleGeometry(0.045, 0.19, 8, 12), skin, 0, -0.14, 0);
      fore.scale.z = 0.93;
    } else if (def.id === 'swami') {
      // King Swami: full-length tailored suit sleeve with crisp cuff
      const fore = add(elbow, new THREE.CapsuleGeometry(0.054, 0.19, 8, 12), sleeveMat, 0, -0.115, 0);
      fore.scale.z = 0.94;
      add(elbow, new THREE.CylinderGeometry(0.052, 0.05, 0.045, 14), mk(0xf6f6f4, 0.65), 0, -0.218, 0);
    } else if (isSaree) {
      // Short saree blouse sleeve with gold zari arm border + skin forearm
      add(shoulder, new THREE.CylinderGeometry(0.062, 0.064, 0.04, 14), accentMat, 0, -0.18, 0);
      const bareUpper = add(shoulder, new THREE.CapsuleGeometry(0.05, 0.08, 6, 10), skin, 0, -0.24, 0);
      bareUpper.scale.z = 0.92;
      const fore = add(elbow, new THREE.CapsuleGeometry(0.045, 0.185, 8, 12), skin, 0, -0.12, 0);
      fore.scale.z = 0.92;
      // Gold bangles on wrists
      add(elbow, new THREE.TorusGeometry(0.048, 0.008, 6, 16), accentMat, 0, -0.205, 0).rotation.x = Math.PI / 2;
    } else if (def.id === 'valli') {
      // Neethu: loose elbow-length kurta sleeve with gold piping, bare forearm
      const cuffAccent = mk(0xf6c96b, 0.45, 0.25);
      const lowerSleeve = add(elbow, new THREE.CapsuleGeometry(0.058, 0.1, 8, 12), sleeveMat, 0, -0.05, 0);
      lowerSleeve.scale.z = 0.94;
      add(elbow, new THREE.CylinderGeometry(0.06, 0.057, 0.028, 14), cuffAccent, 0, -0.118, 0);
      const fore = add(elbow, new THREE.CapsuleGeometry(0.045, 0.15, 8, 12), skin, 0, -0.19, 0);
      fore.scale.z = 0.92;
    } else {
      // Sunitha: 3/4 churidar sleeve with embroidered cuff
      add(shoulder, new THREE.CylinderGeometry(0.065, 0.062, 0.05, 12), sleeveMat, 0, -0.255, 0);
      add(elbow, new THREE.CylinderGeometry(0.062, 0.058, 0.055, 14), mk(0xd8e8ff, 0.45, 0.25), 0, -0.02, 0);
      const fore = add(elbow, new THREE.CapsuleGeometry(0.046, 0.175, 8, 12), skin, 0, -0.135, 0);
      fore.scale.z = 0.92;
    }

    const hand = new THREE.Group();
    hand.position.set(0, -0.24, 0);
    elbow.add(hand);
    // Articulated palm + curled fighting fingers + thumb
    const palm = add(hand, sphere(0.05, 12, 10), skin, 0, -0.02, 0.006);
    palm.scale.set(0.95, 0.95, 0.65);
    const fingers = add(hand, new THREE.CapsuleGeometry(0.04, 0.045, 6, 10), skin, 0, -0.062, 0.015);
    fingers.scale.set(0.94, 0.9, 0.6);
    const thumb = add(hand, new THREE.CapsuleGeometry(0.017, 0.032, 6, 8), skin, side * -0.046, -0.025, 0.026);
    thumb.rotation.z = side * 0.45;
    return { shoulder, elbow, hand };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  if (def.id === 'roy') {
    // Roy Paul: black-strap wristwatch with a steel dial on the left wrist (as in the scan)
    add(armL.elbow, new THREE.CylinderGeometry(0.049, 0.049, 0.028, 16), mk(0x141416, 0.5, 0.2), 0, -0.212, 0);
    const dial = add(armL.elbow, new THREE.CylinderGeometry(0.026, 0.026, 0.014, 16), mk(0x9aa0a6, 0.25, 0.9), 0, -0.212, 0.042);
    dial.rotation.x = Math.PI / 2;
  } else {
    // Subtle metallic wristwatch on left wrist
    add(armL.elbow, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 14), mk(0x9ca2a8, 0.3, 0.8), 0, -0.205, 0);
  }

  // ------------------------------------------------------------ neck + head + facial controls
  const neck = new THREE.Group();
  neck.position.y = 0.575;
  torso.add(neck);
  const neckMesh = add(neck, new THREE.CylinderGeometry(0.072, 0.094, 0.13, 16), skin, 0, 0.062, 0);
  neckMesh.scale.z = 0.9;

  const head = new THREE.Group();
  head.position.y = 0.315;
  neck.add(head);

  // Physically 3D-modelled head & face for ALL 5 characters (matching reference photos)
  const isMale = def.id === 'roy' || def.id === 'swami';
  const headGeo = new THREE.SphereGeometry(0.198, 32, 26);
  const hPos = headGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i++) {
    let x = hPos.getX(i);
    let y = hPos.getY(i);
    let z = hPos.getZ(i);
    const nx = x / 0.198;
    const ny = y / 0.198;
    const nz = z / 0.198;
    if (ny < 0) {
      x *= 1 - Math.abs(ny) * (isMale ? 0.18 : 0.25);
      z *= 1 - Math.abs(ny) * 0.1;
    } else {
      x *= 1 + ny * 0.04;
    }
    if (nz > 0.25 && ny > 0.08 && ny < 0.38) z += 0.011;
    if (nz > 0.3 && ny > -0.25 && ny < 0.05 && Math.abs(nx) > 0.25) z += 0.01;
    if (nz > 0.2 && ny < -0.6) z += isMale ? 0.014 : 0.01;
    hPos.setXYZ(i, x * (isMale ? 0.78 : 0.74), y * (isMale ? 0.94 : 0.91), z * 0.86);
  }
  headGeo.computeVertexNormals();
  add(head, headGeo, skin);

  // 3D Ears
  for (const sx of [-1, 1]) {
    const ear = add(head, sphere(0.031, 10, 8), skin, sx * (isMale ? 0.158 : 0.15), -0.008, -0.005);
    ear.scale.set(0.45, 1.15, 0.75);
  }

  // 3D Eyes (sclera, dark-brown iris, pupil, specular catchlight, upper eyelid)
  const irisMat = mk(0x3a2013, 0.3, 0.08);
  const lidMat = mk(p.skin, 0.82);
  lidMat.color.multiplyScalar(0.86);
  for (const sx of [-1, 1]) {
    const eye = add(head, sphere(0.031, 12, 10), white, sx * 0.058, 0.025, 0.145);
    eye.scale.set(1.12, 0.84, 0.65);
    add(head, sphere(0.018, 10, 8), irisMat, sx * 0.058, 0.025, 0.16);
    add(head, sphere(0.01, 8, 6), dark, sx * 0.058, 0.025, 0.168);
    add(head, sphere(0.004, 6, 6), white, sx * 0.062, 0.03, 0.174);
    const lid = add(head, new THREE.SphereGeometry(0.033, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.44), lidMat, sx * 0.058, 0.029, 0.146);
    lid.scale.set(1.15, 0.85, 0.7);
    lid.rotation.x = -0.2;
  }

  // Expressive 3D eyebrows
  const browL = add(head, new THREE.CapsuleGeometry(isMale ? 0.009 : 0.007, 0.05, 6, 8), hairMat, -0.058, 0.068, 0.158);
  browL.rotation.z = Math.PI / 2 + 0.06;
  const browR = add(head, new THREE.CapsuleGeometry(isMale ? 0.009 : 0.007, 0.05, 6, 8), hairMat, 0.058, 0.068, 0.158);
  browR.rotation.z = Math.PI / 2 - 0.06;

  // Sculpted 3D Nose (bridge + rounded tip + nostril wings)
  const bridge = add(head, new THREE.CapsuleGeometry(0.012, 0.042, 6, 8), skin, 0, 0.006, 0.167);
  bridge.rotation.x = -0.35;
  add(head, sphere(0.019, 10, 8), skin, 0, -0.021, 0.183);
  for (const sx of [-1, 1]) {
    add(head, sphere(0.011, 8, 6), skin, sx * 0.014, -0.025, 0.173);
  }

  // 3D Mouth + teeth hint
  const mouthColor = isWoman ? mk(0x9e5048, 0.55) : lipMat;
  add(head, box(0.046, 0.011, 0.012), mk(0xf4eee4, 0.5), 0, -0.068, 0.157);
  const mouthObj = add(head, new THREE.CapsuleGeometry(0.009, 0.048, 6, 8), mouthColor, 0, -0.071, 0.161);
  mouthObj.rotation.z = Math.PI / 2;

  if (def.features.bindi) add(head, sphere(0.012, 8, 6), redBindi, 0, 0.088, 0.166);

  // Receding hairline for Roy & Swami; full hairline for Betsy, Sunitha, Neethu
  const capZ = isMale ? -0.048 : -0.022;
  const capScale = isMale ? 0.95 : 1.01;
  const hairCap = add(head, new THREE.SphereGeometry(0.168, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat, 0, 0.044, capZ);
  hairCap.scale.set(capScale, 0.98, 0.94);
  add(head, sphere(0.154, 18, 14), hairMat, 0, -0.004, -0.056).scale.set(capScale * 0.94, 1.0, 0.88);
  for (const sx of [-1, 1]) {
    add(head, sphere(0.045, 10, 8), hairMat, sx * 0.125, 0.055, isMale ? 0.012 : 0.032).scale.set(0.65, 1.1, 1.2);
  }

  if (def.features.bun) {
    // Betsy (HM Rajan): curly hair pulled back into curly cluster/ponytail
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const curl = add(
        head,
        sphere(0.062, 10, 8),
        hairMat,
        Math.cos(a) * 0.044,
        -0.065 + Math.sin(a) * 0.05,
        -0.185 - (i % 2) * 0.022,
      );
      curl.scale.set(1.0, 1.15, 0.9);
    }
    add(head, sphere(0.078, 12, 10), hairMat, 0, -0.02, -0.17);
  }
  if (def.features.ponytail) {
    // Neethu (Valli): side-swept dark curly ponytail over left shoulder
    const tailGroup = new THREE.Group();
    tailGroup.position.set(-0.07, -0.03, -0.17);
    head.add(tailGroup);
    add(tailGroup, sphere(0.068, 10, 8), hairMat, 0, 0, 0);
    add(tailGroup, new THREE.TorusGeometry(0.046, 0.011, 6, 12), accentMat, 0, -0.045, 0).rotation.x = Math.PI / 2;
    const tail = add(tailGroup, new THREE.CapsuleGeometry(0.046, 0.28, 8, 10), hairMat, -0.03, -0.19, 0.04);
    tail.rotation.z = -0.18;
    tail.rotation.x = -0.1;
    cloth.hairTail = tailGroup;
  }
  if (def.features.longHair) {
    // Sunitha: long wavy dark hair framing cheeks and cascading down back
    for (const sx of [-1, 1]) {
      const sideLock = add(head, new THREE.CapsuleGeometry(0.052, 0.34, 8, 10), hairMat, sx * 0.148, -0.16, -0.035);
      sideLock.rotation.z = sx * 0.08;
      sideLock.scale.z = 0.85;
    }
    const hairBack = new THREE.Group();
    hairBack.position.set(0, -0.04, -0.135);
    head.add(hairBack);
    for (let i = -1; i <= 1; i++) {
      const backLock = add(hairBack, new THREE.CapsuleGeometry(0.072, 0.38, 8, 10), hairMat, i * 0.068, -0.18, -0.02);
      backLock.rotation.x = -0.08;
    }
    cloth.hairTail = hairBack;
  }
  if (def.features.moustache && !def.features.beard) {
    // Roy Paul: thick sculpted moustache matching photo
    const stache = add(head, new THREE.CapsuleGeometry(0.013, 0.068, 6, 10), hairMat, 0, -0.046, 0.167);
    stache.rotation.z = Math.PI / 2;
  }
  if (def.features.beard) {
    // King Swami: exact beard + moustache + soul-patch
    const beardMat = mk(0x1e1918, 0.82, 0.02);
    const stache = add(head, new THREE.CapsuleGeometry(0.014, 0.068, 6, 10), beardMat, 0, -0.048, 0.166);
    stache.rotation.z = Math.PI / 2;
    for (const sx of [-1, 1]) {
      const wing = add(head, new THREE.CapsuleGeometry(0.011, 0.028, 6, 8), beardMat, sx * 0.046, -0.06, 0.156);
      wing.rotation.z = sx * 0.45;
    }
    add(head, sphere(0.015, 8, 6), beardMat, 0, -0.095, 0.16);
    const jawBeard = add(head, sphere(0.145, 20, 16), beardMat, 0, -0.098, 0.036);
    jawBeard.scale.set(0.84, 0.68, 0.86);
    const chinBeard = add(head, sphere(0.075, 14, 10), beardMat, 0, -0.148, 0.088);
    chinBeard.scale.set(0.92, 0.72, 0.85);
    for (const sx of [-1, 1]) {
      const sideburn = add(head, new THREE.CapsuleGeometry(0.016, 0.085, 6, 8), beardMat, sx * 0.132, -0.03, 0.055);
      sideburn.rotation.x = 0.28;
    }
  }
  if (def.features.glasses) {
    // Half-rim glasses (silver rimless for Betsy, gunmetal for Swami)
    const frameMat = mk(def.id === 'rajan' ? 0x9aa2aa : 0x222428, 0.25, 0.78);
    const lensMat = mk(0xdff2ff, 0.08, 0.1, { transparent: true, opacity: 0.2, depthWrite: false });
    for (const sx of [-1, 1]) {
      add(head, box(0.066, 0.007, 0.009), frameMat, sx * 0.058, 0.046, 0.175);
      add(head, box(0.007, 0.018, 0.008), frameMat, sx * 0.088, 0.037, 0.174);
      add(head, box(0.007, 0.007, 0.15), frameMat, sx * 0.115, 0.037, 0.095);
      add(head, box(0.062, 0.035, 0.004), lensMat, sx * 0.058, 0.029, 0.174);
    }
    add(head, box(0.034, 0.007, 0.008), frameMat, 0, 0.044, 0.176);
  }

  // Personal earrings
  if (def.id === 'rajan') {
    for (const sx of [-1, 1]) add(head, sphere(0.014, 8, 6), mk(0xf7f4ea, 0.25, 0.2), sx * 0.158, -0.052, 0.01);
  }
  if (def.id === 'sunitha' || def.id === 'valli') {
    const earMat = def.id === 'valli' ? mk(0xf6c96b, 0.25, 0.7) : mk(0xd8dde2, 0.3, 0.6);
    for (const sx of [-1, 1]) add(head, sphere(0.013, 8, 6), earMat, sx * 0.156, -0.054, 0.01);
  }

  // ------------------------------------------------------------ signature props & Swami's royal crown
  const props: Record<string, THREE.Object3D> = {};
  const glow = (color: number, opacity = 1): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });

  if (def.id === 'roy') {
    const gauntlet = new THREE.Group();
    gauntlet.add(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 8, 18), mk(0xffd23f, 0.28, 0.65)));
    gauntlet.add(new THREE.Mesh(sphere(0.075, 12, 10), glow(0xfff0a0)));
    gauntlet.position.set(0, -0.025, 0.03);
    armR.hand.add(gauntlet);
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
    mega.position.set(0, -0.025, 0.02);
    armL.hand.add(mega);
    mega.visible = false;
    props.megaphone = mega;
  }
  if (def.id === 'valli') {
    const phone = new THREE.Group();
    phone.add(new THREE.Mesh(box(0.055, 0.11, 0.018), mk(0x1b1b22, 0.35, 0.6)));
    const screen = new THREE.Mesh(box(0.045, 0.085, 0.004), glow(0x8effc0));
    screen.position.z = 0.011;
    phone.add(screen);
    phone.position.set(0, -0.035, 0.05);
    phone.rotation.x = -0.4;
    armR.hand.add(phone);
    phone.visible = false;
    props.phone = phone;
  }
  if (def.id === 'swami') {
    // Detailed Royal Gold & Jeweled Crown fitted snugly onto King Swami's head
    const crown = new THREE.Group();
    const goldMat = mk(0xffcf3f, 0.22, 0.88);
    const velvetMat = mk(0x7c1124, 0.85, 0.04);
    const rubyMat = mk(0xe61c38, 0.15, 0.35);
    const sapphireMat = mk(0x2584ff, 0.15, 0.35);

    const innerCap = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), velvetMat);
    innerCap.position.y = 0.01;
    crown.add(innerCap);

    const baseBand = new THREE.Mesh(new THREE.CylinderGeometry(0.156, 0.148, 0.055, 22), goldMat);
    crown.add(baseBand);
    const lowerRim = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.014, 8, 22), goldMat);
    lowerRim.rotation.x = Math.PI / 2;
    lowerRim.position.y = -0.025;
    crown.add(lowerRim);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const cx = Math.cos(a) * 0.15;
      const cz = Math.sin(a) * 0.15;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.03, i % 2 === 0 ? 0.115 : 0.085, 6), goldMat);
      spire.position.set(cx, i % 2 === 0 ? 0.075 : 0.062, cz);
      crown.add(spire);
      const pearlTip = new THREE.Mesh(sphere(0.015, 8, 6), goldMat);
      pearlTip.position.set(cx, i % 2 === 0 ? 0.135 : 0.105, cz);
      crown.add(pearlTip);
      const gem = new THREE.Mesh(sphere(0.016, 8, 6), i % 2 === 0 ? rubyMat : sapphireMat);
      gem.position.set(Math.cos(a) * 0.158, 0, Math.sin(a) * 0.158);
      crown.add(gem);
    }
    crown.position.set(0, 0.165, -0.028);
    crown.rotation.x = -0.08;
    head.add(crown);
    props.crown = crown;

    const staff = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 1.15, 8), mk(0x4a2f18, 0.7));
    rod.position.y = -0.1;
    staff.add(rod);
    const orb = new THREE.Mesh(sphere(0.09, 12, 10), glow(0xb388ff));
    orb.position.y = 0.52;
    staff.add(orb);
    staff.position.set(0, -0.03, 0.04);
    armL.hand.add(staff);
    staff.visible = false;
    props.staff = staff;
  }

  // Stable node names so the same rig can be rebuilt from an exported .glb
  const namedParts: Array<[THREE.Object3D, string]> = [
    [root, 'CharacterRoot'],
    [body, 'Body'],
    [hips, 'Hips'],
    [waist, 'Waist'],
    [torso, 'Torso'],
    [neck, 'Neck'],
    [head, 'Head'],
    [armL.shoulder, 'Shoulder_L'],
    [armR.shoulder, 'Shoulder_R'],
    [armL.elbow, 'Elbow_L'],
    [armR.elbow, 'Elbow_R'],
    [armL.hand, 'Hand_L'],
    [armR.hand, 'Hand_R'],
    [legL.hip, 'Hip_L'],
    [legR.hip, 'Hip_R'],
    [legL.knee, 'Knee_L'],
    [legR.knee, 'Knee_R'],
    [legL.foot, 'Foot_L'],
    [legR.foot, 'Foot_R'],
    [browL, 'Brow_L'],
    [browR, 'Brow_R'],
    [mouthObj, 'Mouth'],
    [shadow, 'Shadow'],
  ];
  for (const [obj, name] of namedParts) obj.name = name;
  for (const [key, obj] of Object.entries(props)) obj.name = `Prop_${key}`;

  root.scale.setScalar(def.scale);
  return {
    root,
    body,
    hips,
    waist,
    torso,
    neck,
    head,
    armL: armL.shoulder,
    armR: armR.shoulder,
    elbowL: armL.elbow,
    elbowR: armR.elbow,
    handL: armL.hand,
    handR: armR.hand,
    legL: legL.hip,
    legR: legR.hip,
    kneeL: legL.knee,
    kneeR: legR.knee,
    footL: legL.foot,
    footR: legR.foot,
    browL,
    browR,
    mouthObj,
    shadow,
    cloth,
    clothLagX: 0,
    clothLagY: 0,
    mats,
    props,
    def,
    hop: 0,
  };
}

type Pose = {
  hipY: number;
  hipX: number;
  bodyX: number;
  bodyZ: number;
  waistX: number;
  waistY: number;
  waistZ: number;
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
  footL: number;
  footR: number;
  hop: number;
};

/**
 * Professional multi-phase procedural skeletal animation + secondary cloth physics.
 * Drives weight shift, hip/waist/torso counter-rotation, supporting-leg balance,
 * attack windup/active/follow-through, directional hit reactions, knockdown & getup.
 */
export function animateRig(rig: Rig, f: Fighter, time: number, dt: number): void {
  const bob = f.def.style.bob;
  const sway = f.def.style.sway;
  const anim = time;

  const pose: Pose = {
    hipY: 0.94,
    hipX: 0,
    bodyX: 0,
    bodyZ: 0,
    waistX: 0,
    waistY: 0,
    waistZ: 0,
    torsoX: 0.05,
    torsoY: 0,
    torsoZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    armLX: -0.35,
    armLZ: -0.24,
    armLY: 0,
    elbowL: -1.15,
    armRX: -0.45,
    armRZ: 0.24,
    armRY: 0,
    elbowR: -1.25,
    legLX: -0.14,
    legRX: 0.16,
    kneeL: 0.22,
    kneeR: 0.18,
    footL: -0.06,
    footR: 0.04,
    hop: 0,
  };

  let shoutOpen = false;

  switch (f.state) {
    case 'idle': {
      const b = Math.sin(anim * 3.1);
      const b2 = Math.sin(anim * 1.55);
      pose.hipY = 0.92 + b * 0.015 * bob;
      pose.kneeL = 0.26 - b * 0.04;
      pose.kneeR = 0.24 - b * 0.04;

      if (f.def.id === 'roy') {
        // Boxer's bounce
        pose.waistY = -0.22 + b2 * 0.08 * sway;
        pose.torsoX = 0.08 + b * 0.025;
        pose.armLX = -0.85 + b * 0.08;
        pose.elbowL = -1.45;
        pose.armRX = -0.92 - b * 0.08;
        pose.elbowR = -1.55;
        pose.legLX = -0.22;
        pose.legRX = 0.24;
      } else if (f.def.id === 'rajan') {
        // Betsy: composed martial teacher stance
        pose.waistY = -0.18;
        pose.torsoX = 0.03 + b * 0.015;
        pose.armLX = -0.75;
        pose.elbowL = -1.35;
        pose.armRX = -0.45 + b * 0.05;
        pose.elbowR = -1.15;
      } else if (f.def.id === 'sunitha') {
        // Aggressive forward-leaning brawler
        pose.torsoX = 0.14 + b * 0.03;
        pose.waistY = 0.12 * b2;
        pose.armLX = -1.02 + b * 0.1;
        pose.armRX = -1.02 - b * 0.1;
        pose.elbowL = -1.5;
        pose.elbowR = -1.5;
        pose.legLX = -0.28;
        pose.legRX = 0.28;
        pose.kneeL = 0.36;
        pose.kneeR = 0.32;
      } else if (f.def.id === 'valli') {
        // Neethu: nimble kickboxing rhythm
        pose.hipY = 0.92 + Math.abs(Math.sin(anim * 4.4)) * 0.028;
        pose.waistY = -0.32;
        pose.armLX = -0.72;
        pose.armRX = -0.82;
        pose.elbowL = -1.25;
        pose.elbowR = -1.35;
        pose.legLX = -0.24;
        pose.legRX = 0.26;
      } else {
        // King Swami: imposing heavy boss stance
        pose.hipY = 0.94 + b * 0.01;
        pose.torsoX = 0.02 + b * 0.015;
        pose.waistY = -0.14;
        pose.armLX = -0.55;
        pose.armLZ = -0.34;
        pose.elbowL = -1.15;
        pose.armRX = 0.08 + b * 0.04;
        pose.armRZ = 0.28;
        pose.elbowR = -0.65;
        pose.legLX = -0.2;
        pose.legRX = 0.2;
      }
      pose.headY = -(pose.waistY + pose.torsoY) * 0.55;
      break;
    }

    case 'walk':
    case 'run': {
      const running = f.state === 'run';
      const forward = f.moveVel * f.facing >= -0.05;
      const spd = running ? 13.5 : 9.2;
      const ph = anim * spd * (forward ? 1 : -0.85);
      const s = Math.sin(ph);
      const c = Math.cos(ph);
      const stride = running ? 0.82 : 0.54;
      pose.legLX = s * stride;
      pose.legRX = -s * stride;
      pose.kneeL = Math.max(0, -s) * (running ? 1.25 : 0.92) + 0.14;
      pose.kneeR = Math.max(0, s) * (running ? 1.25 : 0.92) + 0.14;
      pose.footL = -s * 0.24;
      pose.footR = s * 0.24;
      pose.hipY = (running ? 0.89 : 0.92) + Math.abs(c) * (running ? 0.045 : 0.025);
      pose.waistY = s * (running ? 0.24 : 0.12);
      pose.torsoX = running ? 0.26 : forward ? 0.1 : -0.05;
      if (running || forward) {
        pose.armLX = -s * (running ? 0.95 : 0.55) - 0.35;
        pose.armRX = s * (running ? 0.95 : 0.55) - 0.35;
        pose.elbowL = running ? -1.45 : -1.05;
        pose.elbowR = running ? -1.45 : -1.05;
      } else {
        // Backing up defensively with hands up
        pose.armLX = -0.95;
        pose.armRX = -0.9;
        pose.elbowL = -1.48;
        pose.elbowR = -1.48;
      }
      break;
    }

    case 'jump': {
      const rising = f.vy > 0;
      pose.hipY = 0.9;
      pose.legLX = rising ? -0.78 : -0.35;
      pose.kneeL = rising ? 1.28 : 0.62;
      pose.legRX = rising ? -0.25 : 0.15;
      pose.kneeR = rising ? 0.65 : 0.35;
      pose.footL = rising ? 0.35 : -0.25;
      pose.footR = rising ? 0.25 : -0.2;
      pose.armLX = rising ? -1.25 : -0.8;
      pose.armRX = rising ? -1.2 : -0.8;
      pose.armLZ = -0.52;
      pose.armRZ = 0.52;
      pose.elbowL = -0.95;
      pose.elbowR = -0.95;
      pose.torsoX = rising ? 0.1 : 0.18;
      break;
    }

    case 'land': {
      const p = 1 - Math.min(1, f.t / 0.11);
      pose.hipY = 0.94 - 0.18 * p;
      pose.torsoX = 0.24 * p;
      pose.kneeL = 0.22 + 0.62 * p;
      pose.kneeR = 0.2 + 0.62 * p;
      pose.legLX = -0.32 * p;
      pose.legRX = 0.18 * p;
      pose.armLX = -0.45 + 0.3 * p;
      pose.armRX = -0.45 + 0.3 * p;
      pose.armLZ = -0.45 * p - 0.2;
      pose.armRZ = 0.45 * p + 0.2;
      break;
    }

    case 'attack': {
      const a = f.attack;
      if (!a) break;
      const activeEnd = a.startup + a.active;
      const total = activeEnd + a.recovery;
      const windP = Math.min(1, f.t / Math.max(0.001, a.startup));
      const recP = f.t > activeEnd ? Math.min(1, (f.t - activeEnd) / Math.max(0.001, a.recovery)) : 0;

      if (a.type === 'punch') {
        const useLeft = f.comboCount % 2 === 1;
        const sgn = useLeft ? -1 : 1;
        if (f.t < a.startup) {
          // Windup: coil hips & shoulder back, load rear knee
          pose.hipY = 0.9 - 0.04 * windP;
          pose.waistY = 0.32 * sgn * windP;
          pose.torsoY = 0.18 * sgn * windP;
          pose.torsoX = 0.06;
          if (useLeft) {
            pose.armLX = 0.35 * windP;
            pose.elbowL = -1.65;
            pose.armRX = -1.0;
            pose.elbowR = -1.4;
          } else {
            pose.armRX = 0.35 * windP;
            pose.elbowR = -1.65;
            pose.armLX = -1.0;
            pose.elbowL = -1.4;
          }
          pose.legLX = -0.22;
          pose.legRX = 0.26;
          pose.kneeL = 0.32;
          pose.kneeR = 0.35;
        } else if (f.t <= activeEnd) {
          // Explosive strike: snap hips & shoulder forward, extend arm, plant front foot
          pose.hipY = 0.89;
          pose.hipX = 0.06;
          pose.waistY = -0.42 * sgn;
          pose.torsoY = -0.32 * sgn;
          pose.torsoX = 0.16;
          pose.headY = 0.55 * sgn;
          if (useLeft) {
            pose.armLX = -1.62;
            pose.armLZ = 0.12;
            pose.elbowL = -0.05;
            pose.armRX = -0.85;
            pose.elbowR = -1.55;
          } else {
            pose.armRX = -1.62;
            pose.armRZ = -0.12;
            pose.elbowR = -0.05;
            pose.armLX = -0.85;
            pose.elbowL = -1.55;
          }
          pose.legLX = -0.36;
          pose.kneeL = 0.45;
          pose.legRX = 0.34;
          pose.kneeR = 0.2;
          pose.footR = 0.22;
        } else {
          // Follow-through -> retract cleanly to guard
          const easeBack = 1 - recP;
          pose.hipY = 0.91;
          pose.waistY = -0.35 * sgn * easeBack;
          pose.torsoY = -0.25 * sgn * easeBack;
          pose.torsoX = 0.14 * easeBack + 0.05;
          pose.headY = 0.4 * sgn * easeBack;
          if (useLeft) {
            pose.armLX = -1.55 * easeBack - 0.55 * recP;
            pose.elbowL = -0.1 * easeBack - 1.25 * recP;
          } else {
            pose.armRX = -1.55 * easeBack - 0.55 * recP;
            pose.elbowR = -0.1 * easeBack - 1.25 * recP;
          }
          pose.legLX = -0.26;
          pose.legRX = 0.24;
        }
      } else {
        // Multi-phase Kick: weight transfer onto planted left leg -> chamber -> snap extension -> retract
        if (f.t < a.startup) {
          // Weight shift + high knee chamber
          pose.hipY = 0.93;
          pose.hipX = -0.05 * windP;
          pose.legLX = 0.06;
          pose.kneeL = 0.22;
          pose.legRX = -1.18 * windP;
          pose.kneeR = 1.68 * windP;
          pose.footR = 0.35 * windP;
          pose.waistY = -0.25 * windP;
          pose.torsoX = -0.12 * windP;
          pose.torsoZ = -0.14 * windP;
          pose.armLX = -0.7;
          pose.armRX = -0.9;
          pose.elbowL = -1.35;
          pose.elbowR = -1.4;
        } else if (f.t <= activeEnd) {
          // Full snap extension + counter-lean torso balance
          pose.hipY = 0.95;
          pose.hipX = -0.06;
          pose.legLX = 0.08;
          pose.kneeL = 0.18;
          pose.footL = -0.12;
          pose.legRX = -1.58;
          pose.kneeR = 0.06;
          pose.footR = 0.4;
          pose.waistY = 0.36;
          pose.torsoY = 0.24;
          pose.torsoX = -0.34;
          pose.torsoZ = -0.22;
          pose.headY = -0.45;
          pose.headX = 0.18;
          pose.armLX = 0.45;
          pose.armLZ = -0.55;
          pose.armRX = -1.15;
          pose.armRZ = 0.55;
          pose.elbowL = -0.8;
          pose.elbowR = -0.95;
        } else {
          // Controlled retract & plant foot
          const easeBack = Math.max(0, 1 - Math.min(1, (f.t - activeEnd) / Math.max(0.01, total - activeEnd)));
          pose.hipY = 0.93;
          pose.legRX = -1.3 * easeBack;
          pose.kneeR = 1.25 * Math.sin(easeBack * Math.PI);
          pose.torsoX = -0.28 * easeBack;
          pose.torsoZ = -0.15 * easeBack;
          pose.waistY = 0.28 * easeBack;
          pose.legLX = 0.06;
          pose.kneeL = 0.2;
        }
      }
      break;
    }

    case 'block': {
      pose.armRX = -1.18;
      pose.armRZ = -0.36;
      pose.elbowR = -1.65;
      pose.armLX = -1.08;
      pose.armLZ = 0.34;
      pose.elbowL = -1.68;
      pose.torsoX = 0.14;
      pose.waistY = -0.15;
      pose.hipY = 0.89;
      pose.legLX = -0.22;
      pose.legRX = 0.24;
      pose.kneeL = 0.32;
      pose.kneeR = 0.32;
      break;
    }

    case 'dodge': {
      const w = Math.sin(Math.min(1, f.t / 0.36) * Math.PI);
      pose.hipY = 0.92 - 0.18 * w;
      pose.torsoX = -0.42 * w;
      pose.waistY = -0.45 * w;
      pose.bodyZ = 0.22 * w;
      pose.armLX = 0.55;
      pose.armRX = 0.45;
      pose.kneeL = 0.48 * w + 0.15;
      pose.kneeR = 0.38 * w + 0.15;
      pose.legLX = -0.28 * w;
      pose.legRX = 0.3 * w;
      break;
    }

    case 'hit': {
      const w = Math.sin(Math.min(1, f.t / Math.max(0.12, f.stun + 0.05)) * Math.PI * 0.85);
      const isHeavy = f.hitKind === 'heavy' || f.hitKind === 'super';
      const relDir = f.hitDir * f.facing; // -1 when hit from front
      if (isHeavy) {
        // Heavy kick/impact: deep torso fold + arm fling + head snap + stagger step
        pose.hipY = 0.87;
        pose.bodyX = 0.18 * w * relDir;
        pose.torsoX = -0.48 * w;
        pose.waistY = 0.38 * w;
        pose.headX = -0.44 * w;
        pose.armLX = 0.9;
        pose.armRX = 0.85;
        pose.armLZ = -0.65;
        pose.armRZ = 0.65;
        pose.elbowL = -0.35;
        pose.elbowR = -0.4;
        pose.legLX = -0.35 * w;
        pose.legRX = 0.28 * w;
        pose.kneeL = 0.38;
      } else {
        // Light punch: quick head snap & upper shoulder twist
        pose.hipY = 0.91;
        pose.torsoX = -0.26 * w;
        pose.torsoY = 0.32 * w;
        pose.headX = -0.36 * w;
        pose.headY = 0.25 * w;
        pose.armLX = -0.4;
        pose.armRX = 0.35;
        pose.elbowL = -1.0;
        pose.elbowR = -0.8;
      }
      shoutOpen = w > 0.45;
      break;
    }

    case 'knockdown': {
      // Airborne launch -> mat impact -> flat recovery lie
      const airP = Math.min(1, f.t / 0.38);
      if (!f.kdGrounded && f.y > 0.08) {
        pose.bodyX = -1.35 * airP;
        pose.bodyZ = 0.14 * airP;
        pose.hipY = 0.86;
        pose.armLX = 0.7;
        pose.armRX = 0.55;
        pose.armLZ = -0.8;
        pose.armRZ = 0.8;
        pose.legLX = -0.45;
        pose.kneeL = 0.65;
        pose.legRX = -0.25;
        pose.kneeR = 0.4;
      } else {
        pose.bodyX = -1.52;
        pose.bodyZ = 0.1;
        pose.hipY = 0.24;
        pose.torsoX = 0.05;
        pose.armLX = 0.35;
        pose.armRX = 0.22;
        pose.armLZ = -0.75;
        pose.armRZ = 0.75;
        pose.elbowL = -0.3;
        pose.elbowR = -0.3;
        pose.legLX = -0.05;
        pose.legRX = 0.08;
        pose.kneeL = 0.12;
        pose.kneeR = 0.18;
      }
      break;
    }

    case 'getup': {
      // Push up smoothly from the mat back to fighting stance
      const p = Math.min(1, f.t / 0.42);
      if (p < 0.55) {
        const p1 = p / 0.55;
        pose.bodyX = THREE.MathUtils.lerp(-1.52, -0.45, p1);
        pose.hipY = THREE.MathUtils.lerp(0.24, 0.72, p1);
        pose.torsoX = 0.45 * p1;
        pose.armLX = -0.85;
        pose.armRX = -0.85;
        pose.elbowL = -0.4;
        pose.elbowR = -0.4;
        pose.kneeL = 1.1 * p1;
        pose.kneeR = 0.8 * p1;
      } else {
        const p2 = (p - 0.55) / 0.45;
        pose.bodyX = THREE.MathUtils.lerp(-0.45, 0, p2);
        pose.hipY = THREE.MathUtils.lerp(0.72, 0.94, p2);
        pose.torsoX = THREE.MathUtils.lerp(0.45, 0.05, p2);
        pose.kneeL = THREE.MathUtils.lerp(1.1, 0.22, p2);
        pose.kneeR = THREE.MathUtils.lerp(0.8, 0.18, p2);
      }
      break;
    }

    case 'stunned': {
      const w = Math.sin(anim * 27) * 0.14;
      pose.torsoZ = w;
      pose.waistZ = -w * 0.5;
      pose.headZ = -w * 1.5;
      pose.headY = Math.sin(anim * 19) * 0.25;
      pose.armLX = 0.32;
      pose.armRX = 0.22;
      pose.elbowL = -0.25;
      pose.elbowR = -0.25;
      pose.hipY = 0.91;
      pose.kneeL = 0.22;
      pose.kneeR = 0.22;
      break;
    }

    case 'super': {
      const pw = f.def.power;
      const st = f.superTime;
      shoutOpen = true;
      switch (pw.kind) {
        case 'smash': {
          if (st < pw.windup * 0.45) {
            pose.hipY = 0.78;
            pose.kneeL = 0.78;
            pose.kneeR = 0.78;
            pose.armRX = -2.6;
            pose.armLX = -0.6;
            pose.elbowR = -0.35;
            pose.torsoX = -0.15;
          } else {
            const t = Math.min(1, (st - pw.windup * 0.45) / (pw.windup * 0.55));
            pose.hop = Math.sin(t * Math.PI) * 0.65;
            pose.armRX = -2.9;
            pose.elbowR = -0.1;
            pose.torsoX = -0.18;
            pose.legLX = -0.5;
            pose.kneeL = 0.85;
          }
          if (st > pw.windup) {
            pose.hop = Math.max(0, 0.65 - (st - pw.windup) * 2.5);
            pose.armRX = 0.45;
            pose.torsoX = 0.42;
            pose.kneeL = 0.42;
            pose.kneeR = 0.42;
            pose.hipY = 0.84;
          }
          break;
        }
        case 'shock': {
          pose.armLX = -1.45 - Math.sin(anim * 34) * 0.12;
          pose.armLZ = -0.9;
          pose.elbowL = -0.15;
          pose.armRX = -1.45 + Math.sin(anim * 34) * 0.12;
          pose.armRZ = 0.9;
          pose.elbowR = -0.15;
          pose.torsoX = -0.14;
          pose.headX = -0.18;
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
          break;
        }
        case 'phone': {
          if (st < pw.windup * 0.82) {
            pose.armRX = -2.35;
            pose.armRZ = 0.5;
            pose.elbowR = -1.65;
            pose.headY = -0.22;
            pose.torsoY = 0.16;
          } else {
            pose.armRX = -1.72;
            pose.elbowR = -0.05;
            pose.torsoY = -0.44;
            pose.hipY = 0.88;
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
          pose.headZ = s * 0.2;
          break;
        }
      }
      break;
    }

    case 'ko': {
      const t = Math.min(1, f.t / 0.45);
      pose.bodyX = -1.52 * t;
      pose.bodyZ = 0.12 * t;
      pose.hipY = 0.94 - 0.7 * t;
      pose.armLX = 0.5;
      pose.armRX = 0.25;
      pose.armLZ = -0.85;
      pose.armRZ = 0.85;
      pose.elbowL = -0.25;
      pose.elbowR = -0.3;
      pose.legLX = -0.15;
      pose.legRX = 0.12;
      pose.kneeL = 0.2;
      pose.kneeR = 0.25;
      break;
    }

    case 'victory': {
      const b = Math.sin(anim * 6.2);
      if (f.def.id === 'roy') {
        pose.hop = Math.abs(Math.sin(anim * 5.2)) * 0.24;
        pose.armLX = -2.85 + b * 0.18;
        pose.armRX = -2.85 - b * 0.18;
        pose.elbowL = -0.2;
        pose.elbowR = -0.2;
        pose.headX = -0.22;
      } else if (f.def.id === 'rajan') {
        pose.armRX = -1.85;
        pose.armRZ = -0.3;
        pose.elbowR = -2.0;
        pose.armLX = 0.35;
        pose.elbowL = -1.1;
        pose.waistY = -0.15;
      } else if (f.def.id === 'sunitha') {
        pose.armLX = -2.05;
        pose.armRX = -2.05;
        pose.armLZ = -1.15;
        pose.armRZ = 1.15;
        pose.elbowL = -0.2;
        pose.elbowR = -0.2;
        pose.torsoX = -0.2;
      } else if (f.def.id === 'valli') {
        pose.armRX = -2.35;
        pose.armRZ = 0.5;
        pose.elbowR = -1.6;
        pose.armLX = 0.35;
        pose.elbowL = -0.5;
        pose.headY = -0.18;
      } else {
        pose.armLX = -2.3;
        pose.armRX = -2.3;
        pose.armLZ = -0.7;
        pose.armRZ = 0.7;
        pose.elbowL = -0.4;
        pose.elbowR = -0.4;
        pose.headZ = Math.sin(anim * 1.5) * 0.1;
      }
      break;
    }
  }

  // Smooth joint interpolation (blending across all states)
  const k = Math.min(1, 1 - Math.exp(-19 * dt));
  const ease = (obj: { rotation: THREE.Euler }, axis: 'x' | 'y' | 'z', target: number): void => {
    obj.rotation[axis] += (target - obj.rotation[axis]) * k;
  };

  ease(rig.body, 'x', pose.bodyX);
  ease(rig.body, 'z', pose.bodyZ);
  ease(rig.waist, 'x', pose.waistX);
  ease(rig.waist, 'y', pose.waistY);
  ease(rig.waist, 'z', pose.waistZ);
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
  ease(rig.footL, 'x', pose.footL);
  ease(rig.footR, 'x', pose.footR);
  rig.hips.position.y += (pose.hipY - rig.hips.position.y) * k;
  rig.hips.position.x += (pose.hipX - rig.hips.position.x) * k;

  rig.hop += (pose.hop - rig.hop) * k;
  rig.root.position.y = f.y + rig.hop + 0.1;

  // Keep ground shadow pinned to ring mat & scale inversely with jump height
  rig.shadow.position.y = -f.y - rig.hop - 0.082;
  const shadowScale = Math.max(0.45, 1 - f.y * 0.25);
  rig.shadow.scale.set(shadowScale, shadowScale, 1);
  (rig.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.25, 0.85 - f.y * 0.22);

  // Secondary cloth & hair physics (clamped so fabrics never clip into body/thighs!)
  const velX = (f.moveVel + f.vx) * f.facing;
  const targetLagX = THREE.MathUtils.clamp(-velX * 0.09, -0.35, 0.42);
  const targetLagY = THREE.MathUtils.clamp(-f.vy * 0.045, -0.25, 0.35);
  const ck = Math.min(1, 1 - Math.exp(-10 * dt));
  rig.clothLagX += (targetLagX - rig.clothLagX) * ck;
  rig.clothLagY += (targetLagY - rig.clothLagY) * ck;

  const legKickForward = Math.max(0, -rig.legL.rotation.x, -rig.legR.rotation.x);
  if (rig.cloth.pleats) {
    // Saree pleats lift slightly forward on kicks/strides so legs never clip through!
    rig.cloth.pleats.rotation.x = THREE.MathUtils.clamp(-legKickForward * 0.52 - Math.max(0, rig.clothLagX) * 0.2, -0.68, 0.18);
    rig.cloth.pleats.rotation.z = rig.waist.rotation.y * 0.3;
  }
  if (rig.cloth.pallu) {
    rig.cloth.pallu.rotation.x = THREE.MathUtils.clamp(0.14 + Math.max(0, -rig.clothLagX) * 0.75 + Math.abs(rig.clothLagY) * 0.5, 0.08, 0.72);
    rig.cloth.pallu.rotation.z = -0.08 + Math.sin(anim * 4.5) * 0.04;
  }
  if (rig.cloth.dupattaL) {
    rig.cloth.dupattaL.rotation.x = THREE.MathUtils.clamp(0.14 + Math.max(0, -rig.clothLagX) * 0.85 + Math.abs(rig.clothLagY) * 0.55, 0.06, 0.78);
    rig.cloth.dupattaL.rotation.z = Math.sin(anim * 4.2) * 0.05;
  }
  if (rig.cloth.dupattaR) {
    rig.cloth.dupattaR.rotation.x = THREE.MathUtils.clamp(0.14 + Math.max(0, -rig.clothLagX) * 0.85 + Math.abs(rig.clothLagY) * 0.55, 0.06, 0.78);
    rig.cloth.dupattaR.rotation.z = -Math.sin(anim * 4.2) * 0.05;
  }
  if (rig.cloth.kurtaSkirt) {
    rig.cloth.kurtaSkirt.rotation.x = THREE.MathUtils.clamp(-legKickForward * 0.35 + rig.clothLagX * 0.15, -0.45, 0.25);
  }
  if (rig.cloth.tie) {
    rig.cloth.tie.rotation.x = THREE.MathUtils.clamp(-0.08 - Math.abs(rig.clothLagX) * 0.45 - Math.abs(rig.clothLagY) * 0.35, -0.65, -0.05);
  }
  if (rig.cloth.hairTail) {
    rig.cloth.hairTail.rotation.x = THREE.MathUtils.clamp(0.08 + Math.max(0, -rig.clothLagX) * 0.55 + Math.abs(rig.clothLagY) * 0.4, 0.04, 0.65);
  }

  // Three-quarter fighting yaw towards opponent
  const targetYaw = f.facing === 1 ? 0.62 : -0.62;
  let yaw = rig.root.rotation.y;
  while (yaw - targetYaw > Math.PI) yaw -= Math.PI * 2;
  while (yaw - targetYaw < -Math.PI) yaw += Math.PI * 2;
  rig.root.rotation.y = yaw + (targetYaw - yaw) * Math.min(1, dt * 13);

  // Expressive 3D brow & mouth animation for all characters
  rig.mouthObj.visible = true;
  rig.mouthObj.scale.set(1, shoutOpen ? 2.2 : 1.0, 1);
  const angry = f.state === 'attack' || f.state === 'super';
  rig.browL.rotation.z = Math.PI / 2 + (angry ? 0.24 : 0.06);
  rig.browR.rotation.z = Math.PI / 2 - (angry ? 0.24 : 0.06);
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

/**
 * Rebuilds a {@link Rig} from an exported .glb hierarchy, matching the node names
 * written by {@link buildCharacter}. Returns null when the file is missing the
 * joint structure (caller then falls back to building the model in code).
 */
export function rigFromScene(root: THREE.Object3D, def: CharacterDef): Rig | null {
  const find = (name: string): THREE.Object3D | null => root.getObjectByName(name) ?? null;
  const required = [
    'Body',
    'Hips',
    'Waist',
    'Torso',
    'Neck',
    'Head',
    'Shoulder_L',
    'Shoulder_R',
    'Elbow_L',
    'Elbow_R',
    'Hand_L',
    'Hand_R',
    'Hip_L',
    'Hip_R',
    'Knee_L',
    'Knee_R',
    'Foot_L',
    'Foot_R',
    'Shadow',
    'Brow_L',
    'Brow_R',
    'Mouth',
  ];
  for (const name of required) if (!find(name)) return null;

  const rootNode = (find('CharacterRoot') ?? root) as THREE.Group;
  const mats: THREE.MeshStandardMaterial[] = [];
  const props: Record<string, THREE.Object3D> = {};
  rootNode.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      const material = mesh.material as THREE.Material | THREE.Material[];
      for (const m of Array.isArray(material) ? material : [material]) {
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) mats.push(m as THREE.MeshStandardMaterial);
      }
    }
    if (obj.name.startsWith('Prop_')) props[obj.name.slice(5)] = obj;
  });

  return {
    root: rootNode,
    body: find('Body') as THREE.Group,
    hips: find('Hips') as THREE.Group,
    waist: find('Waist') as THREE.Group,
    torso: find('Torso') as THREE.Group,
    neck: find('Neck') as THREE.Group,
    head: find('Head') as THREE.Group,
    armL: find('Shoulder_L') as THREE.Group,
    armR: find('Shoulder_R') as THREE.Group,
    elbowL: find('Elbow_L') as THREE.Group,
    elbowR: find('Elbow_R') as THREE.Group,
    handL: find('Hand_L') as THREE.Group,
    handR: find('Hand_R') as THREE.Group,
    legL: find('Hip_L') as THREE.Group,
    legR: find('Hip_R') as THREE.Group,
    kneeL: find('Knee_L') as THREE.Group,
    kneeR: find('Knee_R') as THREE.Group,
    footL: find('Foot_L') as THREE.Group,
    footR: find('Foot_R') as THREE.Group,
    browL: find('Brow_L') as THREE.Mesh,
    browR: find('Brow_R') as THREE.Mesh,
    mouthObj: find('Mouth') as THREE.Mesh,
    shadow: find('Shadow') as THREE.Mesh,
    cloth: {},
    clothLagX: 0,
    clothLagY: 0,
    mats,
    props,
    def,
    hop: 0,
  };
}

function defKey(rig: Rig): string {
  return rig.def.id;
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
