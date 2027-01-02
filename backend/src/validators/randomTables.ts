// Added for Mistwarden on 2026-12-25.
// A random table as the DM writes it (routes/campaignTables.ts) and an archive
// carries it. Whether the rows cover the die is checked by
// services/randomTables.ts.

import { z } from 'zod';
import { ABILITY_KEYS, FIFTH_EDITION_SKILLS } from '../utils/rules/fifthEdition';
import { EFFECT_CONDITIONS, DAMAGE_TYPES } from '../utils/rules/effects/model';
import { EFFECT_ROUNDS_MAX, EFFECT_TARGETS_MAX, modifierSchema } from './effects';

export const MAX_TABLES = 100;
export const MAX_TABLE_ROWS = 100;
export const MAX_TABLE_NAME = 80;
export const MAX_ROW_TEXT = 300;
/** The furthest from 0 a row's bound, a weight or a die's total may be. */
export const MAX_ROW_BOUND = 10_000;

const bound = z
  .int({ error: 'from and to must be whole numbers' })
  .min(-MAX_ROW_BOUND, { error: `from and to are at least -${MAX_ROW_BOUND}` })
  .max(MAX_ROW_BOUND, { error: `from and to are at most ${MAX_ROW_BOUND}` });

// ── What a row gives (Mistwarden, 2026-12-26) ──

export const COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
export type Coin = (typeof COINS)[number];
export const MAX_COIN_FACTOR = 1000;
/** The most coins, items, creatures and further tables one row names together. */
export const MAX_ROW_PARTS = 10;
export const MAX_PART_NAME = 200;
/** The most different effects one result puts on a creature. */
export const MAX_RESULT_EFFECTS = 10;

/** A library table's name in references: unique within its source, kept when the source is imported again. */
export const LibraryKeySchema = z.string({ error: 'key is required' }).regex(/^[a-z0-9][a-z0-9-]{0,63}$/, { error: 'A key is 1 to 64 lower-case letters, digits and dashes, starting with a letter or digit' });
export const LibraryRefSchema = z.object({
  source: z.string({ error: 'libraryTable needs a source' }).regex(/^(?:srd|custom:[a-z0-9][a-z0-9-]{0,31})$/, { error: 'source is a library source\'s tag, such as custom:my-book' }),
  key: LibraryKeySchema,
}, { error: 'libraryTable is { source, key }' }).strict();
export type LibraryRef = z.infer<typeof LibraryRefSchema>;

/** Dice, checked as a table's die is (services/randomTables.ts prepareRows), or a whole number. */
const amount = z.union([
  z.int().min(0).max(MAX_ROW_BOUND),
  z.string().trim().min(1).max(50),
], { error: `An amount is dice such as "2d6", or a whole number from 0 to ${MAX_ROW_BOUND}` });
export type Amount = z.infer<typeof amount>;
const partName = z.string({ error: 'name is required' }).trim().min(1, { error: 'name is required' }).max(MAX_PART_NAME, { error: `A name is at most ${MAX_PART_NAME} characters` });
const tableId = z.string({ error: 'tableId must be a table id' }).min(1, { error: 'tableId must be a table id' }).max(100, { error: 'tableId must be a table id' });

/** An effect in a row's own words: the conditions it gives, and what else it changes as an effect's `modifiers` say it. Without `rounds` it lasts until the DM ends it. */
const tableEffect = z.object({
  name: partName,
  conditions: z.array(z.enum(EFFECT_CONDITIONS, { error: 'conditions are those of the rules, such as poisoned' })).max(5, { error: 'An effect gives at most 5 conditions' }).optional(),
  modifiers: z.array(modifierSchema).max(10, { error: 'An effect has at most 10 modifiers' }).optional(),
  rounds: z.int({ error: 'rounds must be a whole number' }).min(1, { error: 'rounds is at least 1' }).max(EFFECT_ROUNDS_MAX, { error: `rounds is at most ${EFFECT_ROUNDS_MAX}` }).optional(),
}).strict();
export type TableEffect = z.infer<typeof tableEffect>;

const hindranceDc = { dc: z.int({ error: 'dc must be a whole number' }).min(1, { error: 'dc is at least 1' }).max(30, { error: 'dc is at most 30' }) };
const hindranceAbility = z.enum(ABILITY_KEYS, { error: 'ability must be str, dex, con, int, wis or cha' });
/** What is in the way in a chase (services/chase.ts): the check or save that gets past it, and the feet a failure costs; without a check they are lost at once. The row's `damage` and `effects` are then a failure's too. */
const hindrance = z.object({
  check: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ability'), ability: hindranceAbility, ...hindranceDc }).strict(),
    z.object({ kind: z.literal('skill'), skill: z.string().refine((key) => FIFTH_EDITION_SKILLS.some((s) => s.key === key), { error: 'skill must be one of the eighteen skills' }), ...hindranceDc }).strict(),
    z.object({ kind: z.literal('save'), ability: hindranceAbility, ...hindranceDc }).strict(),
  ], { error: 'check is an ability check, a skill check or a saving throw with its dc' }).optional(),
  feet: z.int({ error: 'feet must be a whole number' }).min(0, { error: 'feet is at least 0' }).max(1000, { error: 'feet is at most 1000' }).optional(),
}, { error: 'hindrance is { check?, feet? }' }).strict().refine((h) => !!h.check || !!h.feet, { error: 'hindrance names a check or the feet lost' });
export type Hindrance = z.infer<typeof hindrance>;

export const RowGivesSchema = z.object({
  coins: z.array(z.object({
    dice: amount,
    times: z.int({ error: 'times must be a whole number' }).min(1, { error: 'times is at least 1' }).max(MAX_COIN_FACTOR, { error: `times is at most ${MAX_COIN_FACTOR}` }).optional(),
    coin: z.enum(COINS, { error: 'coin is cp, sp, ep, gp or pp' }),
  }).strict()).optional(),
  /** "1d4 times on that table": one of this campaign, or a library table. */
  rolls: z.array(z.object({ count: amount, tableId: tableId.optional(), libraryTable: LibraryRefSchema.optional() }).strict()
    .refine((r) => (r.tableId === undefined) !== (r.libraryTable === undefined), { error: 'A further roll names one table: tableId or libraryTable' })).optional(),
  /** An item of the Item Library by its name; with a `value` in gold pieces, an item of its own that is not looked up. */
  items: z.array(z.object({ name: partName, count: amount.optional(), value: z.number({ error: 'value must be a number' }).min(0, { error: 'value is at least 0' }).max(1_000_000_000, { error: 'value is at most 1,000,000,000' }).optional() }).strict()).optional(),
  /** Creatures of the library by their names. */
  creatures: z.array(z.object({ name: partName, count: amount.optional() }).strict()).optional(),
  // What happens to a creature the DM picks, once they apply it (services/tableResults.ts).
  damage: z.array(z.object({ dice: amount, type: z.enum(DAMAGE_TYPES, { error: 'type is a damage type, such as fire' }).optional() }).strict()).optional(),
  healing: z.array(z.object({ dice: amount }).strict()).optional(),
  effects: z.array(tableEffect).optional(),
  hindrance: hindrance.optional(),
}, { error: 'gives is { coins?, rolls?, items?, creatures?, damage?, healing?, effects?, hindrance? }' }).strict().refine(
  (g) => { const n = Object.values(g).reduce((sum, parts) => sum + (Array.isArray(parts) ? parts.length : parts ? 1 : 0), 0); return n >= 1 && n <= MAX_ROW_PARTS; },
  { error: `gives names 1 to ${MAX_ROW_PARTS} things` },
);
export type RowGives = z.infer<typeof RowGivesSchema>;

/** A row with its range (`from`, `to`), or with a `weight` the server turns into one. */
export const TableRowSchema = z.object({
  from: bound.optional(),
  to: bound.optional(),
  weight: z.int({ error: 'weight must be a whole number' }).min(1, { error: 'weight is at least 1' }).max(MAX_ROW_BOUND, { error: `weight is at most ${MAX_ROW_BOUND}` }).optional(),
  text: z.string({ error: 'Every row needs a text' }).trim().min(1, { error: 'Every row needs a text' }).max(MAX_ROW_TEXT, { error: `A row's text is at most ${MAX_ROW_TEXT} characters` }),
  tableId: tableId.nullable().optional(),
  /** A table of the instance's library to roll on next, in place of a tableId. */
  libraryTable: LibraryRefSchema.nullable().optional(),
  gives: RowGivesSchema.nullable().optional(),
}, { error: 'Each row is { from, to, text, tableId? } or { weight, text, tableId? }' });

export const TableSchema = z.object({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'Give the table a name' }).max(MAX_TABLE_NAME, { error: `A table name is at most ${MAX_TABLE_NAME} characters` }),
  die: z.string({ error: 'die is required' }).trim().min(1, { error: 'die is required' }).max(50, { error: 'A die expression is at most 50 characters' }),
  rows: z.array(TableRowSchema, { error: 'rows must be a list' }).min(1, { error: 'Give the table at least one row' }).max(MAX_TABLE_ROWS, { error: `A table has at most ${MAX_TABLE_ROWS} rows` }),
}, { error: 'A table is { name, die, rows }' });

const target = z.union([z.object({ characterId: z.string().min(1).max(100) }).strict(), z.object({ tokenId: z.string().min(1).max(100) }).strict()], { error: 'A target is { characterId } or { tokenId }' });
const targets = z.array(target).min(1, { error: 'Name at least one creature' }).max(EFFECT_TARGETS_MAX, { error: `At most ${EFFECT_TARGETS_MAX} creatures at once` });

/** `targets`: whom the result's damage, healing and effects happen to at once, where the campaign's effects are on Automatic; else the DM applies them (ApplyResultSchema). `requestId`: one done at once is done once for it, and answered again. */
export const RollTableSchema = z.object({
  share: z.boolean({ error: 'share must be true or false' }).optional(),
  targets: targets.optional(),
  requestId: z.string().min(1).max(100).optional(),
});

/** What a result does to creatures, as it was rolled: the DM's word, as what they give is (validators/loot.ts). */
export const ApplyResultSchema = z.object({
  requestId: z.string().min(1).max(100),
  targets,
  damage: z.array(z.object({ amount: z.int().min(0).max(100_000), type: z.enum(DAMAGE_TYPES).nullable() }).strict()).max(DAMAGE_TYPES.length + 1).optional(),
  healing: z.int().min(0).max(100_000).optional(),
  effects: z.array(tableEffect).max(MAX_RESULT_EFFECTS, { error: `At most ${MAX_RESULT_EFFECTS} effects at once` }).optional(),
}).strict().refine((r) => !!r.damage?.length || !!r.healing || !!r.effects?.length, { error: 'There is nothing to apply' });
export type ApplyResult = z.infer<typeof ApplyResultSchema>;
