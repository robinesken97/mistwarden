// DRAFT (pictures only, 20.12.): what a worked-out attack's numbers are made of, as parts with symbols instead of the sentence
// "To hit +6 = Strength +3 + Proficiency +3" (utils/sheetAttacks.ts derivedAttackLines). Two looks of one group of parts:
//   line: one line, a short hairline between the parts   (To hit | STR +3 | Proficiency +3)
//   list: one row per term, its amount in the leading slot, its symbol and name beside it
// Not used by the app: AttacksList reads `autoLook` / `autoForm`, which are off there.

import type { ReactNode } from 'react';
import { Row, RowGroup } from '@/components/ui/Row';
import { Hint } from '@/components/ui/Block';
import { DieIcon } from '@/components/ui/DieButton';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import TermParts, { TermAmount, TermName } from '@/components/ui/TermParts';
import { cn } from '@/utils/cn';
import type { DerivedAttack } from '@/utils/rules/effects';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';
import { DIE_GLYPHS } from '@/components/ui/DieButton';

export type TermForm = 'line' | 'list';

/** Dice an effect or a rider adds to a roll: no number, so no term ("Bless +1d4"). */
export interface ExtraDice { label: string; dice: string }

/** One value of the attack with what it is made of. */
export interface WorkGroup { head: string; total: string; terms: BreakdownTerm[]; dice: ExtraDice[] }

const diceOf = (roll: string) => /^\d*d\d+/i.exec(roll)?.[0];
const faceOf = (dice: string) => Number(/d(\d+)/i.exec(dice)?.[1]);

/** The attack's die as the first term of its damage: "1d6", with its symbol. */
const dieTerm = (roll: string): BreakdownTerm[] => {
  const dice = diceOf(roll);
  return dice && faceOf(dice) in DIE_GLYPHS ? [{ label: dice, amount: 0, kind: 'die', key: String(faceOf(dice)) }] : [];
};

const riderDice = (a: DerivedAttack): ExtraDice[] => a.riders.flatMap((r) => ('expression' in r.damage && r.on ? [{ label: r.name, dice: r.damage.expression }] : []));

export function toHitGroup(a: DerivedAttack): WorkGroup {
  return { head: 'To hit', total: a.attackBonus >= 0 ? `+${a.attackBonus}` : `${a.attackBonus}`, terms: a.toHit.terms, dice: a.toHitDice.map((d) => ({ label: d.label, dice: d.dice.startsWith('-') ? d.dice : `+${d.dice}` })) };
}

/** A damage line of the attack: the roll's die, then what the flat part is made of, then the dice riders add. */
export function damageGroup(a: DerivedAttack, roll = a.damageRoll, head = 'Damage'): WorkGroup {
  return { head, total: roll, terms: [...dieTerm(roll), ...a.damage.terms], dice: riderDice(a) };
}

/** The muted sentences under the to-hit parts: what no part says. */
export const hitNotes = (a: DerivedAttack): string[] => (a.proficient ? [] : ['Not proficient, so no proficiency bonus.']);

/** The muted sentences under the damage parts. */
export function damageNotes(a: DerivedAttack): string[] {
  const from = a.dieFrom ?? (a.source === 'library' ? 'the Item Library' : a.source === 'feature' ? a.derivedFrom.feature : undefined);
  return [...(from ? [`Dice from ${from}.`] : []), ...a.riders.filter((r) => !r.on || !('expression' in r.damage)).map((r) => `${r.name} is not included.`)];
}

/** Every sentence of the attack, for the one line at the end of the whole breakdown. */
export const workNotes = (a: DerivedAttack): string[] => [...hitNotes(a), ...damageNotes(a)];

/** Dice an effect adds, as one part: its name with its symbol, then the dice with theirs. */
function DicePart({ extra }: { extra: ExtraDice }) {
  const sign = extra.dice.startsWith('-') || extra.dice.startsWith('+') ? extra.dice[0] : '+';
  const dice = extra.dice.replace(/^[+-]/, '');
  const face = faceOf(dice);
  return (
    <span className="whitespace-nowrap">
      <TermName term={{ label: extra.label, amount: 0, kind: 'effect' }} />{' '}
      <span className="font-semibold text-ink lining-nums tabular-nums">
        {sign === '-' ? '\u2212' : '+'}{face in DIE_GLYPHS && <DieIcon face={face as keyof typeof DIE_GLYPHS} size={14} className={cn('mx-1 inline-block', ICON_ON_CAPS_14)} />}{dice}
      </span>
    </span>
  );
}

/** The group as one line of parts; `lead` stands first (the value, bold, for a line that has no roll above it). */
export function PartsLine({ group, lead, className }: { group: WorkGroup; lead?: ReactNode; className?: string }) {
  return <TermParts className={className} terms={group.terms} before={lead} after={group.dice.map((d) => <DicePart key={d.label} extra={d} />)} />;
}

/** An amount in the trailing slot: one width for the list, centred on its own line (rules 2, value columns). */
const Amount = ({ children }: { children: ReactNode }) => <span className="inline-grid w-16 place-items-center font-semibold text-ink lining-nums tabular-nums">{children}</span>;

/** The group as rows, one per term, ruled as every list; a die's row names its weapon. */
export function PartsList({ group, weapon, className }: { group: WorkGroup; weapon: string; className?: string }) {
  return (
    <ul className={className} aria-label={`${group.head} ${group.total}`}>
      {group.terms.map((term, i) => (
        <Row as="li" key={`${term.label}-${i}`}
          title={<TermName term={term.kind === 'die' ? { ...term, label: weapon } : term} />}
          trailing={term.kind === 'die' ? <Amount>{term.label}</Amount> : <Amount><TermAmount term={term} /></Amount>} />
      ))}
      {group.dice.map((d) => (
        <Row as="li" key={d.label} title={<TermName term={{ label: d.label, amount: 0, kind: 'effect' }} />}
          trailing={<Amount>{d.dice.startsWith('-') ? d.dice.replace('-', '\u2212') : d.dice}</Amount>} />
      ))}
    </ul>
  );
}

/** A group in the chosen form, with no value of its own (a roll row above it says it); in the line `lead` is what the roll row's second line said before. */
export function Parts({ form, group, weapon, lead, className }: { form: TermForm; group: WorkGroup; weapon: string; lead?: ReactNode; className?: string }) {
  return form === 'line' ? <PartsLine group={group} lead={lead} className={className} /> : <PartsList group={group} weapon={weapon} className={className} />;
}

/** A group with its value as its head (the info window, where no roll row says it). */
export function PartsHeaded({ form, group, weapon }: { form: TermForm; group: WorkGroup; weapon: string }) {
  if (form === 'line') {
    return <PartsLine group={group} lead={<span className="font-semibold text-ink">{group.head} {group.total}</span>} />;
  }
  return <RowGroup as="div" headAs="h4" title={group.head} count={group.total}><PartsList group={group} weapon={weapon} /></RowGroup>;
}

export function WorkNotes({ notes, className }: { notes: string[]; className?: string }) {
  return notes.length > 0 ? <Hint className={className}>{notes.join(' ')}</Hint> : null;
}
