// Added for Mistwarden on 2026-12-13.
/**
 * `character.hitdice.spend` with `heal: true` (handlers/characters.ts): the
 * server rolls the Hit Die plus the Constitution modifier and the character
 * regains that many hit points; the first Hit Die spent since the last rest
 * also gets the party bard's Song of Rest die, rolled once and logged. Without
 * `heal` the event only counts the die down, as before.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let p1Id: string;
let p2Id: string;
let campaignId: string;
let aria: string;
let lyra: string;
let p1: ClientSocket;

type Sheet = { hp: { current: number; maximum: number }; hitDice: Array<{ remaining: number }>; songOfRestHeard?: true };
const fighter = (extra: Record<string, unknown> = {}) => toJson({
  characterName: 'Aria', classes: [{ name: 'Fighter', level: 3 }], stats: { constitution: { score: 14 } },
  hp: { current: 5, maximum: 60, temporary: 0 }, hitDice: [{ class: 'Fighter', die: 'd10', maximum: 3, remaining: 3 }], ...extra,
});
const bard = (level: number) => toJson({
  characterName: 'Lyra', classes: [{ name: 'Bard', level }], hp: { current: 9, maximum: 9, temporary: 0 },
  featuresAndTraits: [{ name: 'Song of Rest', description: '' }],
});
const stored = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Sheet;
const rolls = () => prisma.diceRoll.findMany({ where: { campaignId }, orderBy: { rolledAt: 'asc' } });
/** Spend Aria's first Hit Die as her player; the sheet as `character.updated` sends it. */
const spend = async (payload: Record<string, unknown> = { heal: true }) => {
  const updated = waitForEvent<{ character: { data: Sheet } }>(p1, 'character.updated');
  p1.emit('character.hitdice.spend', { characterId: aria, index: 0, ...payload });
  return (await updated).character.data;
};

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p1', 'p2'].map((name) =>
    prisma.user.create({ data: { email: `sor-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Sor ${name}` } })));
  [gmId, p1Id, p2Id] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Sor ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  aria = (await prisma.character.create({ data: { userId: p1Id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: fighter() } })).id;
  lyra = (await prisma.character.create({ data: { userId: p2Id, campaignId, name: 'Lyra', gameSystem: 'FIFTH_EDITION', data: bard(2) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [aria] },
    { userId: p2Id, campaignId, role: 'PLAYER', characterIds: [lyra] },
  ] });
  server = await createWsTestServer();
  p1 = await server.connectAndAuth(await server.loginAs(p1Id), campaignId);
});

beforeEach(async () => {
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: aria }, data: { data: fighter() } });
  await prisma.character.update({ where: { id: lyra }, data: { data: bard(2) } });
});

afterAll(async () => {
  p1?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id, p2Id] } } });
});

describe('a spent Hit Die heals', () => {
  it('by the die plus the Constitution modifier, rolled and logged by the server', async () => {
    await prisma.character.update({ where: { id: lyra }, data: { data: toJson({ characterName: 'Lyra', classes: [{ name: 'Wizard', level: 2 }] }) } });
    const sheet = await spend();
    const logged = await rolls();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ expression: 'd10+2', purpose: 'Spend a Hit Die (Fighter)', label: 'Fighter', kind: 'hitdie', characterName: 'Aria' });
    expect(logged[0].result).toBeGreaterThanOrEqual(3);
    expect(logged[0].result).toBeLessThanOrEqual(12);
    expect(sheet.hitDice[0].remaining).toBe(2);
    expect(sheet.hp.current).toBe(5 + logged[0].result);
    expect((await stored(aria)).hp.current).toBe(5 + logged[0].result);
    expect(sheet.songOfRestHeard).toBeUndefined();
  });

  it('never above the maximum', async () => {
    await prisma.character.update({ where: { id: aria }, data: { data: fighter({ hp: { current: 59, maximum: 60, temporary: 0 } }) } });
    expect((await spend()).hp.current).toBe(60);
  });

  it('files the roll as the sheet filed its own: the name shown and secrecy it sends', async () => {
    await prisma.character.update({ where: { id: lyra }, data: { data: toJson({ characterName: 'Lyra', classes: [{ name: 'Wizard', level: 2 }] }) } });
    await spend({ heal: true, roll: { characterName: 'Someone hooded', secret: true } });
    expect((await rolls())[0]).toMatchObject({ characterName: 'Someone hooded', secret: true, kind: 'hitdie' });
  });

  it('only counts the die down without `heal`, for a client that rolls it itself', async () => {
    const sheet = await spend({});
    expect(sheet.hitDice[0].remaining).toBe(2);
    expect(sheet.hp.current).toBe(5);
    expect(await rolls()).toHaveLength(0);
  });
});

describe('Song of Rest', () => {
  it('adds the bard\'s die, once, to the first Hit Die spent in the rest', async () => {
    const first = await spend();
    const [die, song] = await rolls();
    expect(die).toMatchObject({ expression: 'd10+2', kind: 'hitdie' });
    expect(song).toMatchObject({ expression: '1d6', purpose: 'Song of Rest (Lyra)', characterName: 'Aria' });
    expect(first.hp.current).toBe(5 + die.result + song.result);
    expect(first.songOfRestHeard).toBe(true);

    const second = await spend();
    const after = await rolls();
    expect(after).toHaveLength(3);
    expect(after[2]).toMatchObject({ kind: 'hitdie' });
    expect(second.hp.current).toBe(first.hp.current + after[2].result);
    expect(second.hitDice[0].remaining).toBe(1);
  });

  it('rolls the die of the bard\'s level', async () => {
    await prisma.character.update({ where: { id: lyra }, data: { data: bard(13) } });
    await spend();
    expect((await rolls())[1]).toMatchObject({ expression: '1d10', purpose: 'Song of Rest (Lyra)' });
  });

  it('is heard again once a rest has cleared the mark', async () => {
    await prisma.character.update({ where: { id: aria }, data: { data: fighter({ songOfRestHeard: true }) } });
    await spend();
    expect(await rolls()).toHaveLength(1);
    await prisma.character.update({ where: { id: aria }, data: { data: fighter() } });
    await spend();
    expect(await rolls()).toHaveLength(3);
  });
});
