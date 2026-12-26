/**
 * The stand-in who plays a character while its owner is away: named by the DM, for the session that is open or until they
 * take it back. utils/standIns.ts answers who plays a character; this file keeps it in step with the rows.
 *
 * A stand-in is in force while they are a player of the campaign, the character is still in it and its owner's, and, where
 * it was named for a session, while that one is open. So the end of a session writes nothing, and reopening it brings its
 * stand-ins back; anything else ends it for good and takes the row away. Every end goes through syncStandIns.
 */

import { prisma } from '../config/database';
import { createTurnQueue } from '../utils/turnQueue';
import { forgetStandIns, holdStandIns, standInsIn, type StandIn } from '../utils/standIns';
import { bestEffort, broadcastToCampaign, getSocketInstance } from '../websocket/utils';
import { broadcastMapData } from '../websocket/shared';
import { resendEffects } from './effects';
import { resendInitiative } from './initiative';
import { resendAreas } from './mapAreas';
import { resendDrawings } from './mapDrawings';

/** What the table is told of a stand-in: whoever reads the character's name reads this beside it. */
export interface StandInView { userId: string; until: 'session' | 'manual' }
export const standInView = (s: StandIn | undefined): StandInView | null => (s ? { userId: s.userId, until: s.sessionId ? 'session' : 'manual' } : null);

const turns = createTurnQueue();
const db = () => prisma.characterStandIn;

/** What a page shows of the table goes by who plays what: order, effects, map, drawings and areas are sent anew. */
export async function resendTable(campaignId: string): Promise<void> {
  await resendInitiative(campaignId);
  // Whom a token names an NPC sheet to goes by the roles and the seat (services/sheetHp.ts sheetIdsSentTo).
  await resendEffects(campaignId);
  const shown = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = shown?.currentMapId ? await prisma.map.findUnique({ where: { id: shown.currentMapId } }) : null;
  if (!map) return;
  await broadcastMapData(getSocketInstance(), campaignId, map);
  // A drawing for the GM alone goes with the seat: the new GM's page is sent
  // it, and the old GM's page is sent the list without it.
  await resendDrawings(campaignId, map.id);
  await resendAreas(campaignId, map.id);
}

/** The rows in force in a campaign; those over for good are deleted. */
async function inForce(campaignId: string): Promise<StandIn[]> {
  const rows = await db().findMany({
    where: { campaignId },
    include: { character: { select: { campaignId: true, userId: true, npc: true } } },
  });
  if (rows.length === 0) return [];
  const members = await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } });
  const roleOf = new Map(members.map((m) => [m.userId, m.role]));
  const open = await prisma.session.findFirst({ where: { campaignId, endedAt: null }, orderBy: { startedAt: 'desc' }, select: { id: true } });
  const over = rows.filter(({ character, ...r }) => character.campaignId !== campaignId || character.userId !== r.ownerId || character.npc === true
    || roleOf.get(r.userId) !== 'PLAYER' || !roleOf.has(r.ownerId) || roleOf.get(r.ownerId) === 'GM');
  // By who it named as well: one named anew since the rows were read stays.
  for (const { characterId, userId } of over) await db().deleteMany({ where: { characterId, campaignId, userId } });
  return rows.filter((r) => !over.includes(r) && (r.sessionId === null || r.sessionId === open?.id))
    .map(({ characterId, ownerId, userId, sessionId }) => ({ characterId, campaignId, ownerId, userId, sessionId }));
}

/**
 * Hold who stands in now, after anything that begins or ends a stand-in, and tell the open pages where it changed. Never
 * throws: the change it follows stands.
 */
export async function syncStandIns(campaignId: string): Promise<void> {
  await bestEffort('stand-ins', async () => {
    const done = await turns.turnFor(campaignId);
    try {
      const before = new Map(standInsIn(campaignId).map((s) => [s.characterId, s]));
      const now = await inForce(campaignId);
      holdStandIns(campaignId, now);
      const after = new Map(now.map((s) => [s.characterId, s]));
      const changed = [...new Set([...before.keys(), ...after.keys()])]
        .filter((id) => before.get(id)?.userId !== after.get(id)?.userId || before.get(id)?.sessionId !== after.get(id)?.sessionId);
      if (changed.length === 0) return;
      for (const characterId of changed) {
        broadcastToCampaign(campaignId, 'roster.updated', {
          action: 'character.standIn', characterId, userId: (after.get(characterId) ?? before.get(characterId))!.ownerId, campaignId, standIn: standInView(after.get(characterId)),
        });
      }
      await resendTable(campaignId);
    } finally {
      done();
    }
  });
}

/** Read every campaign's stand-ins, at start and after a backup was restored. */
export async function loadStandIns(): Promise<void> {
  forgetStandIns();
  for (const { campaignId } of await db().findMany({ distinct: ['campaignId'], select: { campaignId: true } })) holdStandIns(campaignId, await inForce(campaignId));
}

type Named = { ok: true } | { ok: false; status: 400 | 404; error: string };

/** The DM names who plays a character of the campaign while its owner is away. */
export async function nameStandIn(campaignId: string, characterId: string, userId: string, until: 'session' | 'manual'): Promise<Named> {
  const character = await prisma.character.findFirst({ where: { id: characterId, campaignId }, select: { userId: true, npc: true } });
  if (!character) return { ok: false, status: 404, error: 'Character not found in this campaign' };
  const roles = new Map((await prisma.campaignMembership.findMany({
    where: { campaignId, userId: { in: [character.userId, userId] } }, select: { userId: true, role: true },
  })).map((m) => [m.userId, m.role]));
  if (character.npc === true || !roles.has(character.userId) || roles.get(character.userId) === 'GM') return { ok: false, status: 400, error: "Only a player's character can have a stand-in" };
  if (userId === character.userId) return { ok: false, status: 400, error: 'A character is not stood in for by its own player' };
  if (roles.get(userId) !== 'PLAYER') return { ok: false, status: 400, error: 'Only a player of this campaign can stand in' };
  const session = until === 'session' ? await prisma.session.findFirst({ where: { campaignId, endedAt: null }, orderBy: { startedAt: 'desc' }, select: { id: true } }) : null;
  if (until === 'session' && !session) return { ok: false, status: 400, error: 'No session is open' };
  const row = { campaignId, ownerId: character.userId, userId, sessionId: session?.id ?? null };
  await db().upsert({ where: { characterId }, create: { characterId, ...row }, update: row });
  await syncStandIns(campaignId);
  return { ok: true };
}

/** The DM takes a character back from its stand-in; nothing to do where nobody stands in. */
export async function takeBackCharacter(campaignId: string, characterId: string): Promise<void> {
  await db().deleteMany({ where: { characterId, campaignId } });
  await syncStandIns(campaignId);
}
