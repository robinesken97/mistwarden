// Added for Mistwarden on 2026-12-20.
// ============================================
// The DM's cards (components/campaign/combat/CombatCards.tsx) with the head and the rows of the log's form N2 (?rows=n2 of /dev/target-pick).
// The card's title already names the spell, so the head says who casts it and at what level, never the spell again.
// ============================================

import type { CSSProperties } from 'react';
import type { CardDraft } from '@/components/campaign/combat/CombatCards';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { What, Who } from '@/components/ui/FeedLine';
import { abilityOf } from '@/components/campaign/combat/EventLog';
import AbilityWord from '@/components/ui/AbilityWord';
import DcPart from '@/components/ui/DcPart';
import { combatColumns, combatEventRows, type CombatEventHead, type RowCreature } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { tokenById } from '../targetPick/data';
import { LOOKS } from './data';
import { partsOf, RollVs } from './parts';
import { DeedHead, lineVars, onSuccessWord, rolledFigure, TargetLine } from './TargetLine';

/** The creature's token as the map has it (in the app: the game store's, by id); none for a trap. The crowd state's ids carry a number. */
const Ring = ({ creature }: { creature: RowCreature | null }) => {
  const id = creature?.tokenId?.replace(/-\d+$/, '') ?? '';
  const found = tokenById(id);
  const token = found && { ...found, icon: (LOOKS[id] ?? (id === 'maren' ? LOOKS.ilse : LOOKS.skarn)).icon };
  return <TokenSymbolAvatar token={token} type={token?.type} disposition={token?.disposition} className="size-(--row-ring)" />;
};

/** The ring 32 px on the card's left line, the words on the title's (its tile is 40 px and 12 px of gap). */
const cardVars = (event: CombatEventSent) => ({ ...lineVars(combatColumns([event]).amountDigits), '--row-lead-gap': '1.25rem' } as CSSProperties);

/** "Maren casts at 3rd level", "Maren attacks with Longsword", "Maren asks for a saving throw". */
function Doing({ head }: { head: CombatEventHead }) {
  const who = head.actor && <span className="font-bold"><Who>{head.actor.realName ?? head.actor.name}</Who></span>;
  if (head.spell) return <>{who}<span className="text-ink-secondary"> {who ? 'casts' : 'Cast'} {head.spell.slotLevel ? `at ${head.spell.level}` : 'a cantrip'}</span></>;
  if (head.against?.kind === 'ac') return <>{who}<span className="text-ink-secondary"> attacks{head.weapon && ' with '}</span>{head.weapon && <What>{head.weapon.name}</What>}</>;
  return who ? <>{who}<span className="text-ink-secondary"> asks for a saving throw</span></> : <span className="text-ink-secondary">A saving throw is asked</span>;
}

export const cardDraft: CardDraft = {
  head: (event, note) => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    const { against, damage } = head;
    const ac = event.targets.length === 1 && typeof event.targets[0].ac === 'number' ? event.targets[0].ac : null;
    const facts = partsOf([
      against?.kind === 'dc' && <span key="dc" className="whitespace-nowrap">{against.dc !== null && <DcPart dc={against.dc} ability={against.abilities.length === 1 ? abilityOf(against.ability) : undefined} />}{(against.dc === null || against.abilities.length > 1) && against.abilities.map((a) => <AbilityWord key={a} ability={abilityOf(a)} className="ml-2 first:ml-0" />)} save</span>,
      against?.kind === 'ac' && head.roll && <RollVs key="roll" total={head.roll.total} against={{ label: 'AC', value: ac }} word="to hit" mode={head.roll.mode} />,
      onSuccessWord(event.onSuccess?.damage, head),
    ]);
    return (
      <div style={cardVars(event)}>
        <DeedHead ring={<Ring creature={head.actor} />} title={<Doing head={head} />} deed={facts} facts={note || undefined} figure={damage && rolledFigure(damage, rows)} />
      </div>
    );
  },
  rows: (event, actionOf) => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    const type = head.damage?.parts.length === 1 ? head.damage.parts[0].type ?? null : null;
    return (
      <div style={cardVars(event)} className="pt-1 [--line-gap:1rem]">
        {rows.map((row) => (
          <TargetLine key={row.key} row={row} stage={head.stage} type={type} ring={<Ring creature={row.creature} />} rolls={[]} attack={head.against?.kind === 'ac'}
            amounts={rows.some((r) => r.damage?.amount != null)} proposal={head.stage === 'resolved' || undefined} action={actionOf && (actionOf(row) || null)} />
        ))}
      </div>
    );
  },
};
