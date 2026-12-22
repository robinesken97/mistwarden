// Added for Mistwarden on 2026-12-19.
// ============================================
// SpellAndLevel: "casts [wand] Fireball | 3rd level", the head of a cast in a log, moved here from the target-pick dev page (round 13d)
// so the sheet's roll log and the dev page's log words a cast with one implementation.
// ============================================

import { createElement } from 'react';
import { WandSparkles } from 'lucide-react';
import { What } from './FeedLine';
import { ICON_ON_CAPS_16 } from './DcPart';
import { cn } from '@/utils/cn';
import { smiteSign, spellNameDamage, spellOwnSymbol } from '@/utils/libraryRowContent';
import { damageDiscIcon } from '@/components/campaign/spellMarkIcons';
import SmiteIcon from './SmiteIcon';

/** A cast's spell as the line shows it: its own glyph in the text colour (a mask, so the light scheme keeps it), the wand for a spell with none by name (the line has only the name). */
export function CastSymbol({ name, className }: { name: string; className: string }) {
  const own = spellOwnSymbol(name);
  const smite = own ? undefined : smiteSign(name);
  if (smite !== undefined) return <SmiteIcon sign={smite} className={cn(className, 'text-ink')} />;
  const damage = spellNameDamage(name);
  // One component per damage type, made once (spellMarkIcons.tsx), so it is created as an element, not named in the markup.
  if (damage) return createElement(damageDiscIcon(damage), { className: cn(className, 'text-ink') });
  if (!own) return <WandSparkles aria-hidden="true" strokeWidth={1.6} className={cn(className, 'text-ink')} />;
  const mask = { maskImage: `url("${own.src}")`, maskSize: 'contain', maskRepeat: 'no-repeat', maskPosition: 'center' } as const;
  return <span aria-hidden="true" className={cn(className, 'bg-ink')} style={{ ...mask, WebkitMaskImage: mask.maskImage, WebkitMaskSize: 'contain', WebkitMaskRepeat: 'no-repeat', WebkitMaskPosition: 'center' }} />;
}
const SYMBOL_CLASS = cn('mr-1 inline-block size-4', ICON_ON_CAPS_16);

/** The level as a part after the short hairline of .library-row-parts (index.css): 16 px in, the 14 px line 7.5 px in, on the capitals (the dice log's ROLLER). */
const LEVEL_PART = "relative inline-block pl-4 [text-box:trim-both_cap_alphabetic] before:absolute before:left-[.46875rem] before:top-[.1875rem] before:h-3.5 before:w-px before:bg-ink/18 before:content-[''] supports-[text-box:trim-both_cap_alphabetic]:before:top-[calc((1cap-.875rem)/2)]";

/**
 * The event heads' wording: "casts [wand] Meteor Swarm | 9th level": "casts" is glued to the symbol and the name's first word, the level (after the parts' short hairline,
 * rules 2) to the name's last, so neither the verb, the symbol nor the level stands alone on a line; the name wraps at its words between.
 */
function GluedSpellAndLevel({ name, level }: { name: string; level: string }) {
  const words = name.split(' ');
  const first = words.shift();
  const last = words.pop();
  const symbol = <CastSymbol name={name} className={SYMBOL_CLASS} />;
  const levelPart = <><span className="sr-only"> </span><span className={LEVEL_PART}>{level}</span></>;
  return (
    <span>
      <span className="whitespace-nowrap">casts{' '}{symbol}<What>{first}</What>{last === undefined && levelPart}</span>
      {words.length > 0 && <What>{' '}{words.join(' ')}</What>}
      {last !== undefined && <>{' '}<span className="whitespace-nowrap"><What>{last}</What>{levelPart}</span></>}
    </span>
  );
}

/** "casts [wand] Meteor Swarm | 9th level": the level after the parts' short hairline (rules 2), in one unbreakable piece with the name's last word. */
export default function SpellAndLevel({ name, level, glueVerb = false }: { name: string; level: string; /** The event heads: "casts" stays with the symbol and the first word, the name wraps at its words (the ordinary logs keep the one piece below). */ glueVerb?: boolean }) {
  if (glueVerb) return <GluedSpellAndLevel name={name} level={level} />;
  const words = name.split(' ');
  const last = words.pop();
  return (
    <span>
      casts <CastSymbol name={name} className={SYMBOL_CLASS} />
      {words.length > 0 && <What>{words.join(' ')} </What>}
      <span className="whitespace-nowrap">
        <What>{last}</What><span className="sr-only"> </span>
        <span className={LEVEL_PART}>{level}</span>
      </span>
    </span>
  );
}
