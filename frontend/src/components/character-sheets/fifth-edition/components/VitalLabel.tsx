// Added for Mistwarden on 2026-12-19 (round 14g, B20).
import { Dices, Footprints, Heart, Shield, Zap, type LucideIcon } from 'lucide-react';
import { CAP, VITAL_LABEL } from '../sheetStyle';
import { PROFICIENCY_ICON } from './skillIcons';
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
  prof: { icon: PROFICIENCY_ICON },
  hd: { icon: Dices },
};

/**
 * Prof. and Init., only in a sheet of 45 rem or more (seven tiles in a row, tablet portrait: where even the least letter-spacing leaves a tile too narrow for
 * symbol and word on one line, rules §6: tile labels stay on one line). `long` hides the full word, `short` shows the short one, each under the width the symbol
 * and the full word need (measured at the label's tracking: Prof. 104 px, Init. 84, the label being as wide as the tile's inside). Written out so Tailwind finds
 * the classes. A phone never abbreviates: its tiles only get less letter-spacing (sheetStyle VITAL_LABEL). `fullWords` (the dev variant ?stack=1, where the
 * symbol stands over the word instead) never abbreviates.
 */
const VITAL_SHORT: Partial<Record<string, { text: string; long: string; short: string }>> = {
  Proficiency: { text: 'Prof.', long: '@min-[45rem]/sheet:@max-[6.6rem]/vl:hidden', short: '@min-[45rem]/sheet:@max-[6.6rem]/vl:inline' },
  Initiative: { text: 'Init.', long: '@min-[45rem]/sheet:@max-[5.3rem]/vl:hidden', short: '@min-[45rem]/sheet:@max-[5.3rem]/vl:inline' },
};

/**
 * A vital tile's label (look B, sheetStyle VITAL_*): the element's symbol and its name on one line of capitals, centred. The symbol
 * overhangs the capitals' 8.5 px line, so it never makes the label taller.
 * One face per element (rules §5/§6): an element with a standard abbreviation (AC, HP) is written short at every width, the caller passes that word
 * and puts the full name in the tile's styled tooltip. The label is its own container (as wide as the tile's inside) for the Prof. and Init. above.
 */
export function VitalLabel({ icon: Icon, inkY = 0, label, className, fullWords = false }: { icon: LucideIcon; inkY?: number; label: string; className?: string; fullWords?: boolean }) {
  const short = fullWords ? undefined : VITAL_SHORT[label];
  return (
    <div data-tile-label className={cn(VITAL_LABEL, 'flex w-full items-center justify-center gap-1.5 @container/vl', className)}>
      <Icon viewBox={`0 ${inkY} 24 24`} className="-my-1 size-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
      <span className={CAP}>
        <span className={short?.long}>{label}</span>
        {short && <span className={cn('hidden', short.short)}>{short.text}</span>}
      </span>
    </div>
  );
}
