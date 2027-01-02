// Where the numbers stand on a die's faces, for both views (mesh.ts, css-view.ts).
import { dot, type DieKind, type Face } from './geometry';

/** In the face's own plane, `y` up, measured in the distance of its farthest corner (Face.R). `turn` in radians, clockwise. */
export interface FaceNumber { text: string; x: number; y: number; turn: number; size: number; faint: boolean; underlined: boolean }

/** Height of the type, one and two digits. */
const SIZES: Record<DieKind, [number, number]> = { 4: [0.6, 0.5], 6: [1.04, 0.92], 8: [0.88, 0.62], 10: [0.88, 0.7], 12: [1.08, 0.94], 20: [0.88, 0.77] };
/** The tens die of a d100 has two wide digits on every narrow face. */
const TENS_SIZE = 0.56;

/** The numbers of face `i`. `result` is the face a d4 shows: its number stands out at all three corners. */
export function faceNumbers(kind: DieKind, faces: readonly Face[], labels: readonly string[], i: number, result: number): FaceNumber[] {
  const number = (text: string, x: number, y: number, turn: number, faint: boolean): FaceNumber => ({
    text, x, y, turn, faint,
    size: labels[0] === '00' ? TENS_SIZE : SIZES[kind][text.length > 1 ? 1 : 0],
    underlined: text === '6' || text === '9',
  });
  const face = faces[i];
  if (kind !== 4) return [number(labels[i], 0, 0, 0, false)];
  return face.loc.map(([x, y], c) => {
    // The corner's number is that of the face opposite to it.
    const at = faces.findIndex((o) => dot(o.n, face.pts[c]) < 0);
    return number(labels[at], (x / face.R) * 0.5, (y / face.R) * 0.5, Math.atan2(x, y), at !== result);
  });
}
