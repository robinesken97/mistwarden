// Added for Mistwarden on 2027-01-01.
/**
 * `character.hitdice.spend` under the campaign's optional rules (rules/hitDiceRules.ts): a healer's kit before the first
 * Hit Die since a rest, and in a fight an action for Hit Dice, up to half of them, once between rests.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, getState, setState } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const TOKEN = 'aria-token';
let server: WsTestServer;
let gmId: string;
let p1Id: string;
let campaignId: string;
let mapId: string;
let aria: string;
let p1: ClientSocket;
let gm: ClientSocket;

type Sheet = { hitDice: Array<{ remaining: number }>; hitDiceTreated?: true; hitDiceAction?: { dice: number; turn: string }; inventory?: Array<{ charges?: { used: number } }> };
const kit = { name: "Healer's Kit", quantity: 1 };
const fighter = (extra: Record<string, unknown> = {}) => toJson({
  characterName: 'Aria', classes: [{ name: 'Fighter', level: 4 }], stats: { constitution: { score: 14 } },
  hp: { current: 5, maximum: 60, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 4, remaining: 4 }], ...extra,
});
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: aria } })).data as unknown as Sheet;
const rules = (set: Record<string, unknown>) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(set), automation: { standardActions: 'auto' } } });
const spend = (socket: ClientSocket = p1, heal = true) => new Promise<{ ok: boolean; error?: string }>((done) => socket.emit('character.hitdice.spend', { characterId: aria, index: 0, heal }, done));
const fight = (turnId = 'turn-1') => setState(campaignId, {
  active: true, round: 1, turnId, currentTokenId: TOKEN,
  combatants: [{ tokenId: TOKEN, mapId, name: 'Aria', initiative: 10, isNpc: false }],
} as unknown as ReturnType<typeof getState>);
const economy = () => getState(campaignId).combatants[0].economy;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p1'].map((name) =>
    prisma.user.create({ data: { email: `hdr-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Hdr ${name}` } })));
  [gmId, p1Id] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Hdr ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  aria = (await prisma.character.create({ data: { userId: p1Id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: fighter() } })).id;
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Room', width: 10, height: 10, imageUrl: '/uploads/room.png', baseLayerUrl: '/uploads/room.png', annotations: [],
    tokens: toJson([{ id: TOKEN, characterId: aria, name: 'Aria', position: { x: 1, y: 1 }, size: 'medium', visible: true, conditions: [] }]),
  } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [aria] },
  ] });
  server = await createWsTestServer();
  p1 = await server.connectAndAuth(await server.loginAs(p1Id), campaignId);
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.character.update({ where: { id: aria }, data: { data: fighter() } });
});

afterAll(async () => {
  clearState(campaignId);
  p1?.disconnect();
  gm?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id] } } });
});

describe("a healer's kit for Hit Dice", () => {
  beforeEach(() => rules({ healersKitForHitDice: true }));

  it('refuses a player without one and spends no die; the DM goes on', async () => {
    expect(await spend()).toMatchObject({ ok: false, error: expect.stringMatching(/healer's kit/) });
    expect((await stored()).hitDice[0].remaining).toBe(4);
    expect(await spend(gm)).toMatchObject({ ok: true });
    expect((await stored()).hitDice[0].remaining).toBe(3);
  });

  it('takes one use for the first die since a rest, none for the next', async () => {
    await prisma.character.update({ where: { id: aria }, data: { data: fighter({ inventory: [kit] }) } });
    expect(await spend()).toMatchObject({ ok: true });
    const first = await stored();
    expect(first.hitDiceTreated).toBe(true);
    expect(await spend()).toMatchObject({ ok: true });
    const second = await stored();
    expect(second.inventory).toEqual(first.inventory);
    expect(second.hitDice[0].remaining).toBe(2);
  });
});

describe('Hit Dice in a fight', () => {
  beforeEach(() => rules({ hitDiceInFight: true }));

  it('take the action with the first die, up to half of them, in that turn only', async () => {
    fight();
    expect(await spend()).toMatchObject({ ok: true });
    expect(economy()?.action).toBe(true);
    expect(await spend()).toMatchObject({ ok: true });
    expect(await spend()).toMatchObject({ ok: false, error: expect.stringMatching(/half/) });
    expect((await stored()).hitDiceAction).toEqual({ dice: 2, turn: 'turn-1' });
  });

  it('stay spent in a later fight, in its first round too, until a rest', async () => {
    fight();
    expect(await spend()).toMatchObject({ ok: true });
    clearState(campaignId);
    fight('turn-of-the-next-fight');
    expect(await spend()).toMatchObject({ ok: false, error: expect.stringMatching(/rest comes first/) });
    expect((await stored()).hitDice[0].remaining).toBe(3);
    expect(economy()?.action).toBeFalsy();
  });

  it('are refused off the own turn for the second die too', async () => {
    fight();
    expect(await spend()).toMatchObject({ ok: true });
    getState(campaignId).currentTokenId = 'someone-else';
    expect(await spend()).toMatchObject({ ok: false, error: 'Not your turn' });
    expect((await stored()).hitDice[0].remaining).toBe(3);
  });

  it('are refused to a player whose action is used', async () => {
    fight();
    getState(campaignId).combatants[0].economy = { action: true, bonus: false, reaction: false, movementFt: 0 } as never;
    expect(await spend()).toMatchObject({ ok: false });
    expect((await stored()).hitDice[0].remaining).toBe(4);
  });

  it("are refused to a player off their turn", async () => {
    fight();
    getState(campaignId).currentTokenId = 'someone-else';
    expect(await spend()).toMatchObject({ ok: false, error: 'Not your turn' });
    expect((await stored()).hitDice[0].remaining).toBe(4);
  });

  it('hold for a die only counted down, as a sheet with real dice sends it', async () => {
    fight();
    getState(campaignId).currentTokenId = 'someone-else';
    expect(await spend(p1, false)).toMatchObject({ ok: false, error: 'Not your turn' });
    fight();
    expect(await spend(p1, false)).toMatchObject({ ok: true });
    expect(economy()?.action).toBe(true);
    expect((await stored()).hitDiceAction).toEqual({ dice: 1, turn: 'turn-1' });
  });

  it('are spent as ever outside a fight', async () => {
    expect(await spend()).toMatchObject({ ok: true });
    expect((await stored()).hitDiceAction).toBeUndefined();
  });
});
