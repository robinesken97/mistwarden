// The look of a die: a body with rounded edges, and one picture of its faces whose numbers are cut into the surface.
import { BufferGeometry, CanvasTexture, Float32BufferAttribute, SRGBColorSpace } from 'three';
import { add, cross, dot, mul, norm, sub, type DieKind, type Vec } from '../geometry';
import { bodyOf } from './throw';

const CELL = 256;
/** Steps over a rounded edge. */
const STEPS = 4;
/** Size of a number as a share of its cell, one and two digits. */
const DIGITS: Record<DieKind, [number, number]> = { 4: [0.25, 0.2], 6: [0.58, 0.44], 8: [0.42, 0.3], 10: [0.42, 0.34], 12: [0.52, 0.45], 20: [0.42, 0.37] };

const grid = (faces: number) => { const cols = Math.ceil(Math.sqrt(faces + 1)); return { cols, rows: Math.ceil((faces + 1) / cols) }; };

/** Built once per kind and size. */
export function roundedBody(kind: DieKind, scale: number): BufferGeometry {
  const { faces, round, inradius } = bodyOf(kind, scale);
  const shrink = 1 - round / inradius;
  const { cols, rows } = grid(faces.length);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const put = (corner: Vec, n: Vec, at: [number, number]) => { pos.push(...add(mul(corner, shrink), mul(n, round))); nor.push(...n); uv.push(...at); };
  // The last cell is plain: edges and corners take their colour from it.
  const plain: [number, number] = [((faces.length % cols) + 0.5) / cols, 1 - (Math.floor(faces.length / cols) + 0.5) / rows];
  const same = (a: Vec, b: Vec) => dot(sub(a, b), sub(a, b)) < 1e-4;
  faces.forEach((f, i) => {
    const k = (0.48 * CELL) / f.R;
    const spot = (l: [number, number]): [number, number] => [((i % cols) + 0.5 + (l[0] * shrink * k) / CELL) / cols, 1 - (Math.floor(i / cols) + 0.5 - (l[1] * shrink * k) / CELL) / rows];
    for (let j = 1; j < f.pts.length - 1; j++) for (const c of [0, j, j + 1]) put(f.pts[c], f.n, spot(f.loc[c]));
    f.pts.forEach((a, j) => {
      const b = f.pts[(j + 1) % f.pts.length];
      const other = faces.findIndex((o, x) => x > i && o.pts.some((p) => same(p, a)) && o.pts.some((p) => same(p, b)));
      if (other < 0) return;
      for (let s = 0; s < STEPS; s++) {
        const n0 = lean(f.n, faces[other].n, s / STEPS), n1 = lean(f.n, faces[other].n, (s + 1) / STEPS);
        for (const [c, n] of [[a, n0], [a, n1], [b, n1], [a, n0], [b, n1], [b, n0]] as [Vec, Vec][]) put(c, n, plain);
      }
    });
  });
  const corners: Vec[] = [];
  for (const p of faces.flatMap((f) => f.pts)) if (!corners.some((c) => same(c, p))) corners.push(p);
  for (const p of corners) {
    const mid = norm(p), side = norm(cross(mid, Math.abs(mid[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(mid, side);
    const turn = (n: Vec) => Math.atan2(dot(n, up), dot(n, side));
    const around = faces.filter((f) => f.pts.some((c) => same(c, p))).map((f) => f.n).sort((a, b) => turn(a) - turn(b));
    around.forEach((n, j) => {
      const next = around[(j + 1) % around.length];
      for (let s = 0; s < STEPS; s++) { put(p, mid, plain); put(p, lean(n, next, s / STEPS), plain); put(p, lean(n, next, (s + 1) / STEPS), plain); }
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return geometry;
}
const lean = (a: Vec, b: Vec, t: number): Vec => norm(add(mul(a, 1 - t), mul(b, t)));

/** The faces' colours, and in a second picture their depth (red, 0 is deep) and how dull they are (green): glossy body, dull numbers. `result` is the face a d4 shows: its number stands out at all three corners. */
export function facePictures(kind: DieKind, labels: readonly string[], color: string, ink: string, result: number): { map: CanvasTexture; depth: CanvasTexture } {
  const { faces } = bodyOf(kind, 100);
  const { cols, rows } = grid(faces.length);
  const sheet = (fill: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = cols * CELL; canvas.height = rows * CELL;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('2d context unavailable');
    g.fillStyle = fill;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    return { canvas, g };
  };
  const front = sheet(color), deep = sheet('rgb(255, 92, 0)');
  deep.g.filter = 'blur(1.5px)';
  faces.forEach((f, i) => {
    const cx = ((i % cols) + 0.5) * CELL, cy = (Math.floor(i / cols) + 0.5) * CELL;
    const write = (label: string, x: number, y: number, turn: number, faint: boolean) => {
      // The tens die of a d100 has two wide digits on every narrow face.
      const size = Math.round(CELL * (labels[0] === '00' ? 0.27 : DIGITS[kind][label.length > 1 ? 1 : 0]));
      for (const { g, fill } of [{ g: front.g, fill: ink }, { g: deep.g, fill: 'rgb(0, 235, 0)' }]) {
        g.save();
        g.translate(x, y);
        g.rotate(turn);
        g.font = `800 ${size}px system-ui, sans-serif`;
        g.fillStyle = fill;
        g.globalAlpha = faint ? 0.42 : 1;
        // Centred on the digits themselves, not on the line of text.
        const m = g.measureText(label);
        g.fillText(label, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
        if ((label === '6' || label === '9') && kind > 6) g.fillRect(-size * 0.24, size * 0.46, size * 0.48, size * 0.08);
        g.restore();
      }
    };
    if (kind !== 4) { write(labels[i], cx, cy, 0, false); return; }
    f.loc.forEach((l, c) => {
      // The corner's number is that of the face opposite to it.
      const number = faces.findIndex((o) => dot(o.n, f.pts[c]) < 0);
      const k = (0.48 * CELL * 0.5) / f.R;
      write(labels[number], cx + l[0] * k, cy - l[1] * k, Math.atan2(l[0], l[1]), number !== result);
    });
  });
  const texture = (canvas: HTMLCanvasElement) => { const t = new CanvasTexture(canvas); t.anisotropy = 4; return t; };
  const map = texture(front.canvas);
  map.colorSpace = SRGBColorSpace;
  return { map, depth: texture(deep.canvas) };
}

const canvasOf = (size: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2d context unavailable');
  draw(g);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  return t;
};
/** A round spot, full in the middle and clear at the edge. */
export const softSpot = (rgb: string): CanvasTexture => canvasOf(128, (g) => {
  const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  [[0, 1], [0.35, 0.62], [0.65, 0.2], [1, 0]].forEach(([at, a]) => fill.addColorStop(at, `rgba(${rgb},${a})`));
  g.fillStyle = fill;
  g.fillRect(0, 0, 128, 128);
});
/** The crack of a natural 1: dark jagged lines from the middle of the face, the outer ends fainter, so that it can grow. */
export const crackPicture = (random: () => number): CanvasTexture => canvasOf(256, (g) => {
  g.lineCap = 'round';
  const arm = (x: number, y: number, turn: number, width: number, steps: number) => {
    for (let i = 0; i < steps; i++) {
      turn += (random() - 0.5) * 1.1;
      const nx = x + Math.cos(turn) * 15, ny = y + Math.sin(turn) * 15;
      const far = Math.min(1, Math.hypot(nx - 128, ny - 128) / 128);
      const line = (dx: number, color: string, w: number) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(x + dx, y + dx); g.lineTo(nx + dx, ny + dx); g.stroke(); };
      line(2, `rgba(255,225,190,${0.45 * (1 - far * 0.7)})`, width);
      line(0, `rgba(8,4,4,${1 - far * 0.7})`, width);
      x = nx; y = ny; width = Math.max(1.5, width * 0.84);
      if (steps > 4 && i === 2) arm(x, y, turn + (random() > 0.5 ? 0.9 : -0.9), width * 0.8, 4);
    }
  };
  for (let i = 0; i < 4; i++) arm(128 + (random() - 0.5) * 10, 128 + (random() - 0.5) * 10, i * 1.57 + random() * 0.8, 7, 7);
});
