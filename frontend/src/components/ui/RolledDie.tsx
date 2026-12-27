// Added for Mistwarden on 2026-12-22.
// ============================================
// RolledDie: one die as it fell (rules §5 "Dice"): the dicefont drawing with the number rolled on its front face, never a
// total. A d100 is two d10, tens and ones. Under 24 px, and for a die the set has no drawing of (d3, d7), the plain box of
// the log (DieBox) at the same size. The number is drawn larger than the font has it (approved log, 22.12.) and punched out
// of the lines around it.
// ============================================

import { useId, type SVGAttributes } from 'react';
import { cn } from '@/utils/cn';
import DieBox from './DieBox';

const DRAWINGS = import.meta.glob('../../assets/dice/d*-[0-9]*.svg', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
/** A page number over 20 (PageNumber in the printed sheet) stands on the d20 as well: the 20's drawing, its number then set as text. */
const overTwenty = (faces: number, shown: number) => faces === 20 && shown > 20;
const drawing = (faces: number, shown: number): string | undefined => DRAWINGS[`../../assets/dice/d${faces}-${overTwenty(faces, shown) ? 20 : shown}.svg`];

/** A drawing's box, the die's lines, and the number on it (its last path). */
export function drawingParts(raw: string) {
  const [, viewBox, outline, number] = /viewBox="([^"]+)"[^>]*><g[^>]*>([\s\S]*)<path d="([^"]+)"\/><\/g><\/svg>/.exec(raw) ?? [];
  return number ? { viewBox, outline, number } : null;
}

/** Below this a number on the die cannot be read. */
const SMALLEST = 24;
const NUMBER_SCALE = 1.2;
/** The d6 is drawn larger than the font has it, so it reads as large as the others; its number is not. */
const D6_SCALE = 1.12;
/** What of its square box a die's drawing fills, width and height. */
const INK: Record<number, [number, number]> = { 4: [0.81, 0.705], 6: [0.774, 0.774], 8: [0.824, 0.952], 10: [0.904, 0.958], 12: [0.913, 0.957], 20: [0.836, 0.957] };

function Drawing({ faces, shown, side }: { faces: number; shown: number; side: string }) {
  const id = `die${useId().replace(/:/g, '')}`;
  const found = drawingParts(drawing(faces, shown) ?? '');
  if (!found) return null;
  const d6 = faces === 6;
  const number = { transformBox: 'fill-box', transformOrigin: 'center', transform: `scale(${d6 ? NUMBER_SCALE / D6_SCALE : NUMBER_SCALE})` } as const;
  // As high and wide as the drawn 20, in its middle.
  const figure = (look: SVGAttributes<SVGElement>) => (overTwenty(faces, shown)
    ? <text x={18} y={23.9} textAnchor="middle" fontSize={14.4} textLength={14.4} lengthAdjust="spacingAndGlyphs" className="font-sans font-bold" {...look}>{shown}</text>
    : <path d={found.number} style={number} {...look} />);
  return (
    <svg viewBox={found.viewBox} fill="currentColor" aria-hidden="true" data-die-drawing={`d${faces}-${shown}`} className="block shrink-0 overflow-visible" style={{ width: side, height: side }}>
      <mask id={id} maskUnits="userSpaceOnUse" x="-1" y="-5" width="40" height="44">
        <rect x="-1" y="-5" width="40" height="44" fill="#fff" />
        {figure({ fill: '#000', stroke: '#000', strokeWidth: 1.8, strokeLinejoin: 'round' })}
      </mask>
      <g fillRule="evenodd" style={d6 ? { transformBox: 'view-box', transformOrigin: 'center', transform: `scale(${D6_SCALE})` } : undefined}>
        {/* The drawing is a file of this app, not anything a user sends. */}
        <g mask={`url(#${id})`} dangerouslySetInnerHTML={{ __html: found.outline }} />
        {figure({})}
      </g>
    </svg>
  );
}

export interface RolledDieProps {
  faces: number;
  /** The number rolled. */
  value: number;
  /** Width and height in px at the browser's text size (set in rem). */
  size?: number;
  /** A d20's natural 20 is gold and its natural 1 red; a die that does not count is dimmed. */
  state?: 'critical' | 'fumble' | 'dropped';
  /** The box cut to the drawing's ink, top and bottom or all round, so a gap beside it is a gap between ink. */
  trim?: 'y' | 'all';
}

export default function RolledDie({ faces, value, size = 32, state, trim }: RolledDieProps) {
  const rem = `${size / 16}rem`;
  const tone = faces !== 20 ? undefined : state === 'critical' ? 'text-warning-ink' : state === 'fumble' ? 'text-danger-ink' : undefined;
  const shown: [number, number][] = faces === 100 ? [[10, Math.floor((value % 100) / 10)], [10, value % 10]] : [[faces, value]];
  const drawn = size >= SMALLEST && shown.every(([f, n]) => drawing(f, n));
  const ink = trim && drawn ? INK[shown[0][0]] : undefined;
  const cut = (share: number) => `${(-size * (1 - share)) / 2 / 16}rem`;
  return (
    <span role="img" aria-label={`d${faces}, rolled ${value}${state === 'dropped' ? ', dropped' : ''}`} data-die-state={state} className={cn('inline-flex shrink-0 gap-1', tone ?? 'text-die', state === 'dropped' && 'opacity-45')}
      style={ink ? { marginBlock: cut(ink[1]), marginInline: trim === 'all' ? cut(ink[0]) : undefined } : undefined}>
      {drawn
        ? shown.map(([f, n], i) => <Drawing key={i} faces={f} shown={n} side={rem} />)
        : (
          // A d3 or d7 has no drawing. From 24 px its number is drawn in SVG, bold and as high as a drawing's (.225 of the die); smaller it keeps the log's 16 px.
          <DieBox className="relative border border-ink/20" style={{ minWidth: rem, height: rem }}>
            {size < SMALLEST ? <span className={tone}>{value}</span> : (
              <svg aria-hidden="true" viewBox={`0 0 ${size} ${size}`} className={cn('absolute inset-0 size-full overflow-visible fill-current font-sans font-bold', tone)}>
                <text x="50%" y="50%" dy="0.36em" textAnchor="middle" fontSize={size * 0.31}>{value}</text>
              </svg>
            )}
          </DieBox>
        )}
    </span>
  );
}
