// Added for Mistwarden on 2026-12-20.
// ============================================
// Where an attack's numbers come from, as parts on ONE line (rules §5): "To hit | STR +3 | Not proficient | Magic weapon +1 | Bless +1d4".
// The order is the one that comes up most: the ability, proficiency (or "Not proficient" in its place), the weapon's own bonus, every
// other bonus, then the dice an effect adds, which are rolled apart from the sum. For damage the line starts with the damage type, then the die.
// The fixed parts add up to the number on the row (attackParts.test.tsx). The parts are the row's own: what the options and riders the player
// has switched on add is in them, what is off stands in the weapon's "Can be added" block (AttacksList).
// ============================================

import type { ReactNode } from 'react';
import DiceTerm from '@/components/ui/DiceTerm';
import TermParts, { TermName } from '@/components/ui/TermParts';
import { NOT_PROFICIENT } from '@/utils/breakdownText';
import { damageRiderOptions } from '@/utils/featureBlocks';
import { featureSourceOf, type ItemKindSymbol } from '@/utils/termElement';
import type { FifthEditionCharacterData, FifthEditionSpell } from '@/types/game-systems/fifthEdition';
import { cn } from '@/utils/cn';
import { UNARMED_STRIKE, attackFits, canSneakAttack, srdWeaponByName, collectModifiers, countsForWeapon, markedWeapons, critExpression, ridersOf, type AttackTarget, type DamageType, type DerivedAttack } from '@/utils/rules/effects';
import { baseFeatureName } from '@/utils/rules/effects/srdFeatures';
import { spellKey, srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { fifthEditionPreparedMax, isPrepared, type BreakdownTerm } from '@/utils/rules/fifthEdition';

/** Dice an effect or a rider adds to a roll: no number, so no term ("Bless +1d4"). */
export interface ExtraDice { label: string; dice: string; type?: string | null }

/** One value of the attack: what it starts with, the terms that add up to it, and the dice an effect adds on top. */
export interface WorkGroup { terms: BreakdownTerm[]; dice: ExtraDice[]; /** Tooltips by part label: where a part comes from. */ tips?: Record<string, string> }

const diceOf = (roll: string) => /^\d*d\d+/i.exec(roll)?.[0];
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

/** The die of a damage roll ("1d8" of "1d8+3") as its first term. Empty where the roll has no die (an unarmed strike's flat 4). */
function dieTerm(roll: string, type?: string): BreakdownTerm[] {
  const dice = diceOf(roll);
  return dice ? [{ label: dice, amount: 0, kind: 'die', key: type }] : [];
}

/**
 * A damage line's terms: the roll's die, then what the flat part is made of, then what the switched-on options add. A weapon with no die
 * (an unarmed strike) starts with its flat number, written without a plus; `symbol` is that weapon's (a blowgun's bow).
 * `type`: the damage type whose symbol stands behind the die.
 */
export function damageTerms(roll: string, flat: readonly BreakdownTerm[], options: readonly BreakdownTerm[] = [], symbol: ItemKindSymbol = 'weapon', type?: string): BreakdownTerm[] {
  const die = dieTerm(roll, type);
  const base = die.length === 0 && flat[0] ? [{ kind: 'item' as const, key: symbol, ...flat[0], base: true as const }, ...flat.slice(1)] : flat;
  return [...die, ...base, ...options];
}

/** What the fixed terms add up to: the numbers of the row. A die counts for none. */
export const termsTotal = (terms: readonly BreakdownTerm[]) => terms.reduce((sum, t) => sum + (t.kind === 'die' ? 0 : t.amount), 0);

/** The dice a rider that is switched on adds ("Hunter's Mark +1d6"), as the damage line writes them: after a critical hit every die twice. */
export const riderDiceOf = (riders: ReadonlyArray<{ name: string; damage: unknown }>, critical = false): ExtraDice[] => riders.flatMap((r) => {
  const { expression, type } = (r.damage as { expression?: string; type?: string } | undefined) ?? {};
  return expression ? [{ label: r.name, dice: critical ? `+${critExpression(expression.slice(1))}` : signed(expression), type }] : [];
});

/** Where the weapon's die comes from where it is not the SRD table's, said in the die part's tooltip. */
export function dieTips(a: Pick<DerivedAttack, 'dieFrom' | 'source' | 'derivedFrom'>, roll: string): Record<string, string> | undefined {
  const dice = diceOf(roll);
  const from = a.dieFrom ?? (a.source === 'library' ? 'the Item Library' : a.source === 'feature' ? a.derivedFrom.feature : undefined);
  return dice && from ? { [dice]: `Die from ${from}.` } : undefined;
}

/** The class features the sheet lists whose dice the damage roll's menu adds (Sneak Attack): never in a row's number. A smite without a slot left stays, to say so. */
export const menuRiders = (sheet?: FifthEditionCharacterData) => (sheet ? damageRiderOptions(sheet as never).filter((o) => 'expression' in o.damage || o.rider.slot) : []);

/**
 * The class features the roll menu adds that this weapon allows: one row each in the weapon's "Can be added" block. SRD 5.1: Sneak Attack needs a
 * finesse or a ranged weapon, Divine Smite and Improved Divine Smite a melee weapon (a thrown one's row is its melee attack; an unarmed strike is no weapon),
 * Rage a melee weapon attack made with Strength. By the base name, so "Sneak Attack (2d6)" is Sneak Attack.
 */
export const addableRiders = (a: Pick<DerivedAttack, 'name' | 'properties' | 'range' | 'riders' | 'ability'> & Partial<Pick<DerivedAttack, 'derivedFrom'>>, sheet?: FifthEditionCharacterData) => menuRiders(sheet).filter((o, i, all) => {
  const name = baseFeatureName(o.name);
  // A feature the sheet lists twice adds its dice once.
  return all.findIndex((x) => baseFeatureName(x.name) === name) === i && countsForWeapon(o.rider.onWeapon, a.derivedFrom?.inventoryIndex, markedWeapons(sheet)) && (name !== 'sneak attack' || canSneakAttack(a)) && (!name.endsWith('divine smite') || (attackFits(a, 'melee') && a.name !== UNARMED_STRIKE)) && (name !== 'rage' || attackFits(a, 'strengthMelee'));
});

/** A typed or stored attack named as an SRD weapon offers riders as that weapon does, by its properties and never by the typed range; any other name offers none. */
export const typedWeaponAttack = (name: string) => {
  const weapon = srdWeaponByName(name);
  return weapon && { name, properties: weapon.properties, range: weapon.ranged ? weapon.range!.normal : 5, ability: 'str' as const, riders: [] };
};

/** A spell of the sheet that adds dice to weapon damage while it runs (Divine Favor, Hunter's Mark) and is not running: the "Cast" row of the weapon's block. */
export interface CastableExtra { name: string; /** The sheet's own row of it. */ spell: FifthEditionSpell; /** The dice it adds, without the sign. */ dice: string; type: DamageType | null }

/**
 * The spells the character can cast (a cantrip, a prepared spell, any known spell for a caster that does not prepare) whose effect carries a damage rider,
 * left out where one is `running` (by name). The dice are the rider's as it would be worked out now, against `target`. `edition` as the Spells tab's
 * prepared maximum reads it.
 */
export function castableExtras(sheet: FifthEditionCharacterData | undefined, running: readonly string[], edition?: string, target?: AttackTarget): CastableExtra[] {
  if (!sheet) return [];
  const prepares = fifthEditionPreparedMax(sheet, edition).prepares;
  const names = new Set(running.map(spellKey));
  const seen = new Set<string>();
  return (sheet.spellcasting?.spells ?? []).flatMap((spell) => {
    const key = spell.name && spellKey(spell.name);
    if (!key || seen.has(key) || names.has(key) || !((spell.level ?? 0) === 0 || !prepares || isPrepared(spell))) return [];
    seen.add(key);
    const effect = srdSpellEffect(spell.name);
    const rider = effect && ridersOf(collectModifiers({ sheet, applied: [effect] }), sheet, target).find((r) => r.effectName === effect.name && 'expression' in r.damage);
    return rider && 'expression' in rider.damage ? [{ name: spell.name, spell, dice: rider.damage.expression.replace(/^\+/, ''), type: rider.type }] : [];
  });
}

/** Dice as a figure ("3d6"), `sign` ('+' or the minus sign) before them, a damage `type` behind them. */
export function DiceFigure({ dice, sign, type, size }: { dice: string; sign?: string; type?: string | null; size?: number }) {
  return <DiceTerm groups={[{ expression: `${sign ?? ''}${dice}`, type }]} size={size} />;
}

/** Dice an effect adds, as one part: its name with its symbol, then the dice. */
function DicePart({ extra }: { extra: ExtraDice }) {
  return (
    <span className="whitespace-nowrap">
      <TermName term={elementTerm(extra.label)} />{' '}
      <DiceFigure dice={extra.dice.replace(/^[+-]/, '')} sign={extra.dice.startsWith('-') ? '\u2212' : '+'} type={extra.type} />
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

/** What the attack is as one line of parts (kind, reach or range, properties), the row's second line under its name. */
export function FactsLine({ parts, className }: { parts: ReactNode[]; className?: string }) {
  return (
    <p className={cn('parts-line text-sm', className)}>
      <span className="library-row-parts" aria-hidden="true">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>
    </p>
  );
}
