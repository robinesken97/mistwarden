import { CAP, VITAL_UNIT } from '../sheetStyle';
import { cn } from '@/utils/cn';

/**
 * The Hit Points tile's figures on one line, "38 / 44 +5", the sheet's and the party overview's alike: the temporary points in the info blue at the size
 * of "/ 44", all on one baseline, the word "temp" only in the tooltip and the reader's name. Never wraps; where the tile is too narrow the tile's whole
 * line takes the next smaller size (sheetStyle VITAL_VALUE / VITAL_UNIT, by the tile's width alone, so it never changes when temporary points come or go).
 */
export function HitPointsLine({ current, max, temporary }: { current: number | string; max?: number | string; temporary?: number }) {
  return (
    <span className={cn(CAP, 'whitespace-nowrap')}>
      {current}
      {max !== undefined && <span className={VITAL_UNIT}> / {max}</span>}
      {temporary !== undefined && temporary > 0 && <span className={cn(VITAL_UNIT, 'text-info-ink!')}> +{temporary}</span>}
    </span>
  );
}
