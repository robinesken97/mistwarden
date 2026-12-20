// Added for Mistwarden on 2026-12-20.
// ============================================
// What a target's row says of its save, check or attack, in the three looks the owner is to choose from (20.12., ?outcome=W|K|S of /dev/log-neu
// and /dev/target-pick; default W). Form F and the cards of its draft only: L, N and B keep the words of parts.tsx outcomeOf.
//   W  the words as the live log has them: Success / Fail, Hit / Miss, Critical hit
//   K  short words: Pass / Fail, Hit / Miss, Crit
//   S  symbols in the outcome's colours, 20 px: a check and a cross (a save: the shield of the saving throw with the check or the cross), a
//      critical one with a small spark. The word is the symbol's accessible name and its tooltip. ?saves=plain: a plain check and cross there too.
// Waiting, the DM's call, Healed and the player's own "Your save" are no outcomes of a roll but need an answer in every look: a clock, a raised hand, a heart, a shield with a mark.
// ============================================

import type { ReactNode } from 'react';
import { Check, Clock, Hand, ShieldAlert, ShieldCheck, ShieldX, Sparkle, X, type LucideIcon } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/utils/cn';
import type { CombatTargetRow } from '@/utils/combatEventRows';
import { CAP, outcomeOf } from './parts';

export type OutcomeLook = 'W' | 'K' | 'S';
const search = () => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
export const outcomeLook = (): OutcomeLook => { const v = search().get('outcome'); return v === 'K' || v === 'S' ? v : 'W'; };
/** ?cell=E|O (round 11b): what stands right of the damage column's hairline where a target has no number. E: the effect (a dash, the condition). O: the outcome itself (default). */
export type CellLook = 'E' | 'O';
export const cellLook = (): CellLook => (search().get('cell') === 'E' ? 'E' : 'O');
const savesPlain = () => search().get('saves') === 'plain';

interface Out { word: string; short: string; ink: string; icon: LucideIcon; crit: boolean }

/** A row's outcome in all its looks; null where it has none yet. */
export function outcomeFor(row: CombatTargetRow): Out | null {
  const w = outcomeOf({ kind: row.heal ? 'heal' : 'cast' }, row);
  if (!w) return null;
  const save = row.outcome === 'success' || row.outcome === 'fail';
  const good = row.outcome === 'hit' || row.outcome === 'success';
  if (row.state === 'waiting') return { ...w, short: 'Wait', icon: Clock, crit: false };
  if (row.state === 'gmCall') return { ...w, short: 'DM', icon: Hand, crit: false };
  // Healed says nothing the amount (a heart, the number, "healing") does not say: no outcome.
  if (row.heal) return null;
  const crit = row.critical === true;
  const short = crit ? (good ? 'Crit' : `Crit ${save ? 'fail' : 'miss'}`) : save ? (good ? 'Pass' : 'Fail') : good ? 'Hit' : 'Miss';
  const icon = save && !savesPlain() ? (good ? ShieldCheck : ShieldX) : good ? Check : X;
  return { ...w, short, icon, crit };
}

/**
 * The longest word of this look in the list, a critical word apart (it only ever stands in a row of its own and widens that row's cell): the outcome column is
 * laid as wide as it, so it runs straight through the whole log, and as narrow as that, the room goes to the names. None for symbols.
 */
export function widestOutcome(look: OutcomeLook, rows: readonly CombatTargetRow[], own = false): string {
  if (look === 'S') return '';
  const words = [look === 'W' ? 'Success' : 'Pass', ...(own ? ['Your save'] : []), ...rows.flatMap((r) => { const o = outcomeFor(r); return o && !o.crit ? [look === 'W' ? o.word : o.short] : []; })];
  return words.reduce((a, b) => (b.length > a.length ? b : a));
}

const WORD = cn('text-sm leading-5 font-bold whitespace-nowrap', CAP);

/** A finger's 44 px around a symbol, laid over its neighbours' air, so the row does not move (the tooltip's wrapper is `relative`). */
export const TAP_AREA = 'after:absolute after:top-1/2 after:left-1/2 after:h-11 after:w-11 after:-translate-1/2 after:content-[""]';

/** One symbol of the S look: its name for the screen reader and the tooltip. */
export function OutcomeSymbol({ icon: Icon, name, ink, crit = false }: { icon: LucideIcon; name: string; ink: string; crit?: boolean }) {
  return (
    <Tooltip content={`${name}.`} tap pointer className={TAP_AREA}>
      <span role="img" aria-label={name} data-outcome="" data-look="S" className={cn('relative inline-grid size-5 place-items-center', ink)}>
        <Icon aria-hidden="true" strokeWidth={1.6} className="size-5" />
        {crit && <Sparkle aria-hidden="true" strokeWidth={0} className="absolute -top-1 -right-1 size-3 fill-current" />}
      </span>
    </Tooltip>
  );
}

/** The cell's content for a row: null where it has no outcome. */
export function OutcomeMark({ row, look }: { row: CombatTargetRow; look: OutcomeLook }): ReactNode {
  const o = outcomeFor(row);
  if (!o) return null;
  if (look === 'S') return <OutcomeSymbol icon={o.icon} name={o.word} ink={o.ink} crit={o.crit} />;
  return <span data-outcome="" className={cn(WORD, o.ink)}>{look === 'K' ? o.short : o.word}</span>;
}

/** The player's own "Your save", where the roll is still to be made. */
export function YourSave({ look }: { look: OutcomeLook }) {
  if (look === 'S') return <OutcomeSymbol icon={ShieldAlert} name="Your save" ink="text-warning-ink" />;
  return <span data-outcome="yours" className={cn(WORD, 'text-warning-ink')}>Your save</span>;
}
