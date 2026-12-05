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
  /** Nudges the crowd: positive erupts, negative hushes. */
  cheer(amount?: number): void;
}

export function createArena(scene: THREE.Scene, renderer: THREE.WebGLRenderer, isMobile = false): Arena {
  const group = new THREE.Group();
  scene.add(group);

  // Authored props live outside `group` so the arena GLB swap does not remove them.
  const details = new THREE.Group();
  scene.add(details);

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
    top.castShadow = false;
    top.receiveShadow = false;
    desk.add(top);
    for (const [x, z] of [
      [-0.66, -0.28],
      [0.66, -0.28],
      [-0.66, 0.28],
      [0.66, 0.28],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), plastic);
      leg.position.set(x, 0.37, z);
      leg.castShadow = false;
      desk.add(leg);
    }
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, 0.5), plastic);
    chairSeat.position.set(0, 0.48, 0.72);
    chairSeat.castShadow = false;
    desk.add(chairSeat);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.07), plastic);
    chairBack.position.set(0, 0.74, 0.95);
    chairBack.castShadow = false;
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

  // ------------------------------------------------------------ board props & classroom air
  const chalkTray = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.06, 0.16), darkWood);
  chalkTray.position.set(-1.2, 2.44, -7.35);
  chalkTray.castShadow = true;
  chalkTray.receiveShadow = true;
  details.add(chalkTray);

  const chalkColors = [0xf8f4e8, 0xf2c4d0, 0xf7e7a0, 0xf8f4e8];
  const chalkSpots: Array<[number, number]> = [
    [-3.5, -0.03],
    [-3.1, 0.04],
    [0.9, -0.06],
    [1.35, 0.02],
  ];
  chalkSpots.forEach(([x, tilt], i) => {
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.018, 0.17 - (i % 2) * 0.03, 8),
      mat({ color: chalkColors[i], roughness: 0.95 }),
    );
    stick.rotation.z = Math.PI / 2 + tilt;
    stick.position.set(x, 2.49, -7.33);
    stick.castShadow = false;
    details.add(stick);
  });

  const duster = new THREE.Group();
  const dusterBody = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.13), mat({ color: 0x7a4a2a, roughness: 0.7 }));
  dusterBody.castShadow = false;
  const dusterFelt = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.025, 0.12), mat({ color: 0x2c2a2a, roughness: 1 }));
  dusterFelt.position.y = -0.035;
  duster.add(dusterBody, dusterFelt);
  duster.position.set(-0.3, 2.5, -7.32);
  details.add(duster);

  // Slow classroom dust catching the light.
  const dustCount = isMobile ? 70 : 190;
  const dustPositions = new Float32Array(dustCount * 3);
  const dustSpeeds = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 24;
    dustPositions[i * 3 + 1] = 0.4 + Math.random() * 7.2;
    dustPositions[i * 3 + 2] = -7 + Math.random() * 12;
    dustSpeeds[i] = 0.05 + Math.random() * 0.13;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustPoints = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xfff4d6,
      size: 0.022,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  );
  details.add(dustPoints);

  // Stray homework sheets that stir on the mat.
  const papers: Array<{ mesh: THREE.Mesh; baseY: number; baseRot: number; phase: number }> = [];
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xfbf6e8, roughness: 0.92, side: THREE.DoubleSide });
  const paperSpots: Array<[number, number, number]> = [
    [-4.6, 2.7, 0.4],
    [4.5, -2.5, -0.7],
    [3.8, 3.1, 1.2],
    [-3.4, -3.2, -0.3],
  ];
  paperSpots.forEach(([x, z, rot], i) => {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.22), paperMat);
    sheet.rotation.x = -Math.PI / 2;
    sheet.rotation.z = rot;
    sheet.position.set(x, 0.118, z);
    sheet.receiveShadow = true;
    details.add(sheet);
    papers.push({ mesh: sheet, baseY: 0.118, baseRot: rot, phase: i * 1.7 });
  });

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
  const shadowSize = isMobile ? 512 : 1024;
  key.shadow.mapSize.set(shadowSize, shadowSize);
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

  // The exported crowd is one merged mesh, so the children are animated on the
  // GPU: every seat gets its own cheer phase from its position, which reads as
  // a bobbing, clapping crowd without splitting the baked geometry.
  const crowdTime = { value: 0 };
  const crowdEnergy = { value: 1 };
  const cheerUp = (mesh: THREE.Mesh): void => {
    const source = mesh.material as THREE.Material | THREE.Material[];
    const prepare = (material: THREE.Material): THREE.Material => {
      const cloned = material.clone();
      cloned.onBeforeCompile = (shader) => {
        shader.uniforms.uCrowdTime = crowdTime;
        shader.uniforms.uCrowdEnergy = crowdEnergy;
        shader.vertexShader = `uniform float uCrowdTime;\nuniform float uCrowdEnergy;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float cheer = sin(uCrowdTime * 4.3 + position.x * 0.62 + position.z * 0.88) * 0.5 + 0.5;
          float hop = cheer * cheer * cheer;
          transformed.y += (hop * 0.065 + sin(uCrowdTime * 2.3 + position.x * 0.31) * 0.013) * uCrowdEnergy;
          transformed.x += sin(uCrowdTime * 2.0 + position.z * 0.75) * 0.013 * uCrowdEnergy;
          transformed.z += cos(uCrowdTime * 1.8 + position.x * 0.44) * 0.011 * uCrowdEnergy;`,
        );
      };
      cloned.customProgramCacheKey = () => 'crowd-cheer';
      cloned.needsUpdate = true;
      return cloned;
    };
    mesh.material = Array.isArray(source) ? source.map(prepare) : prepare(source);
  };

  const shakeables: Array<{ obj: THREE.Object3D; baseY: number; baseRotZ: number }> = [];
  let wasShaking = false;
  let dustTick = 0;

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    `${import.meta.env.BASE_URL}models/sanskara-arena.glb`,
    (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((obj) => {
        const n = obj.name.toLowerCase();
        const isShakeable =
          n.includes('desk') || n.includes('table') || n.includes('chair') || n.includes('bench');
        if (isShakeable) {
          shakeables.push({ obj, baseY: obj.position.y, baseRotZ: obj.rotation.z });
        }
        if ((obj as THREE.Mesh).isMesh) {
          const inCrowd =
            n.includes('crowd') || (obj.parent?.name.toLowerCase().includes('crowd') ?? false);
          // Only ring posts cast static shadows onto the mat; fighters cast real-time shadows.
          obj.castShadow = n.includes('post') || n.includes('turnbuckle');
          obj.receiveShadow =
            n.includes('floor') || n.includes('mat') || n.includes('ring') || n.includes('stage');
          if (inCrowd) cheerUp(obj as THREE.Mesh);
        }
        if (!isShakeable && !n.includes('crowd')) {
          obj.matrixAutoUpdate = false;
          obj.updateMatrix();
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
  let crowdSurge = 0;

  return {
    group,
    update(dt: number) {
      envTime += dt;
      for (const fan of fans) fan.rotation.y += dt * 6;
      crowdTime.value = envTime;
      crowdSurge *= Math.max(0, 1 - dt * 1.1);
      const baseHype =
        0.85 + (cineEnv?.deskShake ?? 0) * 0.3 + (cineEnv?.flicker ?? 0) * 0.18 + (bossMode ? 0.2 : 0);
      const hype = Math.min(2.3, Math.max(0.15, baseHype + crowdSurge));
      crowdEnergy.value += (hype - crowdEnergy.value) * Math.min(1, dt * 4);

      if ((dustTick++ & 1) === 0) {
        const dustDt = dt * 2;
        const dustAttr = dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const dustArr = dustAttr.array as Float32Array;
        for (let i = 0; i < dustCount; i++) {
          const i3 = i * 3;
          dustArr[i3] += Math.sin(envTime * 0.31 + i) * 0.0018;
          dustArr[i3 + 1] -= dustSpeeds[i] * dustDt;
          dustArr[i3 + 2] += Math.cos(envTime * 0.24 + i * 1.6) * 0.0014;
          if (dustArr[i3 + 1] < 0.2) {
            dustArr[i3 + 1] = 7.4;
            dustArr[i3] = (Math.random() - 0.5) * 24;
            dustArr[i3 + 2] = -7 + Math.random() * 12;
          }
        }
        dustAttr.needsUpdate = true;
      }
      for (const paper of papers) {
        paper.mesh.rotation.z = paper.baseRot + Math.sin(envTime * 2.2 + paper.phase) * 0.035;
        paper.mesh.position.y = paper.baseY + Math.abs(Math.sin(envTime * 1.7 + paper.phase)) * 0.004;
      }
      const shakeAmt = (cineEnv as { deskShake?: number } | null)?.deskShake ?? cineEnv?.flicker ?? cineEnv?.darkness ?? 0;
      if (shakeAmt > 0.01) {
        wasShaking = true;
        for (let i = 0; i < shakeables.length; i++) {
          const s = shakeables[i];
          const phase = envTime * 22 + s.obj.id * 1.7;
          s.obj.position.y = s.baseY + Math.abs(Math.sin(phase)) * 0.14 * shakeAmt;
          s.obj.rotation.z = s.baseRotZ + Math.sin(phase * 1.3) * 0.08 * shakeAmt;
        }
      } else if (wasShaking) {
        wasShaking = false;
        for (let i = 0; i < shakeables.length; i++) {
          const s = shakeables[i];
          s.obj.position.y = s.baseY;
          s.obj.rotation.z = s.baseRotZ;
        }
      }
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
    cheer(amount = 1) {
      crowdSurge = THREE.MathUtils.clamp(crowdSurge + amount, -0.8, 1.5);
    },
  };
}
