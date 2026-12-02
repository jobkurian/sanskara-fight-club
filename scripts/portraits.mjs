/**
 * Portrait pipeline.
 *
 * Sources (in priority order):
 *   1. assets/portraits-src/<id>.{png,jpg,jpeg,webp}   <- drop the real photos here
 *   2. assets/portraits/<id>.png                       <- current illustrated portraits
 *
 * Reference-photo sheets (3 full-body poses + 1 head close-up, wide aspect) are
 * detected and the right-hand close-up is used. Portrait-style squares are used
 * as-is.
 *
 * Outputs:
 *   public/portraits/<id>-card.webp   512x512 square bust, for the HUD portraits
 *   public/portraits/<id>-roster.webp 512x768 standing portrait, for the cards
 *   public/portraits/<id>-face.webp   384x384 face with a feathered oval alpha mask
 *   public/portraits/<id>-head.webp   512x573 head cutout, backdrop keyed out
 *
 * Run: npm run portraits
 */
import sharp from 'sharp';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const IDS = ['roy', 'rajan', 'sunitha', 'valli', 'swami'];
const SRC_DIRS = ['assets/portraits-src', 'assets/portraits'];
const OUT = 'public/portraits';
const EXT = ['png', 'jpg', 'jpeg', 'webp'];

mkdirSync(OUT, { recursive: true });

function findSource(id) {
  for (const dir of SRC_DIRS) {
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir);
    for (const ext of EXT) {
      const match = files.find((f) => f.toLowerCase() === `${id}.${ext}`);
      if (match) return join(dir, match);
    }
  }
  return null;
}

for (const id of IDS) {
  const src = findSource(id);
  if (!src) {
    console.log(`skip ${id}: no source`);
    continue;
  }
  const meta = await sharp(src).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  const sheet = w / h > 1.35;

  // Reference sheets are 3 full-body poses + 1 head close-up on the right.
  const rightStart = id === 'swami' ? 0.70 : 0.64;
  const panel = sheet
    ? { left: Math.round(w * rightStart), top: 0, width: Math.round(w * (1 - rightStart)), height: h }
    : { left: 0, top: 0, width: w, height: h };

  // Helper: cleanly recolor shirt & trousers inside body silhouette while preserving real folds/shadows
  async function styleOutfit(inputBuf, width, height, mode) {
    if (id === 'swami') return inputBuf;
    const { data, info } = await sharp(inputBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bg = [data[0], data[1], data[2]];
    const shirtRgb =
      id === 'roy'
        ? [226, 208, 175]
        : id === 'rajan'
          ? [164, 32, 82]
          : id === 'sunitha'
            ? [32, 106, 198]
            : [222, 64, 126];
    const pantRgb =
      id === 'roy'
        ? [206, 187, 154]
        : id === 'rajan'
          ? [18, 122, 132]
          : id === 'sunitha'
            ? [22, 72, 142]
            : [178, 42, 95];

    const headLimitY = mode === 'roster' ? height * 0.25 : height * 0.72;
    const waistY = mode === 'roster' ? height * 0.65 : height * 1.1;

    // Track horizontal body bounds per row using top-left studio backdrop sample
    for (let y = 0; y < info.height; y++) {
      let minX = info.width;
      let maxX = -1;
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * info.channels;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const bgDist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
        const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));
        if (!(sat < 0.08 && bgDist < 24)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      if (y < headLimitY || maxX <= minX) continue;

      const trouserMinX = Math.max(minX + 4, Math.round(info.width * 0.14));
      const trouserMaxX = Math.min(maxX - 4, Math.round(info.width * 0.84));
      for (let x = minX; x <= maxX; x++) {
        const i = (y * info.width + x) * info.channels;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const sat = (mx - mn) / Math.max(1, mx);
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const bgDist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);

        // Inside the trouser region (below shirt hem & arm-waist gap), recolor neutral grey fabric cleanly
        const inTrouserCore =
          y > height * 0.86 && x > trouserMinX && x < trouserMaxX && sat < 0.14 && luma > 68 && luma <= 165;
        const isShirt = sat < 0.18 && luma > 148 && bgDist >= 22;

        if (isShirt) {
          const shade = Math.min(1.12, luma / 222);
          data[i] = Math.min(255, Math.round(shirtRgb[0] * shade));
          data[i + 1] = Math.min(255, Math.round(shirtRgb[1] * shade));
          data[i + 2] = Math.min(255, Math.round(shirtRgb[2] * shade));
        } else if (inTrouserCore) {
          const shade = Math.min(1.22, luma / 128);
          data[i] = Math.min(255, Math.round(pantRgb[0] * shade));
          data[i + 1] = Math.min(255, Math.round(pantRgb[1] * shade));
          data[i + 2] = Math.min(255, Math.round(pantRgb[2] * shade));
        }
      }
    }

    return sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
      .png()
      .toBuffer();
  }

  // Card bust: head and a little neck, sized to the panel.
  const cardSize = Math.round(panel.width * (sheet ? 0.98 : 0.66));
  const cardLeft = Math.round(panel.left + panel.width / 2 - cardSize / 2);
  const cardTop = Math.round(panel.top + panel.height * (sheet ? 0.16 : 0.03));

  // Face texture: tighter, hairline to chin, for the 3D head plate.
  const size = Math.round(panel.width * (sheet ? 0.84 : 0.5));
  const left = Math.round(panel.left + panel.width / 2 - size / 2);
  const top = Math.round(panel.top + panel.height * (sheet ? 0.2 : 0.12));

  const cardBuf = await sharp(src)
    .extract({
      left: Math.max(0, Math.min(w - cardSize, cardLeft)),
      top: Math.max(0, Math.min(h - cardSize, cardTop)),
      width: Math.min(cardSize, w),
      height: Math.min(cardSize, h),
    })
    .resize(512, 512, { fit: 'cover' })
    .png()
    .toBuffer();
  await sharp(await styleOutfit(cardBuf, 512, 512, 'card'))
    .webp({ quality: 88 })
    .toFile(join(OUT, `${id}-card.webp`));

  // Roster card: the leftmost standing pose, head to thighs, so the outfit reads.
  if (sheet) {
    const poseW = Math.round(w * 0.212);
    const poseH = Math.round(poseW * 1.5);
    const poseTop = Math.round(h * 0.02);
    const rosterBuf = await sharp(src)
      .extract({
        left: Math.round(w * 0.015),
        top: poseTop,
        width: Math.min(poseW, w),
        height: Math.min(poseH, h - poseTop),
      })
      .resize(512, 768, { fit: 'cover', position: 'top' })
      .png()
      .toBuffer();
    await sharp(await styleOutfit(rosterBuf, 512, 768, 'roster'))
      .webp({ quality: 88 })
      .toFile(join(OUT, `${id}-roster.webp`));
  } else {
    await sharp(src)
      .resize(512, 768, { fit: 'cover', position: 'attention' })
      .webp({ quality: 88 })
      .toFile(join(OUT, `${id}-roster.webp`));
  }

  // Head cutout: the whole head (crown to chin) with the studio grey keyed out,
  // so the 3D head can wear a photo head instead of a photo face.
  {
    const headTop = Math.round(panel.top + panel.height * 0.055);
    const headSize = Math.round(panel.width * 1.0);
    const headLeft = Math.round(panel.left + panel.width / 2 - headSize / 2);
    const hw = 512;
    const hh = Math.round(hw * 1.12);
    const raw = await sharp(src)
      .extract({
        left: Math.max(0, Math.min(w - headSize, headLeft)),
        top: Math.max(0, Math.min(h - headSize, headTop)),
        width: Math.min(headSize, w),
        height: Math.min(headSize, h),
      })
      .resize(hw, hh, { fit: 'cover' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { data, info } = raw;
    const ch = info.channels;
    // Studio backdrop sampled from the top-left corner of the crop.
    const bg = [data[0], data[1], data[2]];
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * ch;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const sat = (mx - mn) / Math.max(1, mx);
        const dist = Math.hypot(r - bg[0], g - bg[1], b - bg[2]);
        let a = 255;
        if (sat < 0.09 && dist < 55) a = 0;
        else if (sat < 0.13 && dist < 95) a = Math.round((255 * (dist - 55)) / 40);
        // feather the canvas border so the cutout melts into the skull
        const edge = Math.min(x, y, info.width - 1 - x, info.height - 1 - y);
        if (edge < 6) a = Math.min(a, Math.round((edge / 6) * 255));
        if (a < data[i + 3]) data[i + 3] = a;
      }
    }
    await sharp(data, { raw: { width: info.width, height: info.height, channels: ch } })
      .webp({ quality: 92, alphaQuality: 100 })
      .toFile(join(OUT, `${id}-head.webp`));
  }

  // Face texture: square crop plus a feathered oval mask so it sits on the head.
  const face = await sharp(src)
    .extract({
      left: Math.max(0, Math.min(w - size, left)),
      top: Math.max(0, Math.min(h - size, top)),
      width: Math.min(size, w),
      height: Math.min(size, h),
    })
    .resize(384, 384, { fit: 'cover' })
    .ensureAlpha()
    .png()
    .toBuffer();

  const mask = Buffer.from(
    `<svg width="384" height="384" xmlns="http://www.w3.org/2000/svg">
       <defs>
         <radialGradient id="g" cx="50%" cy="48%" r="50%">
           <stop offset="62%" stop-color="#fff" stop-opacity="1"/>
           <stop offset="86%" stop-color="#fff" stop-opacity="0.65"/>
           <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
         </radialGradient>
       </defs>
       <rect width="384" height="384" fill="url(#g)"/>
     </svg>`,
  );

  await sharp(face)
    .composite([{ input: mask, blend: 'dest-in' }])
    .webp({ quality: 90, alphaQuality: 100 })
    .toFile(join(OUT, `${id}-face.webp`));

  console.log(`built ${id} from ${src} (${sheet ? 'sheet' : 'portrait'})`);
}
