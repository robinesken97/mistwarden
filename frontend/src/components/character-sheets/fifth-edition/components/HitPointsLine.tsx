import { CAP } from '../sheetStyle';
import { cn } from '@/utils/cn';

// The figures after the current points ("+5 / 44"): the heading face of the line at 24 px in the sheet, 20 px in the party overview's tile (the same face and weight
// as the figure, no bold). "999 +99 / 999" is 155 px at 32/20, 136 at 32/16 and 121 at 24/16 (measured), and a party tile's inside is 125 px at 360, about 140 from
// 390 up to 1920 (8.8 rem) and 233 only on a landscape iPad: so the rest takes 16 px under 9.8 rem inside, and with it the figure 24 px under 8.5 rem (sheetStyle VITAL_VALUE).
// Three-digit temporary points (+120) do not fit a tile under 9.8 rem at 16 px: their rest takes 14 there.
const REST = 'font-normal text-ink-secondary';
const REST_SHEET = 'text-2xl';
const REST_PARTY = 'text-xl @max-[9.8rem]/vt:text-base';

/**
 * The Hit Points tile's figures on one line, "38 +5 / 44", the sheet's and the party overview's alike (variant D, the owner 20.12.): the current points big, then
 * the temporary points in the info blue and "/ 44" in the secondary ink at the smaller size, all on one baseline, the word "temp" only in the tooltip and the
 * reader's name. Never wraps; where the tile is too narrow the tile's whole line takes the next smaller size (sheetStyle VITAL_VALUE, by the tile's width alone,
 * so it never changes when temporary points come or go; only the rest of a three-digit temporary count takes 14 px in a narrow tile). `compact` is the party overview's tile.
 * The Hit Dice tile reads the same, "4 / 5" (the owner 20.12.); `restClassName` is its smaller steps beside the die.
 */
export function HitPointsLine({ current, max, temporary, compact, restClassName }: { current: number | string; max?: number | string; temporary?: number; compact?: boolean; restClassName?: string }) {
  const rest = cn(REST, compact ? REST_PARTY : REST_SHEET, restClassName);
  const wide = compact && temporary !== undefined && temporary >= 100;
  return (
    <span className={cn(CAP, 'whitespace-nowrap')}>
      {current}
      {temporary !== undefined && temporary > 0 && <span className={cn(rest, 'text-info-ink!', wide && '@max-[9.8rem]/vt:text-sm')}> +{temporary}</span>}
      {max !== undefined && <span className={cn(rest, wide && '@max-[9.8rem]/vt:text-sm')}> / {max}</span>}
    </span>
  );
}
