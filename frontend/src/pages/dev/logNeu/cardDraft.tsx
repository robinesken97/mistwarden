// Added for Mistwarden on 2026-12-20.
// ============================================
// The cards of a fight (components/campaign/combat/CombatCards.tsx) in the log's forms L and F (?rows=l | f of /dev/target-pick), the log
// beside them in the same form. The card's title already names the spell, so the head says who casts it and at what level, never the spell
// again. F: the head and the rows are the log's own (FormF.tsx ActionHead, TargetRows), the player's save card too.
// ============================================

import type { ReactNode } from 'react';
import type { CardDraft } from '@/components/campaign/combat/CombatCards';
import { What, Who } from '@/components/ui/FeedLine';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import Tooltip from '@/components/ui/Tooltip';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { combatColumns, combatEventRows, type CombatEventHead, type RowCreature } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { ActionHead, attackFacts, DeedDice, figureVars, saveFacts, TargetRows, typeWord } from './FormF';
import { Token } from './FormN';
import { outcomeLook, YourSave } from './outcome';
import { RollVs } from './parts';
import Press from './Press';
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

const facts = (head: CombatEventHead, event: CombatEventSent) => ({ ac: event.targets.length === 1 && typeof event.targets[0].ac === 'number' ? event.targets[0].ac : null, attack: head.against?.kind === 'ac' && head.roll });

const formL: CardDraft = {
  head: (event, note): ReactNode => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    const { ac, attack } = facts(head, event);
    return (
      <div style={cardVars(event)} className={WORDS_LINE}>
        <DeedHead ring={<Ring creature={head.actor} />} title={<Doing head={head} />}>
          <DeedLines facts={attack ? <RollVs total={attack.total} against={{ label: 'AC', value: ac }} word="to hit" mode={attack.mode} /> : againstDc(head)} rolled={head.damage && rolledAmount(head.damage, rows)} waiting={event.stage === 'rolled'} />
          {note && <div className="row-line text-sm">{note}</div>}
        </DeedHead>
      </div>
    );
  },
  rows: (event, actionOf) => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    return (
      <div style={cardVars(event)} className={cn(WORDS_LINE, '@container pt-1')}>
        <Targets rows={rows} ruled stage={head.stage} parts={head.damage?.parts ?? []} ringOf={(row) => <Ring creature={row.creature} />} rolls={[]} attack={head.against?.kind === 'ac'} actionOf={actionOf} />
      </div>
    );
  },
};

/** The measures of a card in form F, the longest number of its head and rows and what stands under the head's number. */
const varsF = (event: CombatEventSent, own = false) => {
  const { head, rows } = combatEventRows(event, { viewerIsGm: true });
  const parts = head.damage?.parts ?? [];
  const types = parts.filter((p) => p.type).length;
  return figureVars(Math.max(2, ...[event.damage?.total ?? 0, ...event.targets.map((t) => t.damage?.amount ?? 0)].map((n) => String(n).length)), rows, own, true, typeWord(parts, false) ?? '', types > 1 ? types : 0);
};

/** "Maren casts | 3rd level": the log's first line with who acts in place of the spell; `named`: the title does not name the spell, so the line does. */
function deedF({ actor, spell, against, weapon }: CombatEventHead, named: boolean): ReactNode[] {
  const who = actor && <Who>{actor.realName ?? actor.name}</Who>;
  if (spell) return [<span key="what">{who}<span className="text-ink-secondary">{who ? ' casts' : 'Cast'}</span>{' '}<Tooltip content={`${spell.name}.`} tap pointer className={cn('mr-1.5 ml-0.5', ICON_ON_CAPS_16)}><CastSymbol name={spell.name} className="block size-4 text-brand-ink" /></Tooltip>{named && <What>{spell.name}</What>}</span>, spell.level];
  if (against?.kind === 'ac') return [<span key="what">{who}<span className="text-ink-secondary"> attacks</span></span>, weapon && <span className="text-base text-ink"><What>{weapon.name}</What></span>];
  return [<span key="what">{who}<span className="text-ink-secondary">{who ? ' asks for a saving throw' : 'A saving throw is asked'}</span></span>];
}

const formF = (rolls: readonly DiceRolledEvent[]): CardDraft => {
  const headOf = (event: CombatEventSent, note: ReactNode, named = false) => {
    const { head, rows } = combatEventRows(event, { viewerIsGm: true });
    const { ac, attack } = facts(head, event);
    const damage = head.damage && { ...head.damage, heal: false, roll: rolls.find((r) => r.id === head.damage?.rollId) ?? null };
    const line = (open?: boolean) => (
      <ActionHead ring={<Ring creature={head.actor} />} deed={deedF(head, named)} facts={attack ? attackFacts(attack.total, ac, attack.mode) : saveFacts(head)} note={note} rolled={damage && { ...damage, applied: true }} open={open} />
    );
    return (
      <div style={varsF(event)} className={WORDS_LINE} data-rows={rows.length}>
        {damage?.roll ? <Press label={`${head.actor?.name ?? ''}, the damage`} always={false} /* Room for the hover fill, as a log's entry has it; the head stays where it is. */ className="-my-3 py-3">{(open) => <>{line(open)}{open && <div className="pt-4 pl-[calc(var(--row-ring)+var(--row-lead-gap))]"><DeedDice roll={null} rollKind="damage" rolled={damage} event={{ event, rolls }} /></div>}</>}</Press> : line()}
        {/* The head's hairline, as in every entry of the log: 16 px of ink above and below (the card's own gaps below it are taken off again). */}
        {rows.length > 0 && <div data-head-rule="" className="mt-4 -mb-2 border-t border-ink/12" />}
      </div>
    );
  };
  return {
    head: headOf,
    rows: (event, actionOf) => {
      const { head, rows } = combatEventRows(event, { viewerIsGm: true });
      return (
        <div style={varsF(event)} className={cn(WORDS_LINE, '@container pt-1')}>
          <TargetRows rows={rows} stage={head.stage} rolled={head.damage} rolls={rolls} attack={head.against?.kind === 'ac'} ringOf={(row) => <Ring creature={row.creature} />} actionOf={actionOf} />
        </div>
      );
    },
    own: {
      head: (event, note) => headOf(event, note, true),
      row: (event, tokenId, line) => (
        <div style={varsF(event, true)} className={cn(WORDS_LINE, '@container')}>
          <TargetRows rows={combatEventRows(event).rows.filter((r) => r.creature.tokenId === tokenId)} stage={event.stage} rolled={null} rolls={[]} attack={false} ringOf={(row) => <Ring creature={row.creature} />}
            own={{ word: <YourSave look={outcomeLook()} />, line }} />
        </div>
      ),
    },
  };
};

/** `lines`: form L; else F, whose head and rows open to the dice of `rolls`. */
export const cardDraft = (lines: boolean, rolls: readonly DiceRolledEvent[] = []): CardDraft => (lines ? formL : formF(rolls));
