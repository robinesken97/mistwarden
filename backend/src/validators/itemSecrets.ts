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

/** A gift from the library, given unidentified. */
export const GiveUnidentifiedSchema = GiveItemSchema.extend({ unidentified: UnidentifiedSchema }).strict();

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

/** Identify onto the row at `inventoryIndex`, or, where the sheet has no such row any more, as a new one (`asNewRow`). */
export const IdentifySchema = z.union([
  z.object({ how, inventoryIndex: place, expectedName: storedName }).strict(),
  z.object({ how, asNewRow: z.literal(true) }).strict(),
], { error: 'Send how, with inventoryIndex and expectedName, or with asNewRow: true' });

/** `item.identify.ask`: a player asks the DM about the item at a place of their character's inventory. */
export const IdentifyAskSchema = z.object({ characterId: z.string().min(1).max(100), inventoryIndex: place, name: storedName }).strict();
export type IdentifyAsk = z.infer<typeof IdentifyAskSchema>;
