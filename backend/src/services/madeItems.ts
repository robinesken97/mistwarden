// Added for Mistwarden on 2027-01-02.
/**
 * Items a feature makes (model.ts MakesItem): rows of an inventory marked `madeBy`, wherever they are carried since.
 *
 * - The row is the Item Library's item of that name where the maker's player may read one, else what the feature writes. A cursed
 *   item, and one of the DM's alone, is never made from its library row.
 * - One made for a time has a row among the table's effects on its maker that counts it: as that ends, by time, a rest or by hand, the item is
 *   gone (`takeMadeItems`, from clearEffectConditions as every end is). Used up or dropped before, nothing is left to take.
 * - How many exist is counted in every inventory of the campaign, in the transaction that adds one.
 */

import { createHash } from 'crypto';
import type { Character, Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { lockAndRead } from '../utils/featureSpend';
import { toJson } from '../utils/prisma-json';
import { baseFeatureName } from '../utils/rules/effects';
import type { MakesItem } from '../utils/rules/effects/model';
import { withItemEffects } from '../utils/rules/effects/resync';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import type { EndedRow } from './effectConditions';
import { mappingRows } from './featureMappings';
import { inventoryRowFrom } from './itemGive';
import { campaignItem, campaignItems } from './itemLinks';
import { ownRow } from './placedAuras';
import { srdCurse } from './srdCurses';

/** What the effect that counts an item's time names the item by: effects.ts NAMED, so a second one at once is no repeat. Written out, as that file is not loaded yet here. */
const MADE = 'named:made:';
export const madeSource = (id: string): string => `${MADE}${id}`;
const idOf = ({ effect }: { effect: unknown }): string | null => {
  const id = (effect as { source?: { id?: unknown } } | null)?.source?.id;
  return typeof id === 'string' && id.startsWith(MADE) ? id.slice(MADE.length) : null;
};
/** Whether an effect's end takes an item along. */
export const countsItem = (row: { effect: unknown }): boolean => idOf(row) !== null;

interface MadeBy { feature: string; id: string; maker: string; at: number }
type Row = Record<string, unknown> & { madeBy?: MadeBy };
/** Who made it, as the row names them: whoever carries it reads the row, and a sheet's id may be none of their business. */
const makerOf = (characterId: string): string => createHash('sha256').update(characterId).digest('hex').slice(0, 16);
const inventoryOf = (data: unknown): Row[] => { const list = (data as { inventory?: unknown } | null)?.inventory; return Array.isArray(list) ? list as Row[] : []; };

/** The row as it is made, from the library as the maker's player reads it, else the feature's own words. */
export async function rowToMake(campaignId: string, reader: { userId: string; isGm: boolean }, { item }: MakesItem): Promise<Row> {
  const { name, quantity = 1, ...own } = item;
  const listed = srdCurse(name) ? undefined : (await campaignItems(campaignId, reader)).find((i) => i.name.trim().toLowerCase() === name.trim().toLowerCase());
  const library = listed && await campaignItem(campaignId, reader, listed.id);
  return library ? withItemEffects({ ...inventoryRowFrom(library, quantity), ...own }, await mappingRows()) as Row : { name, quantity, ...own };
}

/**
 * Add `row` to the maker's inventory, in the caller's transaction. With as many there already as may be, the oldest goes where the feature says
 * so (`gone`: its id), else the refusal. The sheets written, the maker's last.
 */
export async function addMade(tx: Prisma.TransactionClient, campaignId: string, makerId: string, { row, id, feature, atMost, oldestGoes }: { row: Row; id: string; feature: string; atMost: number; oldestGoes: boolean }): Promise<{ written: Character[]; gone: string[] } | { problem: string }> {
  const maker = makerOf(makerId);
  const ofIt = (r: Row) => r.madeBy?.maker === maker && baseFeatureName(r.madeBy.feature) === baseFeatureName(feature);
  const all = await tx.character.findMany({ where: { campaignId, gameSystem: 'FIFTH_EDITION' }, select: { id: true, data: true } });
  const sheets = await lockAndRead(tx, [makerId, ...all.filter((c) => inventoryOf(c.data).some(ofIt)).map((c) => c.id)]);
  const there = [...sheets.values()].flatMap((c) => inventoryOf(c.data).filter(ofIt)).sort((a, b) => a.madeBy!.at - b.madeBy!.at);
  const over = there.length + 1 - atMost;
  if (over > 0 && !oldestGoes) return { problem: `Only ${atMost} of ${feature} can exist at once` };
  const gone = new Set(there.slice(0, Math.max(0, over)).map((r) => r.madeBy!.id));
  const written: Character[] = [];
  for (const sheet of [...sheets.values()].sort((a, b) => Number(a.id === makerId) - Number(b.id === makerId))) {
    const kept = inventoryOf(sheet.data).filter((r) => !r.madeBy || !gone.has(r.madeBy.id));
    const next = sheet.id === makerId ? [...kept, { ...row, madeBy: { feature, id, maker, at: Date.now() } }] : kept;
    if (next.length === inventoryOf(sheet.data).length && sheet.id !== makerId) continue;
    written.push(await tx.character.update({ where: { id: sheet.id }, data: { data: toJson({ ...(sheet.data as object), inventory: next }) } }));
  }
  return { written, gone: [...gone] };
}

/** The time of these items is over: they are gone from whoever carries them in this campaign, each only where who bears its effect made it. Never throws. */
export async function takeMadeItems(rows: ReadonlyArray<Pick<EndedRow, 'campaignId' | 'targetCharacterId' | 'sourceCharacterId' | 'effect' | 'pending'>>): Promise<void> {
  const makers = new Map(rows.flatMap((r): Array<[string, string]> => { const id = idOf(r); return r.pending || !id || !ownRow(r) ? [] : [[id, makerOf(r.targetCharacterId!)]]; }));
  if (makers.size === 0) return;
  const { campaignId } = rows[0];
  const over = (r: Row) => !!r.madeBy && makers.get(r.madeBy.id) === r.madeBy.maker;
  await bestEffort('items.made.over', async () => {
    // The maker too where it has left the campaign, and its effects ended with that.
    const all = await prisma.character.findMany({ where: { gameSystem: 'FIFTH_EDITION', OR: [{ campaignId }, { id: { in: rows.flatMap((r) => r.targetCharacterId ?? []) } }] }, select: { id: true, data: true } });
    const holders = all.filter((c) => inventoryOf(c.data).some(over)).map((c) => c.id);
    if (holders.length === 0) return;
    const written = await prisma.$transaction(async (tx) => {
      const out: Character[] = [];
      for (const sheet of (await lockAndRead(tx, holders)).values()) {
        out.push(await tx.character.update({ where: { id: sheet.id }, data: { data: toJson({ ...(sheet.data as object), inventory: inventoryOf(sheet.data).filter((r) => !over(r)) }) } }));
      }
      return out;
    });
    for (const sheet of written) await emitCharacterUpdated(campaignId, sheet, { characterId: sheet.id, tokensChanged: false });
  });
}
