// Added for Mistwarden on 2026-12-20.
// ============================================
// Where an attack's numbers come from, as parts on ONE line (rules §5): "To hit | STR +3 | Not proficient | Magic weapon +1 | Bless +1d4".
// The order is the one that comes up most: the ability, proficiency (or "Not proficient" in its place), the weapon's own bonus, every
// other bonus, then the dice an effect adds, which are rolled apart from the sum. For damage the line starts with the damage type, then the die.
// The fixed parts add up to the number on the row (attackParts.test.tsx). The parts are the row's own: what the options and riders the player
// has switched on add is in them, what is off stands in the "Can be added" row of the weapon.
// ============================================

import type { ReactNode } from 'react';
import { DIE_GLYPHS, DieIcon } from '@/components/ui/DieButton';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import TermParts, { PartsLine, TermName } from '@/components/ui/TermParts';
import { NOT_PROFICIENT } from '@/utils/breakdownText';
import { damageRiderOptions } from '@/utils/featureBlocks';
import { featureSourceOf } from '@/utils/termElement';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { cn } from '@/utils/cn';
import { canSneakAttack, critExpression, type DerivedAttack } from '@/utils/rules/effects';
import type { BreakdownTerm } from '@/utils/rules/fifthEdition';

/** Dice an effect or a rider adds to a roll: no number, so no term ("Bless +1d4"). */
export interface ExtraDice { label: string; dice: string }

/** One value of the attack: what it starts with, the terms that add up to it, and the dice an effect adds on top. */
export interface WorkGroup { terms: BreakdownTerm[]; dice: ExtraDice[]; /** Tooltips by part label: where a part comes from. */ tips?: Record<string, string> }

const diceOf = (roll: string) => /^\d*d\d+/i.exec(roll)?.[0];
const faceOf = (dice: string) => Number(/d(\d+)/i.exec(dice)?.[1]);
const signed = (dice: string) => (dice.startsWith('-') || dice.startsWith('+') ? dice : `+${dice}`);

/** A feature or a spell as a term: a class feature stands with its class's symbol, a running spell with its own. */
const elementTerm = (label: string, amount = 0): BreakdownTerm => {
  const key = featureSourceOf(label);
  return key ? { label, amount, kind: 'feature', key } : { label, amount, kind: 'spell' };
};

/** What an option the player switched on adds to the number (Great Weapon Master: -5 to hit, +10 damage), as a part of it. */
export const optionTerm = (name: string, amount: number): BreakdownTerm => elementTerm(name, amount);

/**
 * The to-hit terms in the order they come up. A weapon the character is not proficient with has "Not proficient" in the place of the
 * proficiency bonus, right after the ability. `options` are the terms of what is switched on.
 */
export function toHitTerms(a: Pick<DerivedAttack, 'toHit' | 'proficient'>, options: readonly BreakdownTerm[] = []): BreakdownTerm[] {
  const terms = [...a.toHit.terms];
  if (!a.proficient) terms.splice(terms.findIndex((t) => t.kind === 'ability') + 1, 0, { label: NOT_PROFICIENT, amount: 0, kind: 'proficiency' });
  return [...terms, ...options];
}

/** The die of a damage roll ("1d8" of "1d8+3") as its first term, with its symbol. Empty where the roll has no die (an unarmed strike's flat 4). */
function dieTerm(roll: string): BreakdownTerm[] {
  const dice = diceOf(roll);
  return dice && faceOf(dice) in DIE_GLYPHS ? [{ label: dice, amount: 0, kind: 'die', key: String(faceOf(dice)) }] : [];
}

/**
 * A damage line's terms: the roll's die, then what the flat part is made of, then what the switched-on options add. A weapon with no die
 * (an unarmed strike) starts with its flat number, written without a plus.
 */
export function damageTerms(roll: string, flat: readonly BreakdownTerm[], options: readonly BreakdownTerm[] = []): BreakdownTerm[] {
  const die = dieTerm(roll);
  const base = die.length === 0 && flat[0] ? [{ kind: 'item' as const, key: 'weapon', ...flat[0], base: true as const }, ...flat.slice(1)] : flat;
  return [...die, ...base, ...options];
}

/** What the fixed terms add up to: the numbers of the row. A die counts for none. */
export const termsTotal = (terms: readonly BreakdownTerm[]) => terms.reduce((sum, t) => sum + (t.kind === 'die' ? 0 : t.amount), 0);

/** The dice a rider that is switched on adds ("Hunter's Mark +1d6"), as the damage line writes them: after a critical hit every die twice. */
export const riderDiceOf = (riders: ReadonlyArray<{ name: string; damage: unknown }>, critical = false): ExtraDice[] => riders.flatMap((r) => {
  const expression = (r.damage as { expression?: string } | undefined)?.expression;
  return expression ? [{ label: r.name, dice: critical ? `+${critExpression(expression.slice(1))}` : signed(expression) }] : [];
});

/** Where the weapon's die comes from where it is not the SRD table's, said in the die part's tooltip. */
export function dieTips(a: Pick<DerivedAttack, 'dieFrom' | 'source' | 'derivedFrom'>, roll: string): Record<string, string> | undefined {
  const dice = diceOf(roll);
  const from = a.dieFrom ?? (a.source === 'library' ? 'the Item Library' : a.source === 'feature' ? a.derivedFrom.feature : undefined);
  return dice && from && faceOf(dice) in DIE_GLYPHS ? { [dice]: `Die from ${from}.` } : undefined;
}

/** The class features the sheet lists whose dice the damage roll's menu adds (Sneak Attack): never in a row's number. */
export const menuRiders = (sheet?: FifthEditionCharacterData) => (sheet ? damageRiderOptions(sheet as never).filter((o) => 'expression' in o.damage) : []);

/**
 * The dice that can come on top of this weapon's damage and are in no number, once per weapon: a feature the roll menu adds where the weapon
 * allows it (Sneak Attack needs a finesse or a ranged weapon), then a rider that is switched off (Hunter's Mark).
 */
export function addableDice(a: Pick<DerivedAttack, 'properties' | 'range' | 'riders'>, isOn: (rider: DerivedAttack['riders'][number]) => boolean, sheet?: FifthEditionCharacterData): ExtraDice[] {
  const bare = (expression: string) => expression.replace(/^[+-]/, '');
  return [
    ...menuRiders(sheet).filter((o) => o.name !== 'Sneak Attack' || canSneakAttack(a)).map((o) => ({ label: o.name, dice: bare('expression' in o.damage ? o.damage.expression : '') })),
    ...a.riders.filter((r) => !isOn(r) && 'expression' in r.damage).map((r) => ({ label: r.name, dice: bare('expression' in r.damage ? r.damage.expression : '') })),
  ];
}

/** Dice an effect adds, as one part: its name with its symbol, then the dice with theirs. */
function DicePart({ extra, bare }: { extra: ExtraDice; /** No sign: the dice are named, not added ('Sneak Attack 6d6'). */ bare?: boolean }) {
  const sign = extra.dice.startsWith('-') ? '\u2212' : '+';
  const dice = extra.dice.replace(/^[+-]/, '');
  const face = faceOf(dice);
  return (
    <span className="whitespace-nowrap">
      <TermName term={elementTerm(extra.label)} />{' '}
      <span className="font-semibold text-ink lining-nums tabular-nums">
        {bare ? null : sign}{face in DIE_GLYPHS && <DieIcon face={face as keyof typeof DIE_GLYPHS} size={14} className={cn(bare ? 'mr-1' : 'mx-1', 'inline-block', ICON_ON_CAPS_14)} />}{dice}
      </span>
    </span>
  );
}

/**
 * The group as one line of parts: `lead` first (what it is: "To hit", the damage type), the fixed terms that add up to the row's number, then the
 * dice an effect adds. Whole parts wrap where the line has no room.
 */
export function Parts({ group, lead, center }: { group: WorkGroup; lead?: ReactNode; center?: boolean }) {
  return <TermParts terms={group.terms} before={lead} after={group.dice.map((d) => <DicePart key={d.label} extra={d} />)} center={center} tips={group.tips} />;
}

/**
 * "Can be added" muted, then each extra as a part with its symbol and dice: a row of the weapon after its last damage row (opened).
 * The label is a column of its own (its hairline stands beside it), so a wrapped line starts under the first extra, not under the label.
 */
export function AddableLine({ extras }: { extras: readonly ExtraDice[] }) {
  // Under 16.5 rem the label and the widest extra do not fit side by side: the extras go under the label, no hairline.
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
