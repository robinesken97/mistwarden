// Added for Mistwarden on 2026-12-19 (round 14g, B20).
import { CircleCheckBig, Dices, Footprints, Heart, Shield, Zap, type LucideIcon } from 'lucide-react';
import { CAP, VITAL_LABEL } from '../sheetStyle';
import { cn } from '@/utils/cn';

/**
 * The symbol of each vital tile (ui-design-rules §5, Robin's symbols of 14.12. and 16.12.): one look per element, the party overview's tiles
 * and the sheet's alike. `inkY`: how far the glyph's ink sits below the middle of its 24-unit box, so the box is moved by it and the ink
 * centres on the capitals (rules §3: the icon's ink box, never a nudge). lucide's heart reaches lower than its lobes rise (ink 2.6 to 22.3).
 */
export const VITAL_SYMBOLS: Record<'hp' | 'ac' | 'speed' | 'init' | 'prof' | 'hd', { icon: LucideIcon; inkY?: number }> = {
  hp: { icon: Heart, inkY: 0.45 },
  ac: { icon: Shield },
  speed: { icon: Footprints },
  init: { icon: Zap },
  prof: { icon: CircleCheckBig },
  hd: { icon: Dices },
};

/**
 * The words that stand in for a long label where the tile is too narrow for symbol and words on one line (rules §6: tile labels stay on one
 * line). `long` hides the full word, `short` shows the short one, each under the width the symbol and the full word need (measured at the
 * label's tracking: AC 116 px, Prof. 104, Init. 84, the label being as wide as the tile's inside). Written out so Tailwind finds the classes.
 */
const VITAL_SHORT: Partial<Record<string, { text: string; long: string; short: string }>> = {
  'Armor Class': { text: 'AC', long: '@max-[7.3rem]/vl:hidden', short: '@max-[7.3rem]/vl:inline' },
  Proficiency: { text: 'Prof.', long: '@max-[6.6rem]/vl:hidden', short: '@max-[6.6rem]/vl:inline' },
  Initiative: { text: 'Init.', long: '@max-[5.3rem]/vl:hidden', short: '@max-[5.3rem]/vl:inline' },
};

/**
 * A vital tile's label (look B, sheetStyle VITAL_*): the element's symbol and its name on one line of capitals, centred. The symbol
 * overhangs the capitals' 8.5 px line, so it never makes the label taller. `children` (after the word) are facts on the same line.
 * The label is its own container (as wide as the tile's inside): a label with a short form (AC) shows that when the full word and the symbol do not fit.
 */
export function VitalLabel({ icon: Icon, inkY = 0, label, children }: { icon: LucideIcon; inkY?: number; label: string; children?: React.ReactNode }) {
  const short = VITAL_SHORT[label];
  return (
    <div data-tile-label className={cn(VITAL_LABEL, 'flex w-full items-center justify-center gap-1.5 @container/vl')}>
      <Icon viewBox={`0 ${inkY} 24 24`} className="-my-1 size-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
      <span className={CAP}>
        <span className={short?.long}>{label}</span>
        {short && <span className={cn('hidden', short.short)}>{short.text}</span>}
      </span>
      {children}
    </div>
  );
}
