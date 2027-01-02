// Draws valley.webp, the sample travel map (/dev/themes-table?scene=travel): a valley between mountains, 46 x 30 cells.
// Mistwarden's own drawing, no other art in it. Road and places come from valley.json, which the scene reads too.
//
//   node frontend/src/pages/dev/themes/valley.draw.mjs          (needs Playwright's WebKit and cwebp)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../..', import.meta.url));
const { webkit } = createRequire(process.env.PLAYWRIGHT_FROM ?? join(root, 'frontend/package.json'))('playwright');
const places = JSON.parse(readFileSync(new URL('./valley.json', import.meta.url), 'utf8'));

/** Runs in the page: everything it needs is inside it. Coordinates are cells (x right, y down). */
function draw(P) {
  const C = 50, W = 46 * C, H = 30 * C;
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  let seed = 11;
  const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u) * (1 - v) + (hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u) * v;
  };
  const fbm = (x, y) => noise(x, y) * 0.5 + noise(x * 2.1 + 7, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 3) * 0.15 + noise(x * 9, y * 9) * 0.08;
  // Gradient noise, turned into sharp ridges: mountains, where value noise only makes blobs.
  const grad = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const at = (i, j) => { const a = hash(xi + i, yi + j) * 6.2832; return Math.cos(a) * (xf - i) + Math.sin(a) * (yf - j); };
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  const ridges = (x, y) => {
    const wx = x + grad(x * 0.3, y * 0.3 + 40) * 0.9, wy = y + grad(x * 0.3 + 70, y * 0.3) * 0.9;
    let sum = 0, weight = 0.56, f = 0.3, turn = 0.5;
    for (let o = 0; o < 5; o++) {
      const c = Math.cos(turn), d = Math.sin(turn);
      sum += (1 - Math.min(1, Math.abs(grad((wx * c - wy * d) * f, (wx * d + wy * c) * f)) * 2.3)) * weight;
      weight *= 0.44; f *= 2.05; turn += 1.1;
    }
    return sum;
  };
  const seg = (px, py, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay; const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
  const along = (px, py, pts) => { let d = 99; for (let i = 1; i < pts.length; i++) d = Math.min(d, seg(px, py, pts[i - 1], pts[i])); return d; };
  const RIVER = [[41, 6.5], [40, 11], [36.5, 15], [33, 17.5], [28, 19.8], [23, 20.6], [18, 23.4], [14, 26], [12, 30.5]];
  const LAKE = (x, y) => Math.hypot((x - 34.6) / 3.1, (y - 17.9) / 1.5) + (fbm(x * 0.8, y * 0.8) - 0.5) * 0.8;
  const EAST = [[29, 14.2], [32.4, 14.2], [36.4, 14.9], [40.4, 17.2], [43.4, 17.6], [46.5, 19]];

  // ── The height: mountains at the edges, the castle's crag, the river cut in ──
  const height = (x, y) => {
    const edge = Math.min((x - 0.5) / 5.5, (45.5 - x) / 6, (y - 0.5) / 6.5, (29.8 - y) / 4.2);
    let h = clamp(1.05 - edge) * 1.1 + (fbm(x * 0.22, y * 0.22) - 0.42) * 0.95;
    h += Math.exp(-(((x - P.castle[0]) / 4.6) ** 2 + ((y - P.castle[1]) / 4) ** 2)) * 0.5;
    const calm = Math.min(along(x, y, P.road), along(x, y, EAST), Math.hypot(x - P.village[0], y - P.village[1]));
    h *= 0.35 + 0.65 * clamp(calm / 3.4);
    h -= clamp(1 - along(x, y, RIVER) / 2.2) * 0.16;
    return Math.max(0, h) * (0.3 + ridges(x, y) * 1.05) + fbm(x * 1.6, y * 1.6) * 0.07;
  };
  const S = 2, gw = W / S, gh = H / S;
  const field = new Float32Array((gw + 1) * (gh + 1));
  for (let j = 0; j <= gh; j++) for (let i = 0; i <= gw; i++) field[j * (gw + 1) + i] = height((i * S) / C, (j * S) / C);
  const half = Object.assign(document.createElement('canvas'), { width: gw, height: gh });
  const hx = half.getContext('2d');
  const img = hx.createImageData(gw, gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = (i * S) / C, y = (j * S) / C, at = j * (gw + 1) + i;
    const h = field[at], sx = field[at + 1] - h, sy = field[at + gw + 1] - h;
    const light = clamp(0.5 - (sx + sy) * 11, 0, 1.15);
    let c = mix([92, 97, 64], [70, 82, 56], clamp(fbm(x * 0.5, y * 0.5) * 1.6 - 0.3));
    c = mix(c, [108, 104, 94], clamp((h - 0.3) * 4));
    c = mix(c, [126, 126, 128], clamp((h - 0.56) * 3));
    c = mix(c, [186, 190, 198], clamp((h - 0.95 + (fbm(x * 2, y * 2) - 0.5) * 0.3) * 5));
    c = c.map((v) => v * (0.5 + light * 0.72) + (hash(i, j) - 0.5) * 9);
    const water = Math.min(along(x, y, RIVER) + (noise(x * 1.3, y * 1.3) - 0.5) * 0.34 - 0.1 - y * 0.005, (LAKE(x, y) - 1) * 1.6);
    if (water < 0.22) c = mix(c, mix([44, 62, 74], [66, 88, 98], clamp(noise(x * 3, y * 7))), clamp((0.22 - water) * 9));
    const k = (j * gw + i) * 4;
    img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
  }
  hx.putImageData(img, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(half, 0, 0, W, H);

  // ── Roads: a dark bed, a light crown; the track up the mountain broken and thin ──
  const line = (pts, width, style, dash = []) => {
    ctx.beginPath(); ctx.moveTo(pts[0][0] * C, pts[0][1] * C);
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i][0] * C, pts[i][1] * C, ((pts[i][0] + pts[i + 1][0]) / 2) * C, ((pts[i][1] + pts[i + 1][1]) / 2) * C);
    const end = pts[pts.length - 1]; ctx.lineTo(end[0] * C, end[1] * C);
    Object.assign(ctx, { lineWidth: width, strokeStyle: style, lineCap: 'round', lineJoin: 'round' }); ctx.setLineDash(dash); ctx.stroke(); ctx.setLineDash([]);
  };
  for (const r of [EAST, P.road]) { line(r, 13, 'rgba(40,32,22,.55)'); line(r, 8, 'rgb(158,138,102)'); line(r, 3, 'rgba(196,178,140,.7)'); }
  line(P.track, 7, 'rgba(40,32,22,.5)', [14, 13]); line(P.track, 4, 'rgb(150,132,100)', [14, 13]);

  // ── Woods: firs, darker to the south-east, back to front ──
  const trees = [];
  for (let n = 0; n < 15000; n++) {
    const x = rnd(0, 46), y = rnd(0, 30), h = height(x, y);
    const open = Math.min(along(x, y, P.road), along(x, y, EAST)) < 0.5 || along(x, y, P.track) < 0.34 || along(x, y, RIVER) < 0.75 || LAKE(x, y) < 1.3
      || Math.hypot(x - P.village[0], y - P.village[1]) < 2.1 || Math.hypot(x - P.castle[0], y - P.castle[1]) < 1.7 || Math.hypot(x - P.mill[0], y - P.mill[1]) < 1.1 || Math.hypot(x - P.stones[0], y - P.stones[1]) < 1.1;
    if (!open && h < 0.7 && fbm(x * 0.27 + 4, y * 0.27 + 8) > 0.47 + clamp(h - 0.35) * 0.3) trees.push([x, y]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of trees) {
    const px = x * C, py = y * C, s = rnd(9, 15), c = mix([34, 48, 36], [62, 76, 48], rnd());
    ctx.fillStyle = 'rgba(12,16,12,.35)'; ctx.beginPath(); ctx.ellipse(px + s * 0.35, py + 2, s * 0.6, s * 0.24, 0, 0, 7); ctx.fill();
    for (const [dy, w] of [[0, 1], [-0.42, 0.78], [-0.84, 0.5]]) {
      ctx.fillStyle = rgb(mix(c, [110, 122, 84], dy * -0.28)); ctx.beginPath();
      ctx.moveTo(px, py + (dy - 0.85) * s); ctx.lineTo(px + w * s * 0.5, py + dy * s); ctx.lineTo(px - w * s * 0.5, py + dy * s); ctx.fill();
    }
  }

  // ── Houses, the mill, the stones, the castle on its crag ──
  const box = (x, y, w, h, wall, roof) => {
    ctx.fillStyle = 'rgba(10,10,8,.4)'; ctx.fillRect(x + 3, y + 3, w, h + 3);
    ctx.fillStyle = wall; ctx.fillRect(x, y + h * 0.4, w, h * 0.6);
    ctx.fillStyle = roof; ctx.beginPath(); ctx.moveTo(x - 2, y + h * 0.48); ctx.lineTo(x + w / 2, y - h * 0.25); ctx.lineTo(x + w + 2, y + h * 0.48); ctx.fill();
  };
  const [vx, vy] = P.village.map((v) => v * C);
  for (const [dx, dy] of [[-62, -52], [-22, -66], [22, -58], [-78, -12], [-70, 30], [-28, 46], [18, 40], [54, 22], [60, -26], [-6, 72], [-44, 72]]) box(vx + dx, vy + dy, rnd(17, 24), rnd(15, 20), 'rgb(150,136,112)', rgb(mix([98, 62, 44], [84, 74, 66], rnd())));
  const [mx, my] = P.mill.map((v) => v * C);
  box(mx - 14, my - 12, 28, 26, 'rgb(140,128,110)', 'rgb(82,66,54)');
  const [sx0, sy0] = P.stones.map((v) => v * C);
  for (let a = 0; a < 7; a++) { const px = sx0 + Math.cos(a * 0.9) * 22, py = sy0 + Math.sin(a * 0.9) * 14; ctx.fillStyle = 'rgba(10,10,8,.4)'; ctx.fillRect(px + 2, py - 8, 7, 14); ctx.fillStyle = 'rgb(156,156,150)'; ctx.fillRect(px - 2, py - 12, 7, 16); }
  const [cx, cy] = P.castle.map((v) => v * C);
  const tower = (x, y, w, h) => {
    ctx.fillStyle = 'rgba(8,8,10,.45)'; ctx.fillRect(x + 5, y + 4, w, h);
    ctx.fillStyle = 'rgb(112,112,118)'; ctx.fillRect(x, y, w, h); ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(x + w * 0.58, y, w * 0.42, h);
    ctx.fillStyle = 'rgb(54,50,64)'; ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + w / 2, y - w * 1.25); ctx.lineTo(x + w + 3, y); ctx.fill();
  };
  ctx.fillStyle = 'rgb(98,98,104)'; ctx.fillRect(cx - 46, cy - 6, 92, 30);
  tower(cx - 14, cy - 44, 26, 62); tower(cx - 54, cy - 20, 18, 46); tower(cx + 36, cy - 24, 18, 50); tower(cx - 30, cy - 12, 14, 36); tower(cx + 16, cy - 10, 14, 34);
  ctx.fillStyle = 'rgb(236,190,104)'; for (const [dx, dy] of [[-4, -26], [-47, -4], [43, -8]]) ctx.fillRect(cx + dx, cy + dy, 4, 7);

  // ── The evening over it: a cold veil, mist in the low ground, the edge darker ──
  ctx.fillStyle = 'rgba(34,42,62,.12)'; ctx.fillRect(0, 0, W, H);
  for (let n = 0; n < 70; n++) {
    const x = rnd(0, W), y = rnd(H * 0.2, H), r = rnd(70, 190), g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(188,196,206,.07)'); g.addColorStop(1, 'rgba(188,196,206,0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const edge = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
  edge.addColorStop(0, 'rgba(8,10,16,0)'); edge.addColorStop(1, 'rgba(8,10,16,.55)'); ctx.fillStyle = edge; ctx.fillRect(0, 0, W, H);
  return canvas.toDataURL('image/png');
}

const browser = await webkit.launch();
const page = await browser.newPage();
const png = await page.evaluate(draw, places);
await browser.close();
const dir = mkdtempSync(join(tmpdir(), 'valley-'));
writeFileSync(join(dir, 'valley.png'), Buffer.from(png.split(',')[1], 'base64'));
execFileSync('cwebp', ['-quiet', '-q', '72', join(dir, 'valley.png'), '-o', fileURLToPath(new URL('./valley.webp', import.meta.url))]);
rmSync(dir, { recursive: true });
