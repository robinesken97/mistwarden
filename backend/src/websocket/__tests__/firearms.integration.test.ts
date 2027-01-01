// Added for Mistwarden on 2027-01-01.
/**
 * The house rule `firearms` over real sockets (services/firearms.ts): shots counted and refused when empty, a reload,
 * and a spray asked as an area save, which tells a player nothing of a creature they are not sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import * as combat from '../../services/combatEvents';
import { fireShot, giveThrownBack } from '../../services/itemUse';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { spraysFire, reloadSize } from '../../utils/firearms';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, charId: string, mapId: string;
let player: ClientSocket, gm: ClientSocket;
const heard: string[] = [];

type Answer = Record<string, unknown> & { ok: boolean; error?: string };
const use = (payload: object, socket = player) => new Promise<Answer>((resolve) => { socket.emit('item.use', { characterId: charId, itemIndex: 0, ...payload }, resolve); });
type Row = Record<string, unknown> & { name: string; properties?: string[] };
const PISTOL: Row = { name: 'Rifle', quantity: 1, equipped: true, kind: 'weapon', subtype: 'Martial ranged weapon', damage: '2d8 piercing', properties: ['Ammunition (range 40/120)', 'Reload (12)', 'Spray fire'] };
const sheet = (rifle: object = {}, rounds = 30) => toJson({
  characterName: 'Vex', classes: [{ name: 'Fighter', level: 3 }], level: 3, proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  hp: { current: 20, maximum: 20, temporary: 0 }, inventory: [{ ...PISTOL, ...rifle }, { name: 'Rifle Bullets', quantity: rounds, subtype: 'Ammunition' }],
});
const inventory = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { inventory: Row[] }).inventory;
const rules = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(value) } });
const token = (id: string, x: number, more: object = {}) => ({ id, name: id, imageUrl: '', position: { x, y: 2 }, size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [], type: 'npc', disposition: 'hostile', hp: { current: 30, max: 30, temp: 0 }, ...more });

beforeAll(async () => {
  [gmId, playerId] = (await Promise.all(['gm', 'p'].map((n) => prisma.user.create({ data: { email: `arms-${n}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Arms ${n}` } })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Arms ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Vex', gameSystem: 'FIFTH_EDITION', data: sheet() } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Range', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([
    token('vex', 1, { type: 'player', disposition: 'friendly', characterId: charId, controlledBy: playerId }),
    token('brigand', 5, { statBlock: { ac: 12, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } } }), token('Lurker', 6, { visible: false }),
  ]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  player.onAny((event: string, payload: unknown) => { heard.push(`${event} ${JSON.stringify(payload)}`); });
});

beforeEach(async () => {
  await rules({ firearms: true });
  await prisma.character.update({ where: { id: charId }, data: { data: sheet() } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

const actor = () => ({ campaignId, userId: playerId, role: 'PLAYER' as const });

it('reads the two properties off a row', () => {
  expect(reloadSize(PISTOL)).toBe(12);
  expect(reloadSize({ properties: ['Loading'] })).toBeNull();
  expect(spraysFire(PISTOL)).toBe(true);
});

it('counts each shot, fires nothing when empty, and reloads', async () => {
  await prisma.character.update({ where: { id: charId }, data: { data: sheet({ shotsFired: 11 }) } });
  await fireShot(actor(), charId, 'Rifle');
  expect((await inventory())[0]!.shotsFired).toBe(12);
  expect((await inventory())[1]!.quantity).toBe(29);
  expect(await fireShot(actor(), charId, 'Rifle')).toMatchObject({ ok: true, warning: 'Rifle is empty: reload it' });
  expect((await inventory())[1]!.quantity).toBe(29);
  expect(await use({ fire: 'reload' })).toMatchObject({ ok: true, done: true, left: 12 });
  expect((await inventory())[0]!.shotsFired).toBe(0);
});

it('counts nothing and refuses where the campaign does not play it', async () => {
  await rules({});
  await fireShot(actor(), charId, 'Rifle');
  expect((await inventory())[0]!.shotsFired).toBeUndefined();
  expect(await use({ fire: 'reload' })).toEqual({ ok: false, error: 'This campaign does not reload weapons' });
});

it('sprays fire as a save for the area, and tells the player nothing of a creature they are not sent', async () => {
  heard.length = 0;
  const answer = await use({ fire: 'spray', targetTokenId: 'brigand' });
  expect(answer.error).toBeUndefined();
  expect(answer).toMatchObject({ ok: true, done: true, spent: true, left: 2 });
  expect((await inventory())[1]!.quantity).toBe(20);
  const [event] = await prisma.combatEvent.findMany({ where: { campaignId } });
  expect(JSON.stringify(event!.data)).toContain('Lurker');
  await new Promise((r) => setTimeout(r, 300));
  expect(heard.some((h) => h.startsWith('combat.'))).toBe(true);
  expect(heard.filter((h) => h.includes('Lurker'))).toEqual([]);
});

const events = async () => (await prisma.combatEvent.findMany({ where: { campaignId } })).map((e) => e.data as { byPlayer?: boolean; stage: string });
const hitPoints = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; hp: { current: number } }>).find((t) => t.id === 'brigand')!.hp.current;
const fight = (more: Partial<CombatantEntry> = {}) => setState(campaignId, {
  active: true, round: 1, currentTokenId: 'vex',
  combatants: [{ tokenId: 'vex', mapId, name: 'vex', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: charId, ...more }],
});

it("asks a player's spray as their own: it waits as their results do, where the DM's goes on", async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' } } });
  // Paralyzed, the brigand fails the save whatever the die says.
  const before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string }>;
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before.map((t) => (t.id === 'brigand' ? { ...t, conditions: ['Paralyzed'] } : t))) } });
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' })).toMatchObject({ ok: true });
  expect(await events()).toMatchObject([{ byPlayer: true, stage: 'resolved' }]);
  expect(await hitPoints()).toBe(30);
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: charId }, data: { data: sheet() } });
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' }, gm)).toMatchObject({ ok: true });
  expect((await events())[0]!.byPlayer).toBeUndefined();
  expect(await hitPoints()).toBeLessThan(30);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
});

it('takes the action: of two sprays sent together one goes, and the other spends nothing', async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
  await prisma.character.update({ where: { id: charId }, data: { data: sheet({ properties: ['Ammunition (range 40/120)', 'Spray fire'] }) } });
  fight();
  const both = await Promise.all([use({ fire: 'spray', targetTokenId: 'brigand' }), use({ fire: 'spray', targetTokenId: 'brigand' })]);
  expect(both.filter((a) => a.ok)).toHaveLength(1);
  expect((await inventory())[1]!.quantity).toBe(20);
  expect(await events()).toHaveLength(1);
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
});

it('gives the action and the rounds back where the save is refused', async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
  fight();
  const refused = jest.spyOn(combat, 'requestRuleSave').mockResolvedValueOnce({ ok: false, error: 'Refused for the test' });
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' })).toEqual({ ok: false, error: 'Refused for the test' });
  expect(refused).toHaveBeenCalledTimes(1);
  expect((await inventory())[0]!.shotsFired).toBe(0);
  expect((await inventory())[1]).toMatchObject({ quantity: 30 });
  expect((await inventory())[1]!.ammoSpent).toBeUndefined();
  // The action is free again: the next spray takes it.
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' })).toMatchObject({ ok: true, done: true });
  refused.mockRestore();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
});

it('reloads by the token the character acts with, and not while surprised', async () => {
  await prisma.character.update({ where: { id: charId }, data: { data: sheet({ shotsFired: 4 }) } });
  fight({ surprised: true });
  expect(await use({ fire: 'reload' })).toMatchObject({ ok: false });
  clearState(campaignId);
  const held = (conditions: string[]) => prisma.map.findUniqueOrThrow({ where: { id: mapId } }).then((map) => prisma.map.update({
    where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === 'vex' ? { ...t, conditions } : t))) },
  }));
  await held(['Stunned']);
  expect(await use({ fire: 'reload' })).toMatchObject({ ok: false });
  expect((await inventory())[0]!.shotsFired).toBe(4);
  await held([]);
  expect(await use({ fire: 'reload' })).toMatchObject({ ok: true, done: true });
});

it('gives back the count of a refused shot that suggest mode only offered', async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ammoCharges: 'suggest' } } });
  const shot = await fireShot(actor(), charId, 'Rifle');
  expect((await inventory())[0]!.shotsFired).toBe(1);
  await giveThrownBack(actor(), (shot as { piece: Parameters<typeof giveThrownBack>[1] }).piece);
  expect((await inventory())[0]!.shotsFired).toBe(0);
  expect((await inventory())[1]!.quantity).toBe(30);
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
});

it('refuses a spray by a player whose character cannot act', async () => {
  const conditions = (held: string[]) => prisma.map.findUniqueOrThrow({ where: { id: mapId } }).then((map) => prisma.map.update({
    where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === 'vex' ? { ...t, conditions: held } : t))) },
  }));
  await conditions(['Stunned']);
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' })).toMatchObject({ ok: false });
  expect((await inventory())[1]!.quantity).toBe(30);
  await conditions([]);
});

it('refuses a spray at a creature the player is not sent, with too few rounds, or with too few loaded', async () => {
  expect(await use({ fire: 'spray', targetTokenId: 'Lurker' })).toEqual({ ok: false, error: 'Select the creature to spray on the map' });
  await prisma.character.update({ where: { id: charId }, data: { data: sheet({}, 9) } });
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' })).toEqual({ ok: false, error: 'A spray takes 10 pieces of ammunition' });
  await prisma.character.update({ where: { id: charId }, data: { data: sheet({ shotsFired: 5 }) } });
  expect(await use({ fire: 'spray', targetTokenId: 'brigand' })).toMatchObject({ ok: false, error: 'Rifle has too few shots loaded: reload it' });
});
