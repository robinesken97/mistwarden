// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What a sheet's features do to the spells it casts (the `spellMod` modifier
 * kind): a modifier added to a damage roll, extra healing, maximised healing
 * dice. Pure, on both sides. Passive: nothing here asks the player for a
 * choice, so where the rules say "one damage roll" the first roll that fits
 * takes it.
 *
 * Rules references, SRD 5.1:
 * - Empowered Evocation (School of Evocation, 10th): the Intelligence modifier
 *   on one damage roll of any wizard evocation spell;
 * - Elemental Affinity (Draconic Bloodline, 6th): the Charisma modifier on one
 *   damage roll of a spell of the damage type of the draconic ancestry;
 * - Disciple of Life (Life Domain, 1st): 2 + the spell's level more hit points
 *   from a spell of 1st level or higher;
 * - Blessed Healer (Life Domain, 6th): the same, to the caster, when the spell
 *   heals another creature;
 * - Supreme Healing (Life Domain, 17th): healing dice are the highest number;
 * - Potent Cantrip (School of Evocation, 6th): half a cantrip's damage on a made save.
 */

import type { BreakdownTerm } from '../fifthEdition';
import { distantRange } from './castingOptions';
import { formulaValue } from './formula';
import type { DamageType, Effect, SpellMod } from './model';
import { sourceTerm, type SourcedModifier } from './evaluate';
import { ancestryDamageType } from './res';
import { baseFeatureName } from './srdFeatures';

/** What the cast says of the spell: its level (the slot's, when cast higher), its school, the class lists it is on, the class it belongs to (spellAbility.ts spellClass: for a character with several casting classes) and its name. */
export interface SpellCastFacts { level: number; school?: string | null; classes?: readonly string[] | null; class?: string; name?: string | null; /** An attack the server rolls: maximised dice stay dice, for a critical hit to double, and the server counts them at their highest (res.ts leastDamageDie). */ attack?: boolean }

const spellModsOf = (mods: readonly SourcedModifier[]) => mods.flatMap(({ source, modifier }) => (modifier.kind === 'spellMod' ? [{ source, mod: modifier.mod }] : []));

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Whether the modifier's school, class list and spell name this spell; a spell that does not say what it is fits none that asks.
 * A spell known to belong to one of several classes is that class's alone, whatever other lists have it.
 */
const fits = (mod: { school?: string; list?: string; cantrip?: true; spell?: string }, cast: SpellCastFacts): boolean =>
  (!mod.cantrip || cast.level === 0) && (!mod.school || (!!cast.school && same(cast.school, mod.school))) && (!mod.list || (cast.class ? [cast.class] : cast.classes ?? []).some((c) => same(c, mod.list!)))
  && (!mod.spell || (!!cast.name && same(cast.name, mod.spell)));

/** The damage type of the sheet's draconic ancestry, read from a listed feature named for it ("Dragon Ancestor (Red)", "Elemental Affinity (Fire)"). */
export function draconicAncestryType(data: unknown): DamageType | undefined {
  const sheet = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const listed = [...(Array.isArray(sheet.featuresAndTraits) ? sheet.featuresAndTraits : []), ...(Array.isArray(sheet.features) ? sheet.features : [])];
  const names = listed.map((f) => (typeof f === 'string' ? f : typeof (f as { name?: unknown })?.name === 'string' ? (f as { name: string }).name : ''));
  const text = names.filter((n) => ['dragon ancestor', 'draconic ancestry', 'elemental affinity'].includes(baseFeatureName(n))).map((n) => /\(([^)]*)\)\s*$/.exec(n)?.[1] ?? '').join(' ');
  return text ? ancestryDamageType(text) : undefined;
}

/** `amount` more on a dice expression, folded into its flat part: "8d6" +3 → "8d6+3", "2d4+1" +3 → "2d4+4". */
export function addFlat(expression: string, amount: number): string {
  const m = /^(.*d\d+)([+-]\d+)?$/i.exec(expression.replace(/\s+/g, ''));
  if (!m) return `${expression}${amount >= 0 ? '+' : ''}${amount}`;
  const total = Number(m[2] ?? 0) + amount;
  return total === 0 ? m[1] : `${m[1]}${total > 0 ? '+' : ''}${total}`;
}

/** Dice more on a dice expression, before its flat part, so that a critical hit doubles them too: "8d6+3" and "1d8" → "8d6+1d8+3". */
export function addDice(expression: string, dice: string): string {
  const m = /^(.*d\d+)([+-]\d+)?$/i.exec(expression.replace(/\s+/g, ''));
  return m ? `${m[1]}+${dice}${m[2] ?? ''}` : `${dice}+${expression}`;
}

/** What a feature adds to a spell's roll: a flat amount, `dice` ("1d8"), or both; `once`: to the first roll of the cast alone. */
export type SpellTerm = BreakdownTerm & { dice?: string; once?: true };

/**
 * A spell's damage rolls with the sheet's damage modifiers added: each modifier
 * goes on the first roll that fits (its damage type where it names one, else
 * the first), and the roll says so with a term named after its feature
 * ("Empowered Evocation +3"). A modifier worth 0, or with no roll to fit, adds nothing. `later`: a further roll of the same
 * cast (the second ray), which a modifier that counts `once` leaves alone. Damage a modifier gives another type (`as`) is a part of its
 * own, `added`. Dice a feature counts at their highest come last, as a term worth what they give.
 */
export function withSpellDamageMods<P extends { expression: string; type: string }>(
  parts: readonly P[], data: unknown, mods: readonly SourcedModifier[], cast: SpellCastFacts, later = false,
): Array<P & { terms: SpellTerm[]; added?: true }> {
  const out: Array<P & { terms: SpellTerm[]; added?: true }> = parts.map((p) => ({ ...p, terms: [] }));
  for (const { source, mod } of spellModsOf(mods)) {
    if (mod.do !== 'damage' || (later && mod.once) || !fits(mod, cast)) continue;
    const type = mod.type === 'ancestry' ? draconicAncestryType(data) : mod.type;
    if (mod.type && !type) continue;
    const at = out.findIndex((p) => !type || same(p.type, type));
    const amount = mod.amount === undefined ? 0 : formulaValue(mod.amount, data);
    const count = mod.dice ? Math.min(20, formulaValue(mod.dice.count, data)) : 0;
    const dice = count > 0 ? `${count}d${mod.dice!.sides}` : '';
    if (at < 0 || (!amount && !dice)) continue;
    const term = { ...sourceTerm(source, amount), ...(dice && { dice }), ...(mod.once && { once: true as const }) };
    if (mod.as) {
      out.push({ ...out[at], expression: dice ? (amount ? addFlat(dice, amount) : dice) : String(amount), type: mod.as, terms: [term], added: true });
      continue;
    }
    if (dice) out[at].expression = addDice(out[at].expression, dice);
    if (amount) out[at].expression = addFlat(out[at].expression, amount);
    out[at].terms.push(term);
  }
  for (const { source, mod } of spellModsOf(mods)) {
    if (mod.do !== 'maximize' || mod.on !== 'damage' || cast.attack) continue;
    for (const part of out.filter((p) => mod.types.some((type) => same(type, p.type)) && /\d+d\d+/i.test(p.expression))) {
      const worth = [...part.expression.matchAll(/(\d+)d(\d+)/gi)].reduce((sum, [, count, sides]) => sum + Number(count) * Number(sides), 0);
      part.expression = maximizeDice(part.expression);
      part.terms.push(sourceTerm(source, worth));
    }
  }
  return out;
}

/** "Empowered Evocation +3", "Test Spark +1d8 once a cast": a term as a roll's log line says it. */
export const spellTermText = (term: SpellTerm): string =>
  `${term.label} ${term.dice ? `+${term.dice}` : ''}${term.amount || !term.dice ? `${term.amount >= 0 ? '+' : ''}${term.amount}` : ''}${term.once ? ' once a cast' : ''}`;

/**
 * The extra hit points a healing spell gives, as terms: `to` says who gets
 * them (the creature healed, or the caster where the spell heals another).
 * Only a spell of 1st level or higher counts; `level` is the slot it is cast at. A formula is read off `data`, the caster's sheet.
 */
export function spellHealTerms(mods: readonly SourcedModifier[], cast: SpellCastFacts, to: Extract<SpellMod, { do: 'heal' }>['to'], data?: unknown): BreakdownTerm[] {
  if (cast.level < 1) return [];
  return spellModsOf(mods).flatMap(({ source, mod }) => {
    if (mod.do !== 'heal' || mod.to !== to) return [];
    const amount = mod.flat + (mod.plusSpellLevel ? cast.level : 0) + (mod.amount === undefined ? 0 : formulaValue(mod.amount, data));
    return amount ? [sourceTerm(source, amount)] : [];
  });
}

/**
 * The name of the feature that makes healing dice count at their highest (Supreme Healing), or undefined. `targetDown`: the
 * caster is shown the creature healed as down; a modifier for a creature at 0 hit points counts then alone, since the roll tells it.
 */
export const maximizesHealing = (mods: readonly SourcedModifier[], targetDown = false): string | undefined =>
  spellModsOf(mods).find(({ mod }) => mod.do === 'maximize' && mod.on === 'healing' && (!mod.atZeroHp || targetDown))?.source.name;

/** The name of the feature that makes a cantrip deal half its damage on a made save (Potent Cantrip), or undefined for none or a spell of `level` 1 or higher. */
export const cantripSaveHalf = (mods: readonly SourcedModifier[], level: number): string | undefined =>
  (level === 0 ? spellModsOf(mods).find(({ mod }) => mod.do === 'saveHalf')?.source.name : undefined);

/** The name of the feature that gives others disadvantage on saves against its holder's spells, or undefined. */
export const spellSaveHinder = (mods: readonly SourcedModifier[]): string | undefined => spellModsOf(mods).find(({ mod }) => mod.do === 'saveHinder')?.source.name;

/** Whether the holder casts the spell of this name without concentration. */
export const castsFreely = (mods: readonly SourcedModifier[], name: string): boolean => spellModsOf(mods).some(({ mod }) => mod.do === 'noConcentration' && same(mod.spell, name));

/** A spell's effect as such a cast puts it on: nothing holds it, and one that would last as long as the concentration lasts until it is ended. */
export function withoutConcentration(effect: Effect): Effect {
  const { concentration: _held, ...rest } = effect;
  return rest.duration && 'until' in rest.duration && rest.duration.until === 'concentration' ? { ...rest, duration: { until: 'manual' } } : rest;
}

/** A dice expression with every die at its highest: "2d8+3" → "16+3". */
export const maximizeDice = (expression: string): string => expression.replace(/(\d+)d(\d+)/gi, (_, count, sides) => String(Number(count) * Number(sides)));

/** The range of a spell that makes an attack roll, in the library's words: twice as far where a feature says so; touch stays touch. */
export const attackSpellRange = (range: string | null | undefined, mods: readonly SourcedModifier[]): string | null | undefined =>
  (/^\s*\d/.test(range ?? '') && spellModsOf(mods).some(({ mod }) => mod.do === 'doubleRange') && distantRange(range)) || range;

/** The feet a library range reaches from the caster; null where it names no distance. */
export function rangeFeet(range: string | null | undefined): number | null {
  const text = (range ?? '').trim();
  if (/^touch$/i.test(text)) return 5;
  const feet = /^(\d+)\s*(?:feet|foot|ft\.?)$/i.exec(text);
  if (feet) return Number(feet[1]);
  const miles = /^(\d+)\s*miles?$/i.exec(text);
  return miles ? Number(miles[1]) * 5280 : null;
}

/** A spell's range as its caster's features make it, in the library's words: a fixed longer one for the spell of that name, then the twofold one of an attack spell. */
export function spellRangeOf(spell: { name: string; range?: string | null; attackType?: string | null }, mods: readonly SourcedModifier[]): string | null | undefined {
  const own = rangeFeet(spell.range);
  const fixed = own === null ? 0 : Math.max(0, ...spellModsOf(mods).flatMap(({ mod }) => (mod.do === 'range' && same(mod.spell, spell.name) ? [mod.feet] : [])));
  const range = own !== null && fixed > own ? `${fixed} feet` : spell.range;
  return spell.attackType ? attackSpellRange(range, mods) : range;
}
