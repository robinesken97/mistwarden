// Added for Mistwarden on 2026-12-20.
// ============================================
// The DM's cards (components/campaign/combat/CombatCards.tsx) with the head and the rows of the log's forms L and F (?rows=l | f of
// /dev/target-pick), and the log beside them in the same form. The card's title already names the spell, so the head says who casts it and at
// what level, never the spell again.
// ============================================

import type { ReactNode } from 'react';
import type { CardDraft } from '@/components/campaign/combat/CombatCards';
import { What, Who } from '@/components/ui/FeedLine';
import { cn } from '@/utils/cn';
import { combatColumns, combatEventRows, type CombatEventHead, type RowCreature } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { Token } from './FormN';
import { RollVs } from './parts';
import { againstDc, DeedHead, DeedLines, lineVars, rolledAmount, Targets } from './TargetLine';

/** The creature's token as the log draws it; the crowd state's ids carry a number. */
const Ring = ({ creature }: { creature: RowCreature | null }) => <Token creature={creature ? { ...creature, tokenId: creature.tokenId?.replace(/-\d+$/, '') ?? null } : { name: '', realName: null, tokenId: null, masked: true }} />;

const cardVars = (event: CombatEventSent) => lineVars(combatEventRows(event, { viewerIsGm: true }).rows, combatColumns([event]).amountDigits);
/** The ring 32 px on the card's left line, the words on the title's (its tile is 40 px and 12 px of gap); on a phone 12 px after the ring, so a name keeps one line. */
const WORDS_LINE = '[--row-lead-gap:.75rem]! sm:[--row-lead-gap:1.25rem]!';

/** "Maren casts at 3rd level", "Maren attacks with Longsword", "Maren asks for a saving throw". */
function Doing({ head }: { head: CombatEventHead }) {
  const who = head.actor && <span className="font-bold"><Who>{head.actor.realName ?? head.actor.name}</Who></span>;
  if (head.spell) return <>{who}<span className="text-ink-secondary"> {who ? 'casts' : 'Cast'} {head.spell.slotLevel ? `at ${head.spell.level}` : 'a cantrip'}</span></>;
  if (head.against?.kind === 'ac') return <>{who}<span className="text-ink-secondary"> attacks{head.weapon && ' with '}</span>{head.weapon && <What>{head.weapon.name}</What>}</>;
  return who ? <>{who}<span className="text-ink-secondary"> asks for a saving throw</span></> : <span className="text-ink-secondary">A saving throw is asked</span>;
}

/** `ruled`: the rows of form L, a hairline between them; else F's, the card being their surface. */
export const cardDraft = (ruled: boolean): CardDraft => ({
  head: (event, note): ReactNode => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    const ac = event.targets.length === 1 && typeof event.targets[0].ac === 'number' ? event.targets[0].ac : null;
    const facts = head.against?.kind === 'ac' && head.roll ? <RollVs total={head.roll.total} against={{ label: 'AC', value: ac }} word="to hit" mode={head.roll.mode} /> : againstDc(head);
    return (
      <div style={cardVars(event)} className={WORDS_LINE}>
        <DeedHead ring={<Ring creature={head.actor} />} title={<Doing head={head} />}>
          <DeedLines facts={facts} rolled={head.damage && rolledAmount(head.damage, rows)} waiting={event.stage === 'rolled'} />
          {note && <div className="row-line text-sm">{note}</div>}
        </DeedHead>
      </div>
    );
  },
  rows: (event, actionOf) => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    return (
      <div style={cardVars(event)} className={cn(WORDS_LINE, ruled ? 'pt-1' : 'pt-2')}>
        <Targets rows={rows} ruled={ruled} stage={head.stage} parts={head.damage?.parts ?? []} ringOf={(row) => <Ring creature={row.creature} />} rolls={[]} attack={head.against?.kind === 'ac'} actionOf={actionOf} />
      </div>
    );
  },
});
