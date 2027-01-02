// Added for Mistwarden on 2026-12-26.
/**
 * The payloads around an item its player does not know (services/itemSecrets.ts): what the DM shows instead of it, given
 * from the library or put over a row the sheet has; how it is identified; and a player's question about an item.
 */

import { z } from 'zod';
import { GiveItemSchema } from './items';
import { artifactPropertySchema, itemMindSchema } from './game-systems/fifthEdition.schema';
import { SHEET_SHORT_TEXT_MAX } from './game-systems/sheetLimits';
import { MIND_DEMANDS, MIND_FIELDS, type MindDemand } from '../utils/rules/itemLore';
import { ARTIFACT_PROPERTIES_MAX } from '../utils/rules/effects/artifacts';

const place = z.number().int().min(0).max(10_000);
/** A row's name as it is stored: as long as the sheet allows, and compared as it is, so never trimmed. */
const storedName = z.string().min(1).max(SHEET_SHORT_TEXT_MAX);

/** What the player sees: the DM's name and notes, and with `looksLike` the fields of that non-magic library item. */
const UnidentifiedSchema = z.object({
  name: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(5_000).optional(),
  looksLike: z.uuid({ error: 'looksLike is an item id' }).optional(),
}, { error: 'unidentified takes a name, and optionally notes and looksLike' }).strict();
export type Unidentified = z.infer<typeof UnidentifiedSchema>;

/** A curse as the DM writes it: what it says, whether it holds the attunement or the wearing, and when it shows itself. */
const revealOn = z.enum(['attune', 'equip', 'dm'], { error: 'revealOn is attune, equip or dm' });
const curseText = z.string().trim().min(1).max(5_000);
const CurseSchema = z.object({
  text: curseText, bindsAttunement: z.boolean().default(false), bindsWearing: z.boolean().default(false), revealOn: revealOn.default('attune'),
}, { error: 'curse takes a text, bindsAttunement, bindsWearing and revealOn' }).strict();
export type Curse = z.infer<typeof CurseSchema>;

/**
 * A curse as a gift names it: any part may be left out for a cursed item of SRD 5.1, which fills it (services/srdCurses.ts), and
 * all of it for that item's own. false: without one.
 */
const giftCurse = z.union([
  // Without the defaults above: what is absent is the item's own to fill.
  z.object({ text: curseText, bindsAttunement: z.boolean(), bindsWearing: z.boolean(), revealOn }).partial().strict(), z.literal(false),
], { error: 'curse takes a text, bindsAttunement, bindsWearing and revealOn, or is false for none' }).optional();
export type GiftCurse = z.infer<typeof giftCurse>;
/** A gift from the library, given unidentified; its curse stands in `unidentified`, or beside it. */
export const GiveUnidentifiedSchema = GiveItemSchema.extend({ unidentified: UnidentifiedSchema.extend({ curse: giftCurse }).strict(), curse: giftCurse }).strict();
/** A gift from the library with a curse its player does not know of. */
export const GiveCursedSchema = GiveItemSchema.extend({ curse: CurseSchema }).strict();

/** A row the sheet has, made unidentified; `quantity` names the whole stack where the row holds more than one. */
export const MakeUnidentifiedSchema = z.object({
  inventoryIndex: place,
  expectedName: storedName,
  quantity: z.number().int().min(0).optional(),
  unidentified: UnidentifiedSchema.extend({ curse: giftCurse }).strict(),
}).strict();

export const IDENTIFY_WAYS = ['dm', 'spell', 'rest', 'attuned'] as const;
export type IdentifyWay = (typeof IDENTIFY_WAYS)[number];

const how = z.enum(IDENTIFY_WAYS, { error: `how is one of ${IDENTIFY_WAYS.join(', ')}` });

/** `curseToo`: whether a curse on the item is told too (services/srdCurses.ts identifyTellsCurse where absent). Identify onto the row at `inventoryIndex`, or, where the sheet has no such row any more, as a new one (`asNewRow`). */
export const IdentifySchema = z.union([
  z.object({ how, inventoryIndex: place, expectedName: storedName, curseToo: z.boolean().optional() }).strict(),
  z.object({ how, asNewRow: z.literal(true), curseToo: z.boolean().optional() }).strict(),
], { error: 'Send how, with inventoryIndex and expectedName, or with asNewRow: true' });

/** `item.identify.ask`: a player asks the DM about the item at a place of their character's inventory. */
export const IdentifyAskSchema = z.object({ characterId: z.string().min(1).max(100), inventoryIndex: place, name: storedName }).strict();
export type IdentifyAsk = z.infer<typeof IdentifyAskSchema>;

const theRow = { inventoryIndex: place, expectedName: storedName };
const refError = { error: 'Name the item with inventoryIndex and expectedName, or its entry with secretId' };
/** The curse meant: a row's, or an entry's of the DM's list. */
export const CurseRefSchema = z.union([z.object(theRow).strict(), z.object({ secretId: z.uuid() }).strict()], refError);
export type CurseRef = z.infer<typeof CurseRefSchema>;
export const SetCurseSchema = z.union([z.object({ ...theRow, curse: CurseSchema }).strict(), z.object({ secretId: z.uuid(), curse: CurseSchema }).strict()],
  { error: 'Send curse, with inventoryIndex and expectedName or with secretId' });
export const RevealCurseSchema = z.object({ secretId: z.uuid(), ...theRow }).strict();
export const LiftCurseSchema = z.object(theRow).strict();

// ── Sentient items and artifacts (services/itemLore.ts) ──

/** The item meant: the row at a place, or an entry of the DM's list. */
const eitherRef = <B extends z.ZodRawShape>(body: B) => [z.object({ ...theRow, ...body }).strict(), z.object({ secretId: z.uuid(), ...body }).strict()] as const;

/** A mind as the DM writes it, whole: `scores: 'roll'` has the server roll them, and null takes the mind away. */
const keptMindSchema = itemMindSchema.extend({ scores: z.union([itemMindSchema.shape.scores, z.literal('roll')]), controlUsed: z.literal(true).optional() }).strict();
export type SentMind = z.infer<typeof keptMindSchema>;
/** An artifact's properties, all of them: one without an id is new, one left out goes, and null or none takes all away. */
const keptProperties = z.array(artifactPropertySchema.extend({ id: artifactPropertySchema.shape.id.optional() })).max(ARTIFACT_PROPERTIES_MAX)
  .refine((all) => { const ids = all.flatMap((p) => p.id ?? []); return new Set(ids).size === ids.length; }, { message: 'Two properties have the same id' });
/** What is left out stays as it is. */
export const SetLoreSchema = z.union(eitherRef({ mind: keptMindSchema.nullable().optional(), artifact: keptProperties.nullable().optional() }), { error: 'Send mind or artifact, with inventoryIndex and expectedName or with secretId' })
  .refine((d) => d.mind !== undefined || d.artifact !== undefined, { message: 'Send mind or artifact' });
const draws = z.number().int().min(0).max(10).default(0);
/** Roll on the tables (effects/artifacts.ts): how many of each kind, put with those it has. */
export const RollArtifactSchema = z.union(eitherRef({ draw: z.object({ minorGood: draws, majorGood: draws, minorBad: draws, majorBad: draws }).strict() }), { error: 'Send draw, with inventoryIndex and expectedName or with secretId' })
  .refine(({ draw }) => Object.values(draw).some((n) => n > 0), { path: ['draw'], message: 'Say how many to roll' });
/** What the row at a place shows from now on: of a mind and of an artifact each all that is named and no more; the one of the two left out stays as it is. */
export const ShowLoreSchema = z.object({ secretId: z.uuid(), ...theRow, mind: z.array(z.enum(MIND_FIELDS)).max(MIND_FIELDS.length).optional(), artifact: z.array(z.string().min(1).max(100)).max(ARTIFACT_PROPERTIES_MAX).optional() }).strict()
  .refine((d) => d.mind !== undefined || d.artifact !== undefined, { message: 'Send mind or artifact' });

const total = z.number().int().min(-50).max(100);
const demand = z.union([z.enum(Object.keys(MIND_DEMANDS) as [MindDemand, ...MindDemand[]]), z.string().trim().min(1).max(500)]);
/** The contest of a thwarted item with its owner. `typed`: both totals as they were rolled at the table. */
export const MindContestSchema = z.object({ secretId: z.uuid(), demand: demand.optional(), typed: z.object({ item: total, owner: total }).strict().optional() }).strict();
/** It tries to take control. `result`: how the save went, by hand, with the hours a failure lasts; `repeat`: the save again, after damage. */
export const MindControlSchema = z.object({
  secretId: z.uuid(), repeat: z.literal(true).optional(),
  result: z.object({ passed: z.boolean(), hours: z.number().int().min(1).max(12).optional() }).strict().optional(),
}).strict();
