// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * Evaluating effects into the sheet's numbers. Pure, on both sides.
 *
 * `collectModifiers` gathers every modifier a sheet carries, each with the
 * source that gives it. The breakdowns in rules/fifthEdition.ts read them:
 * `statTerms` gives the terms a stat adds (a "bonus"), `baseCandidates` the
 * bases a stat may take instead of its usual one (a "set", such as Unarmored
 * Defense), and `rollReasons` the advantage or disadvantage a roll gets.
 *
 * Every term is labelled with its source's name, so the breakdown popover
 * reads "Ring of Protection +1". A bonus worth 0 adds no term.
 */

import { inAntimagic, isMagicEffect, isMagicRow } from './antimagic';
import { usesNotBegun } from '../../featureEntries';
import { type FeatureCost,
  ABILITY_KEYS,
  ANY_CLASS,
  FIFTH_EDITION_ABILITY_NAMES,
  abilityTermOf,
  abilityModifier,
  armorDrawbacks,
  armorOfRow,
  exhaustionHitPointMaximum,
  exhaustionLevel,
  fifthEditionWornArmor,
  levelFormulaValue,
  readLevelFormula,
  sheetClassLevel,
  sheetClassLevels,
  sheetAbilityScore,
  sheetHasClass,
  sheetProficiencyBonus,
  type AbilityKey,
  type BreakdownTerm,
  type ExhaustionRule,
  type RollModeReason,
  handsFilled,
  isInEachHand,
} from '../fifthEdition';
import { featureSourceOf, itemKindOf } from '../../termElement';
import { rowWeaponStats, srdWeaponByName } from './attacks';
import { abilityKeyModifier, formulaTerms, formulaValue, isAbilityKey, sheetTotalLevel } from './formula';
import { artifactEffects } from './artifacts';
import { imbuedEffects } from './imbue';
import { gateRefusal } from './itemGate';
import { DAMAGE_TYPES, DICE_SIDES, SENSES, readEffects, type AuraGrants, type AuraReach, type ContextTag, type DamageType, type Effect, type EffectSource, type FeatureState, type Knack, type Modifier, type RollSelector, type SheetTag, type StatTarget, type Trigger, type When } from './model';
import { damageAfterDefenses, defensesAgainst, dragonbornResistance, hitAfterDefenses, namedDefenseModifiers, petrifiedDefenses, readDamageType, statBlockDefenses, type DefenseResult, type HitPart, type HitTraits, type PartDefense } from './res';
import { isNet } from '../worldRules';
import { SRD_FEATURES, baseFeatureName, itemMappingKey, mappingKeyParts, optionNameParts, readBlocksMode, readFeatureOrigin, srdMappingByName, type FeatureNote } from './srdFeatures';
import { SRD_UNLISTED_FEATURES } from './srdFeatures.subclass';
import { draconicAncestryType } from './spellMods';
import { endsUnconscious, isRageName, RAGE_STATE, stateEffect, statesHold, statesOn, unconscious, whileInState } from './states';

/** One modifier with the effect and source it comes from; `markTargetId` is the effect instance's (model.ts); `lasting`: a lasting change the DM gave (lasting.ts); `nth`: a feature's second reaction and later, by its place among all of them. */
export interface SourcedModifier { source: EffectSource; effectName: string; modifier: Modifier; markTargetId?: string; lasting?: true; nth?: number }

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const named = (value: unknown, fallback: string): string => (typeof value === 'string' && value.trim() ? value.trim() : fallback);

function sourced(effects: readonly Effect[] | undefined, skip?: (m: Modifier) => boolean): SourcedModifier[] {
  return (effects ?? []).flatMap((effect) => (effect.off ? [] : effect.modifiers.filter((m) => !skip?.(m)).map((modifier) => ({
    source: effect.source, effectName: effect.name, modifier, ...(effect.markTargetId && { markTargetId: effect.markTargetId }),
  }))));
}

/** Whether an effect is a spell that runs (it has a duration or a concentration): one that has neither is a lasting change, and two of those add up. */
export const isRunningSpell = (e: Effect): boolean => e.source.kind === 'spell' && (e.duration !== undefined || e.concentration === true);

/**
 * The table's effects as they count: the same spell from several casters does not add up, the most potent one counts
 * while they overlap (SRD 5.1, Combining Magical Effects). That is the one cast with the highest slot, of equals the last.
 * Two marks on different creatures (Hunter's Mark) are no overlap.
 * A player may not be sent every level: the server, which reads them all, marks what does not count (`outweighed`,
 * services/effects.ts projectEffects), and a marked one is left out before any level is compared.
 * shortcut: the slot level alone says which is stronger; compare the modifiers once a spell's strength depends on more than its slot.
 */
export function counting(applied: readonly Effect[] | undefined): Effect[] {
  const quiet = inAntimagic(applied);
  const on = (applied ?? []).filter((e) => !e.off && !e.outweighed && !(quiet && isMagicEffect(e)));
  const keyOf = (e: Effect) => JSON.stringify([e.name, e.markTargetId]);
  const best = new Map<string, Effect>();
  for (const e of on) {
    if (isRunningSpell(e) && (e.spellLevel ?? 0) >= (best.get(keyOf(e))?.spellLevel ?? 0)) best.set(keyOf(e), e);
  }
  return on.filter((e) => !isRunningSpell(e) || best.get(keyOf(e)) === e);
}

/**
 * The sheet's active effects (the hand-managed list) as modifiers. Their
 * older fields are read through: `acBase` is a base of its own without body
 * armor where it beats the usual one (Mage Armor: 13 + Dexterity), `acBonus`
 * adds to the Armor Class. No migration: stored effects keep both.
 * A lasting change (lasting.ts) is named after what gave it ("Vampire bite").
 * An entry named as a spell that runs on the table with modifiers (`counted`, Bless) is that spell: only the table's counts.
 * One that switches a state of `features` on (Rage) gives what they say, and no defense by its name beside it.
 */
function activeEffectModifiers(data: unknown, counted: readonly Effect[], features: readonly Effect[]): SourcedModifier[] {
  const switches = (name: string) => features.some(({ state, name: own }) => !!state && (state.key === RAGE_STATE ? isRageName(name) : own.trim().toLowerCase() === name.toLowerCase()));
  const running = new Set(counted.filter((e) => isRunningSpell(e) && e.modifiers.length > 0).map((e) => e.name.trim().toLowerCase()));
  return list(rec(data).activeEffects).flatMap((raw) => {
    const e = rec(raw);
    const lasting = typeof rec(e.lasting).ends === 'string';
    const name = named(lasting ? e.source : undefined, named(e.name, 'Effect'));
    if (!lasting && running.has(name.toLowerCase())) return [];
    const source: EffectSource = { kind: 'manual', name };
    // A rage is over once its holder falls unconscious (SRD 5.1), also before anyone took it off the sheet.
    // The source of a lasting change is the DM's own words, not an effect's name.
    if (!lasting && isRageName(name) && unconscious(data)) return [];
    const mods: Modifier[] = [];
    if (typeof e.acBase === 'number' && Number.isFinite(e.acBase)) mods.push({ kind: 'set', target: 'ac', value: e.acBase, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor'] });
    if (typeof e.acBonus === 'number' && e.acBonus !== 0) mods.push({ kind: 'bonus', target: 'ac', amount: e.acBonus });
    for (const m of list(e.modifiers)) if (rec(m).kind) mods.push(m as Modifier);
    // Added by name (Rage, Stoneskin): the defenses the SRD gives it, where the effect lists no modifiers of its own.
    if (!lasting && list(e.modifiers).length === 0 && !switches(name)) mods.push(...namedDefenseModifiers(name));
    return mods.map((modifier) => ({ source, effectName: name, modifier, ...(lasting && { lasting: true as const }) }));
  });
}

/** A class feature of a named class: had by having the class, not by being listed. */
const byClass = (key: string): boolean => {
  const { kind, owner } = mappingKeyParts(key);
  return kind === 'class' && owner !== '*';
};

/** The SRD features with effects that a sheet has by its classes alone, their keys split once: every read of the modifiers walks them. */
interface ClassEffects { owner: string; name: string; level: number | undefined; effects: Effect[]; unlisted: { class: string; level: number } | undefined }
let classEffects: ClassEffects[] | undefined;
const srdClassEffects = (): ClassEffects[] => (classEffects ??= Object.entries(SRD_FEATURES).flatMap(([key, { effects, level }]) => {
  const unlisted = SRD_UNLISTED_FEATURES[key];
  if (!effects || (!unlisted && !byClass(key))) return [];
  const { owner, name } = mappingKeyParts(key);
  return [{ owner, name, level, effects, unlisted }];
}));

/** The inventory rows in use: equipped, and attuned where the item asks for it. */
function rowsInUse(data: unknown): Array<Record<string, unknown>> {
  return list(rec(data).inventory).map(rec).filter((row) => row.equipped && !(row.requiresAttunement && !row.attuned));
}

/**
 * What an item in use does: the row's own effects (an instance's mapping, stored by the server), else its SRD mapping by base name,
 * so that "Stone of Good Luck (Luckstone)" finds its key. An item's whatever a stored effect calls its source: a form uses none. None for who cannot use it (itemGate.ts).
 */
const itemEffects = (data: unknown, row: Record<string, unknown>, name: string): Effect[] | undefined =>
  (gateRefusal(data, row) !== null ? [] : readEffects(row.effects))?.map((e) => ({ ...e, source: { ...e.source, kind: 'item' as const } })) ?? SRD_FEATURES[itemMappingKey(name)]?.effects;

const STR_DEX: AbilityKey[] = ['str', 'dex'];
/**
 * Worn armor without proficiency: disadvantage on Strength and Dexterity checks, saves and attacks.
 * shortcut: every attack roll, as the sheet's attack rolls name no ability; a weapon attack is Strength or Dexterity and no spell can be
 * cast meanwhile, so only a feature attack with another ability is wrongly hindered. Name the ability once attack rolls carry it.
 */
const UNPROFICIENT_ARMOR: Modifier[] = [
  ...STR_DEX.flatMap((ability) => (['check', 'save'] as const).map((kind): Modifier => ({ kind: 'roll', on: { kind, ability }, mode: 'dis' }))),
  { kind: 'roll', on: { kind: 'attack' }, mode: 'dis' },
];
const STEALTH_DISADVANTAGE: Modifier = { kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'stealth' }, mode: 'dis' };

/**
 * What a worn armor row does to rolls (SRD 5.1, "Armor"; fifthEdition.ts armorDrawbacks): disadvantage on Strength and
 * Dexterity checks, saves and attacks without proficiency in it, labelled "<armor> (not proficient)", and on Stealth
 * where the armor has it. Counted as the campaign's Conditions on rolls says (rollModes.ts applyRollMode).
 */
function armorRollModifiers(data: unknown, row: Record<string, unknown>, rowName: string, mods: readonly SourcedModifier[]): SourcedModifier[] {
  const { unproficient, stealth } = armorDrawbacks(data, row);
  const quiet = stealth && armorOfRow(row)?.kind === 'medium' && mods.some(({ modifier: m }) => m.kind === 'mediumArmor' && m.quiet);
  const source: EffectSource = { kind: 'item', name: rowName };
  return [
    ...(unproficient ? UNPROFICIENT_ARMOR.map((modifier) => ({ source: { ...source, name: `${rowName} (not proficient)` }, effectName: rowName, modifier })) : []),
    ...(stealth && !quiet ? [{ source, effectName: rowName, modifier: STEALTH_DISADVANTAGE }] : []),
  ];
}

/** Each listed feature once, by name: the editor's field first, then the templates' (as collectSheetFeatures merges them). */
function listedFeatures(data: unknown): Map<string, Record<string, unknown>> {
  const sheet = rec(data);
  const entries = new Map<string, Record<string, unknown>>();
  for (const raw of [...list(sheet.featuresAndTraits), ...list(sheet.features)]) {
    const entry = typeof raw === 'string' ? { name: raw } : rec(raw); // an older sheet lists a feature as its name alone
    const name = typeof entry.name === 'string' ? optionNameParts(entry.name).base : '';
    if (name && !entries.has(name)) entries.set(name, entry);
  }
  return entries;
}

/**
 * The class features an optional one of the sheet took the place of (FeatureEntry.replaces), as "ranger:favored enemy", lower case.
 * What a class gives by its level alone, listed or not, is not given for these.
 */
export function replacedFeatures(data: unknown): ReadonlySet<string> {
  return new Set(list(rec(data).featuresAndTraits).map(rec).flatMap((f) => {
    const origin = rec(f.origin);
    return typeof f.replaces === 'string' && origin.kind === 'class' && typeof origin.owner === 'string' ? [`${origin.owner.trim().toLowerCase()}:${baseFeatureName(f.replaces)}`] : [];
  }));
}

/** A listed feature's own effects: none (an empty list) where they were switched to manual, undefined where its mapping speaks. */
const ownEffects = (entry: Record<string, unknown> | undefined): Effect[] | undefined =>
  (entry ? readEffects(entry.effects) ?? (readBlocksMode(entry.blocksMode)?.effects === 'manual' ? [] : undefined) : undefined);

/** Whether the sheet has the class at that level with the subclass (`owner`, lower case), as its class rows say. */
const hasSubclass = (data: unknown, owner: string, from: { class: string; level: number }): boolean =>
  list(rec(data).classes).map(rec).some((c) => named(c.name, '').toLowerCase() === from.class.toLowerCase() && named(c.subclass, '').toLowerCase() === owner && typeof c.level === 'number' && c.level >= from.level);

/** The class whose Unarmored Defense the sheet has: the first of its classes that gives one, lower case; undefined where its class line names no level. */
export const unarmoredDefenseClass = (data: unknown): string | undefined => {
  const replaced = replacedFeatures(data);
  return sheetClassLevels(data).map((c) => c.name.toLowerCase()).find((name) => SRD_FEATURES[`class:${name}:unarmored defense`] && !replaced.has(`${name}:unarmored defense`));
};

/** A listed feature's SRD mapping: by its origin, else by the choice its prefix names (a Hunter's Uncanny Dodge, a name the rogue's has too), else by its name alone. */
function listedMapping(name: string, entry: Record<string, unknown>) {
  const origin = readFeatureOrigin(entry.origin) ?? optionNameParts(typeof entry.name === 'string' ? entry.name : '').choice;
  const key = origin && `${origin.kind}:${origin.owner.toLowerCase()}:${name}`;
  return key && SRD_FEATURES[key] ? { key, mapping: SRD_FEATURES[key] } : srdMappingByName(name);
}

/** A class or subclass feature's effects without the spells of a later level of that class; those of any other feature wait for the character level (innate.ts). */
function atClassLevel(effects: Effect[], entry: Record<string, unknown>, data: unknown): Effect[] {
  if (!effects.some((e) => e.modifiers.some((m) => m.kind === 'spell' && m.minLevel !== undefined))) return effects;
  const origin = readFeatureOrigin(entry.origin);
  const same = (name: unknown) => named(name, '').toLowerCase() === origin?.owner.trim().toLowerCase();
  const classes = origin?.kind === 'class' ? sheetClassLevels(data).filter((c) => same(c.name))
    : origin?.kind === 'subclass' ? list(rec(data).classes).map(rec).filter((c) => same(c.subclass)) : [];
  if (classes.length === 0) return effects;
  const level = Math.max(...classes.map((c) => (typeof c.level === 'number' ? c.level : 0)));
  return effects.map((e) => ({ ...e, modifiers: e.modifiers.filter((m) => m.kind !== 'spell' || (m.minLevel ?? 1) <= level) }));
}

/** The effects the sheet's features carry: the class features by its classes (and a subclass's of SRD_UNLISTED_FEATURES), then each listed feature's own or its SRD mapping's. */
function featureEffects(data: unknown, entries: ReadonlyMap<string, Record<string, unknown>>): Effect[] {
  const out: Effect[] = [];
  const given = new Set<string>();
  const unarmored = unarmoredDefenseClass(data);
  const replaced = replacedFeatures(data);
  const levels = new Map<string, number>();
  for (const c of sheetClassLevels(data)) levels.set(c.name.toLowerCase(), (levels.get(c.name.toLowerCase()) ?? 0) + c.level);
  for (const { owner, name, level, effects, unlisted } of srdClassEffects()) {
    if (unlisted) {
      if (!entries.has(name) && hasSubclass(data, owner, unlisted)) out.push(...effects); // a listed one speaks below
      continue;
    }
    if (replaced.has(`${owner}:${name}`)) continue;
    // "If you already have the Unarmored Defense feature, you can't gain it again from another class" (SRD 5.1, Multiclassing).
    if (name === 'unarmored defense' && unarmored && owner !== unarmored) continue;
    const has = level === undefined ? sheetHasClass(data, owner) : (levels.get(owner) ?? 0) >= level;
    if (!has || ownEffects(entries.get(name))) continue; // a listed entry with its own effects speaks below
    given.add(name);
    out.push(...effects);
  }
  for (const [name, entry] of entries) {
    // A name a class and a subclass share (Land's Stride, Uncanny Dodge): the subclass's, or the pick's, where no class gave it.
    const mapped = given.has(name) ? null : listedMapping(name, entry) ?? srdMappingByName(name, ['subclass']);
    out.push(...atClassLevel(ownEffects(entry) ?? (mapped && !byClass(mapped.key) && mappingKeyParts(mapped.key).kind !== 'item' ? mapped.mapping.effects : undefined) ?? [], entry, data));
  }
  return out;
}

/** How a state stands to others, and its light; `change` only where this sheet has reached its level (model.ts FeatureState). */
export type StateBonds = Pick<FeatureState, 'group' | 'change' | 'with' | 'light'>;
const bondsOf = ({ group, change, with: needs, light }: FeatureState, data: unknown): StateBonds => ({
  ...(group && { group }), ...(change && (change.class ? sheetClassLevel(data, change.class) : formulaValue({ totalLevel: true }, data)) >= (change.level ?? 0) && { change }), ...(needs && { with: needs }), ...(light && { light }),
});

/** The states the sheet's features can switch on, each key once, with the effect that does it: what `effect.apply` puts on the holder. */
export function switchableStates(data: unknown): Array<{ key: string; name: string; effect: Effect; /** What another feature pays for it. */ cost?: FeatureCost; /** What of the turn it takes. */ action?: 'action' | 'bonus'; /** No spells and no concentration meanwhile. */ noSpells?: true; /** It names a creature this near. */ foeWithin?: number; /** Its feature's uses pay it and have not begun. */ notBegun?: true; /** It brings a weapon of its own. */ weapon?: true } & StateBonds> {
  const holds = typeof data === 'object' && data !== null && kept.has(data);
  const had = holds ? keptStates.get(data) : undefined;
  if (had) return [...had];
  const states = statesToSwitch(data);
  if (holds) keptStates.set(data, [...states]);
  return states;
}

function statesToSwitch(data: unknown): ReturnType<typeof switchableStates> {
  const out = new Map<string, ReturnType<typeof switchableStates>[number]>();
  const listed = listedFeatures(data);
  for (const definition of featureEffects(data, listed)) {
    const notBegun = !definition.state?.cost && usesNotBegun(listed.get(optionNameParts(definition.source.name).base) ?? {});
    const effect = definition.off ? undefined : stateEffect(definition);
    if (effect?.inState && !out.has(effect.inState.key)) out.set(effect.inState.key, {
      key: effect.inState.key, name: effect.name, effect, ...(definition.state?.cost && { cost: definition.state.cost }),
      ...(definition.state?.action && { action: definition.state.action }), ...(definition.state?.noSpells && { noSpells: true as const }), ...(definition.state?.foeWithin && { foeWithin: definition.state.foeWithin }), ...(notBegun && { notBegun }), ...(definition.modifiers.some((m) => m.kind === 'attack') && { weapon: true as const }), ...bondsOf(definition.state!, data),
    });
  }
  return [...out.values()];
}

/** The notes of the SRD features a sheet's classes give (srdFeatures.ts `note`) and of its listed entries, with their numbers on this sheet: "Reaction when you fall: 35 less falling damage". */
export function featureNotes(data: unknown): Array<{ name: string; text: string }> {
  const replaced = replacedFeatures(data);
  const said = (note: FeatureNote) => note.text.replace('{n}', String(formulaValue(note.amount ?? 0, data)));
  const srd = Object.entries(SRD_FEATURES).flatMap(([key, { note, level }]) => {
    const { owner, name } = mappingKeyParts(key);
    if (!note || replaced.has(`${owner}:${name}`) || !sheetHasClass(data, owner) || sheetClassLevel(data, owner) < (level ?? 1)) return [];
    return [{ name: name.replace(/\b[a-z]/g, (c) => c.toUpperCase()), text: said(note) }];
  });
  return [...srd, ...[...listedFeatures(data).values()].flatMap(({ name, note }) => (typeof rec(note).text === 'string' ? [{ name: String(name), text: said(note as FeatureNote) }] : []))];
}

/** The states a creature with this sheet is in: what a feature's own block (a damage rider) that waits for one is asked against. */
export const sheetStates = (data: unknown, applied?: readonly Effect[]): ReadonlySet<string> =>
  statesOn({ sheet: data, applied: counting(applied), defined: featureEffects(data, listedFeatures(data)) });

/** The table's effects without a rage, or another state that ends so, on a holder who fell unconscious: over, also before the row is gone. */
const stillOn = (data: unknown, applied: readonly Effect[]): Effect[] => {
  const down = unconscious(data);
  return applied.filter((e) => !(down && endsUnconscious(e)));
};

/** The modifiers without the resistances, hit reductions and bonus attacks whose sheet tags do not hold on `data`; one whose tags hold goes on without them, as its readers (res.ts, bonusAttacks.ts) ask none. */
function settledWhens(mods: readonly SourcedModifier[], data: unknown): SourcedModifier[] {
  let tags: Record<SheetTag, boolean> | undefined;
  return mods.flatMap((sourced) => {
    const m = sourced.modifier;
    if ((m.kind !== 'resist' && m.kind !== 'bonusAttack' && m.kind !== 'weaponHitReduce') || !m.when) return [sourced];
    const { when, ...modifier } = m;
    tags ??= sheetTags(data);
    return holds(when, tags) ? [{ ...sourced, modifier }] : [];
  });
}

/** Each reaction of a feature with its place among all that feature has (`nth`), those not to be had now included: an open card's key means the same one when it is answered. */
function countReactions(mods: readonly SourcedModifier[]): SourcedModifier[] {
  const seen = new Map<string, string[]>();
  return mods.map((sourced) => {
    const { source, modifier } = sourced;
    if (modifier.kind !== 'reaction' || source.kind === 'spell') return sourced;
    const [key, hook] = [source.name.toLowerCase(), JSON.stringify(modifier.reaction)];
    const hooks = seen.get(key) ?? [];
    if (!hooks.includes(hook)) seen.set(key, [...hooks, hook]);
    const at = hooks.includes(hook) ? hooks.indexOf(hook) : hooks.length;
    return at > 0 ? { ...sourced, nth: at + 1 } : sourced;
  });
}

/**
 * Every modifier the sheet carries, in this order: class features by the
 * sheet's classes, the listed features' own effects (or their SRD mapping),
 * the active effects, the items in use, then `applied` (effects put on the
 * creature from outside, a later step).
 *
 * A listed feature whose entry carries its own `effects`, or whose effects
 * were switched to manual (`blocksMode.effects`), uses those and never the
 * mapping. An item row's own `acBonus` is its Armor Class as typed, so the
 * mapping adds nothing more to the Armor Class (it still adds elsewhere);
 * A row's own `effects` speak instead of its mapping; `effectsOff` switches both off.
 *
 * `mind` is a form's (Wild Shape 'own', Polymorph 'form'): of the sheet its active effects still count, with 'own' its
 * features too, never its items; all of `applied` does.
 *
 * A modifier that waits for a state (`when: ['state:rage']`) is in the list only while the creature is in it (states.ts),
 * and a resistance that waits for the sheet (Rage: no heavy armor) only while that holds. A form wears none of the sheet's armor.
 * `noStates`: as if the creature were in none.
 */
export function collectModifiers(input: { sheet?: unknown; applied?: readonly Effect[]; mind?: 'own' | 'form'; noStates?: true }): SourcedModifier[] {
  const data = input.sheet;
  const sheet = rec(data);
  const entries = listedFeatures(data);
  const features = featureEffects(data, entries);
  const out: SourcedModifier[] = sourced(features);
  const applied = stillOn(data, counting(input.applied));
  // Another mind in the form has no features to switch on.
  out.push(...activeEffectModifiers(data, applied, input.mind === 'form' ? [] : features));
  const quiet = inAntimagic(applied);
  for (const row of rowsInUse(data)) {
    if (quiet && isMagicRow(row)) continue;
    const rowName = named(row.name, 'Item');
    const ownAc = typeof row.acBonus === 'number' && row.acBonus !== 0;
    if (ownAc) out.push({ source: { kind: 'item', name: rowName }, effectName: rowName, modifier: { kind: 'bonus', target: 'ac', amount: row.acBonus as number } });
    if (row.effectsOff === true) continue;
    out.push(...armorRollModifiers(data, row, rowName, out));
    out.push(...sourced(itemEffects(data, row, rowName), (m) => ownAc && m.kind === 'bonus' && m.target === 'ac'), ...sourced(imbuedEffects(row)), ...sourced(artifactEffects(row)));
  }
  const dragonborn = dragonbornResistance(sheet.race, [...entries.values()].map((entry) => named(entry.name, '')));
  // A listed Damage Resistance with effects of its own, or switched to manual, speaks for itself.
  if (dragonborn && !ownEffects(entries.get('damage resistance'))) out.push(...sourced([dragonborn]));
  const counts = ({ source: { kind } }: SourcedModifier) => !input.mind || kind === 'manual' || (input.mind === 'own' && kind !== 'item');
  const settled = whileInState(countReactions([...out.filter(counts), ...petrifiedDefenses(sheet.conditions), ...sourced(applied)]), input.noStates ? new Set() : statesOn({ sheet: data, applied, defined: features }), applied);
  return settledHearing(settledPicks(settledAncestry(settledWhens(settled, input.mind ? undefined : data), data), data), data);
}

/** A trigger with the effect and source it comes from. `weapon`: the weapon it asks for, its own or the one in use that carries it, by name. `applied`: from an effect of the table. */
export interface SourcedTrigger { source: EffectSource; effectName: string; trigger: Trigger; weapon?: string; applied?: true }

/** The trigger with its damage's dice at the sides its `die` has reached on this sheet. */
function withSteppedDie(trigger: Trigger, sheet: unknown): Trigger {
  const { die, action } = trigger;
  if (!die || !('damage' in action) || typeof action.damage !== 'object' || !('sides' in action.damage)) return trigger;
  const sides = DICE_SIDES.find((n) => n === levelFormulaValue(die, sheet));
  return sides ? { ...trigger, action: { ...action, damage: { ...action.damage, sides } } } : trigger;
}

/**
 * What the creature's features, items in use and the table's effects on it do when `on` happens (model.ts Trigger): the
 * triggers `collectModifiers` leaves out, from the same sources, with its `mind`. One that waits for a state is in the list
 * only while the creature is in it.
 */
export function collectTriggers(input: { sheet?: unknown; applied?: readonly Effect[]; mind?: 'own' | 'form' }, on: Trigger['on']): SourcedTrigger[] {
  const { sheet, mind } = input;
  const features = featureEffects(sheet, listedFeatures(sheet));
  const applied = stillOn(sheet, counting(input.applied));
  const states = statesOn({ sheet, applied, defined: features });
  const quiet = inAntimagic(applied);
  const of = (effects: readonly Effect[] | undefined, more?: Pick<SourcedTrigger, 'weapon' | 'applied'>): SourcedTrigger[] =>
    (effects ?? []).flatMap((e) => (!e.off && e.trigger?.on === on && !e.trigger.coats && statesHold(e.trigger.when, states) ? [{ source: e.source, effectName: e.name, trigger: withSteppedDie(e.trigger, sheet), ...more, ...(e.trigger.weapon !== undefined && { weapon: e.trigger.weapon }) }] : []));
  const items = mind ? [] : rowsInUse(sheet).filter((row) => row.effectsOff !== true && !(quiet && isMagicRow(row))).flatMap((row) => {
    const name = named(row.name, 'Item');
    return of([...(itemEffects(sheet, row, name) ?? []), ...imbuedEffects(row)], (rowWeaponStats(row) ?? srdWeaponByName(name)) || isNet(name) ? { weapon: name } : {});
  });
  return [...(mind === 'form' ? [] : of(features)), ...items, ...of(applied, { applied: true })];
}

/**
 * A typed hit on this sheet after its defenses: resistance, immunity and
 * vulnerability from its features, active effects, items in use and the
 * table's effects on it (`applied`). See res.ts. `attacker`: the attacker's
 * modifiers, where one may ignore a resistance (res.ts defensesAgainst).
 */
export function defendedDamage(sheet: unknown, applied: readonly Effect[] | undefined, amount: number, type: DamageType | null | undefined, hit?: boolean | HitTraits, attacker: readonly SourcedModifier[] = []): DefenseResult {
  return damageAfterDefenses(amount, type, hit, type ? defensesAgainst(attacker, collectModifiers({ sheet, applied }), hit) : []);
}

/**
 * A hit of one or more typed parts on a creature with a stat block and no
 * sheet (an NPC token): the stat block's defenses (res.ts statBlockDefenses)
 * and the table's effects on it. `unread` is the stat block's defense text
 * the rules could not read, for the GM to weigh by hand. `attacker` as
 * defendedDamage's; `conditions` are the token's: a petrified one resists all
 * damage, and what ignores a resistance ignores that one.
 */
export function defendedNpcHit(
  statBlock: unknown, applied: readonly Effect[] | undefined, parts: readonly HitPart[], hit?: boolean | HitTraits,
  { attacker = [], conditions }: { attacker?: readonly SourcedModifier[]; conditions?: readonly string[] } = {},
): { amount: number; parts: PartDefense[]; unread: string[] } {
  const own = statBlockDefenses(statBlock);
  return { ...hitAfterDefenses(parts, hit, defensesAgainst(attacker, [...own.modifiers, ...petrifiedDefenses(conditions), ...collectModifiers({ applied })], hit)), unread: own.unread };
}

/** The creature type a feature of the sheet says its holder is (`creatureType`), or null where none does: a character is humanoid then. */
export const sheetCreatureType = (data: unknown): string | null =>
  collectModifiers({ sheet: data }).reduce<string | null>((type, { modifier: m }) => (m.kind === 'creatureType' ? m.type : type), null);

/** The sheets that are never changed in place, each with its modifiers once they were asked for. */
const kept = new WeakMap<object, SourcedModifier[] | null>();
/** The states those sheets can switch on, once asked for: every row of their features asks. */
const keptStates = new WeakMap<object, ReturnType<typeof switchableStates>>();
/**
 * Says that `sheet` stays as it is for as long as it is held, a change making another object, as a sheet on the screen: its
 * modifiers are then worked out once, not for every number that asks for them. Never for one that is being changed.
 */
export function keepSheetModifiers(sheet: object): void {
  if (!kept.has(sheet)) kept.set(sheet, null);
}

/** The sheet's own passive modifiers: what a breakdown counts when its caller passes none. */
export function sheetModifiers(data: unknown): SourcedModifier[] {
  const holds = typeof data === 'object' && data !== null && kept.has(data);
  const had = holds ? kept.get(data) : undefined;
  // A list of its own for each caller.
  if (had) return [...had];
  const mods = collectModifiers({ sheet: data });
  if (holds) kept.set(data, [...mods]);
  return mods;
}

/**
 * The sheet tags that hold on this sheet: body armor and a shield worn or not, one
 * melee weapon in use and no other weapon, and one in each hand. A weapon is a row in use that the SRD weapon table names.
 */
// shortcut: a library weapon the SRD table does not name is not counted for `oneMeleeWeaponOnly`; pass the library links here once sheetTags takes them.
export function sheetTags(data: unknown): Record<SheetTag, boolean> {
  const { body, shield } = fifthEditionWornArmor(data);
  const weapons = rowsInUse(data).flatMap((row) => {
    const stats = rowWeaponStats(row) ?? (typeof row.name === 'string' && typeof row.kind !== 'string' ? srdWeaponByName(row.name) : undefined);
    // The Two-handed switch (`hands`) wins over the property: a versatile weapon held in both hands is no Dueling weapon, nor is one of the row in each hand.
    return stats ? [{ ranged: stats.ranged, twoHands: handsFilled(row) === 2 || (row.hands !== 1 && stats.properties.includes('two-handed')), each: isInEachHand(row) }] : [];
  });
  const oneMeleeWeaponOnly = weapons.length === 1 && !weapons[0].ranged && !weapons[0].twoHands;
  const hears = !(Array.isArray(rec(data).conditions) && (rec(data).conditions as unknown[]).some(isDeafened));
  const meleeWeaponEachHand = weapons.filter((w) => !w.ranged && !w.twoHands).length === 2 || weapons.some((w) => !w.ranged && w.each);
  return {
    hears, noBodyArmor: body === null, noHeavyArmor: body !== 'heavy', noShield: !shield, wearingArmor: body !== null, oneMeleeWeaponOnly,
    holdingShield: shield, wearingHeavyArmor: body === 'heavy', meleeWeaponEachHand,
  };
}

const isDeafened = (c: unknown): boolean => typeof c === 'string' && c.trim().toLowerCase() === 'deafened';

/** The modifiers without the rolls that wait for a creature that `hears`, where it is deafened by its sheet or an effect; without the tag otherwise. */
function settledHearing(mods: readonly SourcedModifier[], data: unknown): SourcedModifier[] {
  if (!mods.some(({ modifier: m }) => m.kind === 'roll' && m.when?.includes('hears'))) return [...mods];
  const deaf = list(rec(data).conditions).some(isDeafened) || mods.some(({ modifier: m }) => m.kind === 'condition' && m.condition === 'deafened');
  return mods.flatMap((sourced) => {
    const m = sourced.modifier;
    if (m.kind !== 'roll' || !m.when?.includes('hears')) return [sourced];
    const { when, ...modifier } = m;
    const left = when.filter((tag) => tag !== 'hears');
    return deaf ? [] : [{ ...sourced, modifier: { ...modifier, ...(left.length > 0 && { when: left }) } }];
  });
}

/** The modifiers with a resistance of the sheet's draconic ancestry (`ofAncestry`) as the type it names; one that names none and has no other type is left out. */
function settledAncestry(mods: readonly SourcedModifier[], data: unknown): SourcedModifier[] {
  return mods.flatMap((sourced) => {
    if (sourced.modifier.kind !== 'resist' || !sourced.modifier.ofAncestry) return [sourced];
    const { ofAncestry: _settled, ...modifier } = sourced.modifier;
    const type = draconicAncestryType(data);
    const damage = [...new Set([...modifier.damage, ...(type ? [type] : [])])];
    return damage.length > 0 ? [{ ...sourced, modifier: { ...modifier, damage } }] : [];
  });
}

/** The modifiers with a resistance to, or a way past one of, what its feature was picked for (`ofPick`): the types its entries on the sheet name in brackets, each time it was taken; left out while they name none. */
function settledPicks(mods: readonly SourcedModifier[], data: unknown): SourcedModifier[] {
  return mods.flatMap((sourced) => {
    if ((sourced.modifier.kind !== 'resist' && sourced.modifier.kind !== 'defensePierce') || !sourced.modifier.ofPick) return [sourced];
    const { ofPick: _settled, ...modifier } = sourced.modifier;
    const picked = [...list(rec(data).featuresAndTraits), ...list(rec(data).features)].map((f) => (typeof f === 'string' ? f : named(rec(f).name, '')))
      .filter((name) => baseFeatureName(name) === baseFeatureName(sourced.source.name)).flatMap((name) => /\(([^()]*)\)\s*$/.exec(name)?.[1].split(',') ?? []);
    const damage = [...new Set([...modifier.damage, ...picked.flatMap((p) => readDamageType(p) ?? [])])];
    return damage.length > 0 ? [{ ...sourced, modifier: { ...modifier, damage } }] : [];
  });
}

/** Whether a modifier's `when` holds on the sheet. A roll-context tag never holds for a stat: its bonus is not counted. */
export function holds(when: When | undefined, tags: Record<SheetTag, boolean>): boolean {
  return (when ?? []).every((tag) => tags[tag as SheetTag] === true);
}

/** What the source of a term is for its symbol: an item with its library kind, a feature with its class (a name the SRD tables do not know stays a plain effect). */
export const sourceElement = (source: EffectSource): Pick<BreakdownTerm, 'kind' | 'key'> => {
  if (source.kind === 'item') return { kind: 'item', key: itemKindOf(source.name) };
  if (source.kind === 'feature') {
    const from = featureSourceOf(source.name);
    return from ? { kind: 'feature', key: from } : { kind: 'effect' };
  }
  return { kind: source.kind === 'spell' || source.kind === 'condition' ? source.kind : 'effect' };
};

/** A term named after what gives it (a spell, an item, a condition, a feature or table effect), its kind from the source's. */
export const sourceTerm = (source: EffectSource, amount: number): BreakdownTerm => ({ label: source.name, amount, ...sourceElement(source) });

/**
 * The terms the given targets get from `bonus` modifiers, in the order the
 * modifiers come. A bonus of dice only (Bless) is a roll, not a number: it is
 * not a term. A bonus worth 0 adds no term.
 */
export function statTerms(targets: readonly StatTarget[], mods: readonly SourcedModifier[], data: unknown): BreakdownTerm[] {
  const tags = sheetTags(data);
  return mods.flatMap(({ source, modifier: m }) => {
    if (m.kind !== 'bonus' || !targets.includes(m.target) || m.amount === undefined || !holds(m.when, tags)) return [];
    const amount = formulaValue(m.amount, data);
    return amount ? [sourceTerm(source, amount)] : [];
  });
}

/**
 * The dice effects add to or take off a roll of these targets, labelled by
 * source: Bless "1d4", Bane "-1d4". Rolled with the d20, never a number on
 * the sheet; a count of 0 or less adds nothing. Dice that wait for `vsMarked` add only where the caller says the roll is against that one.
 */
export function rollDiceTerms(targets: readonly StatTarget[], mods: readonly SourcedModifier[], data: unknown, vsMarked = false): Array<{ label: string; dice: string }> {
  return mods.flatMap(({ source, modifier: m }) => {
    if ((m.kind !== 'bonus' && m.kind !== 'minusDice') || !targets.includes(m.target) || !m.dice) return [];
    if (!vsMarked && m.kind === 'bonus' && m.when?.includes('vsMarked')) return [];
    const count = formulaValue(m.dice.count, data);
    return count > 0 ? [{ label: source.name, dice: `${m.kind === 'minusDice' ? '-' : ''}${count}d${m.dice.sides}` }] : [];
  });
}

/** The dice terms as they follow a roll's expression: "+1d4-1d4", or "" for none. */
export const rollDiceExpression = (terms: ReadonlyArray<{ dice: string }>): string => terms.map((t) => (t.dice.startsWith('-') ? t.dice : `+${t.dice}`)).join('');

/** The highest Armor Class floor (Barkskin: 16) and its source, or undefined for none. */
export function acFloor(mods: readonly SourcedModifier[], data: unknown): { label: string; value: number; kind: BreakdownTerm['kind'] } | undefined {
  let best: { label: string; value: number; kind: BreakdownTerm['kind'] } | undefined;
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'acFloor') continue;
    const value = formulaValue(m.value, data);
    if (!best || value > best.value) best = { label: source.name, value, kind: sourceElement(source).kind };
  }
  return best;
}

/** What `speedScale` modifiers multiply every speed by (Haste 2, Slow 0.5, both 1), with the sources; 1 for none. */
export function speedFactor(mods: readonly SourcedModifier[]): { factor: number; labels: string[] } {
  return mods.reduce((acc, { source, modifier: m }) => (m.kind === 'speedScale' && Number.isFinite(m.factor) ? { factor: acc.factor * m.factor, labels: [...acc.labels, source.name] } : acc), { factor: 1, labels: [] as string[] });
}

/**
 * One aura a sheet gives: `effect` the area effect (`aura` for a generic one, with its `grants` and `reach`), `key` what tells it
 * from the holder's other auras (the effect, or a generic one's name), `feet` its reach on this sheet.
 */
export interface FeatureAura { effect: 'protection' | 'courage' | 'aura'; key: string; feet: number; name: string; grants?: AuraGrants; reach?: AuraReach }

/** The key of a generic aura: its name in lower case, every run of other characters a dash ("g-sacred-ring"). */
export const genericAuraKey = (name: string): string => `g-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'aura'}`;

/** The auras the modifiers give (Aura of Protection, a generic aura), each with its reach in feet on this sheet; the widest of a key counts. */
export function featureAuras(mods: readonly SourcedModifier[], data: unknown): FeatureAura[] {
  const out = new Map<string, FeatureAura>();
  for (const { effectName, modifier: m } of mods) {
    if (m.kind !== 'aura') continue;
    const feet = formulaValue(m.feet, data);
    const aura: FeatureAura = 'effect' in m
      ? { effect: m.effect, key: m.effect, feet, name: effectName }
      : { effect: 'aura', key: genericAuraKey(effectName), feet, name: effectName, grants: m.grants, ...(m.reach && { reach: m.reach }) };
    const had = out.get(aura.key);
    if (feet > 0 && (!had || feet > had.feet)) out.set(aura.key, aura);
  }
  return [...out.values()];
}

/**
 * The bases a stat may take from `set` modifiers that hold, each as its terms:
 * the formula's (formulaTerms), the added ability right after the first
 * ("Base 10, Dexterity, Unarmored Defense (Constitution)"; "Mage Armor 13,
 * Dexterity"). `ifHigher` says whether the stat's usual base may still win.
 */
export function baseCandidates(target: StatTarget, mods: readonly SourcedModifier[], data: unknown): Array<{ terms: BreakdownTerm[]; ifHigher: boolean; label: string; asWalk?: true }> {
  const tags = sheetTags(data);
  return mods.flatMap(({ source, modifier: m }) => {
    if (m.kind !== 'set' || m.target !== target || !holds(m.when, tags)) return [];
    const terms = formulaTerms(m.value, data, source.name);
    if (isAbilityKey(m.plusAbility)) terms.splice(1, 0, abilityTermOf(m.plusAbility, abilityKeyModifier(data, m.plusAbility)));
    return [{ terms, ifHigher: m.ifHigher === true, label: source.name, ...(m.asWalk === true && { asWalk: true as const }) }];
  });
}

/** Whether these modifiers give this small rule of its own (model.ts KNACKS). */
export const hasKnack = (mods: readonly SourcedModifier[], does: Knack): boolean => mods.some(({ modifier: m }) => m.kind === 'knack' && m.does === does);

/** How a roll-context tag reads after the outcome in a roll's note, as the SRD words it: "Advantage against magic: Gnome Cunning". */
export const CONTEXT_WORDS: Record<ContextTag, string> = {
  vsMagic: 'against magic',
  vsPoison: 'against poison',
  vsFrightened: 'against being frightened',
  vsCharmed: 'against being charmed',
  vsSeenEffect: 'against effects you can see',
  inDimLight: 'in dim light',
  targetWithin5ft: 'when the target is within 5 feet',
  allyNearTarget: 'when an ally is near the target',
  movedHalfSpeed: 'when you moved no more than half your speed',
  withProficiency: 'when the check includes your proficiency bonus',
  inSunlight: 'in direct sunlight',
  vsSpell: 'against spells',
  vsBlinded: 'against being blinded',
  vsDeafened: 'against being deafened',
  vsParalyzed: 'against being paralyzed',
  vsPetrified: 'against being petrified',
  vsPoisoned: 'against being poisoned',
  vsRestrained: 'against being restrained',
  vsStunned: 'against being stunned',
  vsPlants: 'against plants made or moved by magic',
  fromAuraSide: 'from the side of the aura\'s holder',
  notByAuraHolder: 'by another than the aura\'s holder',
  byMelee: 'with a melee attack',
  byOtherworldly: 'by an aberration, a celestial, an elemental, a fey, a fiend or an undead',
  vsFiendUndeadSpell: 'against the spells of fiends and undead',
  vsSpellWithin5ft: 'against the spells of a caster within 5 feet',
  onlyTarget: 'against what targets you alone',
  toConcentrate: 'to keep concentration',
  vsMarked: 'against the creature you named',
  withMarked: 'when you and the creature you named are both within 5 feet of the target',
  vsGrappled: 'against a creature you grapple',
  vsTrap: 'against traps',
  vsAuraHolder: 'against the spells and features of the aura\'s holder',
  ...(Object.fromEntries(DAMAGE_TYPES.map((t) => [`vsDamage:${t}`, `against ${t} damage`])) as Record<`vsDamage:${DamageType}`, string>),
  vsNotActed: 'against a creature that has not taken a turn yet',
  vsSurprised: 'against a surprised creature',
  vsHurt: 'against a creature that misses hit points',
  vsAlone: 'against a creature with none of its side within 5 feet',
  onFirstTurn: 'on your first turn of a fight',
  vsProne: 'against being knocked prone',
  aloneWithTarget: 'when only the target is within 5 feet',
  vsSmallerThanMount: 'from a mount, against an unmounted creature smaller than it',
  notVsMarker: 'against another creature than the one this came from',
  markerWithin5ft: 'when that creature is within 5 feet',
  thrown: 'with a thrown weapon',
};

/** Whether a modifier's selector names this roll: the same kind, and its ability and skill where it names them. */
const matches = (sel: RollSelector, on: RollSelector): boolean => on.kind === sel.kind && (!on.ability || on.ability === sel.ability) && (!on.skill || on.skill === sel.skill);

const scoreOf = (data: unknown, key: AbilityKey): number | undefined => {
  const score = rec(rec(rec(data).stats)[FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)]]).score;
  return typeof score === 'number' && Number.isFinite(score) ? sheetAbilityScore(data, FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)], score) : undefined;
};

/**
 * The reasons roll modifiers give a roll: advantage, disadvantage, no advantage,
 * an automatic failure or success, and a floor (a d20 counted as at least a
 * value, or a total of at least an ability score; `data` is read for the
 * score). `ctx` says which tags hold; one it leaves out makes the reason
 * conditional (shown, not counted), as rollModeFor does for a prone target,
 * with `conditional` reading after "if" (CONTEXT_WORDS). A tag it says does not
 * hold drops the reason.
 */
export function rollReasons(sel: RollSelector, mods: readonly SourcedModifier[], ctx: Partial<Record<SheetTag | ContextTag, boolean>>, data?: unknown): RollModeReason[] {
  return sourcedReasons(sel, mods, ctx, data).map(({ reason }) => reason);
}

/** `rollReasons` with the source of each, for a note that draws its feature's symbol (rollNoteParts). */
function sourcedReasons(sel: RollSelector, mods: readonly SourcedModifier[], ctx: Partial<Record<SheetTag | ContextTag, boolean>>, data?: unknown): Array<{ reason: RollModeReason; source: EffectSource }> {
  return mods.flatMap(({ source, modifier: m }): Array<{ reason: RollModeReason; source: EffectSource }> => {
    if ((m.kind !== 'roll' && m.kind !== 'minRoll') || !matches(sel, m.on)) return [];
    // No state tag is left here: collectModifiers settled them (states.ts).
    const when = (m.when ?? []) as Array<SheetTag | ContextTag>;
    if (when.some((tag) => ctx[tag] === false)) return [];
    const unknown = when.filter((tag) => ctx[tag] === undefined);
    const conditional = unknown.map((tag) => CONTEXT_WORDS[tag as ContextTag] ?? tag).join(' and ');
    const note = { label: source.name, ...(conditional && { conditional }) };
    if (m.kind === 'roll') return [{ source, reason: { ...note, effect: m.mode } }];
    if (typeof m.value === 'number') return [{ source, reason: { ...note, effect: 'min', amount: m.value } }];
    const score = m.ofScore ? scoreOf(data, m.ofScore) : undefined;
    return score === undefined ? [] : [{ source, reason: { ...note, effect: 'minTotal', amount: score } }];
  });
}

/**
 * What the sheet itself tells holds for a roll: no body armor, no shield; whether
 * a check includes the proficiency bonus (a skill or a custom skill it is proficient
 * in, but not a plain ability check, a save or initiative). A check that names neither
 * an ability nor a skill may be a tool's, so that stays open.
 */
function sheetRollContext(data: unknown, sel: RollSelector): Partial<Record<SheetTag | ContextTag, boolean>> {
  const held = (e: Record<string, unknown>) => e.proficient === true || e.expertise === true;
  const custom = list(rec(data).customSkills).map(rec).find((c) => typeof c.name === 'string' && c.name.toLowerCase() === sel.skill?.toLowerCase());
  const withProficiency = sel.kind !== 'check' ? false : !sel.skill ? (sel.ability ? false : undefined) : held(custom ?? rec(rec(rec(data).skills)[sel.skill]));
  return { ...sheetTags(data), withProficiency };
}

/**
 * `rollReasons` for a roll the sheet makes: what the sheet tells is counted
 * (sheetRollContext), `ctx` adds what the table told, and the rest stays conditional.
 */
export function sheetRollReasons(data: unknown, sel: RollSelector, mods: readonly SourcedModifier[], ctx: Partial<Record<SheetTag | ContextTag, boolean>> = {}): RollModeReason[] {
  return rollReasons(sel, mods, { ...sheetRollContext(data, sel), ...ctx }, data);
}

/**
 * What a roll's features say that the dice do not take: the reasons that wait on a context ("Advantage against
 * magic: Gnome Cunning"), a floor ("a d20 counts as at least 10: Reliable Talent") and no advantage. They
 * are shown with the roll's breakdown, before it is made, and never counted.
 */
export function rollNotes(data: unknown, sel: RollSelector, mods: readonly SourcedModifier[]): string[] {
  return [...sheetRollReasons(data, sel, mods).flatMap((r) => {
    const outcome = { adv: 'Advantage', dis: 'Disadvantage', fail: 'Automatic failure', success: 'Automatic success', noAdv: 'No advantage', min: `A d20 counts as at least ${r.amount}`, minTotal: `The total counts as at least ${r.amount}`, modifier: '' }[r.effect];
    if (r.conditional) return [`${outcome} ${r.conditional}: ${r.label}`];
    return r.effect === 'min' || r.effect === 'minTotal' || r.effect === 'noAdv' ? [`${outcome}: ${r.label}`] : [];
  }), ...situationOffers(data, sel, mods).map((o) => `${situationWords(o)} ${o.text}: ${o.name}`)];
}

/**
 * `rollNotes` as parts: the feature or item that says it (a term, so it carries its symbol), then what it says ("at least 10" on a d20,
 * "Advantage against magic"). The same notes, in the same order; the sentence stays the roll's accessible text.
 */
export interface RollNote { term: BreakdownTerm; text: string; /** The die the text is about (a floor on the d20). */ die?: 20 }
export function rollNoteParts(data: unknown, sel: RollSelector, mods: readonly SourcedModifier[]): RollNote[] {
  const reasons = sourcedReasons(sel, mods, sheetRollContext(data, sel), data);
  const told = situationOffers(data, sel, mods).map((o): RollNote => ({ term: sourceTerm({ kind: 'feature', name: o.name }, 0), text: `${situationWords(o)} ${o.text}` }));
  return [...reasons.flatMap(({ reason: r, source }): RollNote[] => {
    const term = sourceTerm(source, 0);
    if (r.conditional) return [{ term, text: `${{ adv: 'Advantage', dis: 'Disadvantage', fail: 'Automatic failure', success: 'Automatic success', noAdv: 'No advantage', min: `At least ${r.amount} on the d20`, minTotal: `Total at least ${r.amount}`, modifier: '' }[r.effect]} ${r.conditional}` }];
    if (r.effect === 'min') return [{ term, text: `at least ${r.amount}`, die: 20 }];
    if (r.effect === 'minTotal') return [{ term, text: `total at least ${r.amount}` }];
    return r.effect === 'noAdv' ? [{ term, text: 'no advantage' }] : [];
  }), ...told];
}

// ---------------------------------------------------------------------------
// Proficiency, ability checks, hit points and ability scores
// ---------------------------------------------------------------------------

const PROFICIENCY_WORTH = { none: () => 0, half: (p: number) => Math.floor(p / 2), halfUp: (p: number) => Math.ceil(p / 2), proficient: (p: number) => p, expertise: (p: number) => 2 * p } as const;

/** What a proficiency bonus is worth with a level of proficiency. */
export const proficiencyWorth = (level: keyof typeof PROFICIENCY_WORTH, bonus: number): number => PROFICIENCY_WORTH[level](bonus);

/** A roll the proficiency modifiers read: a save by its ability, or a skill (null for a plain ability check, initiative with Dexterity) by its ability. */
export type ProficiencySubject = { what: 'save'; ability: AbilityKey } | { what: 'skill'; skill: string | null; ability: AbilityKey | null } | { what: 'tool'; name: string };

/**
 * The term the proficiency modifiers add to a save or a skill: what the best
 * of them is worth beyond what the sheet already has (`have`), named after its
 * source ("Jack of All Trades +1"). One term at most: proficiencies do not stack.
 * A skill's key is a skill, its ability or `*`; a save's key is its ability or `*`; a tool's key is its name or `*`.
 */
export function grantedProficiencyTerms(subject: ProficiencySubject, have: 'none' | 'proficient' | 'expertise', mods: readonly SourcedModifier[], data: unknown): BreakdownTerm[] {
  const bonus = sheetProficiencyBonus(data);
  const held = proficiencyWorth(have, bonus);
  let best: BreakdownTerm | undefined;
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'proficiency' || m.what !== subject.what) continue;
    const key = m.key.trim().toLowerCase();
    const hits = key === '*' || (subject.what === 'tool' ? key === subject.name.trim().toLowerCase() : key === subject.ability) || (subject.what === 'skill' && !!subject.skill && key === subject.skill.toLowerCase());
    const gain = hits ? proficiencyWorth(m.level, bonus) - held : 0;
    // A whole bonus or more is proficiency (`granted`), which the proficiency die and automatic success read; a half is a number.
    if (gain > 0 && (!best || gain > best.amount)) best = { ...sourceTerm(source, gain), ...(gain >= bonus && { granted: true as const }) };
  }
  return best ? [best] : [];
}

/** A switch a check's menu offers for what the app cannot know (model.ts `situation`): `key` tells it from the others, `plus` is what it adds to the bonus, 0 for advantage. */
export interface SituationOffer { key: string; name: string; text: string; does: Extract<Modifier, { kind: 'situation' }>['does']; plus: number }
/** What a switch does, in words: "Advantage", "Double proficiency +3". */
export const situationWords = ({ does, plus }: Pick<SituationOffer, 'does' | 'plus'>): string => (does === 'adv' ? 'Advantage' : `Double proficiency +${plus}`);

/** The switches the holder's features offer on this check, one that would change nothing left out. What the check has of the proficiency bonus already, by the sheet or a feature, counts toward the double. */
export function situationOffers(data: unknown, sel: RollSelector, mods: readonly SourcedModifier[]): SituationOffer[] {
  const custom = list(rec(data).customSkills).map(rec).find((c) => typeof c.name === 'string' && c.name.toLowerCase() === sel.skill?.toLowerCase());
  const entry = sel.skill ? custom ?? rec(rec(rec(data).skills)[sel.skill]) : {};
  const have = entry.expertise === true ? 'expertise' : entry.proficient === true ? 'proficient' : 'none';
  const bonus = sheetProficiencyBonus(data);
  const held = proficiencyWorth(have, bonus) + grantedProficiencyTerms({ what: 'skill', skill: sel.skill ?? null, ability: sel.ability ?? null }, have, mods, data).reduce((sum, t) => sum + t.amount, 0);
  const out = new Map<string, SituationOffer>();
  for (const { source, modifier: m } of mods) {
    if (m.kind !== 'situation' || !matches(sel, m.on)) continue;
    const plus = m.does === 'adv' || (m.does === 'double' && held < bonus) ? 0 : Math.max(0, 2 * bonus - held);
    const key = `${source.name}: ${m.text}`;
    if ((m.does === 'adv' || plus > 0) && !out.has(key)) out.set(key, { key, name: source.name, text: m.text, does: m.does, plus });
  }
  return [...out.values()];
}

/** The roll with what the switches that are on add to its bonus; of two that double the proficiency bonus one counts. Their names go into its purpose. */
export function withTold(expression: string, purpose: string, told: readonly SituationOffer[]): { expression: string; purpose: string; plus: number } {
  const best = told.reduce<SituationOffer | null>((top, o) => (o.plus > (top?.plus ?? 0) ? o : top), null);
  return best ? { expression: `${expression}+${best.plus}`, purpose: `${purpose} (${best.name}: double proficiency)`, plus: best.plus } : { expression, purpose, plus: 0 };
}

/**
 * What effects add to a plain ability check, or to initiative with Dexterity
 * (`also: ['initiative']`): bonuses to this ability's checks and to all, and
 * the half proficiency a feature gives where none is held (Jack of All Trades).
 */
export function checkTerms(data: unknown, ability: AbilityKey, mods: readonly SourcedModifier[], also: readonly StatTarget[] = []): BreakdownTerm[] {
  return [
    ...grantedProficiencyTerms({ what: 'skill', skill: null, ability }, 'none', mods, data),
    ...statTerms([`check.${ability}`, 'check.all', ...also], mods, data),
  ];
}

/** What features add to a death saving throw: the bonuses to all saving throws (Stone of Good Luck), not those to one ability's. */
export function deathSaveBonus(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data)): number {
  return statTerms(['save.all'], mods, data).reduce((total, term) => total + term.amount, 0);
}

/**
 * What a level taken adds to the hit point maximum beyond the die and
 * Constitution: the `hpMaxPerLevel` bonuses (Draconic Resilience, Dwarven
 * Toughness). One that counts a class's levels counts only for a level in that
 * class (`takenClass`). Applied when a level is taken, never read back as a
 * term: the maximum is stored.
 */
export function hpMaxPerLevelBonus(data: unknown, mods: readonly SourcedModifier[], takenClass?: string): number {
  return mods.reduce((total, { modifier: m }) => {
    if (m.kind !== 'bonus' || m.target !== 'hpMaxPerLevel' || m.amount === undefined) return total;
    const owner = readLevelFormula(m.amount)?.class;
    if (owner && owner !== ANY_CLASS && takenClass !== undefined && owner.toLowerCase() !== takenClass.trim().toLowerCase()) return total;
    return total + formulaValue(m.amount, data);
  }, 0);
}

/**
 * A stat the sheet reads with what items make of the stored value (`score.<key>`, `proficiencyBonus`): first the values set (a
 * plain one instead of the stored value, an `ifHigher` one where it is more), then the bonuses. Constant amounts only: it runs
 * under every ability modifier, so it may not read one. A score the DM set (a lasting change, lasting.ts) stands in for the stored
 * one, the one given last where there are several. Nothing falls below 0.
 */
export function modifiedStat(data: unknown, target: 'proficiencyBonus' | `score.${AbilityKey}`, stored: number): number {
  const mods = sheetModifiers(data).filter(({ modifier: m }) => (m.kind === 'bonus' || m.kind === 'set') && m.target === target);
  if (mods.length === 0) return stored;
  const tags = sheetTags(data);
  const on = mods.flatMap(({ modifier: m, lasting }) => (!(lasting && m.kind === 'set') && (m.kind === 'bonus' || m.kind === 'set') && holds(m.when, tags) ? [m] : []));
  const set = (ifHigher: boolean) => on.flatMap((m) => (m.kind === 'set' && typeof m.value === 'number' && !m.plusAbility && !!m.ifHigher === ifHigher ? [m.value] : []));
  const given = mods.flatMap(({ modifier: m, lasting }) => (lasting && m.kind === 'set' && typeof m.value === 'number' ? [m.value] : [])).pop();
  const instead = set(false);
  const base = Math.max(instead.length > 0 ? Math.max(...instead) : given ?? stored, ...set(true));
  return Math.max(0, on.reduce((value, m) => {
    if (m.kind !== 'bonus' || typeof m.amount !== 'number' || (m.max !== undefined && value >= m.max)) return value;
    return Math.min(m.max ?? Infinity, value + m.amount);
  }, base));
}

/**
 * What `ability.<key>` bonuses raise a score by (Primal Champion: +4 Strength
 * and Constitution at 20th level). The score is stored, so this is applied
 * once when the level that gives it is taken (levelUp.ts), by the difference
 * between the sheet after and before; it is never added to a stored score on read.
 */
export function abilityScoreBonus(data: unknown, key: AbilityKey, mods: readonly SourcedModifier[] = sheetModifiers(data)): number {
  return statTerms([`ability.${key}`], mods, data).reduce((total, term) => total + term.amount, 0);
}

/**
 * What items in use do to the hit point maximum through Constitution (SRD 5.1: "as though you had the new modifier from
 * 1st level"): the change of the modifier for each level. The stored maximum rests on the stored score, so only what is
 * read on top of it (`score.con`, sheetAbilityScore) counts; `ability.con` is written into the score and counted when the level is taken.
 */
function constitutionHpTerms(data: unknown): BreakdownTerm[] {
  const stored = rec(rec(rec(data).stats).constitution).score;
  if (typeof stored !== 'number') return [];
  const score = sheetAbilityScore(data, 'constitution', stored);
  const amount = (abilityModifier(score) - abilityModifier(stored)) * sheetTotalLevel(data);
  return amount ? [{ ...abilityTermOf('con', amount), label: `Constitution ${score}` }] : [];
}

/**
 * The terms that change the hit point maximum: Constitution raised by an item, the `hpMax` bonuses (Aid: +5), labelled by
 * source, and last what exhaustion 4 takes of it all (the 2014 rule halves it: exhaustionHitPointMaximum). Read through
 * on every view and every change, never written: the stored maximum stays as it is, so ending any of them needs no undo
 * (hitPoints.ts hitPointsWithMaxBonus). `rule` is the campaign's (exhaustionRuleOf).
 */
export function hpMaxTerms(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data), rule?: ExhaustionRule): BreakdownTerm[] {
  const terms = [...constitutionHpTerms(data), ...statTerms(['hpMax'], mods, data)];
  // "Its hit point maximum can't be reduced" (`hpMaxKept`): a reduction counts for nothing while it lasts, exhaustion's too.
  if (mods.some(({ modifier: m }) => m.kind === 'hpMaxKept')) return terms.filter((t) => t.amount >= 0);
  const { hp, exhaustionLevel: tired } = rec(data);
  const stored = rec(hp).maximum;
  if (typeof stored !== 'number') return terms;
  const whole = Math.max(0, terms.reduce((total, t) => total + t.amount, stored));
  // Half of 1 is still 1: a lowered maximum alone brings nobody to 0.
  const lost = Math.max(Math.min(whole, 1), exhaustionHitPointMaximum(whole, tired, rule)) - whole;
  return lost ? [...terms, { label: `Exhaustion ${exhaustionLevel(tired)}`, amount: lost, kind: 'condition' }] : terms;
}

/** What hpMaxTerms add to the stored hit point maximum, in all; below 0 where they lower it. */
export function hpMaxBonus(data: unknown, mods: readonly SourcedModifier[] = sheetModifiers(data), rule?: ExhaustionRule): number {
  return hpMaxTerms(data, mods, rule).reduce((total, term) => total + term.amount, 0);
}

/**
 * The farthest reach in feet of a sense among these effects (Darkvision: 60),
 * 0 for none. Senses do not add up: the strongest counts, as a creature with
 * darkvision of its own gains nothing from a shorter one. One that waits for a
 * state counts only while another of these effects carries the state; one kept
 * on a sheet is not known here, and the sense is off. `holder`: what is known of
 * the creature (`conditions`, `hp`), for a state that ends when it is unconscious.
 */
export function strongestSense(effects: readonly Effect[] | undefined, sense: Extract<Modifier, { kind: 'sense' }>['sense'], holder?: unknown): number {
  return whileInState(sourced(effects), statesOn({ sheet: holder, applied: effects })).reduce((best, { modifier: m }) => (m.kind === 'sense' && m.sense === sense && Number.isFinite(m.feet) && m.feet > best ? m.feet : best), 0);
}

/**
 * The farthest reach in feet of each sense a sheet gives: its features, items
 * in use and active effects (`sense` modifiers), the effects `applied` from
 * outside, and for darkvision the sheet's own `darkvisionFeet` (the species'
 * number, or typed). Senses do not add up: the farthest counts. 0 for none.
 * `noStates` leaves out what waits for a state: what a token keeps a copy of, which no state's end would take back.
 */
export function sheetSenses(sheet: unknown, applied?: readonly Effect[], noStates?: true): Record<(typeof SENSES)[number], number> {
  const own = rec(sheet).darkvisionFeet;
  const out = Object.fromEntries(SENSES.map((s) => [s, 0])) as Record<(typeof SENSES)[number], number>;
  if (typeof own === 'number' && Number.isFinite(own) && own > 0) out.darkvision = own;
  for (const { modifier: m } of collectModifiers({ sheet, applied, noStates })) {
    if (m.kind === 'sense' && (SENSES as readonly string[]).includes(m.sense) && Number.isFinite(m.feet) && m.feet > out[m.sense]) out[m.sense] = m.feet;
  }
  return out;
}

/** The senses a stat block's line names, in feet ("blindsight 60 ft., passive Perception 11"); 0 for none. */
export function printedSenses(text: unknown): Record<'darkvision' | 'blindsight' | 'truesight', number> {
  const feet = (sense: string) => Number((typeof text === 'string' ? new RegExp(`\\b${sense}\\s+(\\d{1,4})\\s*(?:ft|feet)\\b`, 'i').exec(text) : null)?.[1] ?? 0);
  return { darkvision: feet('darkvision'), blindsight: feet('blindsight'), truesight: feet('truesight') };
}

/** The senses of the form a sheet is in (SRD 5.1, Wild Shape, Polymorph), from the copy of its creature the form keeps. */
export const formSenses = (sheet: unknown) => printedSenses(rec(rec(rec(rec(rec(sheet).hp).form).creature).statBlock).senses);

/**
 * A sheet as its senses are read: in a form, without the features, items and species that give the creature's own special
 * senses (SRD 5.1, Wild Shape); the effects on it stay.
 */
export function sensingSheet(sheet: unknown): unknown {
  const { hp, conditions, activeEffects } = rec(sheet);
  return rec(hp).form ? { hp, conditions, activeEffects } : sheet;
}

/**
 * What a creature senses beyond what its token carries, in feet, for a judgement of who sees whom: the `sense` modifiers
 * of its sheet and the effects on it, and in a form the effects' and the form's own alone (sensingSheet).
 * `inDarkness`: how far it sees normally in darkness, magical too (Devil's Sight).
 */
export function liveSenses(sheet: unknown, applied?: readonly Effect[]): Record<'darkvision' | 'blindsight' | 'truesight' | 'inDarkness', number> {
  const out = { ...formSenses(sheet), inDarkness: 0 };
  for (const { modifier: m } of collectModifiers({ sheet: sensingSheet(sheet), applied })) {
    if (m.kind !== 'sense') continue;
    const sense = m.sense === 'darkvision' && m.normalInDark ? 'inDarkness' : m.sense === 'darkvision' || m.sense === 'blindsight' || m.sense === 'truesight' ? m.sense : null;
    if (sense && m.feet > out[sense]) out[sense] = m.feet;
  }
  return out;
}

/** Whether a sheet carries a roll reason that waits on the context tag (Sunlight Sensitivity on `inSunlight`): the roll popup offers its switch. */
export function waitsOnContext(mods: readonly SourcedModifier[], tag: ContextTag): boolean {
  return mods.some(({ modifier: m }) => (m.kind === 'roll' || m.kind === 'minRoll') && (m.when ?? []).includes(tag));
}
