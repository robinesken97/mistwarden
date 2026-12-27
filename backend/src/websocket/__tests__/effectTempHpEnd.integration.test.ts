// Added for Mistwarden on 2026-12-13.
/**
 * Temporary hit points an effect granted go when it ends (services/effects.ts
 * dropEndedEffectTempHp), only while they are still its own: what damage left
 * of them goes, a larger grant from another source stays.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let p1Id: string;
let campaignId: string;
let charA: string;
let gm: ClientSocket;

type Answer = { ok: boolean; error?: string; applied?: string[] };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const gift = (amount: number, name = 'Rallying Speech') => ({ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'tempHp', amount }] });
const sheet = (temporary: number) => toJson({ characterName: 'X', hp: { current: 10, maximum: 20, temporary }, stats: { charisma: { score: 16 } } });
const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { temporary: number; temporaryFrom?: unknown } }).hp;
/** Apply an effect on Aria; its row id. */
const give = async (effect: object) => {
  const answer = await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect });
  expect(answer).toMatchObject({ ok: true });
  return answer.applied![0];
};
/** End a row. Its answer comes once the sheet's points have followed (services/effects.ts sendEffectsState). */
const end = async (id: string) => expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
/** Send a hit point change, which has no answer, and wait until the sheet is written and told. */
const changeHp = async (event: string, payload: object) => {
  const told = waitForEvent(gm, 'character.hp.updated', 15_000);
  gm.emit(event, payload);
  await told;
};

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p1'].map((name) =>
    prisma.user.create({ data: { email: `thpend-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `ThpEnd ${name}` } })));
  [gmId, p1Id] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `ThpEnd ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charA = (await prisma.character.create({ data: { userId: p1Id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: sheet(0) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [charA] },
  ] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  await prisma.character.update({ where: { id: charA }, data: { data: sheet(0) } });
  clearState(campaignId);
});

afterAll(async () => {
  gm?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id] } } });
});

describe('a feature that gives them on Reckless Attack', () => {
  const RAGE = { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } };
  const reckless = { name: 'Reckless', source: { kind: 'feature', name: 'Reckless Attack' }, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv' }], duration: { rounds: 1 } };
  const press = async (more: object = { sourceCharacterId: charA }) => {
    const answer = await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: reckless, ...more });
    expect(answer).toMatchObject({ ok: true });
    return answer.applied![0];
  };
  beforeEach(() => prisma.character.update({ where: { id: charA }, data: { data: toJson({ ...(sheet(0) as object), stats: { constitution: { score: 16 } }, featuresAndTraits: [{ name: 'Test Frenzy', effects: [{
    name: 'Test Frenzy', source: { kind: 'feature', name: 'Test Frenzy' }, modifiers: [{ kind: 'tempHp', amount: { ability: 'con', min: 1 }, on: 'reckless', when: ['state:rage'] }] }] }] }) } }));

  it('gives them while raging, keeps them past the reckless turn, and takes them with the rage', async () => {
    const rage = await give(RAGE);
    const row = await press();
    expect(await hpOf(charA)).toMatchObject({ temporary: 3, temporaryFrom: { effectId: rage, amount: 3 } });
    await end(row);
    expect((await hpOf(charA)).temporary).toBe(3);
    await end(rage);
    expect((await hpOf(charA)).temporary).toBe(0);
  });

  it('gives them once a turn in a fight, on its own turn', async () => {
    const fight = (currentTokenId: string, turnId: string) => setState(campaignId, { active: true, round: 1, currentTokenId, turnId, combatants: [
      { tokenId: 'tokA', name: 'Aria', characterId: charA }, { tokenId: 'gob', name: 'Goblin', characterId: null }].map((c) => ({ ...c, imageUrl: '', initiative: 1, hp: null, type: 'player', disposition: null }) as CombatantEntry) });
    const lose = () => prisma.character.update({ where: { id: charA }, data: { data: { ...before, hp: { current: 10, maximum: 20, temporary: 0 } } as never } });
    const before = (await prisma.character.findUniqueOrThrow({ where: { id: charA } })).data as object;
    const again = async () => { await lose(); await end(await press()); return (await hpOf(charA)).temporary; };
    await give(RAGE);
    fight('gob', 'turn-1');
    expect(await again()).toBe(0);
    fight('tokA', 'turn-2');
    expect(await again()).toBe(3);
    expect(await again()).toBe(0);
    fight('tokA', 'turn-3');
    expect(await again()).toBe(3);
  });

  it('gives none without the rage, nor for an effect of that name another creature put on', async () => {
    await press();
    expect((await hpOf(charA)).temporary).toBe(0);
    await give(RAGE);
    await press({});
    expect((await hpOf(charA)).temporary).toBe(0);
  });
});

describe('an ended effect\'s temporary hit points', () => {
  it('go when it ends, and the sheet is told', async () => {
    const row = await give(gift(7));
    expect(await hpOf(charA)).toMatchObject({ temporary: 7, temporaryFrom: { effectId: row, amount: 7 } });
    const told = waitForEvent<{ characterId: string; hp: { temp: number } }>(gm, 'character.hp.updated', 15_000);
    await end(row);
    expect(await told).toMatchObject({ characterId: charA, hp: { temp: 0 } });
    const hp = await hpOf(charA);
    expect(hp.temporary).toBe(0);
    expect(hp.temporaryFrom).toBeUndefined();
  });

  it('stay where the effect says they do', async () => {
    const row = await give({ ...gift(5), modifiers: [{ kind: 'tempHp', amount: 5, stays: true }] });
    expect(await hpOf(charA)).toMatchObject({ temporary: 5 });
    await end(row);
    expect((await hpOf(charA)).temporary).toBe(5);
  });

  it('go when damage has taken some of them', async () => {
    const row = await give(gift(7));
    await changeHp('character.hp.update', { characterId: charA, delta: -3 });
    expect((await hpOf(charA)).temporary).toBe(4);
    await end(row);
    expect((await hpOf(charA)).temporary).toBe(0);
  });

  it('stay where a larger grant by hand replaced them', async () => {
    const row = await give(gift(7));
    await changeHp('character.hp.temporary', { characterId: charA, temporary: 10 });
    expect(await hpOf(charA)).toEqual({ current: 10, maximum: 20, temporary: 10 });
    await end(row);
    expect((await hpOf(charA)).temporary).toBe(10);
  });

  it('stay where a larger effect replaced them, and go with that one', async () => {
    const small = await give(gift(7));
    const large = await give(gift(9, 'Inspiring Speech'));
    await end(small);
    expect((await hpOf(charA)).temporary).toBe(9);
    await end(large);
    expect((await hpOf(charA)).temporary).toBe(0);
  });

  it('stay when a smaller effect, which they were kept over, ends', async () => {
    const large = await give(gift(7));
    const small = await give(gift(5, 'Inspiring Speech'));
    await end(small);
    expect(await hpOf(charA)).toMatchObject({ temporary: 7, temporaryFrom: { effectId: large } });
  });

  it('go when the effect is ended by the clock: its rounds run out on a time pass', async () => {
    const row = await give({ ...gift(3), duration: { rounds: 10 } });
    expect((await hpOf(charA)).temporary).toBe(3);
    expect(await call(gm, 'time.pass', { minutes: 60 })).toMatchObject({ ok: true });
    expect(await prisma.activeEffect.count({ where: { id: row } })).toBe(0);
    expect((await hpOf(charA)).temporary).toBe(0);
  });
});
