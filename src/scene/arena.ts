import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  blackboardTexture,
  clockTexture,
  floorTexture,
  nameBoardTexture,
  posterTexture,
  ringMatTexture,
  wainscotTexture,
} from './textures';

export interface CinematicEnv {
  flicker?: number;
  deskShake?: number;
  darkness?: number;
  tintColor?: number;
}

export interface Arena {
  group: THREE.Group;
  update(dt: number): void;
  setBossMode(on: boolean): void;
  setCinematicEnv(env: CinematicEnv | null): void;
}

export function createArena(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Arena {
  const group = new THREE.Group();
  scene.add(group);

  // Soft image-based lighting so PBR materials get highlights.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.05);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.42;

  const mat = (opts: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04, ...opts });

  const wallMat = mat({ color: 0xf6ecd9 });
  const woodMat = mat({ map: wainscotTexture(), roughness: 0.7 });
  const darkWood = mat({ color: 0x5a3820, roughness: 0.65 });
  const trimMat = mat({ color: 0xe4d6bb });
  const metalMat = mat({ color: 0x8d949b, roughness: 0.35, metalness: 0.75 });

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = false,
    receive = true,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  };

  const addPlane = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // ------------------------------------------------------------ room shell
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 26),
    mat({ map: floorTexture(), roughness: 0.88 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  group.add(floor);

  addBox(group, 34, 9, 0.5, wallMat, 0, 4.5, -8, false, true);
  addBox(group, 34, 2.35, 0.18, woodMat, 0, 1.17, -7.72);
  addBox(group, 34, 0.22, 0.34, trimMat, 0, 2.4, -7.68);
  addBox(group, 0.4, 9, 26, wallMat, -13.7, 4.5, -1);
  addBox(group, 0.4, 9, 26, wallMat, 13.7, 4.5, -1);
  addBox(group, 0.4, 2.35, 26, woodMat, -13.5, 1.17, -1);
  addBox(group, 0.4, 2.35, 26, woodMat, 13.5, 1.17, -1);
  addBox(group, 34, 0.4, 26, mat({ color: 0x2c2724 }), 0, 9.1, -1, false, false);

  // ceiling beams
  for (let i = -1; i <= 1; i++) {
    addBox(group, 34, 0.35, 0.6, mat({ color: 0x3a3430 }), 0, 8.85, -6 + i * 7);
  }

  // ------------------------------------------------------------ back wall decor
  // main blackboard
  const boardFrame = addBox(group, 7.4, 2.9, 0.16, darkWood, -1.2, 3.8, -7.6);
  boardFrame.castShadow = false;
  const boardFace = addPlane(
    group,
    7,
    2.55,
    new THREE.MeshStandardMaterial({ map: blackboardTexture(), roughness: 0.75 }),
    -1.2,
    3.8,
    -7.5,
  );
  boardFace.receiveShadow = true;
  addBox(group, 7.2, 0.12, 0.3, darkWood, -1.2, 2.45, -7.45);

  // giant illuminated school name board
  const nameTex = nameBoardTexture();
  addBox(group, 9.2, 2.3, 0.24, mat({ color: 0x3d2615, roughness: 0.6 }), -1.2, 6.15, -7.55);
  const nameFace = addPlane(
    group,
    8.9,
    2.05,
    new THREE.MeshStandardMaterial({
      map: nameTex,
      emissive: 0xffffff,
      emissiveMap: nameTex,
      emissiveIntensity: 0.55,
      roughness: 0.55,
    }),
    -1.2,
    6.15,
    -7.4,
  );
  nameFace.receiveShadow = false;

  // spotlights washing the board
  const boardSpot = new THREE.SpotLight(0xfff0c0, 220, 22, Math.PI / 5, 0.55, 1.2);
  boardSpot.position.set(-1.2, 8.6, -2.2);
  boardSpot.target.position.set(-1.2, 6.1, -7.5);
  group.add(boardSpot);
  group.add(boardSpot.target);

  // posters + charts + clock
  const poster = (kind: 'globe' | 'chart' | 'atoms' | 'timetable', x: number, y: number, w: number, h: number): void => {
    addBox(group, w + 0.1, h + 0.1, 0.06, trimMat, x, y, -7.72);
    const face = addPlane(
      group,
      w,
      h,
      new THREE.MeshStandardMaterial({ map: posterTexture(kind), roughness: 0.85 }),
      x,
      y,
      -7.66,
    );
    face.receiveShadow = false;
  };
  poster('globe', 8.6, 4.6, 1.5, 2.05);
  poster('chart', 10.4, 4.5, 1.6, 2.1);
  poster('atoms', -9.2, 4.6, 1.45, 2.0);
  poster('timetable', -11, 4.5, 1.55, 2.05);

  const clock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.52, 0.1, 28),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }),
  );
  clock.rotation.x = Math.PI / 2;
  clock.position.set(5.6, 5.7, -7.66);
  group.add(clock);
  const clockFace = addPlane(
    group,
    1,
    1,
    new THREE.MeshStandardMaterial({ map: clockTexture(), roughness: 0.6 }),
    5.6,
    5.7,
    -7.58,
  );
  clockFace.receiveShadow = false;

  // book shelf (left, like the reference photo)
  addBox(group, 2.6, 2.1, 0.55, darkWood, -10.6, 1.1, -7.1);
  for (let i = 0; i < 3; i++) {
    addBox(group, 2.4, 0.06, 0.5, trimMat, -10.6, 0.5 + i * 0.7, -7.05);
    for (let b = 0; b < 7; b++) {
      const bookMat = mat({
        color: [0xc94f3d, 0x3d6fc9, 0x4f9c5a, 0xd7a13c, 0x8a54b8][(i + b) % 5],
        roughness: 0.8,
      });
      addBox(
        group,
        0.1 + (b % 3) * 0.02,
        0.34 + ((b * 7) % 5) * 0.03,
        0.3,
        bookMat,
        -11.6 + b * 0.17,
        0.72 + i * 0.7,
        -7.05,
      );
    }
  }

  // windows on the right wall with green shutters and daylight
  for (let w = 0; w < 3; w++) {
    const z = -3.4 + w * 3.2;
    addBox(group, 0.14, 2.3, 2.7, mat({ color: 0xdfe9d8 }), 13.4, 4.6, z);
    const glow = addPlane(
      group,
      2.5,
      2.1,
      new THREE.MeshBasicMaterial({ color: 0xf2ffe0 }),
      13.31,
      4.6,
      z,
    );
    glow.rotation.y = -Math.PI / 2;
    for (let s = 0; s < 2; s++) {
      addBox(group, 0.12, 2.2, 0.55, mat({ color: 0x3f7f5a }), 13.24, 4.6, z + (s === 0 ? -1.1 : 1.1));
    }
    addBox(group, 0.12, 0.07, 2.3, mat({ color: 0x3f7f5a }), 13.24, 4.6, z);
  }

  // tube lights + fans
  const tubeMat = new THREE.MeshBasicMaterial({ color: 0xfff8e6 });
  const lamps: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const x = i < 2 ? -6.5 : 3.5;
    const z = -4 + (i % 2) * 5.5;
    addBox(group, 2.6, 0.12, 0.34, tubeMat, x, 8.55, z, false, false);
    const lamp = new THREE.PointLight(0xfff0d0, 26, 16, 2);
    lamp.position.set(x, 8.2, z);
    group.add(lamp);
    lamps.push(lamp);
  }

  const fans: THREE.Group[] = [];
  for (let i = 0; i < 2; i++) {
    const fan = new THREE.Group();
    fan.position.set(i === 0 ? -4.6 : 4.4, 8.35, -1.2 + i * 1.4);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), metalMat);
    rod.position.y = 0.3;
    fan.add(rod);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 12), metalMat);
    fan.add(hub);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.04, 0.24), mat({ color: 0xd8d2c4 }));
      blade.position.set(Math.cos((b / 3) * Math.PI * 2) * 0.7, -0.02, Math.sin((b / 3) * Math.PI * 2) * 0.7);
      blade.rotation.y = -(b / 3) * Math.PI * 2;
      fan.add(blade);
    }
    group.add(fan);
    fans.push(fan);
  }

  // ------------------------------------------------------------ desks & chairs
  const plastic = mat({ color: 0x2b4fa2, roughness: 0.5 });
  const makeDesk = (): THREE.Group => {
    const desk = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.72), mat({ color: 0xe8dcc2, roughness: 0.7 }));
    top.position.y = 0.74;
    top.castShadow = true;
    top.receiveShadow = true;
    desk.add(top);
    for (const [x, z] of [
      [-0.66, -0.28],
      [0.66, -0.28],
      [-0.66, 0.28],
      [0.66, 0.28],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), plastic);
      leg.position.set(x, 0.37, z);
      leg.castShadow = true;
      desk.add(leg);
    }
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, 0.5), plastic);
    chairSeat.position.set(0, 0.48, 0.72);
    chairSeat.castShadow = true;
    desk.add(chairSeat);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.07), plastic);
    chairBack.position.set(0, 0.74, 0.95);
    chairBack.castShadow = true;
    desk.add(chairBack);
    for (const [x, z] of [
      [-0.2, 0.56],
      [0.2, 0.56],
      [-0.2, 0.9],
      [0.2, 0.9],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 0.05), metalMat);
      leg.position.set(x, 0.24, z);
      desk.add(leg);
    }
    return desk;
  };

  const deskSpots: Array<[number, number, number]> = [
    [-7.6, -3.4, Math.PI / 2],
    [-7.6, -1.2, Math.PI / 2],
    [-7.6, 1.2, Math.PI / 2],
    [-7.6, 3.4, Math.PI / 2],
    [7.6, -3.4, -Math.PI / 2],
    [7.6, -1.2, -Math.PI / 2],
    [7.6, 1.2, -Math.PI / 2],
    [7.6, 3.4, -Math.PI / 2],
    [-7.9, 5.6, Math.PI * 0.85],
    [7.9, 5.6, -Math.PI * 0.85],
    [-4, 6.4, Math.PI * 0.95],
    [4, 6.4, -Math.PI * 0.95],
  ];
  const desks: Array<{ group: THREE.Group; baseX: number; baseZ: number; baseY: number }> = [];
  for (const [x, z, ry] of deskSpots) {
    const desk = makeDesk();
    desk.position.set(x, 0, z);
    desk.rotation.y = ry;
    group.add(desk);
    desks.push({ group: desk, baseX: x, baseZ: z, baseY: 0 });
  }

  // teacher desk near the board
  addBox(group, 2.2, 0.1, 1, darkWood, -10.2, 0.92, -3.4, true);
  addBox(group, 0.14, 0.9, 0.9, darkWood, -11.2, 0.46, -3.4, true);
  addBox(group, 0.14, 0.9, 0.9, darkWood, -9.3, 0.46, -3.4, true);
  addBox(group, 1.1, 0.12, 0.7, mat({ color: 0x2a2522 }), -9.6, 1.02, -3.7);
  addBox(group, 0.34, 0.16, 0.5, mat({ color: 0xe3d5b6 }), -10.6, 1.05, -3.3);

  // ------------------------------------------------------------ the ring
  const ring = new THREE.Group();
  group.add(ring);

  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(10.8, 0.55, 8.2),
    mat({ color: 0x8f2a20, roughness: 0.65 }),
  );
  apron.position.y = -0.27;
  apron.castShadow = true;
  apron.receiveShadow = true;
  ring.add(apron);

  addBox(ring, 10.8, 0.14, 8.2, mat({ color: 0x27303c }), 0, 0.02, 0);
  const ringMat = new THREE.Mesh(
    new THREE.PlaneGeometry(10.4, 7.8),
    mat({ map: ringMatTexture(), roughness: 0.8 }),
  );
  ringMat.rotation.x = -Math.PI / 2;
  ringMat.position.y = 0.1;
  ringMat.receiveShadow = true;
  ring.add(ringMat);

  // corner posts
  const postMat = mat({ color: 0x1d2430, roughness: 0.45, metalness: 0.35 });
  const postX = 5.15;
  const postZ = 3.75;
  const corners: Array<[number, number]> = [
    [-postX, -postZ],
    [postX, -postZ],
    [-postX, postZ],
    [postX, postZ],
  ];
  for (const [x, z] of corners) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 2.05, 12), postMat);
    post.position.set(x, 1.02, z);
    post.castShadow = true;
    ring.add(post);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), mat({ color: 0xe0b23c, metalness: 0.7, roughness: 0.3 }));
    cap.position.set(x, 2.1, z);
    ring.add(cap);
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 1.15, 0.46),
      mat({ color: z < 0 ? 0x2b52a8 : 0xb3342a, roughness: 0.55 }),
    );
    pad.position.set(x, 0.95, z);
    pad.castShadow = true;
    ring.add(pad);
  }

  // ropes: three tiers on all four sides
  const ropeColors = [0xd93b2b, 0xf2efe4, 0x2f5bb7];
  const ropeMat = ropeColors.map((c) => mat({ color: c, roughness: 0.5 }));
  for (let tier = 0; tier < 3; tier++) {
    const y = 0.78 + tier * 0.34;
    for (const z of [-postZ, postZ]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 10.2, 8), ropeMat[tier]);
      rope.rotation.z = Math.PI / 2;
      rope.position.set(0, y, z);
      ring.add(rope);
    }
    for (const x of [-postX, postX]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 7.4, 8), ropeMat[tier]);
      rope.rotation.x = Math.PI / 2;
      rope.position.set(x, y, 0);
      ring.add(rope);
    }
  }

  // steps
  for (let i = 0; i < 3; i++) {
    addBox(ring, 1.5, 0.14, 0.5, mat({ color: 0x24303f }), -6.4, 0.12 + i * 0.14, 1.2 - i * 0.42);
  }

  // ------------------------------------------------------------ lighting
  const hemi = new THREE.HemisphereLight(0xfff4e2, 0x7a6a58, 1.35);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff1d6, 2.4);
  key.position.set(6.5, 10.5, 7.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 8;
  key.shadow.camera.bottom = -2;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 34;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.025;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xbcd4ff, 0.72);
  fill.position.set(-8, 6, 4);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffe0a8, 1.18);
  rim.position.set(-3, 5.5, -8.5);
  scene.add(rim);

  const bossLight = new THREE.PointLight(0xff2f2f, 0, 18, 2);
  bossLight.position.set(0, 4.5, -1.5);
  scene.add(bossLight);

  const cineLight = new THREE.PointLight(0x9d7bff, 0, 22, 2);
  cineLight.position.set(0, 4.2, 2.5);
  scene.add(cineLight);

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    `${import.meta.env.BASE_URL}models/sanskara-arena.glb`,
    (gltf) => {
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      group.clear();
      group.add(gltf.scene);
    },
    undefined,
    (err) => {
      console.warn('Failed to load sanskara-arena.glb, using procedural arena:', err);
    },
  );

  let bossMode = false;
  let cineEnv: CinematicEnv | null = null;
  let envTime = 0;

  return {
    group,
    update(dt: number) {
      envTime += dt;
      for (const fan of fans) fan.rotation.y += dt * 6;
      const shakeAmt = (cineEnv as { deskShake?: number } | null)?.deskShake ?? cineEnv?.flicker ?? cineEnv?.darkness ?? 0;
      group.traverse((obj) => {
        const n = obj.name.toLowerCase();
        if (n.includes('desk') || n.includes('table') || n.includes('chair') || n.includes('bench')) {
          if (typeof obj.userData.baseY !== 'number') {
            obj.userData.baseY = obj.position.y;
            obj.userData.baseRotZ = obj.rotation.z;
          }
          if (shakeAmt > 0.01) {
            const phase = envTime * 22 + obj.id * 1.7;
            obj.position.y = (obj.userData.baseY as number) + Math.abs(Math.sin(phase)) * 0.14 * shakeAmt;
            obj.rotation.z = (obj.userData.baseRotZ as number) + Math.sin(phase * 1.3) * 0.08 * shakeAmt;
          } else {
            obj.position.y = obj.userData.baseY as number;
            obj.rotation.z = obj.userData.baseRotZ as number;
          }
        }
      });
      const dark = cineEnv?.darkness ?? 0;
      const flicker = cineEnv?.flicker ?? 0;
      const flickerMul = flicker > 0 ? (Math.sin(envTime * 53) * Math.cos(envTime * 37) > -0.15 ? 1.2 : 0.08) : 1;

      const targetBoard = (bossMode ? 150 : 220) * (1 - dark * 0.85) * flickerMul;
      const targetHemi = (bossMode ? 0.5 : 1.32) * (1 - dark * 0.8) * flickerMul;
      const targetKey = (bossMode ? 1.8 : 2.65) * (1 - dark * 0.78) * flickerMul;

      boardSpot.intensity += (targetBoard - boardSpot.intensity) * Math.min(1, dt * 8);
      hemi.intensity += (targetHemi - hemi.intensity) * Math.min(1, dt * 8);
      key.intensity += (targetKey - key.intensity) * Math.min(1, dt * 8);
      bossLight.intensity += ((bossMode ? 42 : 0) * (1 - dark * 0.5) - bossLight.intensity) * Math.min(1, dt * 5);

      for (let i = 0; i < lamps.length; i++) {
        const lFlick = flicker > 0 ? (Math.sin(envTime * (41 + i * 13)) > -0.2 ? 32 : 1.5) : 26;
        lamps[i].intensity = lFlick * (1 - dark * 0.85);
      }
      tubeMat.color.setHex(flicker > 0 && flickerMul < 0.5 ? 0x223344 : 0xfff8e6);

      if (cineEnv?.tintColor) {
        cineLight.color.setHex(cineEnv.tintColor);
        cineLight.intensity += (38 - cineLight.intensity) * Math.min(1, dt * 8);
      } else {
        cineLight.intensity += (0 - cineLight.intensity) * Math.min(1, dt * 8);
      }

      const shake = cineEnv?.deskShake ?? 0;
      for (let i = 0; i < desks.length; i++) {
        const d = desks[i];
        if (shake > 0) {
          d.group.position.set(
            d.baseX + Math.sin(envTime * 48 + i) * 0.06 * shake,
            d.baseY + Math.abs(Math.cos(envTime * 39 + i * 2)) * 0.05 * shake,
            d.baseZ + Math.cos(envTime * 43 + i) * 0.06 * shake,
          );
        } else {
          d.group.position.set(d.baseX, d.baseY, d.baseZ);
        }
      }
    },
    setBossMode(on: boolean) {
      bossMode = on;
    },
    setCinematicEnv(env: CinematicEnv | null) {
      cineEnv = env;
    },
  };
}
