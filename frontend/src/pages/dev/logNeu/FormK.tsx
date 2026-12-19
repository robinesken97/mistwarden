// Added for Mistwarden on 2026-12-19.
// ============================================
// Form K, the smallest change: today's entries (EventLog's and DiceResult's own parts), and of them only the attack is put right. Its head
// carries the attacker's d20, dice and total with the weapon's name; the target's row keeps the outcome and the damage and is always there,
// on a miss too. The other entries are the live ones, without the name and the time that the turn's head says.
// ============================================

import type { CSSProperties } from 'react';
import { Shield, Sword } from 'lucide-react';
import EventEntry, { COLUMN_GRID, d20Parts, DamageOnLine, DiceLines, ENTRY, GroupSpine, Name, Outcome, Parts, Ring } from '@/components/campaign/combat/EventLog';
import DiceResult, { Formula, ModeMark, RESULT_COLUMN, stamp, TIME_LINE, TotalOnLine } from '@/components/campaign/DiceResult';
import StateIcon from '@/components/ui/StateIcon';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { What } from '@/components/ui/FeedLine';
import { cn } from '@/utils/cn';
import { eventDamageDice, type CombatColumns } from '@/utils/combatEventRows';
import { damageByType } from '@/utils/rules/effects/damageParts';
import type { Act } from './model';
import { CAP } from './parts';

/** A head without its name line (the turn's head says it): the line is empty then, and the next one starts the text. */
const NO_NAME = '[&_[data-log-entry=head]_.row-title:has(>span:empty)]:hidden [&_[data-log-entry=head]_.row-title:has(>span:empty)+.row-line]:mt-0';

export function EntryK({ act, columns, widths, viewerIsGm }: { act: Act; columns: CombatColumns; widths: CSSProperties; viewerIsGm: boolean }) {
  const { item } = act;
  // A heal's event does not exist today, so it stays the roll it is.
  const loose = item.kind === 'roll' ? item.roll : act.kind === 'heal' ? item.rolls[0] : null;
  if (loose) {
    return (
      // A secret roll keeps its name line: its Secret mark stands there.
      <div data-entry={act.key} data-row="" className={cn(act.own && !act.secret && '[&_[data-dice-line=name]]:hidden [&_[data-dice-line=what]]:mt-0')}>
        {[loose, act.noTarget ? act.rolled?.roll : null].map((roll) => roll && <DiceResult key={roll.id} roll={roll} isCurrentUser={false} rollerIsGM={false} dense damageByType={damageByType(roll)} onResultColumn />)}
      </div>
    );
  }
  if (item.kind !== 'event') return null;
  if (act.kind === 'attack' && act.head) return <div data-entry={act.key} data-row="" style={widths}><Attack act={act} /></div>;
  return (
    <div data-entry={act.key} className={cn(act.own && NO_NAME)}>
      <EventEntry event={act.own ? { ...item.event, actor: null } : item.event} rolls={item.rolls} columns={columns} viewerIsGm={viewerIsGm} time={!act.own} />
    </div>
  );
}

function Attack({ act }: { act: Act }) {
  const event = act.item.kind === 'event' ? act.item.event : null;
  const [row] = act.rows;
  const d20 = d20Parts(act.head!.roll, act.item.kind === 'event' ? act.item.rolls : [], 'attack');
  const dice = event && act.item.kind === 'event' ? eventDamageDice(event, act.item.rolls) : null;
  const type = act.rolled?.parts.length === 1 ? act.rolled.parts[0].type ?? null : null;
  const down = row.consequences.some((c) => c.kind === 'down' || c.kind === 'killed');
  return (
    <>
      <div data-log-entry="head" className={cn('row row-lead', ENTRY)}>
        <Ring down><Sword className="size-5 text-brand-ink" aria-hidden="true" /></Ring>
        <div className="row-text">
          {!act.own && <div className="row-title text-base"><span className={CAP}><Name creature={act.who} /><span className={cn('ml-2 text-sm font-normal whitespace-nowrap text-ink-muted', TIME_LINE)}>{stamp(act.time)}</span></span></div>}
          <div className={cn('row-line text-base', act.own && 'mt-0!')}>attacks with <span className="whitespace-nowrap"><Sword aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-4 text-ink', ICON_ON_CAPS_16)} /><What>{act.what}</What>{d20.mode && <>{' '}<ModeMark mode={d20.mode} /></>}</span></div>
          <div className="mt-(--row-l2)">{d20.dice}</div>
          {dice && (
            <>
              <div className="mt-(--row-l2)"><DiceLines dice={dice} lineGrid={false} /></div>
              <div className="row-line text-sm"><Formula text={dice.formula} types={dice.types} /></div>
            </>
          )}
        </div>
        <span className="row-trail"><span className={RESULT_COLUMN}><TotalOnLine centre>{act.total}</TotalOnLine></span></span>
      </div>
      <div data-log-entry="target" data-target={row.key} className={cn('row row-lead relative', ENTRY)} style={COLUMN_GRID}>
        <GroupSpine flush />
        <Ring><Shield className="size-5 text-accent-ink" aria-hidden="true" /></Ring>
        <div className="row-text ml-1.5">
          <div className="row-title text-base"><span className={CAP}><Name creature={row.creature} /></span></div>
          {(row.ac !== null || down) && <div className="row-line text-sm"><Parts parts={[...(row.ac !== null ? [`AC ${row.ac}`] : []), ...(down ? [<span key="down" className="font-bold text-danger-ink"><StateIcon name="unconscious" size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_16)} />Down</span>] : [])]} /></div>}
        </div>
        {row.damage?.amount != null ? <div className="flex w-(--dmg-col) flex-col items-center justify-center self-stretch"><DamageOnLine damage={row.damage} type={type} /></div> : <div aria-hidden="true" />}
        <span className="row-trail"><span className={RESULT_COLUMN}><Outcome row={row} /></span></span>
      </div>
    </>
  );
}
