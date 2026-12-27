// Added for Mistwarden on 2026-12-25.
/**
 * The printed sheet's artwork as inline SVG behind the page (a browser prints
 * no CSS backgrounds): a double-lined frame, the lantern on its top line, five
 * symbols on its foot line, the middle one the page's number, and the night scene (first page) or pale hills
 * (later pages) inside it. Colours: styles/print.css (.pp-art).
 */

import { useId } from 'react';
import { LANTERN_BODY, LANTERN_FLAME } from '@/components/common/MistwardenArt';
import { PAPERS, type PaperSize } from '@/utils/printSpells';
import RolledDie from '@/components/ui/RolledDie';
import { placedDrawing } from './PrintSymbol';

/** The outer frame line: from the sides, from the top (the lantern stands over it) and from the foot (the symbols stand on it). */
const X1 = 4, Y1 = 18;
/** Half the gap the lantern and the foot's symbols leave in the line. */
const TOP_GAP = 34, FOOT_GAP = 94;
/** The middle one is the page's number (PageNumber). */
const FOOT = ['class-swords', 'choice-spell-book', null, 'item-scroll', 'item-potion'];

// The hills and the watchtower of styles/night-scene.css, in percent of their box.
const FAR = '0 62,9 48,17 55,27 30,34 44,44 36,55 58,66 40,74 52,86 28,100 50,100 100,0 100';
const NEAR = '0 45,12 30,24 48,38 22,52 50,63 34,78 56,90 38,100 46,100 100,0 100';
const TOWER = '8 100,16 22,0 22,0 10,14 10,14 0,30 0,30 10,42 10,42 0,58 0,58 10,70 10,70 0,86 0,86 10,100 10,100 22,84 22,92 100';
const points = (shape: string, x: number, y: number, w: number, h: number) =>
  shape.split(',').map((pair) => { const [a, b] = pair.split(' ').map(Number); return `${x + (a! * w) / 100},${y + (b! * h) / 100}`; }).join(' ');

/** The box in CSS px (as .pp-framed is, from the paper's mm), its right and foot line and its middle. */
function box(paper: PaperSize) {
  const px = (mm: number) => Math.round((mm * 96) / 25.4);
  const W = px(PAPERS[paper].width), H = px(PAPERS[paper].height);
  // The foot's lines leave room under them for half the die (PageNumber), which has its middle between them.
  return { W, H, X2: W - 4, Y2: H - 12, MID: W / 2 };
}

/** The scenery gives way to text: with less than 25 mm (95 px) free under the last block there is no tower and no mist, and the hills lie low. */
function Scene({ first, W, Y2, free = Infinity }: { first: boolean; W: number; Y2: number; free?: number }) {
  const foot = Y2 - 6;
  const k = first ? 0.82 : 0.4;
  const full = first && free < 95;
  const hills = full ? 0.4 : k;
  // The tower's top is 250 k above the foot line; the blocks end 16 px above that line.
  const tall = full ? 0 : Math.min(k, (free + 8) / 250);
  return (
    <>
      {first && (
        <>
          <circle className="pp-moon" cx={W - 104} cy={Y1 + 58} r={43} />
          <circle className="pp-moon-core" cx={W - 104} cy={Y1 + 58} r={27} />
        </>
      )}
      <polygon className="pp-far" points={points(FAR, 0, foot - 300 * hills, W, 300 * hills)} />
      {first && !full && (
        <>
          <polygon className="pp-tower" points={points(TOWER, 107, foot - 250 * tall, 56, 190 * tall)} />
          <path className="pp-window" d={`M129 ${foot - 196 * tall}v-12a6 6 0 0 1 12 0v12z`} />
        </>
      )}
      <polygon className="pp-near" points={points(NEAR, 0, foot - 170 * hills, W, 170 * hills)} />
      {first && !full && (
        <g className="pp-mist">
          <rect x={-40} y={foot - 120 * k} width={390} height={20} rx={10} />
          <rect x={300} y={foot - 88 * k} width={470} height={24} rx={12} />
          <rect x={-60} y={foot - 48 * k} width={560} height={28} rx={14} />
        </g>
      )}
    </>
  );
}

/** Page 1 has the whole night scene, the others only the pale hills, so that long texts stay easy to read. */
export function PrintArt({ page, paper, free }: { page: number; paper: PaperSize; free?: number }) {
  const first = page === 1;
  const clip = useId();
  const { W, H, X2, Y2, MID } = box(paper);
  // The corners' inner line, inside which the scene and the hills are cut.
  const inside = `M${X1 + 6} ${Y1 + 16}a10 10 0 0 0 10-10H${X2 - 16}a10 10 0 0 0 10 10V${Y2 - 16}a10 10 0 0 0-10 10H${X1 + 16}a10 10 0 0 0-10-10z`;
  return (
    <svg className="pp-art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false" data-art-scene={first ? 'night' : 'hills'}>
      <clipPath id={clip}><path d={inside} /></clipPath>
      <g clipPath={`url(#${clip})`}><Scene first={first} W={W} Y2={Y2} free={free} /></g>
      <path className="pp-line" d={`M${X1 + 34} ${Y1}H${MID - TOP_GAP}M${MID + TOP_GAP} ${Y1}H${X2 - 34}M${X1} ${Y1 + 34}V${Y2 - 34}M${X2} ${Y1 + 34}V${Y2 - 34}M${X1 + 34} ${Y2}H${MID - FOOT_GAP}M${MID + FOOT_GAP} ${Y2}H${X2 - 34}`} />
      <path className="pp-line-thin" d={`M${X1 + 34} ${Y1 + 6}H${MID - TOP_GAP}M${MID + TOP_GAP} ${Y1 + 6}H${X2 - 34}M${X1 + 6} ${Y1 + 34}V${Y2 - 34}M${X2 - 6} ${Y1 + 34}V${Y2 - 34}M${X1 + 34} ${Y2 - 6}H${MID - FOOT_GAP}M${MID + FOOT_GAP} ${Y2 - 6}H${X2 - 34}`} />
      {([[X1, Y1, 1, 1], [X2, Y1, -1, 1], [X1, Y2, 1, -1], [X2, Y2, -1, -1]] as const).map(([x, y, sx, sy]) => (
        <g key={`${x} ${y}`} transform={`translate(${x} ${y}) scale(${sx} ${sy})`}>
          <path className="pp-line" d="M0 34V10a10 10 0 0 0 10-10H34" />
          <path className="pp-line-thin" d="M6 34V16a10 10 0 0 0 10-10H34" />
        </g>
      ))}
      <g className="pp-line" transform={`translate(${MID - 24} ${Y1 - 20})`}>
        <path d={LANTERN_BODY} />
        <path className="pp-flame" d={LANTERN_FLAME} />
      </g>
      <g className="pp-symbols" dangerouslySetInnerHTML={{ __html: FOOT.map((name, i) => (name ? placedDrawing(name, MID - 78 + i * 34, Y2 - 13, 20) : '')).join('') }} />
    </svg>
  );
}

/** A page's number in its foot: among the artwork's symbols the log's d20 that fell on it, else the figure alone. */
export const PageNumber = ({ page, art }: { page: number; art: boolean }) => (
  <span className="pp-folio" data-die={art || undefined} aria-hidden="true">{art ? <RolledDie faces={20} value={page} size={30} /> : page}</span>
);
