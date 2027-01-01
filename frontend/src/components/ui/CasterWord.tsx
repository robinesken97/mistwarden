// Added for Mistwarden on 2027-01-01.
/** A class's kind of spellcasting as a value: the spell slot's gem filled by how much of a caster it is, then its words. */

import type { CasterKind } from '@/utils/levelUp';
import { CASTER_WORDS } from '@/utils/libraryRowMeta';
import { cn } from '@/utils/cn';
import { VALUE_WORD } from './AbilityWord';
import { ICON_ON_CAPS_16 } from './DcPart';
import { GEM_PATH } from './SlotGem';

/** What is filled inside the gem's outline; none for a class without spells, whose words stand alone. */
const FILLED: Record<CasterKind, string | null> = {
  full: GEM_PATH,
  half: 'M7 1 1 5.5 7 15Z',
  'half-up': 'M7 1 1 5.5 7 15Z',
  third: 'M4.3 5.5 1 5.5 7 15Z',
  pact: 'M7 4.2 9.6 6.2 7 10.6 4.4 6.2Z',
  none: null,
};

export default function CasterWord({ kind }: { kind: CasterKind }) {
  const filled = FILLED[kind];
  if (!filled) return <span data-caster={kind} className="text-ink-muted">{CASTER_WORDS[kind]}</span>;
  return (
    <span data-caster={kind} className={cn('whitespace-nowrap', VALUE_WORD)}>
      <svg viewBox="0 0 14 16" aria-hidden="true" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" className={cn('mr-1.5 inline-block h-4 w-3.5', ICON_ON_CAPS_16)}>
        <path d={GEM_PATH} fill="none" />
        <path d={filled} stroke="none" />
      </svg>
      {CASTER_WORDS[kind]}
    </span>
  );
}
