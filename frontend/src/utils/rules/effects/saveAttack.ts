// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * A feature that asks others for a saving throw (model.ts FeatureSaveAttack: Breath Weapon, Intimidating Presence): which one a
 * listed feature has, its numbers on this sheet, what a use takes from the sheet and what a failure leaves. Pure; the server
 * reads all of it from the stored sheet and resolves it as a spell's save (services/featureSave.ts, services/combatEvents.ts).
 */

import { readFeatureUses, type FeatureEntry } from '../../featureEntries';
import { costAmount, costPayerNames, fifthEditionSpellSaveDC, sheetHasClass } from '../fifthEdition';
import { withSpellAbility } from '../spellAbility';
import { namedCostAfter } from './dice';
import { formulaValue } from './formula';
import { noCountToPay } from './heal';
import { readEffects, type AbilityKey, type DamageType, type Effect, type FeatureSaveAttack, type SaveAttackArea } from './model';
import { dragonbornAncestry } from './res';
import { baseFeatureName, mappingKeyParts, srdMappingByName } from './srdFeatures';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const lower = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const named = (sheet: unknown): string[] => [...list(rec(sheet).featuresAndTraits), ...list(rec(sheet).features)].flatMap((f) => {
  const name = typeof f === 'string' ? f : rec(f).name;
  return typeof name === 'string' ? [name] : [];
});

/**
 * Whether the SRD feature of this mapping key is the one the sheet lists: by the origin the entry names, else by the sheet's race
 * or classes. A feature of the same name from anywhere else is not it.
 */
function isTheSrds(sheet: unknown, entry: Pick<FeatureEntry, 'origin'>, key: string): boolean {
  const { kind, owner } = mappingKeyParts(key);
  if (entry.origin) return entry.origin.kind === kind && (owner === '*' || lower(entry.origin.owner) === owner);
  if (owner === '*') return true;
  if (kind === 'class') return sheetHasClass(sheet, owner);
  if (kind === 'subclass') return list(rec(sheet).classes).some((c) => lower(rec(c).subclass) === owner);
  return kind === 'species' && (new RegExp(`\\b${owner}\\b`).test(lower(rec(sheet).race)) || (owner === 'dragonborn' && dragonbornAncestry(rec(sheet).race, named(sheet)) !== undefined));
}

/** The save a listed feature asks for: its own effects', else its SRD mapping's; undefined for a feature that asks for none. */
export function saveAttackOf(sheet: unknown, entry: Pick<FeatureEntry, 'name' | 'effects' | 'uses' | 'origin' | 'blocksMode'>): FeatureSaveAttack | undefined {
  const mapped = srdMappingByName(entry.name);
  const effects = readEffects(entry.effects)
    ?? (entry.blocksMode?.effects !== 'manual' && mapped && isTheSrds(sheet, entry, mapped.key) ? mapped.mapping.effects : undefined);
  const found = effects?.flatMap((e) => (e.off ? [] : e.modifiers)).find((m) => m.kind === 'saveAttack');
  return found?.kind === 'saveAttack' && (found.atWill || found.cost || !noCountToPay(entry)) ? found : undefined;
}

/** A feature's save on this sheet: `dice` as one roll, null where it deals no damage. */
export interface SaveAttackFacts { attack: FeatureSaveAttack; area: SaveAttackArea; ability: AbilityKey; dc: number; dice: string | null; type: DamageType | null }

/** The highest DC a stored event keeps (validators/combatEvent.ts). */
const DC_MAX = 40;

export function saveAttackFacts(sheet: unknown, attack: FeatureSaveAttack): SaveAttackFacts | { problem: string } {
  const by = attack.by === 'ancestry' ? dragonbornAncestry(rec(sheet).race, named(sheet)) : undefined;
  const area = by && by !== 'open' ? by.area : attack.area;
  const ability = by && by !== 'open' ? by.ability : attack.ability;
  if (!area || !ability) return { problem: 'Choose the draconic ancestry on the sheet first' };
  const dc = attack.dc === 'spellDC' ? fifthEditionSpellSaveDC(withSpellAbility(sheet, attack.class ? { class: attack.class } : {})) : formulaValue(attack.dc, sheet);
  const count = attack.damage ? Math.min(100, Math.max(0, formulaValue(attack.damage.dice.count, sheet))) : 0;
  const flat = attack.damage?.amount === undefined ? 0 : Math.max(0, formulaValue(attack.damage.amount, sheet));
  return {
    attack, area, ability, dc: Math.min(DC_MAX, Math.max(1, dc)),
    dice: count > 0 ? `${count}d${attack.damage!.dice.sides}${flat > 0 ? `+${flat}` : ''}` : null,
    type: attack.damage?.type ?? (by && by !== 'open' ? by.type : null),
  };
}

/** The sheet's features after one use of feature `index` (null: a use changes none), or in words why there is none left. */
export function saveAttackSpent(features: readonly FeatureEntry[], index: number, attack: FeatureSaveAttack, sheet: unknown): { features: FeatureEntry[] | null } | { problem: string } {
  if (attack.atWill) return { features: null };
  const entry = features[index];
  if (!entry) return { problem: 'That feature is not on the sheet' };
  if (attack.cost) return namedCostAfter(features, costPayerNames(attack.cost), costAmount(attack.cost, sheet), sheet);
  const uses = readFeatureUses(entry.uses);
  if (!uses) return { problem: `${entry.name} has no count of uses` };
  if (uses.used >= uses.max) return { problem: `No uses of ${entry.name} left` };
  return { features: features.map((f, i) => (i === index ? { ...entry, uses: { ...uses, used: uses.used + 1 } } : f)) };
}

const sourceOf = (name: string): Effect['source'] => ({ kind: 'feature', name });

/** What a failed save leaves on the creature, counted on the user's turns; undefined where the feature gives no condition. The save made again is against `dc`. */
export function saveAttackEffect(name: string, { attack: { condition }, ability, dc }: Pick<SaveAttackFacts, 'ability' | 'dc'> & { attack: Pick<FeatureSaveAttack, 'condition'> }): Effect | undefined {
  if (!condition) return undefined;
  const hooks: NonNullable<Effect['hooks']> = [
    // Its clock counts as the user's turn starts: one round more, over at the end of the turn that leaves the last one (model.ts HookAction `end`).
    ...(condition.untilTurnEnd ? [{ at: 'turnEnd' as const, of: 'source' as const, action: { end: true as const } }] : []),
    ...(condition.repeat ? [{ at: 'turnEnd' as const, of: 'target' as const, action: { save: { ability, dc }, onSuccess: 'end' as const } }] : []),
    ...(condition.endsApart ? [{ at: 'turnEnd' as const, of: 'target' as const, action: { endApart: condition.endsApart } }] : []),
  ];
  return {
    name, source: sourceOf(name), modifiers: [{ kind: 'condition', condition: condition.gives }],
    duration: { rounds: condition.rounds + (condition.untilTurnEnd ? 1 : 0) }, tone: 'harmful', ...(hooks.length > 0 && { hooks }),
  };
}

/** What keeps a creature that succeeded safe from this user's feature for `immuneRounds`; undefined for a feature that may try again. For the DM alone. */
export const saveAttackImmunity = (name: string, { immuneRounds }: FeatureSaveAttack): Effect | undefined =>
  (immuneRounds ? { name: `Safe from ${name}`, source: sourceOf(name), modifiers: [], duration: { rounds: immuneRounds }, tone: 'neutral' } : undefined);

/** What one that makes the save has all the same, under a name of its own so that it never takes the place of what a failure leaves; undefined for a feature that leaves nothing. */
export const saveAttackPassed = (name: string, { passed }: FeatureSaveAttack): Effect | undefined =>
  (passed ? { name: `${name} (saved)`, source: sourceOf(name), modifiers: passed.modifiers, duration: { rounds: passed.rounds }, tone: 'harmful' } : undefined);

/** A feature's name as its effects carry it: without what a bracket after it says ("Breath Weapon (Red)"). */
export const saveAttackName = (entry: Pick<FeatureEntry, 'name'>): string => entry.name.replace(/\s*\([^)]*\)\s*$/, '').trim() || baseFeatureName(entry.name);
