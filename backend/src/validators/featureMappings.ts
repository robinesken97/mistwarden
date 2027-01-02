// Added for Mistwarden on 2026-12-12.
/**
 * An instance's feature mapping (the FeatureMapping table): what a library
 * feature or item does, in the shape of the SRD table in code
 * (rules/effects/srdFeatures.ts FeatureMapping). Every block is checked as a
 * sheet's feature entry checks it; `uses` counts by a formula, as the SRD
 * table's do.
 */

import { z } from 'zod';
import { FEATURE_RECHARGES, type FeatureRecharge } from '../utils/featureEntries';
import { FEATURE_KINDS, GRANT_WHATS, TRANSFORM_SPEEDS } from '../utils/rules/effects/srdFeatures';
import { CHOICE_SWAPS, CHOICE_TEXT_MAX, CHOICE_WRITES } from '../utils/rules/effects/choices';
import { ABILITY_KEYS, CREATURE_TYPES } from '../utils/rules/fifthEdition';
import { mappingName } from '../utils/rules/effects/resync';
import { spellKey } from '../utils/rules/effects/srdSpells';
import { ITEM_KINDS } from './items';
import type { FeatureMapping } from '../utils/rules/effects/srdFeatures';
import { aheadHasUses, featureEffectFields, featureNoteSchema, formulaSchema, listSpellsSchema } from './effects';
import { damageRiderSchema, dieActionSchema, featureCostSchema, featureGrantSchema, featurePoolSchema, rerollRuleSchema } from './game-systems/featureEntry.schema';

const choiceName = z.string().trim().min(1).max(CHOICE_TEXT_MAX);

/** The most proficiency grants of one feature, or of one class's multiclassing (validators/classes.ts). */
export const PROF_GRANTS_MAX = 6;
/** Proficiencies or expertise given outright or picked by the player (rules/effects/srdFeatures.ts ProfGrant). */
export const profGrantSchema = z.object({
  what: z.enum(GRANT_WHATS),
  give: z.array(z.string().trim().min(1).max(100)).min(1).max(12).optional(),
  pick: z.object({
    count: z.number().int().min(1).max(6),
    from: z.array(z.string().trim().min(1).max(100)).min(1).max(30).optional(),
    fromClassList: z.literal(true).optional(),
  }).strict().optional(),
  level: z.literal('expertise').optional(),
}).strict().refine((g) => !!g.give !== !!g.pick, { message: 'A grant gives or lets the player pick' });

/** A choice of N options from a list (rules/effects/choices.ts FeatureChoice): each option a name, its prerequisites as data. */
export const featureChoiceSchema = z.object({
  name: choiceName,
  count: formulaSchema,
  options: z.array(z.object({
    name: choiceName.refine((s) => !/[(),:]/.test(s), { message: 'An option name holds no parenthesis, comma or colon' }),
    prereq: z.object({
      level: z.number().int().min(1).max(20).optional(),
      option: choiceName.optional(),
      spell: choiceName.optional(),
    }).strict().optional(),
    detail: z.literal('required').optional(),
  }).strict()).min(1).max(60)
    .refine((options) => new Set(options.map((o) => o.name.toLowerCase())).size === options.length, { message: 'Each option once' }),
  group: z.string().trim().min(1).max(40).optional(),
  write: z.enum(CHOICE_WRITES).optional(),
  prefix: z.string().max(40).optional(),
  swap: z.enum(CHOICE_SWAPS).optional(),
  extend: z.literal(true).optional(),
  // Its options go into items, so many at once (rules/effects/imbue.ts).
  imbue: z.object({ active: formulaSchema }).strict().optional(),
}).strict();

export const featureMappingSchema = z.object({
  uses: z.object({
    max: formulaSchema,
    recharge: z.enum(FEATURE_RECHARGES as [FeatureRecharge, ...FeatureRecharge[]]),
    refill: z.enum(['empty', 'afterRests']).optional(),
    column: z.string().trim().min(1).max(40).optional(),
    distinct: z.literal(true).optional(),
    unlimitedFrom: z.number().int().min(1).max(20).optional(),
  }).strict().optional(),
  pool: featurePoolSchema.optional(),
  grant: featureGrantSchema.optional(),
  reroll: rerollRuleSchema.optional(),
  rider: damageRiderSchema.optional(),
  die: dieActionSchema.optional(),
  cost: featureCostSchema.optional(),
  effects: featureEffectFields.effects,
  learn: z.object({
    pick: z.object({
      count: z.number().int().min(1).max(5), level: z.number().int().min(0).max(9), castable: z.literal(true).optional(), withinKnown: z.literal(true).optional(), ritual: z.literal(true).optional(), list: z.string().trim().min(1).max(60).optional(), alwaysPrepared: z.literal(true).optional(),
      lists: z.array(z.string().trim().min(1).max(60)).min(1).max(12).optional(),
    }).strict().optional(),
    cantrips: z.array(z.string().trim().min(1).max(100)).min(1).max(5).optional(),
    ability: z.enum(ABILITY_KEYS).optional(),
  }).strict().optional(),
  grants: z.array(profGrantSchema).min(1).max(PROF_GRANTS_MAX).optional(),
  level: z.number().int().min(1).max(20).optional(),
  alwaysSpells: z.array(z.object({
    level: z.number().int().min(1).max(20),
    spells: z.array(z.string().trim().min(1).max(100)).min(1).max(10),
    // Only while the feature's own choice has this option picked, and the spells' level where the library does not say it.
    option: choiceName.optional(),
    spellLevel: z.number().int().min(0).max(9).optional(),
  }).strict()).min(1).max(80).optional(),
  listSpells: listSpellsSchema.optional(),
  choice: featureChoiceSchema.optional(),
  morePicks: z.object({ choice: z.string().trim().min(3).max(200), count: formulaSchema }).strict().optional(),
  // What an item gains that the option is put into.
  imbue: z.object({
    into: z.array(z.enum(ITEM_KINDS)).min(1).max(ITEM_KINDS.length).optional(),
    bonus: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    attunement: z.literal(true).optional(),
    effects: featureEffectFields.effects,
  }).strict().refine((i) => !!i.bonus || !!i.effects?.length, { message: 'What goes into an item gives it a bonus or an effect' }).optional(),
  // A line for the sheet with its number worked out, `{n}` in its place (srdFeatures.ts).
  note: featureNoteSchema.optional(),
  // Mistwarden (2026-12-18): a transforming feature's limits by class level (srdFeatures.ts TransformLimits), so an instance's feature can widen them.
  transform: z.object({
    class: z.string().trim().min(1).max(60),
    maxCr: z.array(z.object({ level: z.number().int().min(1).max(20), cr: z.number().min(0).max(30) }).strict()).min(1).max(20).optional(),
    types: z.array(z.string().trim().min(1).max(40)).min(1).max(10).optional(),
    noSpeed: z.array(z.object({ speed: z.enum(TRANSFORM_SPEEDS), below: z.number().int().min(1).max(21) }).strict()).min(1).max(TRANSFORM_SPEEDS.length).optional(),
    hoursDivisor: z.number().int().min(1).max(20).optional(),
    uses: z.number().int().min(1).max(4).optional(),
    action: z.enum(['action', 'bonus']).optional(),
  }).strict().optional(),
  turnsAlso: z.array(z.string().refine((t) => CREATURE_TYPES.includes(t), { message: 'A creature type' })).min(1).max(CREATURE_TYPES.length).optional(),
  pulls: z.literal(true).optional(),
  revives: z.object({ penalty: z.number().int().min(1).max(10).optional() }).strict().optional(),
  keepsConcentration: z.object({ spells: z.array(z.string().trim().min(1).max(100)).min(1).max(10).optional() }).strict().optional(),
  healsTransformedOnly: z.literal(true).optional(),
}).strict().refine(...aheadHasUses) as unknown as z.ZodType<FeatureMapping>;

/**
 * What a mapping's writer is told beside the answer: a damage rider without a `type` takes the weapon's (rules/effects/attacks.ts
 * attackDamage), which is right for Sneak Attack and wrong for a feature that names a type of its own.
 */
export function riderWarnings(mapping: Pick<FeatureMapping, 'rider' | 'effects'>): string[] {
  const untyped = [
    ...(mapping.rider && !mapping.rider.type ? ['rider'] : []),
    ...(mapping.effects ?? []).flatMap((e) => (e.modifiers.some((m) => m.kind === 'rider' && !m.rider.type) ? [`effect ${e.name}: rider`] : [])),
  ];
  return untyped.map((where) => `${where}: no damage type given, so its damage has the weapon's type`);
}

const keyName = z.string().trim().min(1).max(100);
/** A name may hold a colon ("Channel Divinity: Turn Undead"): the key's last part, read to its end (srdFeatures.ts mappingKeyParts). An owner may not. */
const keyPart = keyName.refine((s) => !s.includes(':'), { message: 'No colon in a key part' });

/** The only block a spell's mapping holds: the effect the spell puts on its targets (srdSpells.ts spellEffectFor), or several its caster picks one of (spellVariantsFor). */
const SPELL_MAPPING_KEYS = ['effects'];
/** The most effects one spell may be cast with, as many as the SRD's own (Bestow Curse: one per ability). */
export const SPELL_EFFECTS_MAX = 6;

/**
 * Writing one mapping: its key, lower cased (the name without its parenthesis), and the mapping, or null to delete it.
 * A spell (`spell:<name>`) has no owner: it is stored as `*`, and its mapping is 1 to 6 effects of distinct names and nothing else.
 */
export const FeatureMappingWriteSchema = z.object({
  kind: z.enum(FEATURE_KINDS),
  owner: keyPart.transform((s) => s.toLowerCase()).optional(),
  name: keyName.transform(mappingName).refine((s) => s.length > 0, { message: 'A name is required' }),
  source: z.string().trim().min(1).max(100).optional(),
  mapping: featureMappingSchema.nullable(),
}).strict().superRefine((w, ctx) => {
  if (w.kind !== 'spell') {
    if (w.owner === undefined) ctx.addIssue({ code: 'custom', path: ['owner'], message: 'An owner is required' });
    return;
  }
  if (w.owner !== undefined && w.owner !== '*') ctx.addIssue({ code: 'custom', path: ['owner'], message: 'A spell has no owner: leave it out, or send *' });
  if (w.mapping === null) return;
  if (Object.keys(w.mapping).some((k) => !SPELL_MAPPING_KEYS.includes(k)) || !w.mapping.effects?.length || w.mapping.effects.length > SPELL_EFFECTS_MAX) {
    ctx.addIssue({ code: 'custom', path: ['mapping'], message: `A spell maps to effects: [1 to ${SPELL_EFFECTS_MAX} effects] and nothing else` });
    return;
  }
  const { effects } = w.mapping;
  effects.forEach((effect, i) => {
    if (effect.source.kind !== 'spell') ctx.addIssue({ code: 'custom', path: ['mapping', 'effects', i, 'source', 'kind'], message: 'A spell\'s effect has source kind spell' });
    if (effect.state) ctx.addIssue({ code: 'custom', path: ['mapping', 'effects', i, 'state'], message: 'Only a feature names a state it can switch on: a spell\'s effect puts its target in one with inState' });
    if (effects.findIndex((e) => spellKey(e.name) === spellKey(effect.name)) < i) ctx.addIssue({ code: 'custom', path: ['mapping', 'effects', i, 'name'], message: 'Each of a spell\'s effects has a name of its own: the caster picks by it' });
  });
}).transform((w) => ({ ...w, owner: w.kind === 'spell' ? '*' : (w.owner as string) }));
export type FeatureMappingWrite = z.infer<typeof FeatureMappingWriteSchema>;

/** POST /api/characters/:id/feature-sync */
export const FeatureSyncSchema = z.object({ dryRun: z.boolean().optional() }).strict();

const names = z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().trim().min(1).max(100)).max(20));
/** GET /api/feature-mappings/origins: the names a sheet holds (`class`, `subclass` repeat), and the campaign whose own library rows count too. */
export const OriginsQuerySchema = z.object({
  class: names,
  subclass: names,
  race: z.string().trim().min(1).max(100).optional(),
  background: z.string().trim().min(1).max(100).optional(),
  campaignId: z.string().uuid().optional(),
  /** The character whose sheet it is: what it has of DM only entries counts too (services/heldEntries.ts). */
  characterId: z.string().uuid().optional(),
});
/** GET /api/feature-mappings: the campaign whose DM asks, for the mappings of its DM only entries. */
export const MappingsQuerySchema = OriginsQuerySchema.pick({ campaignId: true });
