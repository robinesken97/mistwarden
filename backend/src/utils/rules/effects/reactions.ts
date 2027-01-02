// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * The reactions a 5E sheet can take now, as data (model.ts ReactionHook). Pure: the server offers them in a combat
 * event's reaction window (services/combatEvents.ts) and acts the one taken.
 *
 * - A feature's: the modifiers of kind `reaction`, read as every other modifier is (the SRD table by class level, a
 *   listed feature's own effects or its mapping).
 * - A spell's: the `reaction` modifier of the effect the spell has (srdSpells.ts spellEffectFor, the instance's spell
 *   mapping first), for a spell of 1st level or higher the sheet can cast now: prepared, or any it lists for a class
 *   that knows its spells (awaitsPreparing). Only with a slot of its level or higher left, and the levels left go with it.
 *   A spell that is nothing but a reaction leaves no effect on anybody, so it stands in SPELL_REACTIONS, not in the spells table.
 * - A die another creature's feature granted it (`grantMore` `ac`): on its Armor Class against an attack that hits it.
 * - A stat block's: the reaction named Parry (parryOption).
 */

import { awaitsPreparing, fifthEditionWornArmor, grantedDieText, levelFormulaValue, readGrantedDice, type GrantedDie } from '../fifthEdition';
import { rowWeaponStats, sameWeaponKind, srdWeaponByName } from './attacks';
import type { WeaponProperty } from './bonusAttacks';
import { collectSheetFeatures } from '../../featureEntries';
import { namedLeft } from './dice';
import { collectModifiers, type SourcedModifier } from './evaluate';
import { formulaValue } from './formula';
import { FALL_MOMENT, TURN_MOMENTS, type DiceFormula, type Effect, type ReactionHook, type ReactionMoment, type TurnMoment } from './model';
import { spellEffectFor, type SpellMappingRow } from './srdSpells';

export const D20_PICKS = ['higher', 'lower'] as const;
export type D20Pick = (typeof D20_PICKS)[number];

export interface ReactionOption {
  /** `feature:<name>`, `spell:<name>` or `statblock:<name>`, lower case: what `reaction.resolve` names as its `option`. */
  key: string;
  name: string;
  source: 'feature' | 'spell' | 'statBlock';
  hook: ReactionHook;
  /** Of an extra d20: which of the two dice counts. The feature's option stands twice, once for each. */
  pick?: D20Pick;
  /** The feature that pays a use of its own besides the reaction: the hook's `costs`, else with `pick` this one. */
  payer?: string;
  /** The feature's own name, for the log, where `name` says more: with `pick`, and of a feature with more than one reaction to choose from. */
  feature?: string;
  /** Of a failed save rolled again whose total was typed: the new total is typed too (set for one save, never by the feature). */
  typed?: true;
  /** Of one that is `marked`: the creature the state it waits for names (evaluate.ts SourcedModifier `markTargetId`). */
  foe?: string;
  /** A spell's: its own level. */
  level?: number;
  /** The granted die it uses up, as the sheet holds it at `index`. */
  granted?: GrantedDie & { index: number };
  /** The slot levels a spell can be cast with now, or one can be spent of (`perSlotLevel`), lowest first. */
  slotLevels?: number[];
}

/**
 * The spells that are a reaction and nothing else, by name (SRD 5.1):
 * - Counterspell, "1 reaction, which you take when you see a creature within 60 feet of you casting a spell";
 * - Hellish Rebuke, "in response to being damaged by a creature within 60 feet of you that you can see": a Dexterity save,
 *   2d10 fire damage, half on a success, 1d10 more for each slot level above 1st;
 * - Feather Fall, "1 reaction, which you take when you or a creature within 60 feet of you falls": up to five falling creatures
 *   sink 60 feet a round and take no damage from the fall.
 */
export const SPELL_REACTIONS: ReadonlyMap<string, ReactionHook> = new Map<string, ReactionHook>([
  ['counterspell', { on: 'castSpell', do: 'counter', level: 3, feet: 60, sees: true }],
  ['hellish rebuke', { on: 'damaged', do: 'save', ability: 'dex', dice: { count: 2, sides: 10 }, type: 'fire', perSlot: 1, half: true, feet: 60, sees: true }],
  ['feather fall', { on: FALL_MOMENT, do: 'float', creatures: 5, feet: 60, sees: true }],
]);

/** The key of the reaction that is the spell Shield (ReactionOption `key`). */
export const SHIELD_KEY = 'spell:shield';
/** Whether Shield keeps this spell from the one who casts it: "you take no damage from magic missile", and it may be cast "when you are ... targeted by the magic missile spell" (SRD 5.1). */
export const shieldStops = (spell: string | null | undefined): boolean => spell?.trim().toLowerCase() === 'magic missile';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const hasRoom = (raw: unknown): boolean => {
  const slot = rec(raw);
  return typeof slot.total === 'number' && typeof slot.expended === 'number' && slot.total - slot.expended > 0;
};

/** The slot levels of `min` or higher with a slot left, pact slots included, lowest first. */
export function slotLevelsLeft(sheet: unknown, min: number): number[] {
  const casting = rec(rec(sheet).spellcasting);
  const levels = new Set<number>();
  for (let level = Math.max(1, min); level <= 9; level++) if (hasRoom(rec(casting.slots)[String(level)])) levels.add(level);
  const pact = rec(casting.pactSlots);
  if (typeof pact.level === 'number' && pact.level >= min && hasRoom(pact)) levels.add(pact.level);
  return [...levels].sort((a, b) => a - b);
}

/** The weapons in use with this property, or of one of these kinds by name, each with its reach in feet: 10 with the reach property, else 5; none for a ranged one. */
export function wieldedWith(sheet: unknown, wanted: WeaponProperty | readonly string[]): Array<{ name: string; reachFt: number | null }> {
  const inventory = rec(sheet).inventory;
  return (Array.isArray(inventory) ? inventory : []).flatMap((raw) => {
    const row = rec(raw);
    if (!row.equipped || (row.requiresAttunement && !row.attuned)) return [];
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    const stats = rowWeaponStats(row) ?? srdWeaponByName(name);
    const has = (word: string) => stats?.properties.some((p) => p.trim().toLowerCase().startsWith(word)) === true;
    const fits = typeof wanted === 'string' ? has(wanted) : wanted.some((kind) => sameWeaponKind(kind, name));
    return stats && fits ? [{ name, reachFt: stats.ranged ? null : has('reach') ? 10 : 5 }] : [];
  });
}

/** Whether a reaction answers this moment: its own, the holder's own hit (`self`), a save of its own that lets damage through (`saves`). */
const answers = ({ on: own, self, saves }: ReactionHook, on: ReactionMoment): boolean =>
  own === on || (on === 'hit' && own === 'allyHit' && self === true) || (on === 'saved' && own === 'saveFailed') || (on === 'saved' && saves === true && (own === 'hit' || (own === 'allyHit' && self === true)));

const isTurnMoment = (on: ReactionMoment): on is TurnMoment => (TURN_MOMENTS as readonly string[]).includes(on);

/** What tells the reactions of one feature apart, by what they do where they deal no damage. */
const DOES: Partial<Record<ReactionHook['do'], string>> = { ac: 'Armor Class', halve: 'half the damage', none: 'no damage', reduce: 'less damage', miss: 'a miss', instead: 'take the damage', reroll: 'a new d20', plus: 'more on the save', attack: 'attack', normal: 'a normal hit', elsewhere: 'another target', divert: 'another target' };
const apart = (hook: ReactionHook): string => ('type' in hook && hook.type ? hook.type : DOES[hook.do] ?? hook.do);

/** The reactions the sheet can take when `on` happens to its holder, each once; `mods` are the modifiers it counts (the sheet's own by default). */
export function reactionOptions(sheet: unknown, on: ReactionMoment, rows: readonly SpellMappingRow[] = [], mods: readonly SourcedModifier[] = collectModifiers({ sheet })): ReactionOption[] {
  const out: ReactionOption[] = [];
  const add = (option: ReactionOption) => { if (!out.some((o) => o.key === option.key)) out.push(option); };
  /** A feature with more than one reaction to this moment has each of them on the card, told apart by its words; two that differ only in the attack they answer share the feature's name. At a turn's moment the last stands for all. */
  const addFeature = (option: ReactionOption) => {
    if (isTurnMoment(on)) out.splice(0, out.length, ...out.filter((o) => o.source !== 'feature' || o.name !== option.name));
    const own = out.filter((o) => o.source === 'feature' && !o.pick && (o.feature ?? o.name) === option.name);
    if (own.some((o) => JSON.stringify(o.hook) === JSON.stringify(option.hook))) return;
    const base = option.name;
    const all = [...own, option];
    if (new Set(all.map((o) => apart(o.hook))).size > 1) for (const o of all) Object.assign(o, { feature: base, name: `${base}: ${apart(o.hook)}` });
    add(option);
  };
  // A spell's effect kept on the sheet (put on by hand) is no feature: its reaction is the spell's, below.
  for (const { source, modifier, nth, markTargetId } of mods) {
    if (modifier.kind !== 'reaction' || !answers(modifier.reaction, on) || source.kind === 'spell') continue;
    const hook = modifier.reaction;
    if ((hook.shield && !fifthEditionWornArmor(sheet).shield) || (hook.wields && wieldedWith(sheet, hook.wields).length === 0)) continue;
    const payer = hook.costs ?? (hook.do === 'd20' ? source.name : undefined);
    // A feature that counts no uses, or has none left, offers none.
    if (payer && (namedLeft(collectSheetFeatures(sheet), [payer], sheet) ?? 0) < 1) continue;
    const slotLevels = hook.do === 'reduce' && hook.perSlotLevel ? slotLevelsLeft(sheet, 1) : undefined;
    if (slotLevels?.length === 0) continue;
    const option = { key: `feature:${source.name.toLowerCase()}${nth ? `:${nth}` : ''}`, name: source.name, source: 'feature' as const, hook, ...(payer && { payer }), ...(hook.marked && markTargetId && { foe: markTargetId }), ...(slotLevels && { slotLevels }) };
    if (hook.do !== 'd20') addFeature(option);
    else for (const pick of D20_PICKS) add({ ...option, key: `${option.key}:${pick}`, name: `${source.name}: the ${pick} d20`, pick, feature: source.name });
  }
  if (on === 'hit') for (const [index, die] of readGrantedDice(sheet).entries()) {
    if (!die.ac) continue;
    const words = `${die.featureName}: ${grantedDieText(die)} on Armor Class`;
    add({ key: `die:${index}:${die.featureName.toLowerCase()}`, name: words, source: 'feature', feature: die.featureName, hook: { on: 'hit', do: 'ac', dice: { count: 1, sides: die.die as DiceFormula['sides'] }, ...(die.plus && { amount: die.plus }) }, granted: { ...die, index } });
  }
  const spells = rec(rec(sheet).spellcasting).spells;
  if (!Array.isArray(spells)) return out;
  for (const raw of spells) {
    const spell = rec(raw);
    const name = typeof spell.name === 'string' ? spell.name.trim() : '';
    const level = typeof spell.level === 'number' ? spell.level : 0;
    if (!name || level < 1 || awaitsPreparing(sheet, spell as Parameters<typeof awaitsPreparing>[1])) continue;
    // An instance's mapping speaks for its spell, also by naming no reaction.
    const effect = spellEffectFor(name, rows);
    const key = name.toLowerCase();
    const hooks = effect ? effect.modifiers.flatMap((m) => (m.kind === 'reaction' ? [m.reaction] : [])) : [SPELL_REACTIONS.get(key)];
    const hook = hooks.find((h) => h && answers(h, on));
    const slotLevels = slotLevelsLeft(sheet, level);
    if (hook && slotLevels.length > 0) add({ key: `spell:${key}`, name, source: 'spell', hook, level, slotLevels });
  }
  return out;
}

/** The effect an `ac` reaction with `rounds` puts on its holder: the bonus to Armor Class for them, under the option's name; `sheet` gives its amount. */
export function reactionEffect(option: ReactionOption, sheet?: unknown): Effect | null {
  if (option.hook.do !== 'ac' || option.hook.rounds === undefined || option.hook.amount === undefined || option.source === 'statBlock') return null;
  return {
    name: option.name, source: { kind: option.source, name: option.name }, duration: { rounds: option.hook.rounds }, tone: 'beneficial',
    modifiers: [{ kind: 'bonus', target: 'ac', amount: formulaValue(option.hook.amount, sheet) }],
  };
}

/** The dice expression of a hook's `dice` and `amount` on this sheet, `more` dice added, and `perSlotLevel` for a slot of `slotLevel`: "1d10+5"; null where it comes to nothing. */
export function reactionDice(hook: Pick<Extract<ReactionHook, { do: 'reduce' }>, 'dice' | 'amount' | 'die' | 'perSlotLevel'>, sheet: unknown, more = 0, slotLevel = 0): string | null {
  const count = hook.dice ? Math.max(0, formulaValue(hook.dice.count, sheet) + more) : 0;
  const flat = (hook.amount === undefined ? 0 : formulaValue(hook.amount, sheet)) + (hook.perSlotLevel ?? 0) * slotLevel;
  if (count === 0) return flat > 0 ? String(flat) : null;
  // Before the feature gives its first die the dice keep their own sides.
  return `${count}d${(hook.die && levelFormulaValue(hook.die, sheet)) || hook.dice!.sides}${flat === 0 ? '' : flat > 0 ? `+${flat}` : flat}`;
}

/** The damage dice of a `save` reaction cast with a slot of `slotLevel` (Hellish Rebuke: 2d10, 4d10 with a slot of 3rd level); `taken`: the damage it answers. */
export const reboundDice = ({ hook, level }: ReactionOption, sheet: unknown, slotLevel = level ?? 0, taken = 0): string | null =>
  (hook.do === 'save' && 'type' in hook && (hook.on === 'damaged' || hook.on === 'allyDamaged') ? reactionDice({ ...hook, amount: hook.amount === 'same' ? taken : hook.amount }, sheet, (hook.perSlot ?? 0) * Math.max(0, slotLevel - (level ?? slotLevel))) : null);

const entries = (block: unknown, list: string): Array<{ name: string; text: string }> => {
  const raw = rec(block)[list];
  return (Array.isArray(raw) ? raw : []).flatMap((e) => (typeof rec(e).name === 'string' ? [{ name: (rec(e).name as string).trim(), text: typeof rec(e).description === 'string' ? (rec(e).description as string) : '' }] : []));
};

/** Whether a stat block's actions hold a melee attack made with a weapon of the SRD's table ("Longsword"; a bite is none). */
export const wieldsMeleeWeapon = (block: unknown): boolean =>
  entries(block, 'actions').some(({ name, text }) => /melee (?:or ranged )?weapon attack/i.test(text) && srdWeaponByName(name)?.ranged === false);

/** A stat block's Parry (SRD 5.1: "adds 2 to its AC against one melee attack that would hit it. To do so, [it] must see the attacker and be wielding a melee weapon"); null without one, or where its number does not read. */
export function parryOption(block: unknown): ReactionOption | null {
  const entry = entries(block, 'reactions').find((e) => /^parry$/i.test(e.name));
  const amount = Number(/\badds? (\d{1,2}) to (?:its|his|her|their) AC\b/i.exec(entry?.text ?? '')?.[1] ?? 0);
  if (!entry || amount < 1 || !wieldsMeleeWeapon(block)) return null;
  return { key: 'statblock:parry', name: entry.name, source: 'statBlock', hook: { on: 'hit', do: 'ac', amount, attack: 'melee', sees: true } };
}
