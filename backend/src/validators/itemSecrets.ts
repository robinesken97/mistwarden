// Added for Mistwarden on 2026-12-26.
/**
 * The payloads around an item its player does not know (services/itemSecrets.ts): what the DM shows instead of it, given
 * from the library or put over a row the sheet has; how it is identified; and a player's question about an item.
 */

import { z } from 'zod';
import { GiveItemSchema } from '../services/itemGive';
import { SHEET_SHORT_TEXT_MAX } from './game-systems/sheetLimits';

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
const CurseSchema = z.object({
  text: z.string().trim().min(1).max(5_000),
  bindsAttunement: z.boolean().default(false),
  bindsWearing: z.boolean().default(false),
  revealOn: z.enum(['attune', 'equip', 'dm'], { error: 'revealOn is attune, equip or dm' }).default('attune'),
}, { error: 'curse takes a text, bindsAttunement, bindsWearing and revealOn' }).strict();
export type Curse = z.infer<typeof CurseSchema>;

/** The curse a gift comes with, which its player does not know of: absent, the item's own (services/srdCurses.ts); false, none. */
const giftCurse = z.union([CurseSchema, z.literal(false)], { error: 'curse is a curse with a text, or false for none' }).optional();
/** A gift from the library, given unidentified. */
export const GiveUnidentifiedSchema = GiveItemSchema.extend({ unidentified: UnidentifiedSchema, curse: giftCurse }).strict();
/** A gift from the library. */
export const GiveSchema = GiveItemSchema.extend({ curse: giftCurse });

/** A row the sheet has, made unidentified; `quantity` names the whole stack where the row holds more than one. */
export const MakeUnidentifiedSchema = z.object({
  inventoryIndex: place,
  expectedName: storedName,
  quantity: z.number().int().min(0).optional(),
  unidentified: UnidentifiedSchema,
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
/** `default`: the one the item has by its library text (services/srdCurses.ts). */
const setTo = z.union([CurseSchema, z.literal('default')]);
export const SetCurseSchema = z.union([z.object({ ...theRow, curse: setTo }).strict(), z.object({ secretId: z.uuid(), curse: setTo }).strict()],
  { error: 'Send curse, with inventoryIndex and expectedName or with secretId' });
export const RevealCurseSchema = z.object({ secretId: z.uuid(), ...theRow }).strict();
export const LiftCurseSchema = z.object(theRow).strict();
