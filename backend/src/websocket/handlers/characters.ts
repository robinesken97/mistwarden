// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.

// ============================================
// Character handlers: character.hp.update, character.hp.temporary,
// character.hitdice.spend
// Players act on their own characters; the GM may act on any of them.
// ============================================

import { Server } from 'socket.io';
import type { Character } from '@prisma/client';
import { AuthenticatedSocket } from '../auth';
import { prisma } from '../../config/database';
import logger from '../../utils/logger';
import { toJson } from '../../utils/prisma-json';
import { sheetAsRead } from '../../legacy/sheetConversion';
import type { FifthEditionCharacterData } from '../../validators/game-systems/fifthEdition.schema';
import { withinCeiling } from '../shared';
import { emitCharacterUpdated } from '../utils';
import { characterInCampaign } from '../../utils/characterCampaign';
import {
  applyHitPointChange,
  grantTemporaryHitPoints,
  deathSavesAfterHitPoints,
  deathSavesMode,
  deathSaveRoll,
  deathSaveStatus,
  type AutomationMode,
  type DeathSaveChange,
  type DeathSaves,
} from '../../utils/rules/hitPoints';
import { CharacterTemporaryHpSchema, TEMPORARY_HP_PAYLOAD_REFUSAL } from '../../validators/characters';
import { rollForMember } from '../../services/dice';
import { readTokens } from '../../utils/prisma-json';

/** The largest change of hit points one event may make, either way. */
const MAX_HP_DELTA = 100_000;

/** The parts of a character blob this handler touches — see `charData` below. */
interface HpBlock {
  current?: unknown;
  maximum?: unknown;
  temporary?: unknown;
}
/** One hit dice pool as it sits in the blob, read loosely: only `remaining` is touched. */
type HitDiceEntry = Partial<Record<keyof NonNullable<FifthEditionCharacterData['hitDice']>[number], unknown>>;
interface CharacterHitDiceData {
  hitDice?: unknown;
  [key: string]: unknown;
}
interface CharacterHpData {
  /** 5E and Fantasy d20 keep HP here. */
  hp?: HpBlock;
  /** 5E only. */
  deathSaves?: DeathSaves;
  /** Horror d100 keeps it here. */
  hitPoints?: HpBlock;
  [key: string]: unknown;
}

type Refusal = { error: string };

/** A hit point change as applied, with what it did to a 5E sheet's death saves. */
type HpApplied = { data: CharacterHpData; hp: { current: number; max: number; temp: number }; deathSave?: DeathSaveChange };

/**
 * `data` with the death save rules applied to a 5E sheet whose current hit
 * points went from `before` to `after` (utils/rules/hitPoints.ts), as the
 * campaign's `deathSaves` mode says: stored in `auto`, only proposed in
 * `suggest`, untouched in `manual`. Other systems come back as they were.
 */
function withDeathSaves(
  gameSystem: string | null,
  applied: HpApplied,
  hp: { before: number; damageThrough: number },
  mode: AutomationMode,
): HpApplied {
  if (gameSystem !== 'FIFTH_EDITION') return applied;
  const deathSave = deathSavesAfterHitPoints({ ...hp, after: applied.hp.current }, applied.data.deathSaves, mode);
  if (!deathSave) return applied;
  const data = deathSave.applied ? { ...applied.data, deathSaves: deathSave.proposed } : applied.data;
  return { ...applied, data, deathSave };
}

/**
 * The sheet with `delta` applied to its current hit points, clamped to 0 and
 * the maximum, or why it cannot be. In 5E and Fantasy d20 damage takes
 * temporary hit points first and only the rest comes off current hit points;
 * healing does not restore them (both rulebooks say so). A Horror d100
 * character's hit points stop at the maximum alone: damage takes them below 0.
 *
 * Only the HP-bearing corners of the sheet are described: the blob is a full
 * character in one of several systems, and nothing else is read or written.
 * The values stay `unknown` until the checks below establish they are numbers.
 */
function applyHpDelta(
  gameSystem: string | null,
  stored: unknown,
  delta: number,
  mode: AutomationMode = 'manual'
): HpApplied | Refusal {
  const charData = stored as CharacterHpData;
  switch (gameSystem) {
    case 'FIFTH_EDITION':
    case 'FANTASY_D20': {
      if (!charData?.hp || typeof charData.hp.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = charData.hp.maximum;
      const heldTemp = typeof charData.hp.temporary === 'number' ? Math.max(0, charData.hp.temporary) : 0;
      const before = typeof charData.hp.current === 'number' ? charData.hp.current : max;
      const { current, temp } = applyHitPointChange({ current: before, max, temp: heldTemp }, delta);
      const hp = temp !== heldTemp ? { ...charData.hp, current, temporary: temp } : { ...charData.hp, current };
      // The damage temporary hit points did not take.
      const damageThrough = delta < 0 ? -delta - (heldTemp - temp) : 0;
      return withDeathSaves(gameSystem, { data: { ...charData, hp }, hp: { current, max, temp } }, { before, damageThrough }, mode);
    }
    case 'HORROR_D100': {
      if (!charData?.hitPoints || typeof charData.hitPoints.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = charData.hitPoints.maximum;
      // No lowest: a character can lose more hit points than they have, and
      // the number below 0 is kept track of (open d100 rules, p. 14, Hit
      // Points). Healing stops at the maximum.
      const current = Math.min(max, (typeof charData.hitPoints.current === 'number' ? charData.hitPoints.current : max) + delta);
      return {
        data: { ...charData, hitPoints: { ...charData.hitPoints, current } },
        hp: { current, max, temp: 0 },
      };
    }
    default:
      return { error: 'HP tracking not supported for this game system' };
  }
}

/**
 * The sheet with its current hit points set to `target`, as a number typed
 * into the roster: temporary hit points stay as they are (a typed number is
 * what the hit points are, not damage). Clamped as `applyHpDelta` clamps.
 */
function applyHpSet(
  gameSystem: string | null,
  stored: unknown,
  target: number,
  mode: AutomationMode = 'manual'
): HpApplied | Refusal {
  const charData = stored as CharacterHpData;
  switch (gameSystem) {
    case 'FIFTH_EDITION':
    case 'FANTASY_D20': {
      if (!charData?.hp || typeof charData.hp.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = charData.hp.maximum;
      const before = typeof charData.hp.current === 'number' ? charData.hp.current : max;
      const current = Math.min(max, Math.max(0, target));
      const temp = typeof charData.hp.temporary === 'number' ? Math.max(0, charData.hp.temporary) : 0;
      // A typed number is not damage: only healing from 0 touches the death saves.
      return withDeathSaves(gameSystem, { data: { ...charData, hp: { ...charData.hp, current } }, hp: { current, max, temp } }, { before, damageThrough: 0 }, mode);
    }
    case 'HORROR_D100': {
      if (!charData?.hitPoints || typeof charData.hitPoints.maximum !== 'number') {
        return { error: 'Character does not have HP tracking' };
      }
      const max = charData.hitPoints.maximum;
      const current = Math.min(max, target);
      return { data: { ...charData, hitPoints: { ...charData.hitPoints, current } }, hp: { current, max, temp: 0 } };
    }
    default:
      return { error: 'HP tracking not supported for this game system' };
  }
}

/** The sheet with one die spent from the pool at `index`, or why it cannot be. */
function spendHitDie(stored: unknown, index: number): { data: CharacterHitDiceData } | Refusal {
  const charData = stored as CharacterHitDiceData;
  const pools = Array.isArray(charData?.hitDice) ? (charData.hitDice as HitDiceEntry[]) : null;
  if (!pools || !pools[index]) return { error: 'No hit dice pool at that position' };
  const remaining = typeof pools[index].remaining === 'number' ? (pools[index].remaining as number) : 0;
  if (remaining <= 0) return { error: 'No hit dice remaining to spend' };
  const hitDice = pools.map((entry, at) => (at === index ? { ...entry, remaining: remaining - 1 } : entry));
  return { data: { ...charData, hitDice } };
}

/**
 * The sheet with `temporary` temporary hit points in place of any it had, or
 * why it cannot be. They never add together (grantTemporaryHitPoints): the
 * character keeps the ones it has, which changes nothing, or takes these.
 */
function takeTemporaryHp(
  gameSystem: string | null,
  stored: unknown,
  temporary: number
): { data: CharacterHpData; hp: { current: number; max: number; temp: number } } | Refusal {
  if (gameSystem === 'HORROR_D100') return { error: 'Horror d100 sheets keep no temporary hit points' };
  const charData = stored as CharacterHpData;
  const heldTemp = typeof charData?.hp?.temporary === 'number' ? charData.hp.temporary : 0;
  const grant = grantTemporaryHitPoints(heldTemp, temporary, gameSystem);
  if (!grant) return { error: 'Temporary hit points are not tracked for this game system' };
  if (!charData?.hp || typeof charData.hp.maximum !== 'number') {
    return { error: 'Character does not have HP tracking' };
  }
  const max = charData.hp.maximum;
  const current = typeof charData.hp.current === 'number' ? charData.hp.current : max;
  return { data: { ...charData, hp: { ...charData.hp, temporary: grant.take } }, hp: { current, max, temp: grant.take } };
}

/** Why a 5E sheet makes no death save now, or null when it does: at 0 hit points, neither dead nor stable. */
function noDeathSaveNeeded(stored: unknown): string | null {
  const sheet = stored as CharacterHpData;
  if (typeof sheet?.hp?.maximum !== 'number') return 'Character does not have HP tracking';
  if ((typeof sheet.hp.current === 'number' ? sheet.hp.current : sheet.hp.maximum) > 0) return 'No death save: the character has hit points';
  const { dead, stable } = deathSaveStatus(sheet.deathSaves);
  if (dead) return 'No death save: the character is dead';
  if (stable) return 'No death save: the character is stable';
  return null;
}

/** The character's token on the map the table is showing, if any: a roll for a hidden one is secret (services/dice.ts). */
async function tokenOnTable(campaignId: string, characterId: string): Promise<{ tokenId: string; mapId: string } | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  if (!campaign?.currentMapId) return null;
  const map = await prisma.map.findUnique({ where: { id: campaign.currentMapId }, select: { tokens: true } });
  const token = map && readTokens(map.tokens).find((t) => t.characterId === characterId);
  return token ? { tokenId: token.id, mapId: campaign.currentMapId } : null;
}

/** The campaign's `deathSaves` automation mode. */
export async function campaignDeathSavesMode(campaignId: string): Promise<AutomationMode> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { automation: true } });
  return deathSavesMode(campaign?.automation);
}

/**
 * The character `characterId` names, when this socket may change it: one of
 * its campaign's, as the REST routes judge it, and the socket's own unless
 * it is the GM's; a spectator changes none. Otherwise the refusal is sent,
 * `notYours` to a player on someone else's character, and the answer is null.
 */
async function characterToChange(socket: AuthenticatedSocket, campaignId: string, characterId: string, notYours: string): Promise<Character | null> {
  const character = await prisma.character.findUnique({ where: { id: characterId } });
  if (!character) {
    socket.emit('error', { message: 'Character not found' });
    return null;
  }
  if (!(await characterInCampaign(character, campaignId))) {
    socket.emit('error', { message: 'Character is not in this campaign' });
    return null;
  }
  // A spectator is watching, not playing: not even a character they own,
  // since a token bound to it follows the sheet on every screen. The GM
  // can still cover for them.
  if (socket.role === 'SPECTATOR') {
    socket.emit('error', { message: 'Spectators cannot change a character' });
    return null;
  }
  if (character.userId !== socket.userId && socket.role !== 'GM') {
    socket.emit('error', { message: notYours });
    return null;
  }
  return character;
}

export function registerCharacterHandlers(io: Server, socket: AuthenticatedSocket): void {
  // `delta` changes the hit points by that much, damage taking temporary hit
  // points first; `current` in its place sets them to that number.
  socket.on('character.hp.update', async (data: { characterId: string; delta?: number; current?: number }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      // Each change holds the character's row for a transaction, so a burst
      // of them would hold every database connection the instance has.
      if (!withinCeiling(socket, 'character.hp.update')) return;

      const { characterId } = data;
      const setting = data.delta === undefined && data.current !== undefined;
      const delta = setting ? data.current : data.delta;

      if (!characterId || typeof delta !== 'number' || !Number.isFinite(delta)) {
        socket.emit('error', { message: 'characterId (string) and delta (number) are required' });
        return;
      }
      // Sheets store whole hit points: half a point was stored as 7.5, which
      // the sheet's schema then refused on every save.
      if (!Number.isInteger(delta) || Math.abs(delta) > MAX_HP_DELTA) {
        socket.emit('error', { message: `delta must be a whole number of hit points from -${MAX_HP_DELTA} to ${MAX_HP_DELTA}` });
        return;
      }

      // The character's owner, or the GM.
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to update this character\'s HP');
      if (!character) return;
      const mode = character.gameSystem === 'FIFTH_EDITION' ? await campaignDeathSavesMode(socket.campaignId) : 'manual';

      // Read and written under the row's lock, afresh. Reading before the
      // lock and writing the whole sheet back undid any save that landed in
      // between; a save arriving now waits for this one instead.
      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        // A Horror d100 sheet still in the shape before 1.7.0 is converted,
        // and stored converted with its hit points changed.
        const read = sheetAsRead(character.gameSystem, fresh.data);
        const applied = setting ? applyHpSet(character.gameSystem, read, delta, mode) : applyHpDelta(character.gameSystem, read, delta, mode);
        if ('error' in applied) return applied;
        await tx.character.update({ where: { id: characterId }, data: { data: toJson(applied.data) } });
        return applied;
      });
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }
      const { current, max, temp } = outcome.hp;

      // Broadcast updated HP to all campaign members, with what the change
      // did to a 5E character's death saves (stored, or only proposed).
      io.to(socket.campaignId!).emit('character.hp.updated', {
        characterId,
        hp: { current, max, temp },
        ...(outcome.deathSave && { deathSaves: outcome.data.deathSaves, deathSave: outcome.deathSave }),
      });

    } catch (error) {
      logger.error('character.hp.update failed', { err: error });
      socket.emit('error', { message: 'Failed to update character HP' });
    }
  });

  /**
   * CHARACTER.HP.TEMPORARY: the character takes `temporary` temporary hit
   * points in place of any it has. Temporary hit points never add together,
   * and a character that has some chooses between keeping those, which
   * changes nothing, and taking the new ones, which is this. Same permission
   * rule as HP.
   */
  socket.on('character.hp.temporary', async (data: unknown) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      if (!withinCeiling(socket, 'character.hp.temporary')) return;

      const parsed = CharacterTemporaryHpSchema.safeParse(data);
      if (!parsed.success) {
        socket.emit('error', { message: parsed.error.issues[0]?.message ?? TEMPORARY_HP_PAYLOAD_REFUSAL });
        return;
      }
      const { characterId, temporary } = parsed.data;

      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to update this character\'s HP');
      if (!character) return;

      // Under the row's lock and read afresh, for the reason given for hit
      // points above.
      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        const taken = takeTemporaryHp(character.gameSystem, fresh.data, temporary);
        if ('error' in taken) return taken;
        await tx.character.update({ where: { id: characterId }, data: { data: toJson(taken.data) } });
        return taken;
      });
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }

      io.to(socket.campaignId).emit('character.hp.updated', { characterId, hp: outcome.hp });
    } catch (error) {
      logger.error('character.hp.temporary failed', { err: error });
      socket.emit('error', { message: 'Failed to update character HP' });
    }
  });

  /**
   * CHARACTER.HITDICE.SPEND — spend one 5E hit die.
   *
   * The roll itself goes through `dice.roll` like every other roll; this only
   * decrements the pool, so the count cannot be inflated by a client that
   * simply declines to send it. Same permission rule as HP: the character's
   * owner, or the GM covering for an absent player.
   */
  socket.on('character.hitdice.spend', async (data: { characterId: string; index: number }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }

      if (!withinCeiling(socket, 'character.hitdice.spend')) return;

      const { characterId, index } = data ?? {};

      if (!characterId || typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
        socket.emit('error', { message: 'characterId (string) and index (integer) are required' });
        return;
      }

      // As for hit points: the character's owner, or the GM.
      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to spend this character\'s hit dice');
      if (!character) return;

      if (character.gameSystem !== 'FIFTH_EDITION') {
        socket.emit('error', { message: 'Hit dice are not tracked for this game system' });
        return;
      }

      // Under the row's lock and read afresh, for the reason given for hit
      // points above.
      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        const spent = spendHitDie(fresh.data, index);
        if ('error' in spent) return spent;
        return { updated: await tx.character.update({ where: { id: characterId }, data: { data: toJson(spent.data) } }) };
      });
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }
      const updated = outcome.updated;

      // The sheet blob changed, so this goes out as `character.updated` — the
      // event an open character sheet already refreshes on — rather than a
      // narrow one of its own that nothing would listen to. No token art or
      // name changed, so nothing needs to repaint the map.
      // The sheet as each member may read it: the GM's Notes to the GM alone.
      await emitCharacterUpdated(socket.campaignId, updated, {
        characterId,
        userId: socket.userId,
        tokensChanged: false,
      });

    } catch (error) {
      logger.error('character.hitdice.spend failed', { err: error });
      socket.emit('error', { message: 'Failed to spend hit die' });
    }
  });

  /**
   * DEATHSAVE.ROLL: a 5E character at 0 hit points makes a death saving
   * throw. Without `result` the server rolls the d20, logged as any roll is
   * (services/dice.ts; secret when the character's token on the table is
   * hidden). With `result` it is the d20 the player rolled by hand, and
   * nothing is logged. Either way the outcome is the same function's
   * (utils/rules/hitPoints.ts deathSaveRoll), applied under the row's lock
   * as hit points are. Rolling is the choice, so it applies in every
   * automation mode. The character's owner, or the GM; the d20 counts
   * against the dice budget.
   */
  socket.on('deathSave.roll', async (data: { characterId?: unknown; result?: unknown }) => {
    try {
      if (!socket.campaignId) {
        socket.emit('error', { message: 'Not authenticated to a campaign' });
        return;
      }
      if (!withinCeiling(socket, 'dice.roll')) return;

      const characterId = data?.characterId;
      const byHand = data?.result;
      if (typeof characterId !== 'string' || !characterId) {
        socket.emit('error', { message: 'characterId (string) is required' });
        return;
      }
      if (byHand !== undefined && (typeof byHand !== 'number' || !Number.isInteger(byHand) || byHand < 1 || byHand > 20)) {
        socket.emit('error', { message: 'result must be the d20 rolled: a whole number from 1 to 20' });
        return;
      }

      const character = await characterToChange(socket, socket.campaignId, characterId, 'You do not have permission to roll this character\'s death save');
      if (!character) return;
      if (character.gameSystem !== 'FIFTH_EDITION') {
        socket.emit('error', { message: 'Death saves are tracked for 5E characters only' });
        return;
      }
      // Checked before the roll, so a roll that could change nothing is not logged.
      const refusal = noDeathSaveNeeded(character.data);
      if (refusal) {
        socket.emit('error', { message: refusal });
        return;
      }

      let d20: number;
      if (typeof byHand === 'number') {
        d20 = byHand;
      } else {
        const rolled = await rollForMember(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, {
          expression: '1d20', characterName: character.name, purpose: 'Death Saving Throw', kind: 'save', label: 'Death Save',
          ...(await tokenOnTable(socket.campaignId, characterId)),
        }, socket);
        if (!rolled.ok) {
          socket.emit('error', { message: rolled.error });
          return;
        }
        d20 = rolled.roll.result;
      }

      // Under the row's lock and read afresh, for the reason given for hit points above.
      const outcome = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
        const fresh = await tx.character.findUnique({ where: { id: characterId }, select: { data: true } });
        if (!fresh) return { error: 'Character not found' } as const;
        const sheet = fresh.data as CharacterHpData;
        const notNow = noDeathSaveNeeded(sheet);
        if (notNow) return { error: notNow } as const;
        const deathSave = deathSaveRoll(sheet.deathSaves, d20);
        const max = sheet.hp!.maximum as number;
        const current = deathSave.regainsHitPoint ? 1 : 0;
        const temp = typeof sheet.hp!.temporary === 'number' ? Math.max(0, sheet.hp!.temporary) : 0;
        const next = { ...sheet, hp: { ...sheet.hp, current }, deathSaves: deathSave.proposed };
        await tx.character.update({ where: { id: characterId }, data: { data: toJson(next) } });
        return { hp: { current, max, temp }, deathSave };
      });
      if ('error' in outcome) {
        socket.emit('error', { message: outcome.error });
        return;
      }
      io.to(socket.campaignId).emit('character.hp.updated', {
        characterId,
        hp: outcome.hp,
        deathSaves: outcome.deathSave.proposed,
        deathSave: { ...outcome.deathSave, d20, byHand: typeof byHand === 'number' },
      });
    } catch (error) {
      logger.error('deathSave.roll failed', { err: error });
      socket.emit('error', { message: 'Failed to roll the death save' });
    }
  });
}
