// Added for Mistwarden on 2026-12-20.
// ============================================
// What a d20 test is made of, as the roll menu shows it (rules §5): the roll's own element first (a skill, a save), then each part with its
// symbol and amount, then what the roll's features say that the dice do not count ("[feature] Reliable Talent | [d20] at least 10").
// The sheet puts the parts on the row that opens the menu (useSheetRolls rollTarget, `data-roll-parts`); the menu reads them back.
// The sentence of the same numbers stays the menu's accessible text.
// ============================================

import { Hint } from '@/components/ui/Block';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import { DieIcon } from '@/components/ui/DieButton';
import TermParts, { PartsLine, TermName, TermPart } from '@/components/ui/TermParts';
import { termsText } from '@/utils/breakdownText';
import { cn } from '@/utils/cn';
import type { RollNote } from '@/utils/rules/effects/evaluate';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';

export interface RollWorkings {
  /** The roll's own element: the skill or the save, its symbol and name without an amount. */
  lead?: BreakdownTerm;
  terms: BreakdownTerm[];
  notes: RollNote[];
  /** Lines the table spends by hand (a granted die, an extra d20): plain sentences. */
  hints: string[];
  /** Under a number typed by hand: what it would be untouched, a second line ("Worked out | [int] INT +2"). */
  worked?: BreakdownTerm;
}

/** The attribute value a row carries, and its reading back; a value that is not workings gives undefined. */
export const workingsAttribute = (workings: RollWorkings): string => JSON.stringify(workings);
export function readWorkings(text: string | undefined): RollWorkings | undefined {
  if (!text) return undefined;
  try {
    const value = JSON.parse(text) as Partial<RollWorkings>;
    return Array.isArray(value.terms) && Array.isArray(value.notes) ? { lead: value.lead, terms: value.terms, notes: value.notes, hints: value.hints ?? [], worked: value.worked } : undefined;
  } catch {
    return undefined;
  }
}

/** The whole breakdown as sentences, for a reader who sees no card. */
export const workingsText = ({ lead, terms, worked, notes, hints }: RollWorkings): string => [
  [lead?.label, termsText(terms)].filter(Boolean).join(': '),
  worked && `Worked out: ${termsText([worked])}`,
  ...notes.map((note) => `${note.term.label} ${note.text}`),
  ...hints,
].flatMap((line) => (line ? [`${line.replace(/\.$/, '')}.`] : [])).join(' ');

export function RollWorkingsView({ workings: { lead, terms, notes, hints, worked } }: { workings: RollWorkings }) {
  return (
    <div data-roll-workings className="flex flex-col gap-3 lining-nums tabular-nums">
      {(terms.length > 0 || lead) && <TermParts terms={terms} before={lead ? <TermName term={lead} /> : undefined} />}
      {worked && <PartsLine spoken parts={[<span key="label" className="text-ink-secondary">Worked out</span>, <TermPart key="term" term={worked} />]} />}
      {notes.map((note, i) => (
        <PartsLine key={i} parts={[
          <TermName key="term" term={note.term} />,
          <span key="text" className="whitespace-nowrap">{note.die && <DieIcon face={note.die} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />}{note.text}</span>,
        ]} />
      ))}
      {hints.length > 0 && <Hint>{hints.join(' ')}</Hint>}
    </div>
  );
}
