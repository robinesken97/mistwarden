// Added for Mistwarden on 2026-12-12.
/**
 * The 40 px ring of an Options row (Library › Options): a 20 px line icon in
 * the tab's colour on the dark disc the other Library symbols sit on. The
 * icons are lucide's where one fits and five of Mistwarden's own beside them
 * (ranger, rogue, dragonborn, half-orc, tiefling), all drawn on a 24 grid
 * with a 1.8 stroke and round caps. Which one a row gets: utils/optionIcons.ts.
 * A class an administrator gave a picture shows that picture instead.
 */

import type { ComponentType } from 'react';
import {
  Axe, Feather, Flame, Footprints, GraduationCap, HandFist, HeartPulse, Eye, Leaf, Mountain, Music, ScrollText, ShieldPlus, Sprout, Star, Sun, Swords, User, Users,
  WandSparkles, Wrench,
} from 'lucide-react';
import { SymbolDisc } from './TokenSymbol';
import { SYMBOL_DISC_CENTRE, SYMBOL_DISC_EDGE } from './map/tokenSymbols';
import { OPTION_RING, optionIconKey } from '@/utils/optionIcons';
import type { OptionKind } from '@/utils/libraryRowContent';

type Icon = ComponentType<{ className?: string; strokeWidth?: number }>;

/** One of Mistwarden's own icons from its paths. */
const own = (paths: string[]): Icon => function OwnIcon({ className, strokeWidth = 1.8 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
};

const BOW = own(['M8 3c-6 4-6 14 0 18', 'M8 3v18', 'M4 12h17', 'M17 8l4 4-4 4']);
const DAGGER = own(['M21 3 11.5 7.5l5 5Z', 'M8.5 9.5l6 6', 'M11.5 12.5 4.5 19.5']);
const DRAGON = own(['M3 7a3 3 0 0 0 6 0', 'M9 7a3 3 0 0 0 6 0', 'M15 7a3 3 0 0 0 6 0', 'M6 12a3 3 0 0 0 6 0', 'M12 12a3 3 0 0 0 6 0', 'M3 17a3 3 0 0 0 6 0', 'M9 17a3 3 0 0 0 6 0', 'M15 17a3 3 0 0 0 6 0']);
const TUSKS = own(['M5 10c0 6 3 10 7 10s7-4 7-10', 'M8 17V8', 'M16 17V8', 'M9.5 12h5']);
const HORNS = own(['M7 10C4 9 3 6 4 3c3 1 5 3 6 5', 'M17 10c3-1 4-4 3-7-3 1-5 3-6 5', 'M7 10c0 6 2 10 5 10s5-4 5-10', 'M10 14h.01', 'M14 14h.01']);

const ICONS: Record<string, Icon> = {
  'class:barbarian': Axe, 'class:bard': Music, 'class:cleric': Sun, 'class:druid': Sprout, 'class:fighter': Swords, 'class:monk': HandFist,
  'class:paladin': ShieldPlus, 'class:ranger': BOW, 'class:rogue': DAGGER, 'class:sorcerer': Flame, 'class:warlock': Eye, 'class:wizard': WandSparkles,
  'species:dragonborn': DRAGON, 'species:dwarf': Mountain, 'species:elf': Leaf, 'species:gnome': Wrench, 'species:half-elf': Feather,
  'species:half-orc': TUSKS, 'species:halfling': Footprints, 'species:human': User, 'species:tiefling': HORNS,
  species: Users, class: GraduationCap, background: ScrollText, feat: Star, condition: HeartPulse,
};

/** The icon for a row, by its kind, name and source; the kind's generic one for any row not of the SRD's named ones. */
export const optionIcon = (kind: OptionKind, name: string, source: string): Icon => ICONS[optionIconKey(kind, name, source)] ?? ICONS[kind];

export default function OptionIcon({ kind, name, source, picture, className = 'size-10' }: { kind: OptionKind; name: string; source: string; picture?: string; className?: string }) {
  if (picture) return <SymbolDisc src={picture} ring={OPTION_RING[kind]} className={className} />;
  const Glyph = ICONS[optionIconKey(kind, name, source)] ?? ICONS[kind];
  const ring = OPTION_RING[kind];
  return (
    <div
      aria-hidden="true"
      className={`${className} rounded-full shrink-0 flex items-center justify-center`}
      style={{
        background: `radial-gradient(circle at 50% 40%, ${SYMBOL_DISC_CENTRE}, ${SYMBOL_DISC_EDGE})`,
        boxShadow: `inset 0 0 0 2px ${ring}, 0 0 0 1px rgb(0 0 0 / 0.5)`,
        color: `color-mix(in srgb, ${ring} 28%, white)`,
      }}
    >
      <Glyph className="size-5" strokeWidth={1.8} />
    </div>
  );
}
