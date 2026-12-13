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

import {
  ABILITY_LABELS,
  fifthEditionWornArmor,
  sheetClassLevel,
  sheetHasClass,
  type BreakdownTerm,
  type RollModeReason,
} from '../fifthEdition';
import { abilityKeyModifier, formulaTerms, formulaValue, isAbilityKey } from './formula';
import { readEffects, type ContextTag, type Effect, type EffectSource, type Modifier, type RollSelector, type SheetTag, type StatTarget, type When } from './model';
import { SRD_FEATURES, baseFeatureName, mappingKeyParts, readBlocksMode, srdMappingByName } from './srdFeatures';

/** One modifier with the effect and source it comes from. */
export interface SourcedModifier { source: EffectSource; effectName: string; modifier: Modifier }

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const named = (value: unknown, fallback: string): string => (typeof value === 'string' && value.trim() ? value.trim() : fallback);

function sourced(effects: readonly Effect[] | undefined, skip?: (m: Modifier) => boolean): SourcedModifier[] {
  return (effects ?? []).flatMap((effect) => (effect.off ? [] : effect.modifiers.filter((m) => !skip?.(m)).map((modifier) => ({ source: effect.source, effectName: effect.name, modifier }))));
}

/**
 * The sheet's active effects (the hand-managed list) as modifiers. Their
 * older fields are read through: `acBase` is a base of its own without body
 * armor where it beats the usual one (Mage Armor: 13 + Dexterity), `acBonus`
 * adds to the Armor Class. No migration: stored effects keep both.
 */
function activeEffectModifiers(data: unknown): SourcedModifier[] {
  return list(rec(data).activeEffects).flatMap((raw) => {
    const e = rec(raw);
    const name = named(e.name, 'Effect');
    const source: EffectSource = { kind: 'manual', name };
    const mods: Modifier[] = [];
    if (typeof e.acBase === 'number' && Number.isFinite(e.acBase)) mods.push({ kind: 'set', target: 'ac', value: e.acBase, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor'] });
    if (typeof e.acBonus === 'number' && e.acBonus !== 0) mods.push({ kind: 'bonus', target: 'ac', amount: e.acBonus });
    for (const m of list(e.modifiers)) if (rec(m).kind) mods.push(m as Modifier);
    return mods.map((modifier) => ({ source, effectName: name, modifier }));
  });
}

/** A class feature of a named class: had by having the class, not by being listed. */
const byClass = (key: string): boolean => {
  const { kind, owner } = mappingKeyParts(key);
  return kind === 'class' && owner !== '*';
};

/** The inventory rows in use: equipped, and attuned where the item asks for it. */
function rowsInUse(data: unknown): Array<Record<string, unknown>> {
  return list(rec(data).inventory).map(rec).filter((row) => row.equipped && !(row.requiresAttunement && !row.attuned));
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
 * `effectsOff` on a row switches its mapping off.
 */
export function collectModifiers(input: { sheet?: unknown; applied?: readonly Effect[] }): SourcedModifier[] {
  const data = input.sheet;
  const sheet = rec(data);
  // Each listed feature once, by name: the editor's field first, then the templates' (as collectSheetFeatures merges them).
  const entries = new Map<string, Record<string, unknown>>();
  for (const raw of [...list(sheet.featuresAndTraits), ...list(sheet.features)]) {
    const entry = typeof raw === 'string' ? { name: raw } : rec(raw); // an older sheet lists a feature as its name alone
    const name = typeof entry.name === 'string' ? baseFeatureName(entry.name.replace(/^fighting style:\s*/i, '')) : '';
    if (name && !entries.has(name)) entries.set(name, entry);
  }
  const own = (entry: Record<string, unknown> | undefined) => (entry ? readEffects(entry.effects) ?? (readBlocksMode(entry.blocksMode)?.effects === 'manual' ? [] : undefined) : undefined);

  const out: SourcedModifier[] = [];
  for (const [key, mapping] of Object.entries(SRD_FEATURES)) {
    if (!byClass(key) || !mapping.effects) continue;
    const { owner, name } = mappingKeyParts(key);
    const has = mapping.level === undefined ? sheetHasClass(data, owner) : sheetClassLevel(data, owner) >= mapping.level;
    if (has && !own(entries.get(name))) out.push(...sourced(mapping.effects)); // a listed entry with its own effects speaks below
  }
  for (const [name, entry] of entries) {
    const mapped = srdMappingByName(name);
    out.push(...sourced(own(entry) ?? (mapped && !byClass(mapped.key) && mappingKeyParts(mapped.key).kind !== 'item' ? mapped.mapping.effects : undefined)));
  }
  out.push(...activeEffectModifiers(data));
  for (const row of rowsInUse(data)) {
    const rowName = named(row.name, 'Item');
    const ownAc = typeof row.acBonus === 'number' && row.acBonus !== 0;
    if (ownAc) out.push({ source: { kind: 'item', name: rowName }, effectName: rowName, modifier: { kind: 'bonus', target: 'ac', amount: row.acBonus as number } });
    if (row.effectsOff === true) continue;
    // By base name, so the SRD's "Stone of Good Luck (Luckstone)" finds its key.
    const mapping = SRD_FEATURES[`item:*:${baseFeatureName(rowName)}`];
    out.push(...sourced(mapping?.effects, (m) => ownAc && m.kind === 'bonus' && m.target === 'ac'));
  }
  out.push(...sourced(input.applied));
  return out;
}

/** The sheet's own passive modifiers: what a breakdown counts when its caller passes none. */
export const sheetModifiers = (data: unknown): SourcedModifier[] => collectModifiers({ sheet: data });

/** The sheet tags that hold on this sheet: no body armor, no heavy armor, no shield. */
export function sheetTags(data: unknown): Record<SheetTag, boolean> {
  const { body, shield } = fifthEditionWornArmor(data);
  return { noBodyArmor: body === null, noHeavyArmor: body !== 'heavy', noShield: !shield };
}

/** Whether a modifier's `when` holds on the sheet. A roll-context tag never holds for a stat: its bonus is not counted. */
function holds(when: When | undefined, tags: Record<SheetTag, boolean>): boolean {
  return (when ?? []).every((tag) => tags[tag as SheetTag] === true);
}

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
    return amount ? [{ label: source.name, amount }] : [];
  });
}

/**
 * The bases a stat may take from `set` modifiers that hold, each as its terms:
 * the formula's (formulaTerms), the added ability right after the first
 * ("Base 10, Dexterity, Unarmored Defense (Constitution)"; "Mage Armor 13,
 * Dexterity"). `ifHigher` says whether the stat's usual base may still win.
 */
export function baseCandidates(target: StatTarget, mods: readonly SourcedModifier[], data: unknown): Array<{ terms: BreakdownTerm[]; ifHigher: boolean }> {
  const tags = sheetTags(data);
  return mods.flatMap(({ source, modifier: m }) => {
    if (m.kind !== 'set' || m.target !== target || !holds(m.when, tags)) return [];
    const terms = formulaTerms(m.value, data, source.name);
    if (isAbilityKey(m.plusAbility)) terms.splice(1, 0, { label: ABILITY_LABELS[m.plusAbility], amount: abilityKeyModifier(data, m.plusAbility) });
    return [{ terms, ifHigher: m.ifHigher === true }];
  });
}

/** How a roll-context tag reads in the roll menu, for a reason that holds only some of the time. */
const CONTEXT_WORDS: Record<ContextTag, string> = {
  vsMagic: 'against magic',
  vsPoison: 'against poison',
  vsFrightened: 'against being frightened',
  vsCharmed: 'against being charmed',
  inDimLight: 'in dim light',
  targetWithin5ft: 'when the target is within 5 feet',
  allyNearTarget: 'when an ally is near the target',
};

/**
 * The reasons `roll` modifiers give a roll: advantage, disadvantage or an
 * automatic failure. `ctx` says which tags hold; one it leaves out makes the
 * reason conditional (shown, not counted), as rollModeFor does for a prone
 * target. A tag it says does not hold drops the reason. An automatic success
 * has no place in a roll mode yet and is left out.
 */
export function rollReasons(sel: RollSelector, mods: readonly SourcedModifier[], ctx: Partial<Record<SheetTag | ContextTag, boolean>>): RollModeReason[] {
  return mods.flatMap(({ source, modifier: m }) => {
    if (m.kind !== 'roll' || m.mode === 'success' || m.on.kind !== sel.kind) return [];
    if ((m.on.ability && m.on.ability !== sel.ability) || (m.on.skill && m.on.skill !== sel.skill)) return [];
    const when = m.when ?? [];
    if (when.some((tag) => ctx[tag] === false)) return [];
    const unknown = when.filter((tag) => ctx[tag] === undefined);
    const conditional = unknown.map((tag) => CONTEXT_WORDS[tag as ContextTag] ?? tag).join(', ');
    return [{ label: source.name, effect: m.mode, ...(conditional && { conditional }) }];
  });
}
