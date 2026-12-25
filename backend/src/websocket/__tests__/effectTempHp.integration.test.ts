// Added for Mistwarden on 2026-12-13.
/**
 * Temporary hit points from an effect (services/effectTempHp.ts) and a buffer
 * pool that takes damage first (the hit point change in handlers/characters.ts),
 * over the socket.
 *
 * - An applied effect with a `tempHp` modifier gives the number once, to every
 *   target, and never adds to what a character has (the higher is kept). A token with no sheet
 *   is told to the GM only.
 * - A player's proposal gives them when the GM accepts it, not before.
 * - The campaign's `effects` setting `manual` (the Table preset) only says it.
 * - A turn hook (Heroism) gives them at the creature's turn start.
 * - Damage meets a feature's buffer pool before temporary hit points; healing
 *   does not refill it; `manual` leaves the pool alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let p1Id: string;
let p2Id: string;
let campaignId: string;
let mapId: string;
let charA: string;
let charB: string;
let gm: ClientSocket;
let p1: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; applied?: string[]; pending?: string[] };
type Hook = { text: string; characterId?: string; tokenId?: string };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const gift = (amount: number | object, extra: Record<string, unknown> = {}) => ({
  name: 'Rallying Speech', source: { kind: 'feature', name: 'Rallying Speech' }, modifiers: [{ kind: 'tempHp', amount }], ...extra,
});
const sheet = (temporary: number, extra: Record<string, unknown> = {}) => toJson({
  characterName: 'X', hp: { current: 10, maximum: 20, temporary }, stats: { charisma: { score: 16 } }, ...extra,
});
const stored = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as {
  hp: { current: number; temporary: number }; featuresAndTraits?: Array<{ pool?: { used: number } }>;
};
const setSheet = (id: string, data: ReturnType<typeof sheet>) => prisma.character.update({ where: { id }, data: { data } });
const setMode = (mode: 'auto' | 'suggest' | 'manual' | null) =>
  prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { effects: mode } : {} } });
/** The next effect.hook the socket is sent. */
const hooked = (socket: ClientSocket) => waitForEvent<Hook>(socket, 'effect.hook');
const combatant = (tokenId: string, characterId: string | null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p1', 'p2'].map((name) =>
    prisma.user.create({ data: { email: `thp-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Thp ${name}` } })));
  [gmId, p1Id, p2Id] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Thp ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charA = (await prisma.character.create({ data: { userId: p1Id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: sheet(0) } })).id;
  charB = (await prisma.character.create({ data: { userId: p2Id, campaignId, name: 'Bram', gameSystem: 'FIFTH_EDITION', data: sheet(0) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [charA] },
    { userId: p2Id, campaignId, role: 'PLAYER', characterIds: [charB] },
  ] });
  const tok = (id: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
    conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
  });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([tok('tokA', { characterId: charA, controlledBy: p1Id, type: 'player' }), tok('tokB', { characterId: charB, controlledBy: p2Id, type: 'player' }), tok('gob')]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  p1 = await server.connectAndAuth(await server.loginAs(p1Id), campaignId);
  open.push(gm, p1);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setMode(null);
  await setSheet(charA, sheet(0));
  await setSheet(charB, sheet(0));
  clearState(campaignId);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id, p2Id] } } });
});

describe('an effect that gives temporary hit points', () => {
  it('gives the same number to every target, and says what a token with no sheet is owed', async () => {
    const toGm: Hook[] = [];
    gm.on('effect.hook', (h: Hook) => toGm.push(h));
    const updated = waitForEvent<{ characterId: string; hp: { temp: number } }>(gm, 'character.hp.updated');
    const answer = await call(gm, 'effect.apply', { targets: [{ characterId: charA }, { characterId: charB }, { tokenId: 'gob' }], effect: gift(7) });
    expect(answer).toMatchObject({ ok: true });
    expect((await updated).hp.temp).toBe(7);
    expect((await stored(charA)).hp.temporary).toBe(7);
    expect((await stored(charB)).hp.temporary).toBe(7);
    await sleep(100);
    expect(toGm.map((h) => h.text).sort()).toEqual([
      'Rallying Speech: gains 7 temporary hit points',
      'Rallying Speech: gains 7 temporary hit points',
      'Rallying Speech: gains 7 temporary hit points (apply by hand)',
    ]);
    expect(toGm.find((h) => h.tokenId === 'gob')).toBeDefined();
  });

  it('never adds to what a character has: the higher stays', async () => {
    await setSheet(charA, sheet(10));
    await setSheet(charB, sheet(3));
    const told = hooked(gm);
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: gift(6) });
    expect((await told).text).toBe('Rallying Speech: gains 6 temporary hit points, and keeps the 10 it has, which is more');
    await call(gm, 'effect.apply', { targets: [{ characterId: charB }], effect: gift(6) });
    expect([(await stored(charA)).hp.temporary, (await stored(charB)).hp.temporary]).toEqual([10, 6]);
  });

  it('rolls dice and reads the formula off the source character: False Life', async () => {
    await call(gm, 'effect.apply', { targets: [{ characterId: charB }], effect: srdSpellEffect('False Life'), sourceCharacterId: charA });
    const temp = (await stored(charB)).hp.temporary;
    expect(temp).toBeGreaterThanOrEqual(5);
    expect(temp).toBeLessThanOrEqual(8);
    await setSheet(charB, sheet(0));
    await call(gm, 'effect.apply', { targets: [{ characterId: charB }], effect: gift({ ability: 'cha' }), sourceCharacterId: charA });
    expect((await stored(charB)).hp.temporary).toBe(3);
  });

  it('holds a player\'s proposal on another creature until the DM accepts it', async () => {
    const answer = await call(p1, 'effect.apply', { targets: [{ characterId: charB }], effect: gift(6), sourceCharacterId: charA });
    expect(answer).toMatchObject({ ok: true, applied: [] });
    expect(answer.pending).toHaveLength(1);
    await sleep(100);
    expect((await stored(charB)).hp.temporary).toBe(0);
    expect(await call(gm, 'effect.accept', { id: answer.pending![0] })).toMatchObject({ ok: true });
    expect((await stored(charB)).hp.temporary).toBe(6);
  });

  it('applies a player\'s effect on themself at once', async () => {
    await call(p1, 'effect.apply', { targets: [{ characterId: charA }], effect: gift(4), sourceCharacterId: charA });
    expect((await stored(charA)).hp.temporary).toBe(4);
  });

  it('only says it where the campaign keeps effects by hand (the Table preset), and leaves the sheet alone', async () => {
    await setMode('manual');
    const told = hooked(gm);
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: gift(7) })).toMatchObject({ ok: true });
    expect((await told).text).toBe('Rallying Speech: gains 7 temporary hit points (apply by hand)');
    expect((await stored(charA)).hp.temporary).toBe(0);
  });

  it('says a hidden effect to its owner without naming it, and to the DM in full', async () => {
    const [toGm, toOwner]: Hook[][] = [[], []];
    gm.on('effect.hook', (h: Hook) => toGm.push(h));
    p1.on('effect.hook', (h: Hook) => toOwner.push(h));
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: gift(7), hidden: true })).toMatchObject({ ok: true });
    await sleep(150);
    expect(toGm.map((h) => h.text)).toEqual(['Rallying Speech: gains 7 temporary hit points']);
    expect(toOwner).toEqual([{ text: 'Temporary hit points: gains 7 temporary hit points', characterId: charA }]);
    expect(JSON.stringify(toOwner)).not.toContain('Rallying');
    expect((await stored(charA)).hp.temporary).toBe(7);
  });

  it('gives Heroism\'s temporary hit points at the target\'s turn start, from the caster\'s modifier', async () => {
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('tokB', charB), combatant('tokA', charA)] });
    await call(gm, 'effect.apply', { targets: [{ characterId: charB }], effect: srdSpellEffect('Heroism'), sourceCharacterId: charA });
    expect((await stored(charB)).hp.temporary).toBe(0);
    const told = hooked(gm);
    gm.emit('initiative.start');
    expect((await told).text).toBe('Heroism: gains 3 temporary hit points');
    expect((await stored(charB)).hp.temporary).toBe(3);
  });
});

describe('a buffer pool takes damage first', () => {
  const warded = (used: number, temporary = 2) => sheet(temporary, {
    featuresAndTraits: [{
      name: 'Arcane Ward', pool: { max: 10, used, recharge: 'long' },
      effects: [{ name: 'Arcane Ward', source: { kind: 'feature', name: 'Arcane Ward' }, modifiers: [{ kind: 'absorb' }] }],
    }],
  });
  const hit = async (delta: number) => {
    const updated = waitForEvent<{ hp: { current: number; temp: number } }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: charA, delta });
    return (await updated).hp;
  };

  it('meets the pool, then temporary hit points, then hit points', async () => {
    await setSheet(charA, warded(0));
    expect(await hit(-9)).toMatchObject({ current: 10, temp: 2 });
    expect((await stored(charA)).featuresAndTraits![0].pool!.used).toBe(9);
    expect(await hit(-5)).toMatchObject({ current: 8, temp: 0 });
    expect((await stored(charA)).featuresAndTraits![0].pool!.used).toBe(10);
  });

  it('owes no death save and no concentration save for damage the pool took, and shows the pool as a sheet change', async () => {
    await setSheet(charA, warded(0, 0));
    const changed = waitForEvent(gm, 'character.updated');
    expect(await hit(-4)).toMatchObject({ current: 10 });
    await changed;
  });

  it('is not refilled by healing', async () => {
    await setSheet(charA, warded(6));
    await hit(5);
    expect((await stored(charA)).featuresAndTraits![0].pool!.used).toBe(6);
  });

  it('is left alone where effects are kept by hand', async () => {
    await setMode('manual');
    await setSheet(charA, warded(0));
    expect(await hit(-9)).toMatchObject({ current: 3, temp: 0 });
    expect((await stored(charA)).featuresAndTraits![0].pool!.used).toBe(0);
  });
});
