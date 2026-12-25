// Added for Mistwarden on 2026-12-26.
/**
 * The DM gives coins and items to several characters at once, such as what a
 * random table rolled: every sheet in one transaction, or none. Library items
 * go as a single gift does (services/itemGive.ts), given openly. An item of
 * the DM's own words gets a row of its own, never more of a row that is there:
 * that one may be an item its player does not know (services/itemSecrets.ts).
 */

import type { Character } from '@prisma/client';
import { prisma } from '../config/database';
import { COINS } from '../validators/randomTables';
import type { GiveLoot } from '../validators/loot';
import { bestEffort, emitCharacterUpdated } from '../websocket/utils';
import { withItemEffects } from '../utils/rules/effects/resync';
import { mappingRows } from './featureMappings';
import { entriesTakenFor } from './itemCurses';
import { addPlanned, changeInventoryIn, characterRefusal, cursedAsIs, outcome, plannedGift, Refused, type Plan, type Refusal } from './itemGive';
import { srdCurse } from './srdCurses';

interface Answer { status: number; body: Record<string, unknown> }
type Planned = { planned: Plan; quantity: number } | { free: { name: string; quantity: number; value?: number } };

async function give(campaignId: string, userId: string, request: GiveLoot): Promise<Answer> {
  // One order for every request, so two at once wait for each other rather than deadlock.
  const gives = [...request.gives].sort((a, b) => (a.characterId < b.characterId ? -1 : 1));
  // Read before the transaction, which then needs no second connection while it holds the sheets.
  const names = new Map((await prisma.character.findMany({ where: { campaignId, id: { in: gives.map((g) => g.characterId) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  /** A refusal over one character's sheet, which it names where the character is this campaign's. */
  const over = (characterId: string, { status, body }: Refusal): Answer => {
    const name = names.get(characterId);
    return { status, body: { ...body, message: name ? `${name}: ${body.message}` : body.message, characterId } };
  };
  const mappings = await mappingRows();
  const plans = new Map<string, Planned[]>();
  // The same gift to several characters is planned once.
  const planOf = new Map<string, Awaited<ReturnType<typeof plannedGift>>>();
  for (const { characterId, items = [] } of gives) {
    const refusal = await characterRefusal(campaignId, characterId);
    if (refusal) return over(characterId, refusal);
    const planned: Planned[] = [];
    for (const item of items) {
      if (!('itemId' in item)) { planned.push({ free: item }); continue; }
      const key = JSON.stringify([item.itemId, item.bonus, item.baseItemId, item.quantity]);
      const plan = planOf.get(key) ?? await plannedGift(campaignId, item);
      planOf.set(key, plan);
      if ('status' in plan) return plan;
      if (srdCurse(plan.itemName)) return over(characterId, outcome(400, 'Validation Error', `${cursedAsIs(plan.calledName)}, as a gift of its own`));
      planned.push({ planned: plan, quantity: item.quantity });
    }
    plans.set(characterId, planned);
  }

  let updated: Character[];
  /** The rows new on each sheet, not those that took more of what they hold. */
  const added = new Map<string, unknown[]>(gives.map((g) => [g.characterId, []]));
  let at = '';
  try {
    updated = await prisma.$transaction(async (tx) => {
      const done: Character[] = [];
      for (const { characterId, coins = {} } of gives) {
        at = characterId;
        const { character } = await changeInventoryIn(tx, campaignId, characterId, (inventory, _tx, sheet) => {
          for (const item of plans.get(characterId)!) {
            if ('free' in item) {
              const { name, quantity, value } = item.free;
              inventory.push(withItemEffects({ name, quantity, ...(value !== undefined && { value }) }, mappings));
              added.get(characterId)!.push(inventory.at(-1));
              continue;
            }
            const put = addPlanned(inventory, item.planned, item.quantity);
            if ('status' in put) return put;
            if (put.body.added) added.get(characterId)!.push(inventory.at(-1));
          }
          if (COINS.some((coin) => coins[coin])) {
            const held = (sheet.currency ?? {}) as Partial<Record<(typeof COINS)[number], number>>;
            sheet.currency = Object.fromEntries(COINS.map((coin) => [coin, (Number(held[coin]) || 0) + (coins[coin] ?? 0)]));
          }
          return { body: {} };
        });
        done.push(character);
      }
      return done;
    }, { timeout: 30_000 });
  } catch (error) {
    if (error instanceof Refused) return over(at, error.refusal);
    throw error;
  }
  for (const character of updated) {
    await bestEffort('loot.sheet', () => emitCharacterUpdated(campaignId, character, { characterId: character.id, userId, tokensChanged: false }));
  }
  // As a single gift says it (routes/campaignInventory.ts): an older entry of the DM's may be taken for a new row. The gift stands by now.
  const matching: Record<string, Awaited<ReturnType<typeof entriesTakenFor>>> = {};
  await bestEffort('the entries shared loot matches', async () => {
    for (const [characterId, rows] of added) {
      const entries = rows.length ? await entriesTakenFor(campaignId, characterId, rows) : [];
      if (entries.length) matching[characterId] = entries;
    }
  });
  return { status: 200, body: { message: 'Given', characterIds: request.gives.map((g) => g.characterId), ...(Object.keys(matching).length > 0 && { matchingEntries: matching }) } };
}

// ─── One gift per requestId ──────────────────────────────────────
// As one award of experience points (routes/campaignXp.ts): kept in this
// process for an hour, a repeat gets the first answer; a refused or failed
// gift is forgotten, so it may be sent again.

const REQUEST_TTL_MS = 60 * 60 * 1000;
const answered = new Map<string, { asked: string; expiresAt: number; answer: Promise<Answer> }>();

export function giveLoot(campaignId: string, userId: string, request: GiveLoot): Promise<Answer> {
  const now = Date.now();
  for (const [key, entry] of answered) if (entry.expiresAt <= now) answered.delete(key);
  const key = JSON.stringify([campaignId, request.requestId]);
  const asked = JSON.stringify(request.gives);
  const earlier = answered.get(key);
  if (earlier) {
    return earlier.asked === asked ? earlier.answer : Promise.resolve({ status: 409, body: { error: 'Conflict', message: 'That requestId was already used for another gift.' } });
  }
  const answer = give(campaignId, userId, request);
  answered.set(key, { asked, expiresAt: now + REQUEST_TTL_MS, answer });
  answer.then((a) => { if (a.status !== 200) answered.delete(key); }, () => answered.delete(key));
  return answer;
}
