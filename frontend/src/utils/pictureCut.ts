// Added for Mistwarden on 2027-01-01.
// ============================================
// How a token's picture is cut for the banner of its card (campaign/TokenPortrait.tsx), when nobody has set the cut by hand.
//
// A cut is a Framing like a token's own, over a frame that is no square: at zoom 1 the picture is as tall as the banner, and the kept
// point works as object-position does, whichever of the two is larger. The figure is found in a small copy of the picture, by its
// alpha or by how it differs from a plain ground, its head is taken to be its top, and the head is put over the name. What sticks
// out over the head (a spear, a horn, an ear) keeps its air to the banner's edge, and where that would push the head down onto the
// name, the whole is drawn smaller; so it is where a long
// name would run over a face that a short one leaves free. A painted scene shows its top, small enough that what is painted most
// finely (a close-up's eyes) stands over the name. Pixels that may not be read show their upper part.
// ============================================

import { ASSET_LIMITS } from '@/constants/assetLimits';
import { framingWindow, type Framing } from './framing';

/** A small copy of a picture, as getImageData gives it. */
export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** A cut for the card. `shift`: how far past the picture's own side it stands, in the banner's heights, to the right; only where the kept point is at that side. */
export type CardFraming = Framing & { shift?: number };

export interface PictureCut extends CardFraming {
  /** round: a disc with a rim of its own. clear: a figure on nothing. plain: painted to its edges. */
  kind: 'round' | 'clear' | 'plain';
  /** Where the disc lies in the picture, inside its rim: its middle and its half width and height, each a share of the picture. */
  disc?: { x: number; y: number; rx: number; ry: number };
  /** The even colour a painted figure stands on. */
  ground?: string;
  /** How much lighter or darker than most figures one on nothing is, so that its ground can stand off from it. */
  tone?: 'dark' | 'light';
  /** A figure on nothing that the picture's own side cuts off. */
  sideCut?: boolean;
  /** The frame painted round the picture, or its clear margin, as a share of its width. */
  rim?: number;
  /** All that may be drawn of a picture the DM framed, as shares of it, and how far down the banner it begins, a share of that: the rest may be a caption. */
  window?: { x: number; y: number; size: number; top: number };
  /** How far a picture without room over its head is pushed down from under a sheet's handle, as a share of the banner. */
  drop?: number;
}

/** Where the name stands in the banner: its capitals' top and its longest line's end, in BANNER's pixels from the top and from the middle. */
export interface NameBox { top: number; right: number; /** Where a sheet's handle over the banner ends, with its air: a figure begins under it. */ under?: number }

type Cut = Framing & Pick<PictureCut, 'drop'>;

interface Box { x: number; y: number; w: number; h: number }

/** The banner on a desktop, in CSS pixels; a phone's is the same shape, lower. The name begins at FREE. */
export const BANNER = { width: 384, height: 176 };
const FREE = 124;
/** Where a head or a face has to end: a phone's name begins a little higher in its banner. */
const HEAD_END = 117;
/** The air between a face and the name's capitals. */
const NAME_AIR = 6;
/** How much of what is painted finely is over a face's chin. */
const FACE_END = 0.96;
/** A face is drawn no smaller than this for a long name: what would need more is a whole figure, whose head is at its top. */
const LEAST_LIFT = 0.6;
/** Where a close-up's eyes, nose and mouth are at the lowest. */
const EYES = 84;
/** The air over what reaches highest, which a phone's sheet handle needs too. */
const AIR = 14;
/** The X in the banner's corner, with 8 px round it. */
const CLOSE = { left: 328, top: 8, bottom: 56 };
/** A hand-set cut may show a picture smaller than the banner is tall. */
export const MIN_CUT_ZOOM = 0.5;
/** The furthest a hand-set cut stands past the picture's side, as the server allows. */
const MAX_SHIFT = 2;
/** A picture is drawn at most this many times its own size. */
const MAX_BLOW_UP = 2;
/** The longer side of the copy that is looked at. */
export const SAMPLE = 96;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A cut held to its limits; null when it is none. */
export function tidyCut(f: Partial<CardFraming> | null | undefined): CardFraming | null {
  if (!f || ![f.focusX, f.focusY, f.zoom].every(Number.isFinite)) return null;
  return { focusX: clamp(f.focusX!, 0, 1), focusY: clamp(f.focusY!, 0, 1), zoom: clamp(f.zoom!, MIN_CUT_ZOOM, ASSET_LIMITS.maxFramingZoom), ...(f.shift && { shift: clamp(f.shift, -MAX_SHIFT, MAX_SHIFT) }) };
}

/** A cut moved by (dx, dy) pixels of its frame, or zoomed round what stands a little over the frame's middle: the face stays where it is.
 *  A part that the card draws past the picture's side (`window`) starts from there, and goes no further out. */
export function movedCut(from: CardFraming & Pick<PictureCut, 'window'>, aspect: number, frame: { width: number; height: number }, { dx = 0, dy = 0, zoom = from.zoom }: { dx?: number; dy?: number; zoom?: number }): CardFraming {
  const next = clamp(zoom, MIN_CUT_ZOOM, ASSET_LIMITS.maxFramingZoom);
  const along = (focus: number, ratio: number, side: number, anchor: number, move: number, start = focus * (side - from.zoom * ratio)) => {
    const [before, after] = [from.zoom * ratio, next * ratio];
    const room = side - after;
    const still = anchor - ((anchor - start) * after) / before;
    // One that stands out of its edges already may stay there.
    const out = start < Math.min(0, side - before) || start > Math.max(0, side - before) ? still : 0;
    const to = clamp(still + move, Math.min(0, room, out), Math.max(0, room, out));
    const kept = Math.abs(room) < 1 ? focus : clamp(to / room, 0, 1);
    return { focus: kept, past: to - kept * room };
  };
  const wide = frame.height * aspect;
  const { window } = from;
  const x = along(from.focusX, wide, frame.width, frame.width / 2, dx, window ? frame.width / 2 - (window.x + window.size / 2) * from.zoom * wide
    : from.focusX * (frame.width - from.zoom * wide) + (from.shift ?? 0) * frame.height);
  // shortcut: only to the sides. A very small picture framed at its top edge still jumps up at the first drag, add a second shift if that is seen.
  const y = along(from.focusY, frame.height, frame.height, frame.height * 0.4, dy);
  return { focusX: x.focus, focusY: y.focus, zoom: next, ...(Math.abs(x.past) >= 1 && { shift: clamp(x.past / frame.height, -MAX_SHIFT, MAX_SHIFT) }) };
}

/** Which pixels belong to the figure, and whether the rest is see-through; null where neither the edge nor the corners are a plain ground. */
function figureOf({ width: w, height: h, data }: Pixels): { mask: Uint8Array; clear: boolean; ground?: string; corners?: boolean } | null {
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  const share = (of: (pixel: number) => boolean) => edge.filter(of).length / edge.length;
  const all = (of: (pixel: number) => boolean) => Uint8Array.from({ length: w * h }, (_, i) => (of(i) ? 1 : 0));

  if (share((i) => data[i * 4 + 3] < 128) > 0.35) return { mask: all((i) => data[i * 4 + 3] >= 128), clear: true };

  const middle = (channel: number) => edge.map((i) => data[i * 4 + channel]).sort((a, b) => a - b)[edge.length >> 1];
  const from = (ground: number[]) => (i: number) => Math.hypot(data[i * 4] - ground[0], data[i * 4 + 1] - ground[1], data[i * 4 + 2] - ground[2]);
  const ground = [middle(0), middle(1), middle(2)];
  const off = from(ground);
  if (share((i) => off(i) < 30) > 0.8) return { mask: all((i) => off(i) >= 44), clear: false, ground: `rgb(${ground.join(' ')})` };
  // A disc that touches the edges leaves a plain ground in the corners alone.
  const corner = from([data[0], data[1], data[2]]);
  return [w - 1, (h - 1) * w, h * w - 1].every((i) => corner(i) < 30) ? { mask: all((i) => corner(i) >= 44), clear: false, corners: true } : null;
}

/** The figure's pixels in each row, the box round the rows and columns that hold more than a speck of it, and how full that is. */
function measure(mask: Uint8Array, w: number, h: number): { box: Box; rows: number[]; full: number } | null {
  const rows = Array.from({ length: h }, (_, y) => mask.subarray(y * w, (y + 1) * w).reduce((sum, v) => sum + v, 0));
  const columns = Array.from({ length: w }, (_, x) => rows.reduce((sum, _row, y) => sum + mask[y * w + x], 0));
  const ends = (counts: number[]) => { const some = counts.map((n) => n > 1); return [some.indexOf(true), some.lastIndexOf(true)]; };
  const [[top, bottom], [left, right]] = [ends(rows), ends(columns)];
  if (top < 0 || left < 0) return null;
  const box = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  const full = rows.reduce((sum, n) => sum + n, 0) / (box.w * box.h);
  // A few bright specks (two eyes in the dark) are no figure.
  return box.w * box.h < w * h * 0.04 || full < 0.25 ? null : { box, rows, full };
}

/** Whether the figure is a disc: as wide as tall, and each row as long as a circle's. */
function isDisc(mask: Uint8Array, w: number, { x, y, w: bw, h: bh }: Box): boolean {
  if (Math.abs(bw / bh - 1) > 0.08) return false;
  let wrong = 0;
  for (let row = 0; row < bh; row++) {
    const line = mask.subarray((y + row) * w + x, (y + row) * w + x + bw);
    const long = line.lastIndexOf(1) - line.indexOf(1) + 1;
    wrong += Math.abs(long - bw * Math.sqrt(Math.max(0, 1 - ((2 * row + 1) / bh - 1) ** 2)));
  }
  return wrong / (bw * bh) < 0.06;
}

/** How far a disc's art reaches from its middle, as a share of the disc: inside the even ring of a rim, or all but to its edge. */
function insideRim({ width: w, data }: Pixels, { x, y, w: bw, h: bh }: Box): number {
  const even = (share: number) => {
    const ring = Array.from({ length: 48 }, (_, n) => {
      const turn = (n / 48) * 2 * Math.PI;
      return Math.floor(y + (bh / 2) * (1 + share * Math.sin(turn))) * w + Math.floor(x + (bw / 2) * (1 + share * Math.cos(turn)));
    });
    return [0, 1, 2].every((channel) => {
      const values = ring.map((i) => data[i * 4 + channel]);
      const mean = values.reduce((a, b) => a + b) / values.length;
      return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length) < 22;
    });
  };
  let share = 0.96;
  while (share > 0.84 && even(share)) share -= 0.02;
  return share;
}

/** Where what is painted finely lies, in a close-up the eyes, nose and mouth: the row (`down`) or column that `share` of it is over, as a share of the picture. */
function detailOf({ width: w, height: h, data }: Pixels, inside: (x: number, y: number) => boolean = () => true) {
  const grey = (i: number) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  const rows = new Array<number>(h - 1).fill(0);
  const columns = new Array<number>(w - 1).fill(0);
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      if (!inside(x, y) || !inside(x + 1, y) || !inside(x, y + 1)) continue;
      const i = y * w + x;
      const fine = Math.max(0, Math.hypot(grey(i) - grey(i + 1), grey(i) - grey(i + w)) - 8);
      rows[y] += fine;
      columns[x] += fine;
    }
  }
  const all = rows.reduce((a, b) => a + b, 0);
  return (share: number, down = true) => {
    const lines = down ? rows : columns;
    let sum = 0;
    return all ? lines.findIndex((n) => (sum += n) >= all * share) / (lines.length + 1) : 0.5;
  };
}

/** Whether a figure is so dark or so light that a ground of its own kind would swallow it. */
function toneOf({ data }: Pixels, mask: Uint8Array): PictureCut['tone'] {
  let [sum, count] = [0, 0];
  mask.forEach((on, i) => { if (on) { sum += data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11; count++; } });
  return sum / count < 60 ? 'dark' : sum / count > 205 ? 'light' : undefined;
}

/**
 * The cut for a picture `width` by `height` pixels. `framing`, the token's own: the square it shows is what matters in the
 * picture, so that stands over the name and nothing else is drawn. `name`: where the card's name stands, when it is known.
 */
export function pictureCut(pixels: Pixels | null, width: number, height: number, framing?: Framing | null, name?: NameBox): PictureCut {
  const found = pixels && figureOf(pixels);
  const measured = found && measure(found.mask, pixels.width, pixels.height);
  const [kx, ky] = pixels ? [width / pixels.width, height / pixels.height] : [1, 1];

  const window = framing && framing.zoom > 1 ? framingWindow(framing) : null;
  const under = name?.under ?? 0;
  /** Where a painting begins under a sheet's handle: half the air, its soft edge brings the rest. */
  const start = Math.max(0, under - AIR / 2);
  const disc = measured && isDisc(found!.mask, pixels!.width, measured.box) ? measured.box : null;
  const inside = disc ? insideRim(pixels!, disc) : 1;
  // Plain corners tell of a disc alone.
  const figure = found?.corners ? null : measured;
  // All figure: a painting in a frame, or with a clear margin or clear corners.
  const square = ({ box: { y, w, h }, rows, full }: NonNullable<typeof measured>) => full > 0.92 && w > pixels!.width * 0.6 && Math.min(rows[y + 1], rows[y + h - 2]) > w * 0.8;
  const framed = !disc && figure && square(figure) ? figure.box : null;
  // One more pixel of the copy: the frame may end within it. Never so small that the frame could not go over the top.
  const top = framed ? (framed.y + 1) * ky : 0;
  const least = framed ? BANNER.height / (1 - top / height) : 0;
  const fine = pixels && name && detailOf(pixels, (x, y) => {
    const [u, v] = [x / pixels.width, y / pixels.height];
    if (window && (u < window.x || u > window.x + window.size || v < window.y || v > window.y + window.size)) return false;
    if (disc) return Math.hypot((x - disc.x) / disc.w - 0.5, (y - disc.y) / disc.h - 0.5) < (inside - 0.04) / 2;
    return !measured || found!.corners || !!found!.mask[y * pixels.width + x];
  });
  /** About where a face ends and begins at its left, in the picture's pixels. */
  const face = fine && (disc || framed || !figure) && { end: fine(FACE_END) * height, left: fine(0.4, false) * width };

  /** The cut with the picture `tall` CSS pixels high, `x` (in its pixels) on the banner's middle and `y` at `at` from its top. */
  const cut = (tall: number, x: number, y: number, at: number): Cut => {
    if (name && face) {
      const scale = Math.min(tall, height * MAX_BLOW_UP) / height;
      const less = (name.top - NAME_AIR - at) / ((face.end - y) * scale);
      if ((face.left - x) * scale < name.right + NAME_AIR && less < 1 && less >= LEAST_LIFT) tall = Math.max(least, scale * height * less);
    }
    const zoom = clamp(Math.min(tall, height * MAX_BLOW_UP) / BANNER.height, MIN_CUT_ZOOM, ASSET_LIMITS.maxFramingZoom);
    const scale = (zoom * BANNER.height) / height;
    const focus = (start: number, room: number) => (Math.abs(room) < 1 ? 0.5 : clamp(start / room, 0, 1));
    const room = BANNER.height - height * scale;
    const focusY = focus(at - y * scale, room);
    const drop = at - y * scale - focusY * room;
    return {
      zoom,
      focusX: focus(BANNER.width / 2 - x * scale, BANNER.width - width * scale),
      focusY,
      ...(under && drop > 1 && { drop: drop / BANNER.height }),
    };
  };

  const kind = disc ? 'round' : found?.clear && !framed ? 'clear' : 'plain';
  const rest = {
    kind,
    ...(framed && { rim: (Math.max(framed.x, pixels!.width - framed.x - framed.w) + 1) / pixels!.width }),
    ...(kind === 'plain' && figure && !framed && { ground: found!.ground }),
    ...(kind === 'clear' && figure && { tone: toneOf(pixels!, found!.mask), sideCut: figure.box.x === 0 || figure.box.x + figure.box.w === pixels!.width }),
    ...(disc && { disc: { x: (disc.x + disc.w / 2) / pixels!.width, y: (disc.y + disc.h / 2) / pixels!.height, rx: (disc.w * inside) / 2 / pixels!.width, ry: (disc.h * inside) / 2 / pixels!.height } }),
  } as const;

  if (window) {
    const tall = Math.min(BANNER.height - start, window.size * height * MAX_BLOW_UP);
    // A small picture's part stands in the middle of what is free over the name.
    const down = Math.max(start, (FREE - tall) / 2);
    return { ...rest, ...cut(tall / window.size, (window.x + window.size / 2) * width, window.y * height, down), window: { ...window, top: down / BANNER.height } };
  }
  if (disc) {
    // A head often touches the rim, so the whole disc is shown; the card's mask takes the rim away.
    const tall = ((BANNER.height - start) / (disc.h * ky)) * height;
    return { ...rest, ...cut(tall, (disc.x + disc.w / 2) * kx, (disc.y + (disc.h * (1 - inside)) / 2) * ky, start + 2) };
  }
  if (figure && !framed) return { ...rest, ...figureCut(pixels!, found!, figure, { kx, ky, cut, under, headEnd: Math.min(HEAD_END, (name?.top ?? FREE) - NAME_AIR) }) };

  const shape = height / width;
  const tall = (1 - start / BANNER.height) * (shape >= 1 ? 216 * shape ** 0.8 : clamp(BANNER.width * shape, 190, 216));
  // Taller than wide, its head is near its top; else it may be all face.
  const close = pixels && shape < 1.2 ? (EYES - start) / detailOf(pixels)(0.5) : tall;
  return { ...rest, ...cut(clamp(close, least || 120, Math.max(least, tall)), width / 2, top, start) };
}

/** The cut for a figure on nothing or on an even ground; `cut` as in pictureCut. */
function figureCut(
  pixels: Pixels, { mask, clear }: { mask: Uint8Array; clear: boolean }, { box, rows }: { box: Box; rows: number[] },
  { kx, ky, cut, under, headEnd }: { kx: number; ky: number; under: number; headEnd: number; cut: (tall: number, x: number, y: number, at: number) => Cut },
): Cut {
  const { width: w, data } = pixels;
  const height = rows.length * ky;
  const end = box.y + box.h;
  // A raised staff is no head: the head begins at the first row with some width to it.
  const widest = Math.max(...rows);
  const top = rows.findIndex((n) => n >= widest * 0.16);
  // Up from there as long as anything goes on, a hair's breadth and half clear too: the tip of the staff, the horn, the ear.
  const drawn = (y: number) => { for (let x = 0; x < w; x++) if (clear ? data[(y * w + x) * 4 + 3] >= 48 : mask[y * w + x]) return true; return false; };
  let tip = top;
  while (tip > 0 && drawn(tip - 1)) tip--;
  const size = { w: box.w * kx, h: (end - top) * ky };
  const shape = size.h / size.w;
  const standing = clamp((shape - 0.9) / 0.8, 0, 1);
  // A beast or a thing stands whole over the name, a bust to its shoulders, a standing figure down to its chest.
  const wanted = shape < 0.9 ? Math.min(140, (352 / size.w) * size.h) : 160 + 180 * standing;
  // What is over the head and the head itself, less of a standing figure than of a bust, end over the name.
  const head = (top - tip) * ky + size.h * (shape < 0.9 ? 0.6 : 0.5 - 0.33 * standing);
  const air = Math.max(tip > 0 ? AIR : 0, under);
  const detail = detailOf(pixels);
  // A wide one that the picture's foot cuts off is a close-up; the eyes are in its lower half, its crown counts as detail too.
  let face = end === rows.length && shape < 0.9 ? (EYES - 12 - air) / Math.max(1, detail(0.5) * height - tip * ky) : Infinity;
  // Drawn lower than the banner, the picture begins at its top, clear margin and all, and ends over the name.
  if (face * height < BANNER.height) face = Math.min(face, headEnd / height);
  const scale = Math.min(wanted / size.h, (headEnd - air) / head, face, MAX_BLOW_UP);
  // The head's own middle, where the figure is cut; the whole figure's, where it stands whole.
  let [sum, count] = [0, 0];
  for (let y = top; y < top + Math.max(2, (end - top) * 0.16); y++) {
    for (let x = 0; x < w; x++) if (mask[y * w + x]) { sum += x + 0.5; count++; }
  }
  const middle = shape > 1.3 && count ? sum / count : box.x + box.w / 2;

  let placed!: Cut;
  for (const less of [1, 0.92, 0.84, 0.76]) {
    const s = scale * less;
    const tall = (end - tip) * ky * s;
    const y = Math.max(under, tall < FREE - 16 ? (FREE - tall) / 2 : air);
    /** How far the figure reaches right in the rows beside the X. */
    let right = 0;
    for (let row = tip; row < end; row++) {
      const at = y + (row - tip) * ky * s;
      if (at > CLOSE.top && at < CLOSE.bottom) right = Math.max(right, mask.subarray(row * w, (row + 1) * w).lastIndexOf(1) + 1);
    }
    const over = BANNER.width / 2 + (right - middle) * kx * s - CLOSE.left;
    const room = BANNER.width / 2 - (middle - box.x) * kx * s - 12;
    const aside = clamp(over, 0, Math.max(0, room));
    placed = cut(s * height, middle * kx + aside / s, tip * ky, y);
    if (over <= aside) break;
  }
  return placed;
}
