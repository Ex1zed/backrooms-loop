// Процедурные текстуры: рисуем на Canvas, чтобы не таскать картинки в репозиторий.
import * as THREE from 'three';

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

// Детерминированный шум для текстур (чтобы картинка не менялась между запусками).
function rand(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function speckle(ctx, size, amount, alpha, r) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.8;
    d[i + 3] = 255 * alpha + (1 - alpha) * d[i + 3];
  }
  ctx.putImageData(img, 0, 0);
}

function stain(ctx, x, y, radius, color, r) {
  // несколько мягких пятен вокруг точки — получается неровный подтёк без резких краёв
  for (let k = 0; k < 6; k++) {
    const cx = x + (r() - 0.5) * radius, cy = y + (r() - 0.5) * radius;
    const rr = radius * (0.5 + r());
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
  }
}

function toTexture(c, repeatX = 1, repeatY = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Жёлтые обои с вертикальными полосами и мелким узором — визитная карточка Level 0.
export function wallpaperTexture() {
  const S = 512, [c, ctx] = canvas(S), r = rand(11);
  ctx.fillStyle = '#c8b35a';
  ctx.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 64) {
    ctx.fillStyle = 'rgba(120, 95, 30, 0.16)';
    ctx.fillRect(x, 0, 6, S);
    ctx.fillStyle = 'rgba(255, 240, 170, 0.10)';
    ctx.fillRect(x + 32, 0, 3, S);
  }
  // мелкий ромбовидный узор
  ctx.strokeStyle = 'rgba(110, 85, 25, 0.12)';
  ctx.lineWidth = 2;
  for (let y = 0; y < S; y += 32) {
    for (let x = 0; x < S; x += 64) {
      const ox = (y / 32) % 2 ? 32 : 0;
      ctx.beginPath();
      ctx.moveTo(x + ox + 16, y + 4); ctx.lineTo(x + ox + 26, y + 16);
      ctx.lineTo(x + ox + 16, y + 28); ctx.lineTo(x + ox + 6, y + 16);
      ctx.closePath(); ctx.stroke();
    }
  }
  // подтёки снизу — сырость
  for (let i = 0; i < 4; i++) stain(ctx, r() * S, S - r() * 60, 40, 'rgba(90, 70, 20, 0.08)', r);
  // плинтус
  ctx.fillStyle = 'rgba(80, 62, 22, 0.35)';
  ctx.fillRect(0, S - 18, S, 18);
  speckle(ctx, S, 22, 1, r);
  return toTexture(c);
}

// Мокрый ковролин.
export function carpetTexture(repeat) {
  const S = 512, [c, ctx] = canvas(S), r = rand(23);
  ctx.fillStyle = '#7d6c37';
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, 46, 1, r);
  for (let i = 0; i < 7; i++) stain(ctx, r() * S, r() * S, 30 + r() * 40, 'rgba(50, 40, 15, 0.10)', r);
  return toTexture(c, repeat, repeat);
}

// Потолок из подвесных плиток «Армстронг».
export function ceilingTexture(repeat) {
  const S = 256, [c, ctx] = canvas(S), r = rand(37);
  ctx.fillStyle = '#cbc3a0';
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, 26, 1, r);
  // точки-перфорация
  ctx.fillStyle = 'rgba(80, 70, 40, 0.18)';
  for (let i = 0; i < 400; i++) ctx.fillRect(r() * S, r() * S, 2, 2);
  // каркас
  ctx.fillStyle = 'rgba(110, 100, 70, 0.7)';
  ctx.fillRect(0, 0, S, 5);
  ctx.fillRect(0, 0, 5, S);
  stain(ctx, r() * S, r() * S, 30, 'rgba(120, 90, 30, 0.10)', r);
  return toTexture(c, repeat, repeat);
}

// Дверь выхода: металлическая, с табличкой EXIT.
export function exitDoorTexture() {
  const W = 256, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d'), r = rand(51);
  ctx.fillStyle = '#5a5646';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#3a372c';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, W - 28, H - 14);
  ctx.fillStyle = '#2b2920';
  ctx.fillRect(W - 60, H / 2, 34, 12); // ручка
  ctx.fillStyle = '#1c1b15';
  ctx.fillRect(40, 40, W - 80, 70);
  ctx.fillStyle = '#d43c2c';
  ctx.font = 'bold 56px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('EXIT', W / 2, 96);
  speckle(ctx, 256, 18, 1, r);
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// Бумага для записок.
export function noteTexture() {
  const S = 128, [c, ctx] = canvas(S), r = rand(77);
  ctx.fillStyle = '#e8e2cf';
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(40, 40, 60, 0.55)';
  ctx.lineWidth = 2;
  for (let y = 24; y < S - 16; y += 14) {
    ctx.beginPath();
    ctx.moveTo(14, y);
    for (let x = 14; x < S - 14 - r() * 30; x += 6) ctx.lineTo(x, y + (r() - 0.5) * 3);
    ctx.stroke();
  }
  speckle(ctx, S, 14, 1, r);
  return toTexture(c);
}
