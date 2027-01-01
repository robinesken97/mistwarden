// Added for Mistwarden on 2027-01-01.
/**
 * `deathSave.turn` over real sockets (services/fortuneSave.ts): only the failed death save just rolled is turned.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import * as fortuneSave from '../../services/fortuneSave';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, charId: string;
let gm: ClientSocket, player: ClientSocket;

type Answer = { ok: boolean; error?: string; left?: number };
const turn = (socket = player) => socket.timeout(10000).emitWithAck('deathSave.turn', { characterId: charId }) as Promise<Answer>;
const down = (failures = 0) => toJson({
  characterName: 'Ash', classes: [{ name: 'Fighter', level: 4 }], level: 4, proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  hp: { current: 0, maximum: 20, temporary: 0 }, deathSaves: { successes: 0, failures },
});
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { deathSaves: object; fortuneDice?: object };
const reset = (failures = 0) => prisma.character.update({ where: { id: charId }, data: { data: down(failures) } });
const noted = jest.spyOn(fortuneSave, 'noteDeathSave');
/** The save rolled by hand, waited for until the server has noted it: its last step, well after the sheet holds the save. */
async function rollSave(result: number, failures: number) {
  noted.mockClear();
  player.emit('deathSave.roll', { characterId: charId, result });
  for (let n = 0; n < 400 && noted.mock.results.length === 0; n++) await new Promise((r) => setTimeout(r, 25));
  expect(noted).toHaveBeenCalledTimes(1);
  await noted.mock.results[0].value;
  expect((await stored()).deathSaves).toMatchObject({ failures });
}
const rules = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(value) } });

beforeAll(async () => {
  [gmId, playerId] = (await Promise.all(['gm', 'p'].map((n) => prisma.user.create({ data: { email: `turn-${n}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Turn ${n}` } })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Turn ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Ash', gameSystem: 'FIFTH_EDITION', data: down() } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] }] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => { await rules({ fortuneDice: true }); await reset(); });

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

it('turns the failure just rolled, once, for one die', async () => {
  await rollSave(5, 1);
  expect(await turn()).toMatchObject({ ok: true, left: 6 });
  expect(await stored()).toMatchObject({ deathSaves: { successes: 1, failures: 0 }, fortuneDice: { level: 4, left: 6 } });
  expect((await turn()).ok).toBe(false);
});

it('turns no failure that stood before, none from damage, and neither of a natural 1', async () => {
  await reset(1);
  expect(await turn()).toMatchObject({ ok: false, error: 'Only a failed death save just rolled can be turned' });
  // From no failures, so that the natural 1 is the reason and not a death.
  await reset();
  await rollSave(1, 2);
  expect(await turn(gm)).toMatchObject({ ok: false, error: 'Only a failed death save just rolled can be turned' });
  await reset();
  await rollSave(5, 1);
  // A hit since: the sheet has been written.
  await reset(2);
  expect((await turn()).ok).toBe(false);
});

it('turns no death, and nothing where the campaign has no fortune dice', async () => {
  await reset(2);
  await rollSave(5, 3);
  expect((await turn()).ok).toBe(false);
  await reset();
  await rollSave(5, 1);
  await rules({});
  expect(await turn()).toMatchObject({ ok: false, error: 'This campaign has no fortune dice' });
});
