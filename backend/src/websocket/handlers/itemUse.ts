// Added for Mistwarden on 2026-12-18 (C4).
// ============================================
// Item use (services/itemUse.ts, utils/rules/itemUse.ts): item.ammo.spend,
// item.ammo.recover, item.charges.cast, item.scroll.read, item.drunk, item.burning,
// item.use.
//
// Each answers through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error }`. A changed sheet goes out as `character.updated`.
// ============================================

import { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import type { ZodType } from 'zod';
import { prisma } from '../../config/database';
import { characterInCampaign } from '../../utils/characterCampaign';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { castFromItem, readSpellScroll, recoverAmmo, spendAmmo, useGear, type ItemActor, type Outcome } from '../../services/itemUse';
import { potionDrunk } from '../../services/potions';
import { burningLeft } from '../../services/timePassing';
import { AmmoRecoverSchema, AmmoSpendSchema, ChargesCastSchema, ItemBurningSchema, ItemDrunkSchema, ItemUseSchema, ScrollReadSchema } from '../../validators/itemUse';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling, type CeilingEvent } from '../shared';
import { playsSheet } from '../../utils/standIns';

export function registerItemUseHandlers(io: Server, socket: AuthenticatedSocket): void {
  const actor = (): ItemActor => ({ campaignId: socket.campaignId!, userId: socket.userId!, role: socket.role });

  /** One acknowledged request: checked, parsed, the character's owner or the GM, a 5E sheet, run, answered. */
  async function handle<T extends { characterId: string }>(event: CeilingEvent, schema: ZodType<T>, data: unknown, ackArg: unknown, run: (data: T, character: Character) => Promise<Outcome<object>>): Promise<void> {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, event, ack)) return;
      if (socket.role === 'SPECTATOR') return refuse('Spectators cannot change a character');
      const parsed = schema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const character = await prisma.character.findUnique({ where: { id: parsed.data.characterId } });
      if (!character) return refuse('Character not found');
      if (!(await characterInCampaign(character, socket.campaignId))) return refuse('Character is not in this campaign');
      if (!playsSheet(socket.userId, character) && socket.role !== 'GM') return refuse('You do not have permission to use this character\'s items');
      if (character.gameSystem !== 'FIFTH_EDITION') return refuse('Items are used this way on a 5E character only');
      const outcome = await run(parsed.data, character);
      if (!outcome.ok) return refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error(`${event} failed`, { err: error });
      refuse('That did not work. Try again.');
    }
  }

  /** ITEM.AMMO.SPEND — one attack with a weapon that has the ammunition property fires a piece (AmmoSpendSchema); answered with the row spent from, what is left, and a warning when none was left. With the `offerId` of an `ammo.offer` its piece is taken once: sent again, by anyone, it is answered as before, with `repeated`. */
  socket.on('item.ammo.spend', (data: unknown, ack?: unknown) => handle('item.ammo.spend', AmmoSpendSchema, data, ack, (d, c) => spendAmmo(actor(), c, d)));

  /** ITEM.AMMO.RECOVER — the minute's search after the battle: half the ammunition each row fired comes back (AmmoRecoverSchema); answered with what came back. */
  socket.on('item.ammo.recover', (data: unknown, ack?: unknown) => handle('item.ammo.recover', AmmoRecoverSchema, data, ack, (_d, c) => recoverAmmo(actor(), c)));

  /** ITEM.CHARGES.CAST — cast a spell from a wand or staff, its charges spent (ChargesCastSchema); answered with the level, the save DC and attack bonus it uses, and what is left. */
  socket.on('item.charges.cast', (data: unknown, ack?: unknown) => handle('item.charges.cast', ChargesCastSchema, data, ack, (d, c) => castFromItem(actor(), c, d)));

  /** ITEM.SCROLL.READ — read a Spell Scroll, the ability check rolled on the server where the spell is above the reader's slots, or taken from `typed` where the table rolls real dice (ScrollReadSchema); with `look: true` only how it would be read, nothing rolled or used up; answered with the reading and whether the scroll is used up. */
  socket.on('item.scroll.read', (data: unknown, ack?: unknown) => handle('item.scroll.read', ScrollReadSchema, data, ack, (d, c) => readSpellScroll(io, actor(), c, d, socket)));

  /** ITEM.DRUNK — a potion the sheet has used up was drunk (ItemDrunkSchema). With the table rule `potionMixing` on, and another potion that may still work in the character, the GMs get an `event.prompt`; the answer is `{ ok: true }` whatever came of it. */
  socket.on('item.drunk', (data: unknown, ack?: unknown) => handle('item.drunk', ItemDrunkSchema, data, ack, (d, c) => potionDrunk(io, actor(), c, d)));

  /** ITEM.BURNING — how many minutes each light of the character's gear still burns (ItemBurningSchema): `{ ok: true, left: { torch, candle, lamp, lantern } }`, `left` empty where the campaign counts no time. Sent to the DM and who plays the character too, as time passes for one that is lit. */
  socket.on('item.burning', (data: unknown, ack?: unknown) => handle('item.burning', ItemBurningSchema, data, ack, async (_d, c) => ({ ok: true, left: await burningLeft(socket.campaignId!, c.id, socket.role) })));

  /** ITEM.USE — use a healer's kit (a dying creature is stable, one use spent) or antitoxin (advantage on saves against poison for an hour, one vial spent), or a healing potion (the server rolls it, or takes `typed`; the action, within 5 feet), on the character or a creature it is sent, or an injury poison on a `weapon` or ammunition of the same inventory (the action and one dose), or read a Manual or Tome (its score 2 higher on the sheet, the book used up), set a hunting trap as a trigger on the user's square, bind a creature with manacles, rope or chain, anchor with a climber's kit, or leave a hooded lantern, a torch, a candle or a lamp `lit` or `out`, the lantern also `hooded` (`light`) (ItemUseSchema); sent again with its `requestId` it is answered as the first time, with `repeated: true`; answered with whether it did anything, what was spent and what is left. With `fire` (the table rule `firearms`) the weapon of the row is reloaded, or sprays fire at `targetTokenId`: ten pieces of ammunition and a DC 15 Dexterity save for the 10-foot cube around it. */
  socket.on('item.use', (data: unknown, ack?: unknown) => handle('item.use', ItemUseSchema, data, ack, (d, c) => useGear(io, actor(), c, d, socket)));
}
