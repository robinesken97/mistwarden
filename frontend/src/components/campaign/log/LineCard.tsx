// Added for Mistwarden on 2026-12-22.
// A sheet's line (a cast, an item used) as a card of the roll log: what was done, its roll's expression and at the right its total.

import { motion } from 'framer-motion';
import { Dices } from 'lucide-react';
import { Formula, stamp } from '@/components/campaign/DiceResult';
import Tooltip from '@/components/ui/Tooltip';
import SpellAndLevel, { CastSymbol } from '@/components/ui/SpellAndLevel';
import { What } from '@/components/ui/FeedLine';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { displayExpression } from '@/utils/rollKinds';
import { logParts } from '@/utils/logLine';
import { cn } from '@/utils/cn';
import { CAP, CARD, Figure } from './parts';
import { lineRoll } from './lineRoll';

/** The filler of a cast at a level, " (3rd level)": the level alone. */
const CAST_LEVEL = /^\s*\((\d+(?:st|nd|rd|th) level)\)$/;

export default function LineCard({ text, who, named, timestamp }: { text: string; who?: string; /** Set where the line is someone else's than the head of its group says. */ named?: string; timestamp: string }) {
  const p = logParts(text, who);
  const verb = p?.[1]?.text.trim();
  const what = p?.[2]?.text;
  const rest = p?.slice(3) ?? [];
  // The parenthesis after the thing; the roll after the " · " is the expression line and the total.
  const filler = rest.filter((part) => part.kind === 'filler' && part.text.trim() !== '·').map((part) => part.text).join('');
  const rolled = lineRoll(p);
  const lastWhat = rest.length >= 2 && rest[rest.length - 2].text.trim() === '·' ? rest[rest.length - 1].text : null;
  const expression = rolled?.expression ?? lastWhat;
  // A cast at a level ("casts Fireball (3rd level)") as the dice log's cast head: "casts [wand] Fireball | 3rd level" (round 13d).
  const spellLevel = verb === 'casts' ? filler.match(CAST_LEVEL)?.[1] ?? null : null;
  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      data-log-line
      className={cn(CARD, 'py-4')}
    >
      <div className="flex items-center gap-u12">
        <div className="flex min-w-0 flex-1 flex-col gap-u16">
          {who && <span className="sr-only">{who}</span>}
          {/* Who did it stands in the head above; here only where it is someone else. */}
          <Tooltip content={stamp(timestamp)} tap className="min-h-4 flex-col justify-center">
            <div data-line-what className={cn('text-base leading-5 text-ink-muted [overflow-wrap:anywhere]', CAP)}>
              {named && <><span className="font-semibold text-brand-ink">{named}</span>{' '}</>}
              {p && verb && what && spellLevel ? (
                <SpellAndLevel name={what} level={spellLevel} />
              ) : p && verb && what ? (
                <>
                  {verb}{' '}
                  {verb === 'casts' && <CastSymbol name={what} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} />}
                  <What>{what}</What>{filler}
                </>
              ) : who && text.startsWith(who) ? text.slice(who.length).trim() : text}
            </div>
          </Tooltip>
          {expression && <div className={cn('text-base leading-5 text-ink-muted lining-nums [overflow-wrap:anywhere]', CAP)}><Formula text={displayExpression(expression)} /></div>}
        </div>
        {rolled && <Figure symbol={<Dices aria-hidden="true" strokeWidth={1.8} className="size-4 text-ink-muted" />} value={<><span className="sr-only">= </span>{rolled.total}</>} />}
      </div>
    </motion.div>
  );
}
