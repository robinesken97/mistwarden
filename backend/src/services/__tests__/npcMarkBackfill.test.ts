// Added for Mistwarden on 2026-12-18.
/**
 * The NPC mark backfill: the GM's sheets in a campaign become NPC sheets, a
 * player's their character; a spectator's, a sheet in no campaign and one
 * already marked are left; a dry run counts and writes nothing; a second run
 * finds nothing. Kept to its own campaign: the test database is shared.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma, createTestUser } from '../../__tests__/helpers/db';
import { backfillNpcMark } from '../npcMarkBackfill';

const run = randomUUID().slice(0, 8);
let users: string[] = [];
let campaignId: string;

afterAll(async () => {
  await prisma.character.deleteMany({ where: { userId: { in: users } } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

it('marks the GM\'s sheets NPC and the players\' PC, counts first, and leaves the rest', async () => {
  const [gm, player, spectator] = await Promise.all(['gm', 'player', 'spectator'].map((n) => createTestUser({ email: `npcmark-${n}-${run}@test.mistwarden.local` })));
  users = [gm.id, player.id, spectator.id];
  campaignId = (await prisma.campaign.create({ data: { name: `NPC mark backfill ${run}`, ownerId: gm.id, vibeSettings: {} } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: spectator.id, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  const make = async (userId: string, name: string, extra: { campaignId?: string | null; npc?: boolean } = {}) =>
    (await prisma.character.create({ data: { userId, name, data: { characterName: name }, campaignId, ...extra } })).id;
  const gmSheet = await make(gm.id, 'Warden');
  const playerSheet = await make(player.id, 'Aldra');
  const spectatorSheet = await make(spectator.id, 'Onlooker');
  const standalone = await make(gm.id, 'Loose', { campaignId: null });
  const markedPc = await make(gm.id, 'Own hero', { npc: false });
  const before = await prisma.character.findMany({ where: { userId: { in: users } }, select: { id: true, data: true, updatedAt: true } });
  const marks = async () => new Map((await prisma.character.findMany({ where: { userId: { in: users } }, select: { id: true, npc: true } })).map((c) => [c.id, c.npc]));

  const counted = await backfillNpcMark({ dryRun: true, campaignIds: [campaignId] });
  expect(counted).toEqual([{ campaignId, campaignName: `NPC mark backfill ${run}`, npc: 1, pc: 1, left: 1 }]);
  expect([...(await marks()).values()].filter((m) => m !== null)).toEqual([false]);

  await backfillNpcMark({ dryRun: false, campaignIds: [campaignId] });
  const after = await marks();
  expect(after.get(gmSheet)).toBe(true);
  expect(after.get(playerSheet)).toBe(false);
  expect(after.get(spectatorSheet)).toBeNull();
  expect(after.get(standalone)).toBeNull();
  expect(after.get(markedPc)).toBe(false);
  // Only the column: no sheet's data or updatedAt changes.
  const now = await prisma.character.findMany({ where: { userId: { in: users } }, select: { id: true, data: true, updatedAt: true } });
  for (const c of now) expect(c).toEqual(before.find((b) => b.id === c.id));

  expect((await backfillNpcMark({ dryRun: true, campaignIds: [campaignId] }))[0]).toMatchObject({ npc: 0, pc: 0, left: 1 });
});
