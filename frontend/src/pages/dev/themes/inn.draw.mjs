// Draws inn.webp, the README's battle map: an inn and its yard at the edge of a wood, at night, 24 x 16 squares.
// Mistwarden's own drawing, no other art in it. The walls in readmeScenes.ts follow its squares.
//
//   node frontend/src/pages/dev/themes/inn.draw.mjs          (needs Playwright's WebKit and cwebp)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../..', import.meta.url));
const { webkit } = createRequire(process.env.PLAYWRIGHT_FROM ?? join(root, 'frontend/package.json'))('playwright');

/** Runs in the page: everything it needs is inside it. Coordinates are squares (x right, y down). */
function draw() {
  const C = 84, W = 24 * C, H = 16 * C;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  let seed = 7;
  const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const shade = (c, d) => c.map((v) => clamp(v + d, 0, 255));

  // ── value noise ──
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
  };
  const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.3, y * 2.3) * 0.3 + noise(x * 5.1, y * 5.1) * 0.15;

  // ── shapes of the ground ──
  const YARD = [[6.6, 3], [9.5, 1.9], [13.8, 2.2], [14.2, 6], [14.2, 10.4], [15.4, 10.6], [15, 12.8], [12.6, 14.2], [9.2, 13.6], [6.8, 12.2], [5.8, 8.8], [7.2, 6]];
  const ROAD = [[10.6, 16.5], [10.9, 14.6], [10.2, 13], [10.4, 11]];
  const TRACK = [[14.4, 12], [17, 11.2], [20, 10.9], [24.5, 11]];
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
  const polyDist = (px, py, pts) => { let d = 99; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(px, py, ...pts[i - 1], ...pts[i])); return d; };
  const inPoly = (px, py, pts) => pts.reduce((inside, [ax, ay], i) => { const [bx, by] = pts[(i + 1) % pts.length]; return (ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax ? !inside : inside; }, false);
  const yardDist = (x, y) => (inPoly(x, y, YARD) ? -1 : 1) * polyDist(x, y, [...YARD, YARD[0]]);

  // ── grass and earth, pixel by pixel (at half size, scaled up with its own grain) ──
  const half = Object.assign(document.createElement('canvas'), { width: W / 2, height: H / 2 });
  const hx = half.getContext('2d');
  const img = hx.createImageData(W / 2, H / 2);
  for (let j = 0; j < H / 2; j++) {
    for (let i = 0; i < W / 2; i++) {
      const x = (i * 2) / C, y = (j * 2) / C;
      const n = fbm(x * 0.9, y * 0.9), fine = hash(i, j);
      let c = mix([52, 78, 38], [98, 122, 52], clamp((n - 0.3) * 2));
      c = mix(c, [122, 120, 60], clamp((fbm(x * 0.45 + 9, y * 0.45 + 3) - 0.6) * 4) * 0.7);
      c = shade(c, (fine - 0.5) * 22 + (noise(x * 14, y * 14) - 0.5) * 16);
      const wobble = (fbm(x * 1.7 + 20, y * 1.7) - 0.5) * 1.1;
      const earth = Math.max(
        clamp(0.5 - (yardDist(x, y) + wobble) * 1.6),
        clamp(0.5 - (polyDist(x, y, ROAD) - 0.85 + wobble * 0.6) * 1.8),
        clamp(0.5 - (polyDist(x, y, TRACK) - 0.7 + wobble * 0.6) * 1.8),
      );
      if (earth > 0) {
        let e = mix([98, 74, 48], [140, 112, 74], clamp((fbm(x * 1.6, y * 1.6 + 50) - 0.3) * 2));
        e = shade(e, (fine - 0.5) * 26);
        c = mix(c, e, earth);
      }
      const k = (j * (W / 2) + i) * 4;
      img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
    }
  }
  hx.putImageData(img, 0, 0);
  ctx.drawImage(half, 0, 0, W, H);

  const P = (x, y) => [x * C, y * C];
  const disc = (x, y, r, fill) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = fill; ctx.fill(); };
  const blob = (x, y, r, sides, jitter, fill) => {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) { const a = (i / sides) * TAU, k = r * (1 - rnd(0, jitter)); ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  /** A soft shadow: the shape's own silhouette, offset to the lower right. */
  const soft = (blur, dx, dy, alpha, path) => {
    ctx.save();
    ctx.shadowColor = `rgba(4,6,14,${alpha})`;
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = dx + 4000;
    ctx.shadowOffsetY = dy;
    ctx.translate(-4000, 0);
    ctx.beginPath();
    path();
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();
  };
  const circle = (x, y, r) => () => ctx.arc(x, y, r, 0, TAU);
  const box = (x, y, w, h) => () => ctx.rect(x, y, w, h);

  // Grass tufts, small stones and flowers, none on the yard or the road.
  const onGrass = (x, y) => yardDist(x, y) > 0.25 && polyDist(x, y, ROAD) > 1 && polyDist(x, y, TRACK) > 0.9;
  ctx.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = rnd(0, 24), y = rnd(0, 16);
    if (!onGrass(x, y)) continue;
    const [px, py] = P(x, y);
    const c = mix([40, 66, 30], [132, 156, 70], rnd());
    ctx.strokeStyle = rgb(c, 0.9);
    ctx.lineWidth = rnd(1.5, 2.6);
    for (let b = 0; b < 4; b++) { ctx.beginPath(); ctx.moveTo(px + rnd(-5, 5), py + rnd(0, 4)); ctx.quadraticCurveTo(px + rnd(-7, 7), py - rnd(3, 9), px + rnd(-12, 12), py - rnd(7, 15)); ctx.stroke(); }
    if (i % 41 === 0) disc(px, py - 8, 3, rgb(i % 82 === 0 ? [214, 208, 190] : [196, 170, 90]));
  }
  for (let i = 0; i < 420; i++) {
    const x = rnd(0, 24), y = rnd(0, 16);
    const [px, py] = P(x, y);
    const r = rnd(2, 6);
    disc(px + 2, py + 2, r, 'rgba(10,12,16,0.45)');
    blob(px, py, r, 7, 0.3, rgb(mix([96, 90, 80], [160, 150, 132], rnd())));
  }

  // Wheel ruts on the road and the track.
  for (const pts of [ROAD, TRACK]) {
    for (const off of [-0.32, 0.32]) {
      ctx.strokeStyle = 'rgba(58,40,26,0.45)';
      ctx.lineWidth = 11;
      ctx.beginPath();
      pts.forEach(([x, y], i) => {
        const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(pts.length - 1, i + 1)];
        const len = Math.hypot(bx - ax, by - ay);
        const [px, py] = P(x - ((by - ay) / len) * off, y + ((bx - ax) / len) * off);
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.stroke();
    }
  }

  // ── cobbles of the yard ──
  const STEP = 0.4;
  for (let gy = 1.6, line = 0; gy < 14.6; gy += STEP * 0.86, line++) {
    for (let gx = 5.4 + (line % 2) * STEP * 0.5; gx < 15.6; gx += STEP) {
      const x = gx + rnd(-0.05, 0.05), y = gy + rnd(-0.05, 0.05);
      const d = yardDist(x, y) + (fbm(x * 1.3, y * 1.3) - 0.5) * 2;
      if (d > -0.4 || (d > -0.85 && rnd() < 0.5)) continue;
      const [px, py] = P(x, y);
      const r = STEP * C * rnd(0.53, 0.62);
      const c = shade(mix([108, 100, 90], [140, 122, 98], noise(x * 2, y * 2)), rnd(-13, 13) + (fbm(x * 0.7, y * 0.7) - 0.5) * 34);
      disc(px + 1.5, py + 2.5, r, 'rgba(30,22,14,0.5)');
      const from = seed;
      blob(px, py, r, 7, 0.2, rgb(shade(c, -12)));
      seed = from;
      blob(px - 1.5, py - 2, r * 0.8, 7, 0.2, rgb(c));
      disc(px - r * 0.3, py - r * 0.35, r * 0.28, rgb(shade(c, 14), 0.55));
      disc(px + rnd(-r, r) * 0.4, py + rnd(-r, r) * 0.4, rnd(1, 2.2), rgb(shade(c, -30), 0.7));
    }
  }
  // Grass and moss creeping back between the stones at the edge.
  for (let i = 0; i < 900; i++) {
    const x = rnd(5.4, 15.6), y = rnd(1.6, 14.6), d = yardDist(x, y);
    if (d > -0.05 || d < -1) continue;
    const [px, py] = P(x, y);
    ctx.strokeStyle = rgb(mix([44, 70, 32], [112, 138, 62], rnd()), 0.85); ctx.lineWidth = 2;
    for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(px + rnd(-4, 4), py); ctx.lineTo(px + rnd(-9, 9), py - rnd(4, 12)); ctx.stroke(); }
  }

  // ── wood: planks between x1..x2, y1..y2 ──
  const planks = (x, y, w, h, base, across = 0.3, long = [1.2, 2.8]) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x * C, y * C, w * C, h * C);
    ctx.clip();
    for (let row = y; row < y + h; row += across) {
      for (let at = x - rnd(0, 1.5); at < x + w;) {
        const len = rnd(...long);
        const c = shade(base, rnd(-15, 15));
        ctx.fillStyle = rgb(c);
        ctx.fillRect(at * C, row * C, len * C, across * C);
        for (let g = 0; g < 5; g++) {
          const gy = (row + rnd(0.04, across - 0.04)) * C, gx = (at + rnd(0, len * 0.6)) * C;
          ctx.strokeStyle = rgb(shade(c, g % 2 ? 16 : -22), 0.55);
          ctx.lineWidth = rnd(1, 2);
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.quadraticCurveTo(gx + len * C * 0.2, gy + rnd(-4, 4), gx + rnd(0.2, 0.5) * len * C, gy + rnd(-1, 1));
          ctx.stroke();
        }
        if (rnd() < 0.18) disc((at + rnd(0.2, len - 0.2)) * C, (row + across / 2) * C, rnd(3, 5), rgb(shade(c, -35), 0.8));
        ctx.fillStyle = 'rgba(20,12,6,0.75)';
        ctx.fillRect(at * C - 1.5, row * C, 3, across * C);
        for (const end of [at + 0.09, at + len - 0.09]) disc(end * C, (row + across * 0.5) * C, 2, 'rgba(25,18,12,0.8)');
        at += len;
      }
      ctx.fillStyle = 'rgba(20,12,6,0.7)';
      ctx.fillRect(x * C, row * C - 1.5, w * C, 2.5);
      ctx.fillStyle = 'rgba(255,225,180,0.07)';
      ctx.fillRect(x * C, row * C + 1, w * C, 2);
    }
    ctx.restore();
  };

  // ── the inn ──
  const INN = { x1: 14.5, y1: 1.5, x2: 22.5, y2: 9.5 };
  const T = 0.34;
  soft(34, 26, 34, 0.65, box((INN.x1 - 0.2) * C, (INN.y1 - 0.2) * C, (INN.x2 - INN.x1 + 0.4) * C, (INN.y2 - INN.y1 + 0.4) * C));
  planks(INN.x1, INN.y1, 5.5, 8, [140, 98, 60]);
  planks(20, INN.y1, 2.5, 8, [112, 84, 58], 0.34, [0.8, 1.6]);

  // Rugs, furniture.
  const rug = (x, y, w, h, c) => {
    soft(8, 2, 3, 0.4, box(x * C, y * C, w * C, h * C));
    ctx.fillStyle = rgb(c); ctx.fillRect(x * C, y * C, w * C, h * C);
    ctx.strokeStyle = rgb([200, 164, 92]); ctx.lineWidth = 5; ctx.strokeRect((x + 0.14) * C, (y + 0.14) * C, (w - 0.28) * C, (h - 0.28) * C);
    ctx.strokeStyle = rgb(shade(c, -30)); ctx.lineWidth = 3; ctx.strokeRect((x + 0.26) * C, (y + 0.26) * C, (w - 0.52) * C, (h - 0.52) * C);
    for (let i = 0; i < w * h * 90; i++) { ctx.fillStyle = rgb(shade(c, rnd(-20, 25)), 0.5); ctx.fillRect((x + rnd(0, w)) * C, (y + rnd(0, h)) * C, 3, 2); }
    ctx.strokeStyle = rgb([200, 164, 92], 0.8); ctx.lineWidth = 2;
    for (let i = 0.1; i < h; i += 0.12) for (const [a, b] of [[x, -0.13], [x + w, 0.13]]) { ctx.beginPath(); ctx.moveTo(a * C, (y + i) * C); ctx.lineTo((a + b) * C, (y + i) * C); ctx.stroke(); }
  };
  rug(14.95, 5.5, 2.1, 1.6, [112, 44, 40]);

  const stool = (x, y) => {
    const [px, py] = P(x, y);
    soft(10, 6, 8, 0.55, circle(px, py, C * 0.19));
    disc(px, py, C * 0.19, rgb([86, 56, 32]));
    disc(px - 1, py - 2, C * 0.15, rgb([150, 108, 66]));
    disc(px - 4, py - 5, C * 0.05, 'rgba(255,230,190,0.18)');
  };
  const mug = (x, y) => {
    const [px, py] = P(x, y);
    disc(px + 2, py + 3, 8, 'rgba(10,6,2,0.45)');
    disc(px, py, 8, rgb([176, 164, 140]));
    disc(px, py, 5, rgb([82, 48, 20]));
  };
  const roundTable = (x, y, r) => {
    const [px, py] = P(x, y);
    soft(18, 10, 13, 0.6, circle(px, py, r * C));
    disc(px, py, r * C, rgb([82, 52, 30]));
    disc(px - 1, py - 2, r * C - 5, rgb([158, 112, 68]));
    for (let i = 1; i < 6; i++) { ctx.strokeStyle = rgb([96, 62, 36], 0.45); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px + rnd(-3, 3), py + rnd(-3, 3), (r * C * i) / 6.6, rnd(0, 1), rnd(3.5, 6)); ctx.stroke(); }
    mug(x - r * 0.4, y - r * 0.2);
    mug(x + r * 0.35, y + r * 0.35);
    const [bx, by] = P(x + r * 0.25, y - r * 0.35);
    disc(bx, by, 13, rgb([196, 186, 164])); blob(bx, by, 8, 8, 0.35, rgb([186, 126, 62]));
  };
  for (const [x, y, stools] of [[16.6, 4.5, [[15.75, 4.3], [17.1, 3.85], [17.2, 5.25]]], [18.7, 6.6, [[17.85, 6.9], [19.4, 6], [19.1, 7.45]]], [16.4, 8.25, [[15.55, 8.5], [17.25, 8.1]]]]) {
    for (const [sx, sy] of stools) stool(sx, sy);
    roundTable(x, y, 0.55);
  }

  // The bar with its bottles, and the barrels behind it.
  soft(18, 10, 14, 0.6, box(15.4 * C, 2.45 * C, 3.6 * C, 0.55 * C));
  planks(15.4, 2.45, 3.6, 0.55, [120, 74, 40], 0.55, [4, 4]);
  ctx.strokeStyle = 'rgba(255,220,170,0.25)'; ctx.lineWidth = 3; ctx.strokeRect(15.4 * C + 3, 2.45 * C + 3, 3.6 * C - 6, 0.55 * C - 6);
  for (let i = 0; i < 6; i++) mug(15.7 + i * 0.6 + rnd(-0.1, 0.1), 2.72 + rnd(-0.08, 0.08));
  for (let i = 0; i < 4; i++) stool(15.8 + i * 0.9, 3.35);

  const barrel = (x, y, r = 0.34) => {
    const [px, py] = P(x, y), R = r * C;
    soft(14, 9, 12, 0.65, circle(px, py, R));
    disc(px, py, R, rgb([62, 40, 24]));
    disc(px - 1, py - 2, R * 0.9, rgb([140, 96, 54]));
    ctx.strokeStyle = rgb([92, 60, 34]); ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) { const dx = (i * R) / 3; const dy = Math.sqrt((R * 0.9) ** 2 - dx * dx); ctx.beginPath(); ctx.moveTo(px + dx, py - dy); ctx.lineTo(px + dx, py + dy); ctx.stroke(); }
    ctx.strokeStyle = rgb([58, 58, 62]); ctx.lineWidth = 5;
    for (const k of [0.92, 0.55]) { ctx.beginPath(); ctx.arc(px, py, R * k, 0, TAU); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(220,225,240,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, R * 0.92, 3.4, 4.8); ctx.stroke();
  };
  const crate = (x, y, s = 0.66, turn = 0) => {
    const [px, py] = P(x, y), R = (s * C) / 2;
    ctx.save(); ctx.translate(px, py); ctx.rotate(turn);
    soft(14, 9, 12, 0.6, box(-R, -R, R * 2, R * 2));
    ctx.fillStyle = rgb([90, 62, 36]); ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.fillStyle = rgb([150, 112, 68]); ctx.fillRect(-R + 7, -R + 7, R * 2 - 14, R * 2 - 14);
    ctx.strokeStyle = rgb([98, 70, 42]); ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-R + 8, -R + 8); ctx.lineTo(R - 8, R - 8); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,225,180,0.3)'; ctx.strokeRect(-R + 1, -R + 1, R * 2 - 2, R * 2 - 2); ctx.strokeRect(-R + 7, -R + 7, R * 2 - 14, R * 2 - 14);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) disc(a * (R - 4), b * (R - 4), 2.2, '#2a2420');
    ctx.restore();
  };
  const sack = (x, y, turn = 0) => {
    const [px, py] = P(x, y);
    ctx.save(); ctx.translate(px, py); ctx.rotate(turn);
    soft(12, 7, 9, 0.55, () => ctx.ellipse(0, 0, C * 0.34, C * 0.24, 0, 0, TAU));
    ctx.fillStyle = rgb([132, 112, 80]); ctx.beginPath(); ctx.ellipse(0, 0, C * 0.34, C * 0.24, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = rgb([164, 142, 104]); ctx.beginPath(); ctx.ellipse(-3, -4, C * 0.26, C * 0.16, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgb([82, 62, 40]); ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(C * 0.24, -C * 0.1); ctx.quadraticCurveTo(C * 0.18, 0, C * 0.25, C * 0.11); ctx.stroke();
    ctx.restore();
  };

  // Kitchen and store behind the inner wall.
  barrel(21.85, 2.25); barrel(21.15, 2.2); barrel(21.9, 3);
  crate(21.85, 8.8, 0.7, 0.08); crate(21.1, 8.85, 0.58, -0.12);
  sack(21.9, 7.9, 1.4); sack(20.75, 8.85, 0.3);
  soft(16, 9, 12, 0.55, box(20.75 * C, 4.6 * C, 0.95 * C, 2 * C));
  planks(20.75, 4.6, 0.95, 2, [156, 118, 76], 0.32, [2, 2]);
  for (const [x, y] of [[21, 5], [21.4, 5.5], [21.05, 6.15]]) mug(x, y);
  const [lx, ly] = P(21.4, 4.95); disc(lx, ly, 15, rgb([120, 116, 108])); blob(lx, ly, 10, 7, 0.4, rgb([152, 70, 56]));

  // ── walls ──
  /** A stone wall along a line, in squares. */
  const wall = (ax, ay, bx, by, width = T) => {
    const flat = ay === by;
    const x = (Math.min(ax, bx) - width / 2) * C, y = (Math.min(ay, by) - width / 2) * C;
    const w = (Math.abs(bx - ax) + width) * C, h = (Math.abs(by - ay) + width) * C;
    soft(16, 10, 14, 0.75, box(x, y, w, h));
    ctx.fillStyle = '#1b1a1c'; ctx.fillRect(x, y, w, h);
    const long = flat ? w : h, thick = (flat ? h : w) - 6;
    for (let at = 3; at < long - 3;) {
      const len = Math.min(rnd(22, 44), long - 3 - at);
      const c = shade(mix([138, 132, 126], [156, 140, 118], rnd()), rnd(-16, 16));
      const [sx, sy, sw, sh] = flat ? [x + at, y + 3, len - 3, thick] : [x + 3, y + at, thick, len - 3];
      ctx.fillStyle = rgb(c); ctx.beginPath(); ctx.roundRect(sx, sy, Math.max(2, sw), Math.max(2, sh), 6); ctx.fill();
      ctx.fillStyle = rgb(shade(c, 26)); ctx.fillRect(sx + 3, sy + 2, Math.max(0, sw - 8), 3);
      ctx.fillStyle = rgb(shade(c, -26)); ctx.fillRect(sx + 3, sy + Math.max(2, sh) - 5, Math.max(0, sw - 6), 3);
      for (let k = 0; k < 4; k++) { ctx.fillStyle = rgb(shade(c, rnd(-30, 22))); ctx.fillRect(sx + rnd(2, sw - 2), sy + rnd(2, sh - 2), 3, 2); }
      at += len;
    }
  };
  const { x1, y1, x2, y2 } = INN;
  // West: a window, the door, a window.
  wall(x1, y1, x1, 2.6); wall(x1, 3.8, x1, 5.5); wall(x1, 6.9, x1, 7.6); wall(x1, 8.8, x1, y2);
  // South: two windows.
  wall(x1, y2, 15.8, y2); wall(17.2, y2, 18.4, y2); wall(19.8, y2, x2, y2);
  wall(x1, y1, x2, y1);
  wall(x2, y1, x2, y2);
  // Inner wall with its doorway.
  wall(20, y1, 20, 4.6, 0.26); wall(20, 6, 20, y2, 0.26);

  const pane = (ax, ay, bx, by) => {
    const flat = ay === by, d = 0.11;
    const x = (ax - (flat ? 0 : d)) * C, y = (ay - (flat ? d : 0)) * C, w = (flat ? bx - ax : d * 2) * C, h = (flat ? d * 2 : by - ay) * C;
    ctx.fillStyle = '#2a1d12'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#eeb865'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = '#4a3220';
    for (let i = 1; i < 4; i++) { if (flat) ctx.fillRect(x + (w * i) / 4 - 2, y, 4, h); else ctx.fillRect(x, y + (h * i) / 4 - 2, w, 4); }
  };
  const WINDOWS = [[x1, 2.6, x1, 3.8], [x1, 7.6, x1, 8.8], [15.8, y2, 17.2, y2], [18.4, y2, 19.8, y2]];
  WINDOWS.forEach((w) => pane(...w));

  // Doorstep and the open door, swung inwards.
  ctx.fillStyle = rgb([92, 82, 72]); ctx.beginPath(); ctx.roundRect(13.82 * C, 5.62 * C, 0.56 * C, 1.16 * C, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.save(); ctx.translate((x1 + 0.1) * C, 5.55 * C); ctx.rotate(0.32);
  soft(12, 8, 10, 0.6, box(0, -6, 1.3 * C, 14));
  ctx.fillStyle = rgb([104, 66, 36]); ctx.fillRect(0, -7, 1.3 * C, 15);
  ctx.fillStyle = rgb([152, 104, 60]); ctx.fillRect(3, -5, 1.3 * C - 6, 5);
  ctx.fillStyle = '#35332f'; ctx.fillRect(14, -7, 8, 15); ctx.fillRect(1.3 * C - 26, -7, 8, 15);
  disc(1.3 * C - 12, 1, 4, '#c9a24a');
  ctx.restore();

  // The hearth against the north end of the inner wall.
  const HEARTH = [19.45, 2.55];
  soft(14, 8, 10, 0.5, box(19.15 * C, 1.75 * C, 0.75 * C, 1.6 * C));
  ctx.fillStyle = rgb([96, 90, 86]); ctx.beginPath(); ctx.roundRect(19.1 * C, 1.72 * C, 0.8 * C, 1.66 * C, 10); ctx.fill();
  for (let i = 0; i < 5; i++) { ctx.fillStyle = rgb(shade([120, 112, 104], rnd(-18, 18))); ctx.beginPath(); ctx.roundRect(19.14 * C, (1.76 + i * 0.32) * C, 0.2 * C, 0.28 * C, 5); ctx.fill(); }
  ctx.fillStyle = '#17100c'; ctx.fillRect(19.38 * C, 2 * C, 0.48 * C, 1.1 * C);

  // ── the well ──
  const WELL = [9.5, 5];
  {
    const [px, py] = P(...WELL);
    soft(26, 18, 24, 0.7, circle(px, py, C * 0.95));
    disc(px, py, C * 0.95, '#242326');
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU, c = shade([148, 140, 130], rnd(-18, 18));
      for (const [r0, r1, k] of [[0.6, 0.93, c], [0.65, 0.8, shade(c, 20)]]) {
        ctx.beginPath(); ctx.arc(px, py, C * r1, a + 0.03, a + TAU / 16 - 0.03); ctx.arc(px, py, C * r0, a + TAU / 16 - 0.04, a + 0.04, true); ctx.closePath();
        ctx.fillStyle = rgb(k); ctx.fill();
      }
    }
    const water = ctx.createRadialGradient(px - 12, py - 16, 4, px, py, C * 0.6);
    water.addColorStop(0, '#42648c'); water.addColorStop(1, '#0c1220');
    disc(px, py, C * 0.6, water);
    ctx.strokeStyle = 'rgba(190,215,255,0.5)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(px, py, C * 0.34, 3.6, 4.7); ctx.stroke(); ctx.beginPath(); ctx.arc(px, py, C * 0.47, 0.6, 1.3); ctx.stroke();
    // Posts, the beam with its rope, the bucket on the rim.
    soft(10, 14, 20, 0.55, box(px - C * 1.05, py - 8, C * 2.1, 16));
    ctx.fillStyle = rgb([96, 64, 38]); ctx.fillRect(px - C * 1.05, py - 8, C * 2.1, 16);
    ctx.fillStyle = rgb([146, 102, 62]); ctx.fillRect(px - C * 1.05, py - 6, C * 2.1, 5);
    for (const s of [-1, 1]) { ctx.fillStyle = rgb([66, 44, 26]); ctx.fillRect(px + s * C * 0.95 - 12, py - 14, 24, 28); ctx.fillStyle = rgb([158, 114, 72]); ctx.fillRect(px + s * C * 0.95 - 8, py - 10, 16, 14); }
    ctx.strokeStyle = '#c8b186'; ctx.lineWidth = 3; for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(px + i * 4 - 3, py - 9); ctx.lineTo(px + i * 4 + 3, py + 9); ctx.stroke(); }
  }
  barrel(8.25, 4.2, 0.3);

  // ── the wagon ──
  {
    ctx.save(); ctx.translate(12.7 * C, 12.1 * C); ctx.rotate(-0.22);
    soft(28, 18, 24, 0.65, box(-1.35 * C, -0.68 * C, 2.7 * C, 1.36 * C));
    ctx.strokeStyle = rgb([84, 56, 34]); ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(-1.3 * C, -0.3 * C); ctx.lineTo(-2.25 * C, 0); ctx.lineTo(-1.3 * C, 0.3 * C); ctx.moveTo(-2.2 * C, 0); ctx.lineTo(-2.65 * C, 0); ctx.stroke();
    ctx.strokeStyle = rgb([150, 108, 68]); ctx.lineWidth = 4; ctx.stroke();
    for (const [wx, wy] of [[-0.85, -0.82], [0.85, -0.82], [-0.85, 0.82], [0.85, 0.82]]) {
      soft(10, 8, 10, 0.6, box((wx - 0.42) * C, (wy - 0.11) * C, 0.84 * C, 0.22 * C));
      ctx.fillStyle = '#2b1e14'; ctx.beginPath(); ctx.roundRect((wx - 0.44) * C, (wy - 0.12) * C, 0.88 * C, 0.24 * C, 9); ctx.fill();
      ctx.fillStyle = rgb([128, 90, 54]); ctx.fillRect((wx - 0.36) * C, (wy - 0.05) * C, 0.72 * C, 0.1 * C);
      ctx.fillStyle = '#4c4c52'; ctx.fillRect((wx - 0.07) * C, (wy - 0.14) * C, 0.14 * C, 0.28 * C);
    }
    planks(-1.3, -0.68, 2.6, 1.36, [146, 104, 64], 0.227, [3, 3]);
    ctx.strokeStyle = rgb([80, 52, 30]); ctx.lineWidth = 13; ctx.strokeRect(-1.3 * C, -0.68 * C, 2.6 * C, 1.36 * C);
    ctx.strokeStyle = 'rgba(255,220,170,0.3)'; ctx.lineWidth = 3; ctx.strokeRect(-1.3 * C - 4, -0.68 * C - 4, 2.6 * C + 8, 1.36 * C + 8);
    ctx.fillStyle = '#34322f'; for (const bx of [-1.3, -0.45, 0.45, 1.3]) for (const by of [-0.68, 0.68]) ctx.fillRect(bx * C - 7, by * C - 9, 14, 18);
    ctx.restore();
  }
  sack(12.2, 11.95, -0.5); sack(12.45, 12.5, 0.8); barrel(13.35, 11.7, 0.3); crate(13.05, 12.3, 0.5, 0.3);

  // Stores against the inn.
  barrel(13.95, 9.15); barrel(13.95, 9.9, 0.32); crate(13.15, 9.75, 0.66, -0.15); barrel(13.9, 2.2, 0.32);
  // A bench by the door, under the lantern.
  soft(10, 7, 9, 0.55, box(13.7 * C, 3.5 * C, 0.42 * C, 1.4 * C));
  planks(13.7, 3.5, 0.42, 1.4, [130, 90, 54], 0.21, [2, 2]);

  // ── paddock with hay and a trough ──
  const hay = (x, y, turn) => {
    const [px, py] = P(x, y);
    ctx.save(); ctx.translate(px, py); ctx.rotate(turn);
    soft(16, 10, 13, 0.55, box(-C * 0.5, -C * 0.33, C, C * 0.66));
    ctx.fillStyle = rgb([154, 126, 56]); ctx.beginPath(); ctx.roundRect(-C * 0.5, -C * 0.33, C, C * 0.66, 12); ctx.fill();
    for (let i = 0; i < 140; i++) {
      const hx2 = rnd(-C * 0.52, C * 0.5), hy2 = rnd(-C * 0.34, C * 0.34);
      ctx.strokeStyle = rgb(mix([122, 94, 40], [222, 196, 110], rnd()), 0.9); ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(hx2, hy2); ctx.lineTo(hx2 + rnd(4, 16), hy2 + rnd(-4, 4)); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(70,46,24,0.9)'; ctx.fillRect(-C * 0.24, -C * 0.33, 5, C * 0.66); ctx.fillRect(C * 0.2, -C * 0.33, 5, C * 0.66);
    ctx.restore();
  };
  for (let i = 0; i < 700; i++) {
    const [px, py] = P(rnd(18.6, 23.4), rnd(12.4, 15.6));
    ctx.strokeStyle = rgb(mix([120, 96, 48], [190, 166, 96], rnd()), rnd(0.25, 0.75)); ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + rnd(-13, 13), py + rnd(-7, 7)); ctx.stroke();
  }
  hay(22.5, 14.5, 0.15); hay(21.4, 14.85, -0.1); hay(22.65, 13.55, 1.5);
  soft(12, 8, 10, 0.55, box(17.2 * C, 14.6 * C, 2 * C, 0.6 * C));
  ctx.fillStyle = rgb([88, 60, 36]); ctx.fillRect(17.2 * C, 14.6 * C, 2 * C, 0.6 * C);
  const trough = ctx.createLinearGradient(0, 14.7 * C, 0, 15.1 * C); trough.addColorStop(0, '#16223a'); trough.addColorStop(1, '#3c5c80');
  ctx.fillStyle = trough; ctx.fillRect(17.3 * C, 14.7 * C, 1.8 * C, 0.4 * C);
  const rail = (ax, ay, bx, by) => {
    const n = Math.round(Math.hypot(bx - ax, by - ay) / 1.1);
    for (const [w, c, dx] of [[11, 'rgba(6,8,14,0.45)', 10], [10, '#5e3f24', 0], [4, '#a5784a', 0]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(ax * C + dx, ay * C + dx); ctx.lineTo(bx * C + dx, by * C + dx); ctx.stroke();
    }
    for (let i = 0; i <= n; i++) {
      const px = (ax + ((bx - ax) * i) / n) * C, py = (ay + ((by - ay) * i) / n) * C;
      soft(8, 8, 11, 0.6, circle(px, py, 12));
      disc(px, py, 13, '#4c3420'); disc(px - 1, py - 2, 9, '#a87c50'); disc(px - 1, py - 2, 3, '#6e4c2e');
    }
  };
  rail(16.5, 12.2, 19, 12.2); rail(20.8, 12.2, 23.6, 12.2); rail(16.5, 12.2, 16.5, 15.6); rail(16.5, 15.6, 23.6, 15.6); rail(23.6, 12.2, 23.6, 15.6);

  // ── the campfire with logs round it ──
  const FIRE = [6.5, 10.5];
  const log = (x, y, len, turn, r = 0.17) => {
    const [px, py] = P(x, y);
    ctx.save(); ctx.translate(px, py); ctx.rotate(turn);
    soft(10, 7, 9, 0.55, box((-len / 2) * C, -r * C, len * C, 2 * r * C));
    ctx.fillStyle = '#48301c'; ctx.beginPath(); ctx.roundRect((-len / 2) * C, -r * C, len * C, 2 * r * C, r * C); ctx.fill();
    for (let i = 0; i < 9; i++) { ctx.strokeStyle = rgb(mix([40, 26, 14], [132, 94, 58], rnd())); ctx.lineWidth = 2; const ly2 = rnd(-r, r) * C * 0.8; ctx.beginPath(); ctx.moveTo((-len / 2 + rnd(0.05, 0.3)) * C, ly2); ctx.lineTo((len / 2 - rnd(0.05, 0.3)) * C, ly2 + rnd(-2, 2)); ctx.stroke(); }
    for (const e of [-1, 1]) { ctx.fillStyle = '#b08458'; ctx.beginPath(); ctx.ellipse(e * (len / 2 - 0.06) * C, 0, r * C * 0.4, r * C * 0.85, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = '#6e4c2e'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(e * (len / 2 - 0.06) * C, 0, r * C * 0.2, r * C * 0.45, 0, 0, TAU); ctx.stroke(); }
    ctx.restore();
  };
  {
    const [px, py] = P(...FIRE);
    disc(px, py, C * 0.78, 'rgba(34,26,20,0.75)');
    for (let i = 0; i < 90; i++) disc(px + rnd(-1, 1) * C * 0.7, py + rnd(-1, 1) * C * 0.6, rnd(2, 5), rgb(mix([52, 46, 42], [112, 102, 92], rnd()), 0.6));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU, sx = px + Math.cos(a) * C * 0.6, sy = py + Math.sin(a) * C * 0.6;
      disc(sx + 4, sy + 5, 13, 'rgba(8,8,10,0.6)');
      blob(sx, sy, 15, 8, 0.25, rgb(shade([124, 116, 108], rnd(-20, 16))));
      blob(sx - 2, sy - 3, 8, 7, 0.3, 'rgba(255,240,220,0.14)');
    }
    for (const a of [0.3, 1.9, -0.9]) log(FIRE[0], FIRE[1], 0.85, a, 0.09);
  }
  log(5.15, 10.3, 1.5, 1.45); log(6.75, 11.85, 1.5, 0.08); log(7.75, 9.5, 1.1, -0.9);
  sack(5.3, 11.75, 0.7); crate(5.1, 8.85, 0.45, 0.4);

  // ── the wood ──
  const tree = (x, y, r, tone = 0) => {
    const [px, py] = P(x, y), R = r * C;
    soft(46, R * 0.34, R * 0.46, 0.7, circle(px, py, R * 0.86));
    const dark = mix([18, 40, 30], [30, 50, 26], tone), light = mix([70, 112, 62], [104, 126, 52], tone);
    blob(px, py, R * 0.95, 26, 0.18, rgb(shade(dark, -8)));
    for (let layer = 0; layer < 4; layer++) {
      const t = layer / 3;
      const n = Math.round(r * r * (90 - layer * 16));
      for (let i = 0; i < n; i++) {
        const a = rnd(0, TAU), d = Math.sqrt(rnd()) * R * (1 - t * 0.3);
        const cx = px + Math.cos(a) * d - t * R * 0.16, cy = py + Math.sin(a) * d - t * R * 0.2;
        const lit = clamp(0.5 - ((cx - px) + (cy - py)) / (2.2 * R));
        const c = shade(mix(dark, light, clamp(t * 0.55 + lit * 0.6 - 0.12)), rnd(-9, 9));
        ctx.fillStyle = rgb(c);
        ctx.beginPath(); ctx.ellipse(cx, cy, rnd(7, 12), rnd(4, 7), rnd(0, TAU), 0, TAU); ctx.fill();
      }
    }
  };
  /** Moonlight on the upper left of a crown, drawn after the night tint. */
  const moonlit = (x, y, r) => {
    const [px, py] = P(x, y), R = r * C;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < r * r * 36; i++) {
      const a = rnd(2.9, 5), d = R * rnd(0.45, 0.95);
      ctx.fillStyle = `rgba(90,140,170,${rnd(0.07, 0.2)})`;
      ctx.beginPath(); ctx.ellipse(px + Math.cos(a) * d, py + Math.sin(a) * d, rnd(6, 11), rnd(3, 6), a + 1.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  };
  const bush = (x, y, r) => tree(x, y, r, 0.6);
  const rock = (x, y, r) => {
    const [px, py] = P(x, y), R = r * C;
    soft(14, 9, 12, 0.65, circle(px, py, R * 0.85));
    const from = seed;
    blob(px, py, R, 11, 0.28, rgb([92, 92, 96]));
    seed = from;
    blob(px - R * 0.12, py - R * 0.16, R * 0.72, 11, 0.28, rgb([132, 130, 130]));
    blob(px - R * 0.28, py - R * 0.32, R * 0.3, 8, 0.4, rgb([164, 162, 158]));
    ctx.strokeStyle = 'rgba(30,30,34,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px - R * 0.5, py + R * 0.2); ctx.lineTo(px - R * 0.05, py); ctx.lineTo(px + R * 0.25, py + R * 0.4); ctx.stroke();
    for (let i = 0; i < 26; i++) disc(px + rnd(-R, R) * 0.6, py + rnd(0, R) * 0.6, rnd(2, 4), rgb([66, 96, 52], 0.75));
  };
  rock(4.6, 6.5, 0.5); rock(3.9, 6.9, 0.28); rock(8.3, 14.9, 0.34); rock(15.3, 15.2, 0.42); rock(23.3, 10, 0.3);
  log(4.4, 14.3, 2.1, 0.5, 0.24);
  for (const [x, y, r] of [[5.6, 3.4, 0.45], [4.9, 2.9, 0.55], [3.9, 9.7, 0.5], [3.5, 13.1, 0.45], [15.9, 0.35, 0.5], [23.3, 9.4, 0.45], [7.4, 15.4, 0.55], [13.6, 15.6, 0.6], [14.5, 14.9, 0.4], [2.9, 5.1, 0.4]]) bush(x, y, r);
  // The canopy, from the back to the front.
  const CANOPY = [
    [0.3, 0.2, 1.7, 0.1], [2.6, -0.1, 1.5, 0.4], [4.7, 0.4, 1.35, 0], [6.7, -0.3, 1.4, 0.3], [8.8, -0.15, 1.15, 0.05], [10.8, -0.4, 1.3, 0.2], [13.2, -0.35, 1.4, 0], [18.4, -0.55, 1.1, 0.3], [23.8, 0.2, 1.4, 0.1],
    [1.3, 2.4, 1.55, 0], [3.3, 2.1, 1.1, 0.5], [0.1, 4.6, 1.6, 0.2], [1.9, 6.4, 1.45, 0], [0.2, 8.5, 1.5, 0.4], [2.3, 9, 1.05, 0.15], [1.2, 11, 1.6, 0.05], [0, 13.3, 1.5, 0.3], [2.1, 13.9, 1.45, 0], [1, 15.9, 1.6, 0.2], [4.1, 15.9, 1.35, 0.1], [23.9, 7, 0.9, 0.2], [23.7, 2.8, 0.95, 0],
  ];
  for (const [x, y, r, t] of CANOPY) tree(x, y, r, t);
  // Ferns and mushrooms under the trees.
  for (const [x, y] of [[3.6, 4.1], [3.1, 7.8], [3.3, 11.9], [5.8, 14.8], [6.3, 2], [3.9, 12.4]]) {
    const [px, py] = P(x, y);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + rnd(-0.2, 0.2); ctx.strokeStyle = rgb(mix([58, 100, 54], [106, 140, 66], rnd())); ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + Math.cos(a) * 18, py + Math.sin(a) * 18 - 6, px + Math.cos(a) * 34, py + Math.sin(a) * 34); ctx.stroke(); }
    disc(px + 30, py + 18, 6, '#8e3f34'); disc(px + 29, py + 16, 2, '#e8d8c0'); disc(px + 40, py + 26, 4, '#8e3f34');
  }

  // ── night: moonlight outside, lamplight inside ──
  const inside = () => ctx.rect((x1 - 0.02) * C, (y1 - 0.02) * C, (x2 - x1 + 0.04) * C, (y2 - y1 + 0.04) * C);
  const tint = (path, colour, rule) => {
    ctx.save(); ctx.beginPath(); path(); ctx.clip(rule ?? 'nonzero');
    ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = colour; ctx.fillRect(0, 0, W, H); ctx.restore();
  };
  tint(() => { ctx.rect(0, 0, W, H); inside(); }, 'rgb(142,162,216)', 'evenodd');
  tint(inside, 'rgb(230,196,162)');
  for (const [x, y, r] of CANOPY) moonlit(x, y, r);

  const glow = (x, y, r, colour, alpha, op = 'lighter') => {
    const [px, py] = P(x, y);
    const g = ctx.createRadialGradient(px, py, 0, px, py, r * C);
    g.addColorStop(0, `rgba(${colour},${alpha})`);
    g.addColorStop(0.45, `rgba(${colour},${alpha * 0.42})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    ctx.save(); ctx.globalCompositeOperation = op; ctx.fillStyle = g; ctx.fillRect(px - r * C, py - r * C, 2 * r * C, 2 * r * C); ctx.restore();
  };
  glow(...FIRE, 4.6, '255,128,40', 0.7, 'overlay');
  glow(...FIRE, 3, '255,122,36', 0.3);
  glow(...HEARTH, 3.4, '255,140,50', 0.36);
  for (const [x, y] of [[16.6, 4.5], [18.7, 6.6], [16.4, 8.25], [21.2, 5.6]]) glow(x, y, 1.8, '255,184,100', 0.17);
  // Light falls out of the door and the windows.
  const spill = (ax, ay, bx, by, cx, cy, dx, dy, alpha) => {
    const g = ctx.createLinearGradient((ax + bx) * C / 2, (ay + by) * C / 2, (cx + dx) * C / 2, (cy + dy) * C / 2);
    g.addColorStop(0, `rgba(255,170,80,${alpha})`); g.addColorStop(1, 'rgba(255,170,80,0)');
    // Several widening, fainter copies: a soft edge without canvas filters, which WebKit has not.
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
    for (let k = 0; k < 7; k++) {
      const grow = (k - 3) * 0.13, mx = (cx + dx) / 2, my = (cy + dy) / 2;
      const far = (x, y) => [(x + ((x - mx) / Math.hypot(cx - dx, cy - dy)) * grow * 2) * C, (y + ((y - my) / Math.hypot(cx - dx, cy - dy)) * grow * 2) * C];
      ctx.globalAlpha = 1 / 7; ctx.beginPath();
      ctx.moveTo(ax * C, ay * C); ctx.lineTo(bx * C, by * C); ctx.lineTo(...far(cx, cy)); ctx.lineTo(...far(dx, dy)); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  };
  spill(14.3, 5.6, 14.3, 6.8, 11.2, 8.4, 11.2, 4.4, 0.34);
  spill(14.3, 2.7, 14.3, 3.7, 12.2, 4.5, 12.2, 2, 0.2);
  spill(14.3, 7.7, 14.3, 8.7, 12.2, 9.9, 12.2, 7.2, 0.2);
  spill(15.9, 9.7, 17.1, 9.7, 17.7, 11.9, 15.3, 11.9, 0.26);
  spill(18.5, 9.7, 19.7, 9.7, 20.3, 11.9, 17.9, 11.9, 0.26);
  WINDOWS.forEach((w) => pane(...w));
  for (const [ax, ay, bx, by] of WINDOWS) glow((ax + bx) / 2, (ay + by) / 2, 1, '255,180,90', 0.3);

  // What burns: the lantern by the door, the flames, their sparks.
  const lantern = (x, y) => {
    glow(x, y, 2.2, '255,176,80', 0.36);
    const [px, py] = P(x, y);
    disc(px, py, 15, '#2b231a'); disc(px, py, 10, '#ffd27a'); disc(px, py, 5, '#fff3cf');
    ctx.strokeStyle = '#2b231a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(px - 10, py); ctx.lineTo(px + 10, py); ctx.moveTo(px, py - 10); ctx.lineTo(px, py + 10); ctx.stroke();
  };
  lantern(13.95, 5.15);
  const flame = (x, y, r) => {
    const [px, py] = P(x, y), R = r * C;
    for (const [k, c, lift] of [[1, 'rgba(226,82,22,0.95)', 0], [0.68, 'rgba(250,142,30,0.96)', 0.08], [0.42, 'rgba(255,210,84,0.97)', 0.14], [0.2, 'rgba(255,246,204,1)', 0.16]]) {
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) { const a = (i / 16) * TAU, d = R * k * (i % 2 ? rnd(0.5, 0.72) : rnd(0.9, 1.22)); ctx.lineTo(px + Math.cos(a) * d, py + Math.sin(a) * d - R * lift); }
      ctx.closePath(); ctx.fillStyle = c; ctx.fill();
    }
  };
  flame(...FIRE, 0.4);
  for (let i = 0; i < 90; i++) disc((19.42 + rnd(0, 0.4)) * C, (2.05 + rnd(0, 1)) * C, rnd(2, 6), `rgba(255,${rnd(90, 190) | 0},${rnd(30, 70) | 0},${rnd(0.35, 0.9)})`);
  flame(19.62, 2.55, 0.16);
  for (let i = 0; i < 46; i++) disc(FIRE[0] * C + rnd(-1, 1) * C * 0.9, (FIRE[1] - rnd(0, 1.3)) * C, rnd(1, 2.6), `rgba(255,${rnd(150, 220) | 0},90,${rnd(0.4, 0.95)})`);
  // Fireflies under the trees, the moon on the water.
  for (let i = 0; i < 34; i++) { const x = rnd(1, 6.5), y = rnd(1, 15); glow(x, y, 0.16, '190,230,140', 0.5); }

  const vignette = ctx.createRadialGradient(W * 0.52, H * 0.48, H * 0.42, W * 0.52, H * 0.48, W * 0.66);
  vignette.addColorStop(0, 'rgba(6,9,24,0)'); vignette.addColorStop(1, 'rgba(6,9,24,0.42)');
  ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
  return canvas.toDataURL('image/png').split(',')[1];
}

const tmp = mkdtempSync(join(tmpdir(), 'inn-'));
const png = join(tmp, 'inn.png');
const browser = await webkit.launch();
writeFileSync(png, Buffer.from(await (await browser.newPage()).evaluate(draw), 'base64'));
await browser.close();
execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', png, '-o', fileURLToPath(new URL('inn.webp', import.meta.url))]);
rmSync(tmp, { recursive: true, force: true });
