// Added for Mistwarden on 2026-12-19.
// ============================================
// SpellAndLevel: "casts [wand] Fireball | 3rd level", the head of a cast in a log, moved here from the target-pick dev page (round 13d)
// so the sheet's roll log and the dev page's log words a cast with one implementation.
// ============================================

import { WandSparkles } from 'lucide-react';
import { What } from './FeedLine';
import { ICON_ON_CAPS_16 } from './DcPart';
import { cn } from '@/utils/cn';

/** The level as a part after the short hairline of .library-row-parts (index.css): 16 px in, the 14 px line 7.5 px in, on the capitals (the dice log's ROLLER). */
const LEVEL_PART = "relative inline-block pl-4 [text-box:trim-both_cap_alphabetic] before:absolute before:left-[.46875rem] before:top-[.1875rem] before:h-3.5 before:w-px before:bg-ink/18 before:content-[''] supports-[text-box:trim-both_cap_alphabetic]:before:top-[calc((1cap-.875rem)/2)]";

/**
 * "casts [wand] Meteor Swarm | 9th level": the symbol is glued to the name's first word, the level (after the parts' short hairline, rules 2)
 * to its last, so neither stands alone on a line. The name and level are one inline box that is as wide as its content and moves under
 * "casts" as a whole where it does not fit beside it ("Hold Person" never breaks while a line has room for it); only a name longer than
 * the line wraps inside, at its words.
 */
export default function SpellAndLevel({ name, level }: { name: string; level: string }) {
  const words = name.split(' ');
  const first = words.shift();
  const last = words.pop();
  const symbol = <WandSparkles aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-4 text-ink', ICON_ON_CAPS_16)} />;
  const levelPart = <><span className="sr-only"> </span><span className={LEVEL_PART}>{level}</span></>;
  return (
    <span>
      casts{' '}
      <span className="inline-block max-w-full">
        <span className="whitespace-nowrap">{symbol}<What>{first}</What>{last === undefined && levelPart}</span>
        {words.length > 0 && <What>{' '}{words.join(' ')}</What>}
        {last !== undefined && <>{' '}<span className="whitespace-nowrap"><What>{last}</What>{levelPart}</span></>}
      </span>
    </span>
  );
}
