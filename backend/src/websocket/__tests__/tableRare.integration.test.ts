// Added for Mistwarden on 2026-12-25.
/**
 * Rare rules of SRD 5.1 at the table: fire under water (services/immersion.ts), squeezing and Dodge as conditions and
 * states count them, and the notice of a new rule (services/ruleNotice.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { saveRoller } from '../../services/effectClock';
import { clearState, getState, setState, type CombatState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; warning?: string; economy?: TurnEconomy; amount?: number };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: type === 'player' ? charId : null,
});
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('mira', 'player'), combatant('ghoul', 'npc')] });
const start = async () => { gm.emit('initiative.start'); await sleep(250); };
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const statBlock = { speed: '30 ft.', armorClass: 10, abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } };
const place = (ghoul: Record<string, unknown> = {}, mira: Record<string, unknown> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('mira', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, ...mira }),
  tok('ghoul', 8, { hp: { current: 40, max: 40, temp: 0 }, statBlock, ...ghoul }),
]) } });
const settings = (rules: Record<string, unknown>, automation: Record<string, unknown> = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(rules), automation: toJson(automation) } });
const storedRules = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).rules as Record<string, unknown>;
const ghoulHp = async () => (readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'ghoul')!.hp as { current: number }).current;
const sheet = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const SHEET = { characterName: 'Mira', hp: { current: 30, maximum: 30, temporary: 0 }, speed: 30, stats: { dexterity: { score: 14 } } };
/** Water over the squares around x 8. */
const water = (extra: Record<string, unknown> = {}) => prisma.mapArea.create({ data: {
  mapId, shape: 'sphere', anchorX: 8.5 * 50, anchorY: 8.5 * 50, sizeFt: 10, angle: 0, element: 'water', effect: 'none', audience: 'ALL', kind: 'area', ...extra,
} as never });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `rare-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Rare ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Rare ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(SHEET) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Pool', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.character.update({ where: { id: charId }, data: { data: toJson(SHEET) } });
  await settings({});
  await place();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('fire under water', () => {
  const burn = (type = 'fire') => call(gm, 'token.damage', { mapId, tokenId: 'ghoul', parts: [{ amount: 11, type }] });

  it('does half to a creature in an area of water, full on dry ground, and full of any other type', async () => {
    await burn();
    expect(await ghoulHp()).toBe(29);
    await water();
    await burn();
    expect(await ghoulHp()).toBe(24);
    await burn('cold');
    expect(await ghoulHp()).toBe(13);
  });

  it('does not count above the water, in water a spell made or the DM keeps hidden, nor with the rule off', async () => {
    await water();
    await place({ elevation: 10 });
    await burn();
    expect(await ghoulHp()).toBe(29);
    await place();
    await prisma.mapArea.updateMany({ where: { mapId }, data: { hiddenFromPlayers: true } });
    await burn();
    expect(await ghoulHp()).toBe(29);
    await prisma.mapArea.updateMany({ where: { mapId }, data: { hiddenFromPlayers: false } });
    await place();
    await settings({ waterFire: false });
    await burn();
    expect(await ghoulHp()).toBe(29);
  });

  it('counts for a character that swims in a fight', async () => {
    await start();
    await call(player, 'economy.set', { tokenId: 'mira', patch: { moving: 'swim' } });
    await call(gm, 'character.hp.update', { characterId: charId, parts: [{ amount: 9, type: 'fire' }] });
    expect((await sheet()).hp.current).toBe(26);
  });

  it('tells the DM alone of the new rule, once, and keeps the choice', async () => {
    const told: string[][] = [[], []];
    const take = (at: number) => (hook: { effect: string; text: string }) => { if (hook.effect === 'Rules') told[at].push(hook.text); };
    const [byGm, byPlayer] = [take(0), take(1)];
    gm.on('effect.hook', byGm);
    player.on('effect.hook', byPlayer);
    await water();
    await burn();
    await burn();
    await sleep(200);
    gm.off('effect.hook', byGm);
    player.off('effect.hook', byPlayer);
    expect(told[0]).toEqual([expect.stringContaining('Fire under water')]);
    expect(told[1]).toEqual([]);
    expect(await storedRules()).toEqual({ waterFire: true });
  });
});

describe('squeezing', () => {
  it('doubles what a move costs', async () => {
    await place({}, { conditions: ['Squeezing'] });
    await start();
    player.emit('token.move.end', { mapId, tokenId: 'mira', x: 3, y: 1 });
    await sleep(300);
    expect(economy('mira')?.movementFt).toBe(20);
  });

  it('gives disadvantage on a Dexterity save the server rolls', async () => {
    await place({ conditions: ['Squeezing'] });
    const of = async (ability: 'dex' | 'str') => (await saveRoller(campaignId, { targetCharacterId: null, targetTokenId: 'ghoul' }, ability))?.mode.mode;
    expect([await of('dex'), await of('str')]).toEqual(['disadvantage', 'normal']);
  });
});

describe('Dodge', () => {
  const mode = async (target: { targetCharacterId: string | null; targetTokenId: string | null }) => (await saveRoller(campaignId, target, 'dex'))?.mode.mode;

  it('helps a Dexterity save until the creature is grappled', async () => {
    await start();
    await call(player, 'economy.use', { tokenId: 'mira', action: 'dodge' });
    const mira = { targetCharacterId: charId, targetTokenId: null };
    expect(await mode(mira)).toBe('advantage');
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...SHEET, conditions: ['Grappled'] }) } });
    expect(await mode(mira)).toBe('normal');
  });

  it('is read for a creature without a sheet too', async () => {
    await start();
    await call(gm, 'economy.use', { tokenId: 'ghoul', action: 'dodge' });
    const ghoul = { targetCharacterId: null, targetTokenId: 'ghoul' };
    expect(await mode(ghoul)).toBe('advantage');
    await place({ conditions: ['Restrained'] });
    // Restrained gives disadvantage of its own.
    expect(await mode(ghoul)).toBe('disadvantage');
    await place({ conditions: ['Grappled'] });
    expect(await mode(ghoul)).toBe('normal');
  });
});
