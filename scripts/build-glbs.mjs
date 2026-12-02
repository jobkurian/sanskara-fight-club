import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import sharp from 'sharp';

const ROOT = process.cwd();
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const CHAR_CONFIGS = {
  roy: {
    views: {
      front: 'tmp-modelrefs/roy/t_00.00.png',
      right: 'tmp-modelrefs/roy/t_03.98.png',
      back: 'tmp-modelrefs/roy/t_05.00.png',
      left: 'tmp-modelrefs/roy/t_07.49.png',
    },
    heightM: 1.70,
    skinRgb: [132, 86, 60],
    // Normalized height fractions (0 = sole, 1 = crown)
    yAnkle: 0.068,
    yKnee: 0.275,
    yHip: 0.485,
    yWaist: 0.56,
    yChestBot: 0.45, // shirt hem
    yShoulder: 0.805,
    yNeckBot: 0.812,
    yNeckTop: 0.858,
    yCrown: 1.0,
    armsInPockets: true,
  },
  valli: {
    views: {
      front: 'tmp-modelrefs/valli/t_00.00.png',
      right: 'tmp-modelrefs/valli/t_03.00.png',
      back: 'tmp-modelrefs/valli/t_03.97.png',
      left: 'tmp-modelrefs/valli/t_05.52.png',
    },
    heightM: 1.64,
    skinRgb: [138, 94, 68],
    yAnkle: 0.055,
    yKnee: 0.26,
    yHip: 0.47,
    yWaist: 0.56,
    yChestBot: 0.25, // kurta hem
    yShoulder: 0.805,
    yNeckBot: 0.812,
    yNeckTop: 0.862,
    yCrown: 1.0,
    armsInPockets: false,
  },
};

async function loadAndSegmentView(file) {
  const { data, info } = await sharp(path.join(ROOT, file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width;
  const H = info.height;
  const mask = new Uint8Array(W * H);

  for (let y = 12; y < H - 12; y++) {
    const li = (y * W + 30) * 4;
    const rowEdgeLum = 0.299 * data[li] + 0.587 * data[li + 1] + 0.114 * data[li + 2];
    const centerBell = Math.exp(-(((y - H * 0.5) / (H * 0.42)) ** 2) * 1.4);
    for (let x = 12; x < W - 12; x++) {
      const i = (y * W + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      // Ignore orange cursor
      if (r > 180 && g > 45 && g < 145 && b < 55) continue;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const xBell = Math.exp(-(((x - W * 0.5) / (W * 0.42)) ** 2) * 1.6);
      const bgEst = rowEdgeLum + 18 * centerBell * xBell;
      const diff = Math.abs(lum - bgEst);
      const isShadow = y > H * 0.8 && lum < bgEst && lum > 10 && chroma < 10;
      if ((diff > 14 || chroma > 12) && !isShadow) {
        mask[y * W + x] = 1;
      }
    }
  }

  // Keep only largest connected component (removes cursor halo or tiny noise)
  const visited = new Uint8Array(W * H);
  let bestPixels = [];
  const queue = new Int32Array(W * H);
  for (let idx = 0; idx < W * H; idx++) {
    if (!mask[idx] || visited[idx]) continue;
    let head = 0, tail = 0;
    queue[tail++] = idx;
    visited[idx] = 1;
    const comp = [];
    while (head < tail) {
      const p = queue[head++];
      comp.push(p);
      const x = p % W;
      const y = (p - x) / W;
      if (x > 0 && mask[p - 1] && !visited[p - 1]) { visited[p - 1] = 1; queue[tail++] = p - 1; }
      if (x < W - 1 && mask[p + 1] && !visited[p + 1]) { visited[p + 1] = 1; queue[tail++] = p + 1; }
      if (y > 0 && mask[p - W] && !visited[p - W]) { visited[p - W] = 1; queue[tail++] = p - W; }
      if (y < H - 1 && mask[p + W] && !visited[p + W]) { visited[p + W] = 1; queue[tail++] = p + W; }
    }
    if (comp.length > bestPixels.length) bestPixels = comp;
  }

  mask.fill(0);
  let yMin = H, yMax = 0, xMin = W, xMax = 0;
  for (const p of bestPixels) {
    mask[p] = 1;
    const x = p % W;
    const y = (p - x) / W;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
  }

  // Compute median horizontal center across torso/hips (yFrac 0.35..0.75)
  const cxs = [];
  for (let y = Math.round(yMin + (yMax - yMin) * 0.25); y <= Math.round(yMin + (yMax - yMin) * 0.75); y++) {
    let lx = W, rx = -1;
    for (let x = xMin; x <= xMax; x++) {
      if (mask[y * W + x]) {
        if (x < lx) lx = x;
        if (x > rx) rx = x;
      }
    }
    if (rx > lx) cxs.push((lx + rx) * 0.5);
  }
  cxs.sort((a, b) => a - b);
  const cx = cxs.length ? cxs[Math.floor(cxs.length / 2)] : (xMin + xMax) * 0.5;

  return { data, mask, W, H, yMin, yMax, xMin, xMax, cx, bodyH: yMax - yMin };
}

function sampleViewSpan(view, yFrac, xFilterMin = -1, xFilterMax = 1) {
  const y = Math.max(0, Math.min(view.H - 1, Math.round(view.yMax - yFrac * view.bodyH)));
  let lx = view.W, rx = -1;
  const halfH = view.bodyH * 0.5;
  for (let x = view.xMin; x <= view.xMax; x++) {
    if (!view.mask[y * view.W + x]) continue;
    const nx = (x - view.cx) / halfH;
    if (nx < xFilterMin || nx > xFilterMax) continue;
    if (x < lx) lx = x;
    if (x > rx) rx = x;
  }
  if (rx < lx) return null;
  return {
    left: (lx - view.cx) / halfH,
    right: (rx - view.cx) / halfH,
    width: (rx - lx) / halfH,
    center: ((lx + rx) * 0.5 - view.cx) / halfH,
  };
}

// Sample foreground RGB from a view at normalized (nx, yFrac), clamping to nearest foreground pixel on that row
function sampleViewColor(view, nx, yFrac) {
  const y = Math.max(0, Math.min(view.H - 1, Math.round(view.yMax - yFrac * view.bodyH)));
  const halfH = view.bodyH * 0.5;
  let tx = Math.max(0, Math.min(view.W - 1, Math.round(view.cx + nx * halfH)));
  if (!view.mask[y * view.W + tx]) {
    // Search outward up to 24px on the same row for nearest foreground pixel
    let found = -1;
    for (let d = 1; d <= 28; d++) {
      if (tx - d >= 0 && view.mask[y * view.W + (tx - d)]) { found = tx - d; break; }
      if (tx + d < view.W && view.mask[y * W_SAFE(view) + (tx + d)]) { found = tx + d; break; }
    }
    if (found < 0) {
      // Fallback: find any foreground pixel on row
      let lx = view.W, rx = -1;
      for (let x = 0; x < view.W; x++) {
        if (view.mask[y * view.W + x]) { if (x < lx) lx = x; if (x > rx) rx = x; }
      }
      if (rx >= lx) found = tx < lx ? lx : rx;
    }
    if (found >= 0) tx = found;
  }
  const i = (y * view.W + tx) * 4;
  return [view.data[i], view.data[i + 1], view.data[i + 2]];
}
function W_SAFE(view) { return view.W; }

// Blend RGB across Front (0), Right (+X, PI/2), Back (PI), Left (-X, 3PI/2)
function sample360Color(views, cx, cz, rx, rz, theta, yFrac, xFilterMin = -1, xFilterMax = 1) {
  const xLocal = cx + rx * Math.sin(theta);
  const zLocal = cz + rz * Math.cos(theta);

  // Cardinal camera view angles (theta=0 is +Z Front, +PI/2 is +X Right, PI is -Z Back, -PI/2 is -X Left)
  const wF = Math.max(0, Math.cos(theta)) ** 4;
  const wB = Math.max(0, -Math.cos(theta)) ** 4;
  const wR = Math.max(0, Math.sin(theta)) ** 4;
  const wL = Math.max(0, -Math.sin(theta)) ** 4;

  const cF = wF > 0.001 ? sampleViewColor(views.front, Math.max(xFilterMin, Math.min(xFilterMax, xLocal)), yFrac) : [0, 0, 0];
  const cB = wB > 0.001 ? sampleViewColor(views.back, Math.max(xFilterMin, Math.min(xFilterMax, -xLocal)), yFrac) : [0, 0, 0];
  const cR = wR > 0.001 ? sampleViewColor(views.right, -zLocal, yFrac) : [0, 0, 0];
  const cL = wL > 0.001 ? sampleViewColor(views.left, zLocal, yFrac) : [0, 0, 0];

  const sum = wF + wB + wR + wL || 1;
  return [
    Math.round((cF[0] * wF + cB[0] * wB + cR[0] * wR + cL[0] * wL) / sum),
    Math.round((cF[1] * wF + cB[1] * wB + cR[1] * wR + cL[1] * wL) / sum),
    Math.round((cF[2] * wF + cB[2] * wB + cR[2] * wR + cL[2] * wL) / sum),
  ];
}

// Build a lofted BufferGeometry part + baked 512x512 PNG texture
async function buildLoftedPart(name, views, cfg, opts) {
  const {
    y0, y1, pivotY, pivotX = 0, pivotZ = 0,
    radSegs = 28, heightSegs = 22,
    getProfile, // (yFrac) => { cx, cz, rx, rz, xFMin, xFMax }
    texSize = 512,
    yTopPad = 0,
  } = opts;
  const H = cfg.heightM;
  const scale = H * 0.5; // normalized units use halfH = 1.0 -> height = 2.0 -> multiply by H*0.5

  const positions = [];
  const uvs = [];
  const indices = [];
  const profiles = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    const yFrac = y0 + (y1 - y0) * v;
    const p = getProfile(yFrac);
    profiles.push({ v, yFrac, ...p });
    const yWorld = (yFrac - pivotY) * H;
    for (let ix = 0; ix <= radSegs; ix++) {
      const u = ix / radSegs;
      const theta = u * Math.PI * 2;
      const x = (p.cx * scale - pivotX) + p.rx * scale * Math.sin(theta);
      const z = (p.cz * scale - pivotZ) + p.rz * scale * Math.cos(theta);
      positions.push(x, yWorld, z);
      uvs.push(u, v);
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radSegs; ix++) {
      const a = iy * (radSegs + 1) + ix;
      const b = a + 1;
      const c = (iy + 1) * (radSegs + 1) + ix;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  // Cap top & bottom cleanly
  const botCenterIdx = positions.length / 3;
  const pBot = profiles[0];
  positions.push(pBot.cx * scale - pivotX, (y0 - pivotY) * H, pBot.cz * scale - pivotZ);
  uvs.push(0.5, 0.02);
  for (let ix = 0; ix < radSegs; ix++) {
    indices.push(botCenterIdx, ix + 1, ix);
  }
  const topCenterIdx = positions.length / 3;
  const pTop = profiles[heightSegs];
  positions.push(pTop.cx * scale - pivotX, (y1 - pivotY) * H + yTopPad, pTop.cz * scale - pivotZ);
  uvs.push(0.5, 0.98);
  const topRingStart = heightSegs * (radSegs + 1);
  for (let ix = 0; ix < radSegs; ix++) {
    indices.push(topCenterIdx, topRingStart + ix, topRingStart + ix + 1);
  }

  // Bake texture
  const texBuf = Buffer.alloc(texSize * texSize * 4);
  for (let py = 0; py < texSize; py++) {
    const v = 1 - py / (texSize - 1);
    const yFrac = y0 + (y1 - y0) * v;
    const p = getProfile(yFrac);
    for (let px = 0; px < texSize; px++) {
      const u = px / (texSize - 1);
      const theta = u * Math.PI * 2;
      const [r, g, b] = sample360Color(views, p.cx, p.cz, p.rx, p.rz, theta, yFrac, p.xFMin, p.xFMax);
      const idx = (py * texSize + px) * 4;
      texBuf[idx] = r;
      texBuf[idx + 1] = g;
      texBuf[idx + 2] = b;
      texBuf[idx + 3] = 255;
    }
  }
  const pngBuf = await sharp(texBuf, { raw: { width: texSize, height: texSize, channels: 4 } }).png().toBuffer();

  return {
    name,
    positions,
    uvs,
    indices,
    texBase64: 'data:image/png;base64,' + pngBuf.toString('base64'),
  };
}

async function prepareCharacterData(id, cfg) {
  const views = {
    front: await loadAndSegmentView(cfg.views.front),
    right: await loadAndSegmentView(cfg.views.right),
    back: await loadAndSegmentView(cfg.views.back),
    left: await loadAndSegmentView(cfg.views.left),
  };

  const H = cfg.heightM;
  const scale = H * 0.5;

  // Measure average torso/leg centers & widths
  const getSideDepth = (yFrac, fallbackRz = 0.14) => {
    const sR = sampleViewSpan(views.right, yFrac);
    const sL = sampleViewSpan(views.left, yFrac);
    if (sR && sL) {
      const rz = ((sR.width + sL.width) * 0.25);
      const cz = ((-sR.center + sL.center) * 0.5);
      return { rz: Math.max(0.04, rz), cz };
    }
    if (sR) return { rz: Math.max(0.04, sR.width * 0.5), cz: -sR.center };
    if (sL) return { rz: Math.max(0.04, sL.width * 0.5), cz: sL.center };
    return { rz: fallbackRz, cz: 0 };
  };

  // Measure torso span excluding arms (center band |nx| < 0.27 below shoulder, wider at shoulder)
  const getTorsoProfile = (yFrac) => {
    const xLim = yFrac > 0.72 ? 0.34 : 0.25;
    const sF = sampleViewSpan(views.front, yFrac, -xLim, xLim);
    const sB = sampleViewSpan(views.back, yFrac, -xLim, xLim);
    const rx = sF && sB ? (sF.width + sB.width) * 0.25 : (sF?.width || sB?.width || 0.38) * 0.5;
    const { rz, cz } = getSideDepth(yFrac, 0.16);
    return { cx: 0, cz, rx: Math.max(0.08, rx), rz: Math.max(0.08, rz * 0.94), xFMin: -xLim, xFMax: xLim };
  };

  const getHeadProfile = (yFrac) => {
    const sF = sampleViewSpan(views.front, yFrac, -0.22, 0.22);
    const sB = sampleViewSpan(views.back, yFrac, -0.22, 0.22);
    const rx = sF && sB ? (sF.width + sB.width) * 0.25 : (sF?.width || 0.16) * 0.5;
    const { rz, cz } = getSideDepth(yFrac, 0.11);
    return { cx: 0, cz, rx: Math.max(0.025, rx), rz: Math.max(0.025, rz), xFMin: -0.22, xFMax: 0.22 };
  };

  const getLegProfile = (side) => (yFrac) => {
    const xMin = side === 'L' ? -0.35 : 0.005;
    const xMax = side === 'L' ? -0.005 : 0.35;
    const sF = sampleViewSpan(views.front, yFrac, xMin, xMax);
    const sB = sampleViewSpan(views.back, yFrac, -xMax, -xMin);
    const rx = sF ? sF.width * 0.5 : 0.08;
    const cx = sF ? sF.center : (side === 'L' ? -0.10 : 0.10);
    const { rz, cz } = getSideDepth(yFrac, 0.09);
    // Shoes extend slightly forward at ankle->sole
    const isFoot = yFrac < cfg.yAnkle;
    return {
      cx,
      cz: isFoot ? cz + 0.04 : cz,
      rx: Math.max(0.045, rx),
      rz: isFoot ? Math.max(0.11, rz * 0.85) : Math.max(0.055, rz * 0.65),
      xFMin: xMin,
      xFMax: xMax,
    };
  };

  // Arm profile from outer edge of silhouette
  const getArmProfile = (side) => (yFrac) => {
    const sF = sampleViewSpan(views.front, yFrac);
    const outerX = sF ? (side === 'L' ? sF.left : sF.right) : (side === 'L' ? -0.29 : 0.29);
    const rArm = yFrac > 0.66 ? 0.058 : 0.046;
    const cx = side === 'L' ? Math.min(-0.18, outerX + rArm) : Math.max(0.18, outerX - rArm);
    return {
      cx,
      cz: 0.0,
      rx: rArm,
      rz: rArm * 1.05,
      xFMin: side === 'L' ? -0.45 : 0.14,
      xFMax: side === 'L' ? -0.14 : 0.45,
    };
  };

  const hipPosL = getLegProfile('L')(cfg.yHip);
  const hipPosR = getLegProfile('R')(cfg.yHip);
  const kneePosL = getLegProfile('L')(cfg.yKnee);
  const kneePosR = getLegProfile('R')(cfg.yKnee);
  const anklePosL = getLegProfile('L')(cfg.yAnkle);
  const anklePosR = getLegProfile('R')(cfg.yAnkle);

  const shPosL = getArmProfile('L')(cfg.yShoulder - 0.03);
  const shPosR = getArmProfile('R')(cfg.yShoulder - 0.03);
  const yElbow = (cfg.yShoulder + cfg.yWaist) * 0.5;
  const elPosL = getArmProfile('L')(yElbow);
  const elPosR = getArmProfile('R')(yElbow);
  const yHand = cfg.armsInPockets ? cfg.yHip + 0.01 : cfg.yHip - 0.03;
  const haPosL = getArmProfile('L')(yHand);
  const haPosR = getArmProfile('R')(yHand);

  const parts = {
    head: await buildLoftedPart('HeadMesh', views, cfg, {
      y0: cfg.yNeckTop - 0.015, y1: cfg.yCrown, pivotY: cfg.yNeckTop,
      radSegs: 36, heightSegs: 26, getProfile: getHeadProfile, texSize: 512,
    }),
    neck: await buildLoftedPart('NeckMesh', views, cfg, {
      y0: cfg.yNeckBot - 0.01, y1: cfg.yNeckTop + 0.01, pivotY: cfg.yNeckBot,
      radSegs: 20, heightSegs: 8, getProfile: getHeadProfile, texSize: 256,
    }),
    torso: await buildLoftedPart('TorsoMesh', views, cfg, {
      y0: cfg.yWaist - 0.02, y1: cfg.yShoulder + 0.015, pivotY: cfg.yWaist,
      radSegs: 36, heightSegs: 26, getProfile: getTorsoProfile, texSize: 512,
    }),
    hips: await buildLoftedPart('HipsMesh', views, cfg, {
      y0: cfg.yChestBot, y1: cfg.yWaist + 0.02, pivotY: cfg.yHip,
      radSegs: 32, heightSegs: 16, getProfile: getTorsoProfile, texSize: 512,
    }),
    thighL: await buildLoftedPart('ThighLMesh', views, cfg, {
      y0: cfg.yKnee - 0.01, y1: cfg.yHip + 0.02, pivotY: cfg.yHip, pivotX: hipPosL.cx * scale, pivotZ: hipPosL.cz * scale,
      radSegs: 24, heightSegs: 16, getProfile: getLegProfile('L'), texSize: 384,
    }),
    shinL: await buildLoftedPart('ShinLMesh', views, cfg, {
      y0: cfg.yAnkle - 0.01, y1: cfg.yKnee + 0.01, pivotY: cfg.yKnee, pivotX: kneePosL.cx * scale, pivotZ: kneePosL.cz * scale,
      radSegs: 24, heightSegs: 16, getProfile: getLegProfile('L'), texSize: 384,
    }),
    footL: await buildLoftedPart('FootLMesh', views, cfg, {
      y0: 0.0, y1: cfg.yAnkle + 0.015, pivotY: cfg.yAnkle, pivotX: anklePosL.cx * scale, pivotZ: anklePosL.cz * scale,
      radSegs: 24, heightSegs: 10, getProfile: getLegProfile('L'), texSize: 384,
    }),
    thighR: await buildLoftedPart('ThighRMesh', views, cfg, {
      y0: cfg.yKnee - 0.01, y1: cfg.yHip + 0.02, pivotY: cfg.yHip, pivotX: hipPosR.cx * scale, pivotZ: hipPosR.cz * scale,
      radSegs: 24, heightSegs: 16, getProfile: getLegProfile('R'), texSize: 384,
    }),
    shinR: await buildLoftedPart('ShinRMesh', views, cfg, {
      y0: cfg.yAnkle - 0.01, y1: cfg.yKnee + 0.01, pivotY: cfg.yKnee, pivotX: kneePosR.cx * scale, pivotZ: kneePosR.cz * scale,
      radSegs: 24, heightSegs: 16, getProfile: getLegProfile('R'), texSize: 384,
    }),
    footR: await buildLoftedPart('FootRMesh', views, cfg, {
      y0: 0.0, y1: cfg.yAnkle + 0.015, pivotY: cfg.yAnkle, pivotX: anklePosR.cx * scale, pivotZ: anklePosR.cz * scale,
      radSegs: 24, heightSegs: 10, getProfile: getLegProfile('R'), texSize: 384,
    }),
    armL: await buildLoftedPart('ArmLMesh', views, cfg, {
      y0: yElbow - 0.01, y1: cfg.yShoulder - 0.01, pivotY: cfg.yShoulder - 0.03, pivotX: shPosL.cx * scale, pivotZ: 0,
      radSegs: 22, heightSegs: 14, getProfile: getArmProfile('L'), texSize: 384,
    }),
    forearmL: await buildLoftedPart('ForearmLMesh', views, cfg, {
      y0: yHand, y1: yElbow + 0.01, pivotY: yElbow, pivotX: elPosL.cx * scale, pivotZ: 0,
      radSegs: 22, heightSegs: 14, getProfile: getArmProfile('L'), texSize: 384,
    }),
    armR: await buildLoftedPart('ArmRMesh', views, cfg, {
      y0: yElbow - 0.01, y1: cfg.yShoulder - 0.01, pivotY: cfg.yShoulder - 0.03, pivotX: shPosR.cx * scale, pivotZ: 0,
      radSegs: 22, heightSegs: 14, getProfile: getArmProfile('R'), texSize: 384,
    }),
    forearmR: await buildLoftedPart('ForearmRMesh', views, cfg, {
      y0: yHand, y1: yElbow + 0.01, pivotY: yElbow, pivotX: elPosR.cx * scale, pivotZ: 0,
      radSegs: 22, heightSegs: 14, getProfile: getArmProfile('R'), texSize: 384,
    }),
  };

  return {
    id,
    H,
    skinRgb: cfg.skinRgb,
    pivots: {
      hips: [0, cfg.yHip * H, 0],
      waist: [0, (cfg.yWaist - cfg.yHip) * H, 0],
      torso: [0, 0, 0],
      neck: [0, (cfg.yNeckBot - cfg.yWaist) * H, 0],
      head: [0, (cfg.yNeckTop - cfg.yNeckBot) * H, 0],
      armL: [shPosL.cx * scale, (cfg.yShoulder - 0.03 - cfg.yWaist) * H, 0],
      elbowL: [(elPosL.cx - shPosL.cx) * scale, (yElbow - (cfg.yShoulder - 0.03)) * H, 0],
      handL: [(haPosL.cx - elPosL.cx) * scale, (yHand - yElbow) * H, 0],
      armR: [shPosR.cx * scale, (cfg.yShoulder - 0.03 - cfg.yWaist) * H, 0],
      elbowR: [(elPosR.cx - shPosR.cx) * scale, (yElbow - (cfg.yShoulder - 0.03)) * H, 0],
      handR: [(haPosR.cx - elPosR.cx) * scale, (yHand - yElbow) * H, 0],
      legL: [hipPosL.cx * scale, 0, hipPosL.cz * scale],
      kneeL: [(kneePosL.cx - hipPosL.cx) * scale, (cfg.yKnee - cfg.yHip) * H, (kneePosL.cz - hipPosL.cz) * scale],
      footL: [(anklePosL.cx - kneePosL.cx) * scale, (cfg.yAnkle - cfg.yKnee) * H, (anklePosL.cz - kneePosL.cz) * scale],
      legR: [hipPosR.cx * scale, 0, hipPosR.cz * scale],
      kneeR: [(kneePosR.cx - hipPosR.cx) * scale, (cfg.yKnee - cfg.yHip) * H, (kneePosR.cz - hipPosR.cz) * scale],
      footR: [(anklePosR.cx - kneePosR.cx) * scale, (cfg.yAnkle - cfg.yKnee) * H, (anklePosR.cz - kneePosR.cz) * scale],
    },
    parts,
  };
}

console.log('Reconstructing Roy & Valli multi-view geometry & 360° textures...');
const royData = await prepareCharacterData('roy', CHAR_CONFIGS.roy);
const valliData = await prepareCharacterData('valli', CHAR_CONFIGS.valli);

const HTML = `<!doctype html>
<html>
<body>
<script type="importmap">
{
  "imports": {
    "three": "/three/build/three.module.js",
    "three/addons/": "/three/examples/jsm/"
  }
}
</script>
<script type="module">
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

async function makeMesh(partData) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(partData.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(partData.uvs, 2));
  geo.setIndex(partData.indices);
  geo.computeVertexNormals();

  const img = await loadImage(partData.texBase64);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d').drawImage(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.72,
    metalness: 0.04,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = partData.name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

async function buildAndExport(charData) {
  const root = new THREE.Group(); root.name = 'CharacterRoot';
  const body = new THREE.Group(); body.name = 'Body'; root.add(body);
  const p = charData.pivots;

  const g = (name, pos, parent) => {
    const grp = new THREE.Group();
    grp.name = name;
    grp.position.set(pos[0], pos[1], pos[2]);
    parent.add(grp);
    return grp;
  };

  const hips = g('Hips', p.hips, body);
  const waist = g('Waist', p.waist, hips);
  const torso = g('Torso', p.torso, waist);
  const neck = g('Neck', p.neck, torso);
  const head = g('Head', p.head, neck);

  const armL = g('Shoulder_L', p.armL, torso);
  const elbowL = g('Elbow_L', p.elbowL, armL);
  const handL = g('Hand_L', p.handL, elbowL);

  const armR = g('Shoulder_R', p.armR, torso);
  const elbowR = g('Elbow_R', p.elbowR, armR);
  const handR = g('Hand_R', p.handR, elbowR);

  const legL = g('Hip_L', p.legL, hips);
  const kneeL = g('Knee_L', p.kneeL, legL);
  const footL = g('Foot_L', p.footL, kneeL);

  const legR = g('Hip_R', p.legR, hips);
  const kneeR = g('Knee_R', p.kneeR, legR);
  const footR = g('Foot_R', p.footR, kneeR);

  const pm = charData.parts;
  head.add(await makeMesh(pm.head));
  neck.add(await makeMesh(pm.neck));
  torso.add(await makeMesh(pm.torso));
  hips.add(await makeMesh(pm.hips));
  thighLMesh(legL, await makeMesh(pm.thighL));
  kneeL.add(await makeMesh(pm.shinL));
  footL.add(await makeMesh(pm.footL));
  legR.add(await makeMesh(pm.thighR));
  kneeR.add(await makeMesh(pm.shinR));
  footR.add(await makeMesh(pm.footR));
  armL.add(await makeMesh(pm.armL));
  elbowL.add(await makeMesh(pm.forearmL));
  armR.add(await makeMesh(pm.armR));
  elbowR.add(await makeMesh(pm.forearmR));

  // Add sculpted fists on Hand_L / Hand_R
  const skinCol = new THREE.Color(charData.skinRgb[0]/255, charData.skinRgb[1]/255, charData.skinRgb[2]/255);
  const fistMat = new THREE.MeshStandardMaterial({ color: skinCol, roughness: 0.65, metalness: 0.04 });
  for (const hGrp of [handL, handR]) {
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.032, 14, 12), fistMat);
    fist.scale.set(0.85, 1.15, 0.9);
    fist.position.set(0, -0.015, 0.008);
    fist.name = hGrp.name + '_Fist';
    hGrp.add(fist);
  }

  root.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const glb = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
  await fetch('/save-glb?id=' + charData.id, { method: 'POST', body: glb });

  // Render 4-angle preview (Front, Right, Back, Left)
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(1024, 384);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x222226, 1);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.35));
  const dl = new THREE.DirectionalLight(0xffffff, 1.6);
  dl.position.set(2, 4, 3);
  scene.add(dl);
  const dl2 = new THREE.DirectionalLight(0xffffff, 0.8);
  dl2.position.set(-2, 2, -3);
  scene.add(dl2);
  scene.add(root);

  const cam = new THREE.PerspectiveCamera(32, 256 / 384, 0.1, 20);
  const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  const composite = document.createElement('canvas');
  composite.width = 1024;
  composite.height = 384;
  const ctx = composite.getContext('2d');
  renderer.setSize(256, 384);

  for (let i = 0; i < 4; i++) {
    const a = angles[i];
    cam.position.set(Math.sin(a) * 3.4, 0.92, Math.cos(a) * 3.4);
    cam.lookAt(0, 0.86, 0);
    renderer.render(scene, cam);
    ctx.drawImage(renderer.domElement, i * 256, 0);
  }
  await fetch('/save-preview?id=' + charData.id, { method: 'POST', body: composite.toDataURL('image/png') });
  renderer.dispose();
  return glb.byteLength;
}

function thighLMesh(parent, m) { parent.add(m); }

(async () => {
  try {
    const royRes = await fetch('/data/roy').then(r => r.json());
    const b1 = await buildAndExport(royRes);
    const valliRes = await fetch('/data/valli').then(r => r.json());
    const b2 = await buildAndExport(valliRes);
    await fetch('/done', { method: 'POST', body: JSON.stringify({ royBytes: b1, valliBytes: b2 }) });
  } catch (e) {
    await fetch('/done', { method: 'POST', body: JSON.stringify({ error: String(e) }) });
  }
})();
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(HTML);
    return;
  }
  if (u.pathname.startsWith('/three/')) {
    const rel = u.pathname.replace(/^\/three\//, '');
    const f = path.join(ROOT, 'node_modules', 'three', rel);
    if (fs.existsSync(f)) {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      fs.createReadStream(f).pipe(res);
      return;
    }
  }
  if (u.pathname === '/data/roy') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(royData));
    return;
  }
  if (u.pathname === '/data/valli') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(valliData));
    return;
  }
  if (u.pathname === '/save-glb') {
    const id = u.searchParams.get('id');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const dir = path.join(ROOT, 'public', 'models');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}.glb`), Buffer.concat(chunks));
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }
  if (u.pathname === '/save-preview') {
    const id = u.searchParams.get('id');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const b64 = Buffer.concat(chunks).toString('utf8').replace(/^data:image\/png;base64,/, '');
      const dir = path.join(ROOT, 'screenshots');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `glb-preview-${id}.png`), Buffer.from(b64, 'base64'));
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }
  if (u.pathname === '/done') {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      console.log('EXPORT DONE:', Buffer.concat(chunks).toString('utf8'));
      res.writeHead(200);
      res.end('ok');
      setTimeout(() => process.exit(0), 200);
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/`;
  execFile(CHROME, [
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--no-sandbox',
    '--user-data-dir=' + path.join(ROOT, 'tmp-modelrefs', 'chrome-profile'),
    url,
  ]);
});
