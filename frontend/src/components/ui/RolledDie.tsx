// Added for Mistwarden on 2026-12-22.
// ============================================
// RolledDie: one die as it fell (rules §5 "Dice"): the dicefont drawing with the number rolled on its front face, never a
// total. A d100 is two d10, tens and ones. Under 24 px, and for a die the set has no drawing of (d3, d7), the plain box of
// the log (DieBox) at the same size. The drawings are files of their own, fetched when a die is first shown.
// ============================================

import { cn } from '@/utils/cn';
import DieBox from './DieBox';

const DRAWINGS = import.meta.glob('../../assets/dice/d*-[0-9]*.svg', { eager: true, query: '?url&no-inline', import: 'default' }) as Record<string, string>;
const drawing = (faces: number, shown: number) => DRAWINGS[`../../assets/dice/d${faces}-${shown}.svg`];

/** Below this a number on the die cannot be read. */
const SMALLEST = 24;

export interface RolledDieProps {
  faces: number;
  /** The number rolled. */
  value: number;
  /** Width and height in px at the browser's text size (set in rem). */
  size?: number;
  /** A d20's natural 20 is gold and its natural 1 red; a die that does not count is dimmed. */
  state?: 'critical' | 'fumble' | 'dropped';
}

export default function RolledDie({ faces, value, size = 32, state }: RolledDieProps) {
  const rem = `${size / 16}rem`;
  const tone = faces !== 20 ? undefined : state === 'critical' ? 'text-warning-ink' : state === 'fumble' ? 'text-danger-ink' : undefined;
  const urls = faces === 100
    ? [drawing(10, Math.floor((value % 100) / 10)), drawing(10, value % 10)]
    : [drawing(faces, value)];
  const drawn = size >= SMALLEST && urls.every(Boolean);
  return (
    <span role="img" aria-label={`d${faces}, rolled ${value}`} data-die-state={state} className={cn('inline-flex shrink-0 gap-1', tone ?? 'text-ink', state === 'dropped' && 'opacity-45')}>
      {drawn
        ? urls.map((url, i) => (
          <span key={i} aria-hidden="true" data-die-drawing={url} className="block shrink-0 bg-current"
            style={{ width: rem, height: rem, maskImage: `url("${url}")`, WebkitMaskImage: `url("${url}")`, maskSize: 'contain', WebkitMaskSize: 'contain', maskPosition: 'center', WebkitMaskPosition: 'center', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' }} />
        ))
        // From 24 px the number is bold and as high as a drawing's (.225 of the die); smaller it keeps the log's 16 px to stay readable.
        : <DieBox className="border border-ink/20" style={{ minWidth: rem, height: rem, ...(size >= SMALLEST && { fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: `${(size * 0.31) / 16}rem` }) }}><span className={tone}>{value}</span></DieBox>}
    </span>
  );
}
