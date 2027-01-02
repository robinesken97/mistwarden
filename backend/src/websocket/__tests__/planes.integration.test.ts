// Added for Mistwarden on 2027-01-02.
/**
 * A creature on another plane (services/planes.ts): gone for who stays, its way back, what it sees of the world, and who it is kept from. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestUser, cleanupCampaigns, cleanupUsers } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import { passTime, runHook } from '../../services/effectClock';
import { seesAfterMove } from '../../services/planes';
import { afterTokenMoved } from '../../services/tokenMoved';
import * as diceParser from '../../utils/dice-parser';
import type { Effect } from '../../utils/rules/effects/model';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { getSocketInstance } from '../utils';
import { clearState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, mapId: string, aldra: string, brannoc: string;

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheetOf = (name: string, over: object = {}) => ({
  characterName: name, classes: [{ name: 'Wizard', level: 15 }], level: 15, race: 'Human', proficiencyBonus: 5, spellcastingAbility: 'intelligence',
  stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(16), wisdom: score(10), charisma: score(14) },
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  spellcasting: { slots: { 1: { total: 4, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true }] }, ...over,
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] };
const block = () => ({ creatureType: 'Medium humanoid', ac: 13, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } });
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aldra, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: brannoc, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 90, max: 90, temp: 0 }, statBlock: block() },
];
type Answer = { ok: boolean; error?: string; id?: string; applied?: unknown; damage?: number; warning?: string; eventId?: string };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const mode = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects, effectClock: 'auto' } } });
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const data = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
const put = (effect: Effect, over: object) => prisma.activeEffect.create({ data: { campaignId, effect: toJson(effect), ...over } });
const gmLines = () => heard.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);
async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error('timed out');
}
const io = () => getSocketInstance()!;
beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `planes-${who}-${run}@test.mistwarden.local`, displayName: `Planes ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Planes ${run}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  aldra = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheetOf('Aldra')) } })).id;
  brannoc = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheetOf('Brannoc')) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aldra] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [brannoc] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});
beforeEach(async () => {
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.timeClock.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheetOf('Aldra')) } });
  await prisma.character.update({ where: { id: brannoc }, data: { data: toJson(sheetOf('Brannoc')) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await mode('auto');
  for (const who of WHO) heard[who].length = 0;
});
afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
});


const token = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const move = async (id: string, x: number, y = 1) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === id ? { ...t, position: { x, y } } : t))) } });
/** The tokens of the last whole map a member was sent. */
const sent = (who: Who): string[] => {
  const maps = heard[who].filter(([e]) => e === 'map.changed').map(([, p]) => (p as { mapData: { tokens: Array<{ id: string }> } }).mapData.tokens.map((t) => t.id));
  return (maps.at(-1) ?? []).sort();
};
const apply = (name: string, target: string) => ask('gm', 'effect.apply', { targets: [{ tokenId: target }], effect: srdSpellEffect(name) }) as Promise<Answer & { applied: string[] }>;
const die = (face: number) => jest.spyOn(diceParser, 'rollDice').mockImplementation((e: string) => ({ total: face, expression: e, rolls: [], breakdown: '' }) as never);
afterEach(() => jest.restoreAllMocks());

describe('Etherealness', () => {
  it('takes a character out of the world: gone for the others, who sees the world 60 feet around itself', async () => {
    await move('orc', 9, 9);
    const done = await apply('etherealness', 'pc');
    expect(done).toMatchObject({ ok: true });
    await until(() => sent('alice').length > 0 && sent('bob').length > 0);
    expect(await token('pc')).toMatchObject({ layer: 'spirit', away: { by: done.applied[0], sees: 12 } });
    expect(sent('bob')).toEqual(['bob', 'orc']);
    expect(sent('alice')).toEqual(['bob', 'orc', 'pc']);
    expect(JSON.stringify(heard.bob.concat(heard.alice))).not.toContain('"away"');
  });

  it('shows nothing farther than that', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 10 } });
    await move('orc', 9, 9);
    await apply('etherealness', 'pc');
    await until(() => sent('alice').length > 0);
    expect(sent('alice')).toEqual(['bob', 'pc']);
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 5 } });
  });

  it('comes back where it stands, or beside who stands there, with 2 force damage a foot', async () => {
    const { applied } = await apply('etherealness', 'pc');
    await move('pc', 3);
    expect(await ask('gm', 'effect.end', { id: applied[0] })).toMatchObject({ ok: true });
    const back = await token('pc');
    expect(back).toMatchObject({ layer: 'token' });
    expect(back.away).toBeUndefined();
    expect(back.position).not.toEqual({ x: 3, y: 1 });
    expect(Math.max(Math.abs(back.position.x - 3), Math.abs(back.position.y - 1))).toBe(1);
    expect((await data(aldra)).hp).toMatchObject({ current: 290 });
  });

  it('an invisible creature there moves nobody aside: that would tell the player of it', async () => {
    const { applied } = await apply('etherealness', 'pc');
    await move('pc', 3);
    const now = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(now.map((t) => (t.id === 'orc' ? { ...t, conditions: ['Invisible'] } : t))) } });
    expect(await ask('gm', 'effect.end', { id: applied[0] })).toMatchObject({ ok: true });
    expect(await token('pc')).toMatchObject({ layer: 'token', position: { x: 3, y: 1 } });
    expect((await data(aldra)).hp).toMatchObject({ current: 300 });
  });

  it('comes back too when its time is over, and a creature without a sheet does', async () => {
    await apply('etherealness', 'orc');
    expect(await token('orc')).toMatchObject({ layer: 'spirit' });
    await passTime(io(), campaignId, { minutes: 480 });
    expect(await token('orc')).toMatchObject({ layer: 'token', position: { x: 3, y: 1 } });
  });

  it('is not hit from the world, nor the world from there; the DM may say so', async () => {
    await apply('etherealness', 'orc');
    const attack = (who: Who, more = {}) => ask(who, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d20+5' }, ...more });
    expect(await attack('alice')).toMatchObject({ ok: false });
    expect(JSON.stringify(await attack('alice'))).not.toContain('plane');
    expect(await attack('gm')).toMatchObject({ ok: false, error: 'Orc is on another plane', anyway: true });
    expect(await ask('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], spell: { name: 'Water Breathing', slotLevel: 3 }, anyway: true })).toMatchObject({ ok: true });
  });

  it('by hand moves nothing and tells the DM', async () => {
    await mode('manual');
    await apply('etherealness', 'pc');
    expect(await token('pc')).toMatchObject({ layer: 'token' });
    expect(gmLines().some((t) => t.includes('spirit layer by hand'))).toBe(true);
  });

  it('a token the DM put back by hand stays where it is as the effect ends', async () => {
    const { applied } = await apply('etherealness', 'pc');
    const tokensNow = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokensNow.map((t) => (t.id === 'pc' ? { ...t, layer: 'token', position: { x: 3, y: 1 } } : t))) } });
    await ask('gm', 'effect.end', { id: applied[0] });
    expect(await token('pc')).toMatchObject({ layer: 'token', position: { x: 3, y: 1 } });
  });
});

describe('Blink', () => {
  const hook = async (at: 'turnStart' | 'turnEnd') => {
    const row = (await rows())[0];
    const effect = row.effect as unknown as Effect;
    await runHook(io(), campaignId, { row, effect, hook: effect.hooks!.find((h) => h.at === at)! });
  };
  const blinking = () => put(srdSpellEffect('blink')!, { targetCharacterId: aldra, remainingRounds: 10 });

  it('goes on 11 or more and is back at its next turn, within 10 feet of where it left', async () => {
    await blinking();
    die(10);
    await hook('turnEnd');
    expect(await token('pc')).toMatchObject({ layer: 'token' });
    die(11);
    await hook('turnEnd');
    expect(await token('pc')).toMatchObject({ layer: 'spirit' });
    await move('pc', 9, 9);
    await hook('turnStart');
    expect(await token('pc')).toMatchObject({ layer: 'token', position: { x: 1, y: 1 } });
    expect((await data(aldra)).hp).toMatchObject({ current: 300 });
  });

  it('is back where it went to within the 10 feet, and when the spell ends', async () => {
    const row = await blinking();
    die(15);
    await hook('turnEnd');
    await move('pc', 1, 3);
    await ask('gm', 'effect.end', { id: row.id });
    expect(await token('pc')).toMatchObject({ layer: 'token', position: { x: 1, y: 3 } });
  });

  it('on suggest is rolled and left to the DM', async () => {
    await mode('suggest');
    await blinking();
    die(20);
    await hook('turnEnd');
    expect(await token('pc')).toMatchObject({ layer: 'token' });
    await until(() => gmLines().some((t) => t.includes('the DM may move the token')));
  });

  it('comes back as the fight ends; who is away by Etherealness stays', async () => {
    await blinking();
    die(15);
    await hook('turnEnd');
    await apply('etherealness', 'orc');
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', combatants: [{ tokenId: 'pc', mapId, name: 'pc', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: null }] });
    expect(await ask('gm', 'initiative.end', {})).toMatchObject({ ok: true });
    expect(await token('pc')).toMatchObject({ layer: 'token' });
    expect(await token('orc')).toMatchObject({ layer: 'spirit' });
  });
});

describe('what a move costs', () => {
  const moved = (more: object = {}) => afterTokenMoved({ campaignId, mapId, tokenId: 'bob', from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, kind: 'move', ...more });
  const maps = () => heard.alice.filter(([e]) => e === 'map.changed').length;

  it('sends no map where nobody is away, nor reads one where the tokens are passed along', async () => {
    const tokensNow = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    const unhookOthers = jest.spyOn(prisma.map, 'findUnique');
    await seesAfterMove({ campaignId, mapId, tokenId: 'bob', from: { x: 1, y: 1 }, to: { x: 2, y: 1 }, kind: 'move', tokens: tokensNow });
    expect(unhookOthers).not.toHaveBeenCalled();
    unhookOthers.mockRestore();
    await moved();
    expect(maps()).toBe(0);
  });

  it('takes a bystander who walks out of reach off the page of who is away, by a real move', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 15 } });
    await apply('etherealness', 'pc');
    await until(() => sent('alice').includes('bob'));
    heard.alice.length = 0;
    sockets.gm.emit('token.move.start', { tokenId: 'bob', mapId });
    sockets.gm.emit('token.move.end', { tokenId: 'bob', mapId, x: 9, y: 9 });
    await until(async () => (await token('bob')).position.x === 9);
    await until(() => maps() > 0);
    expect(sent('alice')).toEqual(['orc', 'pc']);
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 5 } });
  });

  it('sends it once for a group that moves where somebody is away', async () => {
    await apply('etherealness', 'pc');
    await until(() => maps() > 0);
    heard.alice.length = 0;
    await moved({ group: ['bob', 'orc'] });
    await moved({ tokenId: 'orc', group: ['bob', 'orc'] });
    await until(() => maps() > 0);
    expect(maps()).toBe(1);
  });
});

describe('a taken place', () => {
  /** An invisible creature stands where Aldra comes back. */
  const stands = async (id: string, over: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === id ? { ...t, ...over } : t))) } });
  const sharing = () => gmLines().filter((t) => t.includes('stand on the same place'));

  it('a player character nobody sees is no reason to land on it: its token says neither who plays it nor its side', async () => {
    const done = await apply('etherealness', 'pc');
    await until(async () => (await token('pc')).layer === 'spirit');
    await stands('bob', { position: { x: 1, y: 1 }, controlledBy: null, disposition: null, conditions: ['Invisible'] });
    await ask('gm', 'effect.end', { id: done.applied[0] });
    await until(async () => (await token('pc')).layer === 'token');
    expect((await token('pc')).position).not.toEqual({ x: 1, y: 1 });
    expect(sharing()).toEqual([]);
  });

  it('back on the place of a hidden creature: one line to the DMs alone names both', async () => {
    const done = await apply('etherealness', 'pc');
    await until(async () => (await token('pc')).layer === 'spirit');
    await stands('orc', { position: { x: 1, y: 1 }, visible: false });
    await ask('gm', 'effect.end', { id: done.applied[0] });
    await until(() => sharing().length > 0);
    expect((await token('pc')).position).toEqual({ x: 1, y: 1 });
    expect(sharing()).toEqual(['Etherealness: Aldra and Orc stand on the same place now. Move one of them, or leave it.']);
    await new Promise((r) => setTimeout(r, 200));
    expect(JSON.stringify(heard.alice.concat(heard.bob))).not.toMatch(/Orc.{0,40}same place|same place/);
  });
});
