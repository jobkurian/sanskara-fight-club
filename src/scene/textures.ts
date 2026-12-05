import * as THREE from 'three';

/** Canvas-texture helpers: every surface in the game is drawn in code. */
export function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The giant illuminated school name board behind the ring. */
export function nameBoardTexture(): THREE.CanvasTexture {
  return canvasTexture(2048, 512, (ctx, w, h) => {
    const wood = ctx.createLinearGradient(0, 0, 0, h);
    wood.addColorStop(0, '#5c3a1e');
    wood.addColorStop(1, '#331a0c');
    ctx.fillStyle = wood;
    ctx.fillRect(0, 0, w, h);

    const board = ctx.createLinearGradient(0, 30, 0, h - 30);
    board.addColorStop(0, '#12483a');
    board.addColorStop(0.5, '#0e3a2e');
    board.addColorStop(1, '#092419');
    ctx.fillStyle = board;
    ctx.fillRect(28, 28, w - 56, h - 56);

    ctx.strokeStyle = '#e6b447';
    ctx.lineWidth = 16;
    ctx.strokeRect(52, 52, w - 104, h - 104);
    ctx.strokeStyle = 'rgba(255, 236, 180, 0.35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(74, 74, w - 148, h - 148);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#fff7d9';
    ctx.font = '900 176px "Arial Black", Impact, sans-serif';
    ctx.fillText('SANSKARA', w / 2, 178);
    ctx.fillStyle = '#ff4438';
    ctx.font = '900 196px "Arial Black", Impact, sans-serif';
    ctx.fillText('FIGHT CLUB', w / 2, 358);

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = 'rgba(255, 240, 200, 0.6)';
    ctx.font = '700 30px system-ui, sans-serif';
    ctx.fillText('EST. 2026  \u00b7  CLASSROOM DIVISION  \u00b7  NO RUNNING IN THE CORRIDOR', w / 2, 448);

    // chalk dust specks
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.03 + Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 2);
    }
  });
}

export function blackboardTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#1d5c46');
    g.addColorStop(0.6, '#174d3b');
    g.addColorStop(1, '#103a2c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(240, 250, 244, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(38, 34, w - 76, h - 68);
    ctx.fillStyle = 'rgba(245, 252, 246, 0.75)';
    ctx.font = '700 42px "Comic Sans MS", system-ui, sans-serif';
    ctx.fillText('TODAY:', 70, 100);
    ctx.font = '600 34px "Comic Sans MS", system-ui, sans-serif';
    ctx.fillText('1. Physics test (surprise)', 92, 158);
    ctx.fillText('2. Homework: 1 - 200 all sums', 92, 208);
    ctx.fillText('3. NO FIGHTING IN CLASS', 92, 258);
    ctx.fillText('4. (except the ring)', 92, 308);
    // little chalk apple and stick figure
    ctx.strokeStyle = 'rgba(255, 215, 120, 0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(830, 150, 54, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(830, 204);
    ctx.lineTo(830, 250);
    ctx.moveTo(830, 260);
    ctx.lineTo(790, 320);
    ctx.moveTo(830, 260);
    ctx.lineTo(872, 320);
    ctx.moveTo(830, 296);
    ctx.lineTo(780, 290);
    ctx.moveTo(830, 296);
    ctx.lineTo(884, 290);
    ctx.stroke();

    // ghost notes from an earlier class, half-erased
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 600 40px "Comic Sans MS", system-ui, sans-serif';
    ctx.translate(84, 388);
    ctx.rotate(0.02);
    ctx.fillText('a\u00b2 + b\u00b2 = ?', 0, 0);
    ctx.rotate(-0.05);
    ctx.fillText('revise chapter 7', 6, 52);
    ctx.restore();

    // hurried note in the corner of the board
    ctx.save();
    ctx.translate(690, 408);
    ctx.rotate(-0.06);
    ctx.fillStyle = 'rgba(255, 246, 214, 0.9)';
    ctx.font = 'italic 700 56px "Comic Sans MS", "Segoe Print", system-ui, sans-serif';
    ctx.fillText('Purvam...?', 0, 0);
    ctx.strokeStyle = 'rgba(255, 246, 214, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-4, 16);
    ctx.bezierCurveTo(64, 24, 148, 10, 228, 18);
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.06})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
    }
  });
}

export function floorTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#e9e0cd';
    ctx.fillRect(0, 0, w, h);
    const tile = 128;
    for (let y = 0; y < h; y += tile) {
      for (let x = 0; x < w; x += tile) {
        ctx.fillStyle = (x / tile + y / tile) % 2 === 0 ? '#efe7d6' : '#e4dac5';
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
    ctx.strokeStyle = 'rgba(160, 148, 128, 0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= w; i += tile) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `rgba(120, 108, 92, ${Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function wallPanelTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f4ead6';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(190, 172, 140, ${Math.random() * 0.06})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });
}

export function wainscotTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(512, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#b9703f');
    g.addColorStop(1, '#8a4a24');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(70, 34, 14, 0.55)';
    ctx.lineWidth = 4;
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 220, 170, 0.18)';
    ctx.lineWidth = 2;
    for (let y = 4; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

export function posterTexture(kind: 'globe' | 'chart' | 'atoms' | 'timetable'): THREE.CanvasTexture {
  return canvasTexture(512, 700, (ctx, w, h) => {
    ctx.fillStyle = '#fdf6e4';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#c9b98f';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    if (kind === 'globe') {
      ctx.fillStyle = '#2f7f4f';
      ctx.beginPath();
      ctx.arc(w / 2, 280, 150, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#57b57b';
      ctx.beginPath();
      ctx.ellipse(w / 2 - 40, 230, 60, 90, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(w / 2 + 55, 330, 45, 70, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#f9f1d8';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(w / 2, 130);
      ctx.lineTo(w / 2, 430);
      ctx.stroke();
      ctx.fillStyle = '#22322a';
      ctx.font = '900 52px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('GEOGRAPHY', w / 2, 540);
      ctx.font = '700 30px system-ui, sans-serif';
      ctx.fillText('the world is round. allegedly.', w / 2, 590);
    } else if (kind === 'chart') {
      ctx.fillStyle = '#22322a';
      ctx.font = '900 44px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CLASS TOPPERS', w / 2, 86);
      const names = ['ROY', 'HM', 'SUNI', 'VALLI'];
      const bars = [0.62, 0.88, 0.44, 0.74];
      names.forEach((n, i) => {
        const x = 70 + i * 100;
        const bh = bars[i] * 340;
        ctx.fillStyle = ['#e8352c', '#35b6ff', '#ffcf3f', '#a06bff'][i];
        ctx.fillRect(x, 520 - bh, 62, bh);
        ctx.fillStyle = '#22322a';
        ctx.font = '800 24px system-ui, sans-serif';
        ctx.fillText(n, x + 31, 560);
      });
      ctx.strokeStyle = '#22322a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(50, 520);
      ctx.lineTo(w - 50, 520);
      ctx.stroke();
    } else if (kind === 'atoms') {
      ctx.strokeStyle = '#2b6cd4';
      ctx.lineWidth = 10;
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(w / 2, 300);
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.ellipse(0, 0, 170, 62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#e8352c';
      ctx.beginPath();
      ctx.arc(w / 2, 300, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22322a';
      ctx.font = '900 54px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PHYSICS', w / 2, 560);
      ctx.font = '700 28px system-ui, sans-serif';
      ctx.fillText('mind the short circuits', w / 2, 606);
    } else {
      ctx.fillStyle = '#22322a';
      ctx.font = '900 46px "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('TIMETABLE', w / 2, 82);
      const rows = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
      rows.forEach((r, i) => {
        ctx.fillStyle = i % 2 === 0 ? '#efe4c6' : '#f9f1d8';
        ctx.fillRect(50, 120 + i * 92, w - 100, 80);
        ctx.fillStyle = '#22322a';
        ctx.font = '800 30px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(r, 70, 172 + i * 92);
        ctx.font = '600 24px system-ui, sans-serif';
        ctx.fillText(['maths', 'FREE PERIOD', 'physics', 'sports', 'SURPRISE TEST'][i], 190, 172 + i * 92);
      });
    }
  });
}

export function clockTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#fdf8ea';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 236, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.fillStyle = '#222';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = w / 2 + Math.sin(a) * 190;
      const y = h / 2 - Math.cos(a) * 190;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#222';
    ctx.lineCap = 'round';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2);
    ctx.lineTo(w / 2 + 70, h / 2 - 80);
    ctx.stroke();
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2);
    ctx.lineTo(w / 2 - 40, h / 2 - 150);
    ctx.stroke();
    ctx.fillStyle = '#e8352c';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 16, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function ringMatTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#f3ead6';
    ctx.fillRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, 100, w / 2, h / 2, 700);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(214, 198, 168, 0.85)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(200, 40, 30, 0.8)';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 330, 0, Math.PI * 2);
    ctx.stroke();
    // Keep the lettering inside the painted circle instead of spilling over it.
    ctx.fillStyle = 'rgba(30, 24, 20, 0.65)';
    ctx.textAlign = 'center';
    ctx.font = '900 92px "Arial Black", sans-serif';
    ctx.fillText('SANSKARA', w / 2, 486);
    ctx.font = '900 58px "Arial Black", sans-serif';
    ctx.fillStyle = 'rgba(200, 40, 30, 0.55)';
    ctx.fillText('FIGHT CLUB', w / 2, 562);
    ctx.strokeStyle = 'rgba(30,24,20,0.12)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * 44);
      ctx.lineTo(w, i * 44);
      ctx.stroke();
    }
  });
  return tex;
}


const texCache = new Map<string, THREE.CanvasTexture>();

function cached(key: string, make: () => THREE.CanvasTexture): THREE.CanvasTexture {
  let t = texCache.get(key);
  if (!t) {
    t = make();
    texCache.set(key, t);
  }
  return t;
}

/** Shared woven fabric + natural crease bump map for realistic cloth lighting. */
export function fabricBumpTexture(): THREE.CanvasTexture {
  return cached('fabricBump', () => {
    const t = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) {
        const x = (i / 16) * w;
        const g = ctx.createLinearGradient(x, 0, x + 16, 0);
        g.addColorStop(0, 'rgba(255,255,255,0.08)');
        g.addColorStop(0.5, 'rgba(0,0,0,0.08)');
        g.addColorStop(1, 'rgba(255,255,255,0.05)');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 16, h);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h);
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    return t;
  });
}

/** Warm tailored beige cotton weave for Roy Paul. */
export function beigeCottonTexture(): THREE.CanvasTexture {
  return cached('beigeCotton', () => {
    const t = canvasTexture(256, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#dfd1b8');
      g.addColorStop(0.5, '#d7c6a9');
      g.addColorStop(1, '#cbb796');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,250,240,0.09)';
      for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      ctx.fillStyle = 'rgba(110,90,65,0.06)';
      for (let x = 0; x < w; x += 5) ctx.fillRect(x, 0, 1, h);
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}

/** Crisp white cotton shirting with a fine weave for Roy Paul's shirt. */
export function whiteCottonTexture(): THREE.CanvasTexture {
  return cached('whiteCotton', () => {
    const t = canvasTexture(256, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#fdfcf9');
      g.addColorStop(0.5, '#f4f2ec');
      g.addColorStop(1, '#e9e6de');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
      ctx.fillStyle = 'rgba(120,115,105,0.05)';
      for (let x = 0; x < w; x += 5) ctx.fillRect(x, 0, 1, h);
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}

/** Rich silk saree texture with zari gold border and temple motif for Betsy. */
export function sareeTexture(mainHex = '#0f6a73', borderHex = '#e6b84c', accentHex = '#9c1d4c'): THREE.CanvasTexture {
  return cached(`saree:${mainHex}:${borderHex}`, () => {
    const t = canvasTexture(512, 512, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, mainHex);
      g.addColorStop(0.55, '#15838d');
      g.addColorStop(1, '#094f56');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(x, 0, 12, h);
        ctx.fillStyle = 'rgba(0,0,0,0.10)';
        ctx.fillRect(x + 14, 0, 6, h);
      }

      ctx.fillStyle = 'rgba(246, 212, 120, 0.34)';
      for (let y = 32; y < h - 110; y += 54) {
        for (let x = y % 108 === 32 ? 20 : 46; x < w; x += 52) {
          ctx.beginPath();
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x + 5, y);
          ctx.lineTo(x, y + 6);
          ctx.lineTo(x - 5, y);
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.fillStyle = accentHex;
      ctx.fillRect(0, h - 102, w, 102);
      ctx.fillStyle = borderHex;
      ctx.fillRect(0, h - 98, w, 12);
      ctx.fillRect(0, h - 24, w, 24);
      for (let x = 0; x < w; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, h - 86);
        ctx.lineTo(x + 12, h - 62);
        ctx.lineTo(x + 24, h - 86);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x + 12, h - 42, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Embroidered churidar fabric with motif pattern & hem border (Sunitha blue / Neethu pink). */
export function churidarTexture(
  variant: 'blue' | 'pink',
  baseHex: string,
  darkHex: string,
  trimHex: string,
): THREE.CanvasTexture {
  return cached(`churidar:${variant}`, () => {
    const t = canvasTexture(512, 512, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, baseHex);
      g.addColorStop(0.5, baseHex);
      g.addColorStop(1, darkHex);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      for (let x = 0; x < w; x += 40) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, 0, 14, h);
        ctx.fillStyle = 'rgba(0,0,0,0.07)';
        ctx.fillRect(x + 16, 0, 8, h);
      }

      if (variant === 'blue') {
        ctx.strokeStyle = 'rgba(220, 240, 255, 0.35)';
        ctx.lineWidth = 2;
        for (let y = 30; y < h - 75; y += 52) {
          for (let x = 28; x < w; x += 56) {
            ctx.beginPath();
            ctx.arc(x, y, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.fillRect(x - 1.5, y - 12, 3, 24);
          }
        }
      } else {
        ctx.fillStyle = 'rgba(255, 232, 185, 0.36)';
        for (let y = 26; y < h - 75; y += 44) {
          for (let x = y % 88 === 26 ? 22 : 44; x < w; x += 48) {
            for (let p = 0; p < 5; p++) {
              const a = (p / 5) * Math.PI * 2;
              ctx.beginPath();
              ctx.arc(x + Math.cos(a) * 5.5, y + Math.sin(a) * 5.5, 3, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      ctx.fillStyle = trimHex;
      ctx.fillRect(0, h - 54, w, 10);
      ctx.fillRect(0, h - 22, w, 22);
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** Fine charcoal-navy formal suit wool with subtle pinstripes for King Swami. */
export function suitWoolTexture(): THREE.CanvasTexture {
  return cached('suitWool', () => {
    const t = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#1b202c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(205, 185, 130, 0.10)';
      for (let x = 0; x < w; x += 16) ctx.fillRect(x, 0, 1.5, h);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    });
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}

/** Crimson & gold striped silk tie texture for King Swami. */
export function tieTexture(): THREE.CanvasTexture {
  return cached('tieSilk', () =>
    canvasTexture(128, 256, (ctx, w, h) => {
      ctx.fillStyle = '#7f1422';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#e5ba4c';
      ctx.lineWidth = 8;
      for (let y = -w; y < h + w; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y + w);
        ctx.stroke();
      }
      ctx.strokeStyle = '#182238';
      ctx.lineWidth = 10;
      for (let y = -w + 17; y < h + w; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y + w);
        ctx.stroke();
      }
    }),
  );
}

/** Soft radial ground contact shadow beneath fighters. */
export function contactShadowTexture(): THREE.CanvasTexture {
  return cached('contactShadow', () =>
    canvasTexture(128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(10, 6, 4, 0.62)');
      g.addColorStop(0.55, 'rgba(10, 6, 4, 0.28)');
      g.addColorStop(1, 'rgba(10, 6, 4, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }),
  );
}
