// Added for Mistwarden on 2026-12-19.
// ============================================
// SpellAndLevel: "casts [wand] Fireball | 3rd level", the head of a cast in a log, moved here from the target-pick dev page (round 13d)
// so the sheet's roll log and the dev page's log words a cast with one implementation.
// ============================================

import { What } from './FeedLine';
import { ICON_ON_CAPS_16 } from './DcPart';
import { cn } from '@/utils/cn';
import { spellSymbolPick } from '@/utils/libraryRowContent';
import SpellMarkIcon from '@/components/campaign/spellMarkIcons';
import DamageTypeIcon from './DamageTypeIcon';
import SmiteIcon from './SmiteIcon';

/** A cast's spell as the line shows it: the symbol its row shows (`spellSymbolPick` by the name, which is all the line has), in the text colour (a glyph as a mask, so the light scheme keeps it). */
export function CastSymbol({ name, className }: { name: string; className: string }) {
  const { src, mark, damage, smite } = spellSymbolPick({ name });
  if (smite !== undefined) return <SmiteIcon sign={smite} className={cn(className, 'text-ink')} />;
  if (mark || damage) return <span aria-hidden="true" className={cn('inline-grid text-ink [&>*]:size-full!', className)}>{mark ? <SpellMarkIcon mark={mark} size={16} /> : damage && <DamageTypeIcon type={damage} size={16} />}</span>;
  const mask = { maskImage: `url("${src}")`, maskSize: 'contain', maskRepeat: 'no-repeat', maskPosition: 'center' } as const;
  return <span aria-hidden="true" className={cn('bg-current text-ink', className)} style={{ ...mask, WebkitMaskImage: mask.maskImage, WebkitMaskSize: 'contain', WebkitMaskRepeat: 'no-repeat', WebkitMaskPosition: 'center' }} />;
}
const SYMBOL_CLASS = cn('mr-1 inline-block size-4', ICON_ON_CAPS_16);

/** The level as a part after the short hairline of .library-row-parts (index.css): 17 px in, the line 8 px in and as tall as the capitals (the dice log's ROLLER). */
const LEVEL_PART = "relative inline-block pl-[calc(1rem+1px)] [text-box:trim-both_cap_alphabetic] before:absolute before:left-u8 before:top-[.3125rem] before:h-2.5 before:w-px before:bg-hairline before:content-[''] supports-[text-box:trim-both_cap_alphabetic]:before:top-0 supports-[text-box:trim-both_cap_alphabetic]:before:h-[1cap]";

/**
 * The event heads' wording: "casts [wand] Meteor Swarm | 9th level": "casts" is glued to the symbol and the name's first word, the level (after the parts' short hairline,
 * rules 2) to the name's last, so neither the verb, the symbol nor the level stands alone on a line; the name wraps at its words between.
 */
function GluedSpellAndLevel({ name, level, bare }: { name: string; level: string; bare?: boolean }) {
  const words = name.split(' ');
  const first = words.shift();
  const last = words.pop();
  const symbol = <CastSymbol name={name} className={SYMBOL_CLASS} />;
  const levelPart = level && <><span className="sr-only"> </span><span className={LEVEL_PART}>{level}</span></>;
  return (
    <span>
      <span className="whitespace-nowrap">{!bare && <>casts{' '}</>}{symbol}<What>{first}</What>{last === undefined && levelPart}</span>
      {words.length > 0 && <What>{' '}{words.join(' ')}</What>}
      {last !== undefined && <>{' '}<span className="whitespace-nowrap"><What>{last}</What>{levelPart}</span></>}
    </span>
  );
}

/** "casts [wand] Meteor Swarm | 9th level": the level after the parts' short hairline (rules 2), in one unbreakable piece with the name's last word. */
export default function SpellAndLevel({ name, level, glueVerb = false, bare }: { name: string; level: string; /** The event heads: "casts" stays with the symbol and the first word, the name wraps at its words (the ordinary logs keep the one piece below). */ glueVerb?: boolean; /** With `glueVerb`: no "casts", for a head that says who elsewhere (an item's result dialog); an empty `level` shows none. */ bare?: boolean }) {
  if (glueVerb) return <GluedSpellAndLevel name={name} level={level} bare={bare} />;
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
