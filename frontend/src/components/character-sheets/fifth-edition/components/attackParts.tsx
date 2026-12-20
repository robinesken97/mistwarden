// DRAFT (pictures only, 20.12.): what a worked-out attack's numbers are made of, as parts with symbols instead of the sentence
// "To hit +6 = Strength +3 + Proficiency +3" (utils/sheetAttacks.ts derivedAttackLines): one line of parts, a short hairline between
// them (To hit | STR +3 | Proficiency +3). The list form of round 2 is dropped.
// Not used by the app: AttacksList reads `autoLook`, which is off there.

import type { ReactNode } from 'react';
import { DIE_GLYPHS, DieIcon } from '@/components/ui/DieButton';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import TermParts, { PartsLine, TermName } from '@/components/ui/TermParts';
import { damageRiderOptions } from '@/utils/featureBlocks';
import { featureSourceOf } from '@/utils/termElement';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { cn } from '@/utils/cn';
import { canSneakAttack, type DerivedAttack } from '@/utils/rules/effects';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';

/** Dice an effect or a rider adds to a roll: no number, so no term ("Bless +1d4"). */
export interface ExtraDice { label: string; dice: string; /** When it is added, in few words (a feature the roll menu adds). */ when?: string }

/** One value of the attack with what it is made of. */
export interface WorkGroup { head: string; total: string; terms: BreakdownTerm[]; dice: ExtraDice[]; /** Tooltips by part label: where a part comes from. */ tips?: Record<string, string> }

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
  const dice = dieTerm(roll);
  const from = a.dieFrom ?? (a.source === 'library' ? 'the Item Library' : a.source === 'feature' ? a.derivedFrom.feature : undefined);
  return { head, total: roll, terms: [...dice, ...a.damage.terms], dice: riderDice(a), ...(from && dice[0] && { tips: { [dice[0].label]: `Die from ${from}.` } }) };
}

/** A note under the parts: a part of its own, no sentence (rules 5): the element with its symbol, then its words. */
export interface PartsNote { term: BreakdownTerm; text: string }

/** What the roll's number leaves out about the attack: no proficiency bonus. */
export const hitNotes = (a: DerivedAttack): PartsNote[] => (a.proficient ? [] : [{ term: { label: 'Not proficient', amount: 0, kind: 'proficiency' }, text: '' }]);

/** A feature or a spell with the word its kind calls for: a class feature stands with its class's symbol, a running spell with its state symbol. */
const elementTerm = (label: string): BreakdownTerm => {
  const key = featureSourceOf(label);
  return key ? { label, amount: 0, kind: 'feature', key } : { label, amount: 0, kind: 'spell' };
};

/** The class features the sheet lists whose dice the damage roll's menu adds (Sneak Attack): never in the row's number. Real: featureBlocks.damageRiderOptions. */
export const menuRiders = (sheet?: FifthEditionCharacterData) => (sheet ? damageRiderOptions(sheet as never).filter((o) => 'expression' in o.damage) : []);

/**
 * The dice that can come on top of this weapon's damage and are not in its number, once per weapon: a feature the roll menu adds where
 * the weapon allows it (Sneak Attack needs a finesse or a ranged weapon), then a rider that is off (Hunter's Mark). A rider that is on stays
 * a part of the number's own line (`riderDice`).
 */
export function addableDice(a: DerivedAttack, sheet?: FifthEditionCharacterData): ExtraDice[] {
  const bare = (expression: string) => expression.replace(/^[+-]/, '');
  return [
    ...menuRiders(sheet).filter((o) => o.name !== 'Sneak Attack' || canSneakAttack(a)).map((o) => ({ label: o.name, dice: bare('expression' in o.damage ? o.damage.expression : '') })),
    ...a.riders.filter((r) => !r.on && 'expression' in r.damage).map((r) => ({ label: r.name, dice: bare('expression' in r.damage ? r.damage.expression : '') })),
  ];
}

/** Dice an effect adds, as one part: its name with its symbol, then the dice with theirs. */
function DicePart({ extra, bare }: { extra: ExtraDice; /** No sign: the dice are named, not added ('Sneak Attack 6d6'). */ bare?: boolean }) {
  const sign = extra.dice.startsWith('-') || extra.dice.startsWith('+') ? extra.dice[0] : '+';
  const dice = extra.dice.replace(/^[+-]/, '');
  const face = faceOf(dice);
  return (
    <span className="whitespace-nowrap">
      <TermName term={elementTerm(extra.label)} />{' '}
      <span className="font-semibold text-ink lining-nums tabular-nums">
        {bare ? null : sign === '-' ? '\u2212' : '+'}{face in DIE_GLYPHS && <DieIcon face={face as keyof typeof DIE_GLYPHS} size={14} className={cn(bare ? 'mr-1' : 'mx-1', 'inline-block', ICON_ON_CAPS_14)} />}{dice}
      </span>
    </span>
  );
}

/**
 * The group as lines of parts: the fixed parts add up to the row's number (`lead` first: what it is, "To hit", the damage type); the
 * dice an effect adds are rolled apart from the sum and stand on a line of their own; the notes name what the number leaves out. It stands
 * in a roll entry's second line, which brings the 12 px above; the lines keep 12 px of ink between them.
 */
export function Parts({ group, lead, notes = [], center }: { group: WorkGroup; lead?: ReactNode; notes?: PartsNote[]; center?: boolean }) {
  const line = <TermParts terms={group.terms} before={lead} center={center} tips={group.tips} />;
  const extras = group.dice.length > 0 && group.dice.map((d) => <PartsLine key={d.label} parts={[<DicePart key="d" extra={d} />, ...(d.when ? [<span key="w" className="whitespace-nowrap text-ink-muted">{d.when}</span>] : [])]} />);
  const said = notes.map((n, i) => <PartsLine key={i} parts={[<span key="t" className="[&_[data-term]]:text-ink-muted"><TermName term={n.term} /></span>, ...(n.text ? [<span key="x" className="whitespace-nowrap text-ink-muted">{n.text}</span>] : [])]} />);
  return !extras && said.length === 0 ? line : <div className="flex flex-col gap-3">{line}{extras}{said}</div>;
}

/**
 * "Can be added" muted, then each extra as a part with its symbol and dice: one row under a weapon's last damage row (opened), or in the damage menu.
 * The label is a column of its own (its hairline stands beside it), so a wrapped line starts under the first extra, not under the label.
 */
export function AddableLine({ extras }: { extras: readonly ExtraDice[] }) {
  // Under 16.5 rem (a roll menu on a phone) the label and the widest extra do not fit side by side: the extras go under the label, no hairline.
  return extras.length === 0 ? null : (
    <div className="@container text-sm">
      <div className="grid gap-x-4 gap-y-3 @min-[16.5rem]:grid-cols-[auto_1fr]">
        <span className="relative whitespace-nowrap text-ink-muted [text-box:trim-both_cap_alphabetic] @min-[16.5rem]:after:absolute @min-[16.5rem]:after:left-[calc(100%+.46875rem)] @min-[16.5rem]:after:top-[calc((1cap-.875rem)/2)] @min-[16.5rem]:after:h-3.5 @min-[16.5rem]:after:w-px @min-[16.5rem]:after:bg-ink/18 @min-[16.5rem]:after:content-['']">Can be added</span>
        <PartsLine parts={extras.map((d) => <DicePart key={d.label} extra={d} bare />)} />
      </div>
    </div>
  );
}

/** What the attack is as one line of parts (kind, reach or range, properties), the row's second line under its name. */
export function FactsLine({ parts, className }: { parts: ReactNode[]; className?: string }) {
  return (
    <p className={cn('parts-line text-sm', className)}>
      <span className="library-row-parts" aria-hidden="true">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>
    </p>
  );
}
