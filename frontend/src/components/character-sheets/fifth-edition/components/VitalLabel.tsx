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
 * A vital tile's label (look B, sheetStyle VITAL_*): the element's symbol and its name on one line of capitals, centred. The symbol
 * overhangs the capitals' 8.5 px line, so it never makes the label taller. `children` (after the word) are facts on the same line.
 * One face per element (rules §5/§6): an element with a standard abbreviation (AC, HP) is written short at every width, the caller passes that word
 * and puts the full name in the tile's styled tooltip. The other words stay whole: a narrow tile gets less letter-spacing (sheetStyle VITAL_LABEL), and where
 * even that is too wide the caller stacks the symbol over the word with `className` (the sheet's STACKED, for a whole row at once).
 */
export function VitalLabel({ icon: Icon, inkY = 0, label, className, children }: { icon: LucideIcon; inkY?: number; label: string; className?: string; children?: React.ReactNode }) {
  return (
    <div data-tile-label className={cn(VITAL_LABEL, 'flex w-full items-center justify-center gap-1.5', className)}>
      <Icon viewBox={`0 ${inkY} 24 24`} className="-my-1 size-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
      <span className={CAP}>{label}</span>
      {children}
    </div>
  );
}
