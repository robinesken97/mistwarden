// Added for Mistwarden on 2026-12-18 (C4).
/**
 * The item-use events (websocket/handlers/itemUse.ts, services/itemUse.ts):
 * ammunition spent on an attack and half of it recovered after the battle,
 * a spell cast from a wand or staff with its charges spent, a Spell Scroll
 * read, its check rolled on the server above the reader's slots. The
 * campaign's `automation.ammoCharges` and who may.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let spectatorId: string;
let campaignId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;
let spectator: ClientSocket;

type Answer = Record<string, unknown> & { ok: boolean; error?: string };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });

type Row = Record<string, unknown> & { name: string };
const INVENTORY: Row[] = [
  { name: 'Longbow', quantity: 1, properties: ['Ammunition (range 150/600)', 'Heavy', 'Two-handed'] },
  { name: 'Arrows', quantity: 2 },
  { name: 'Wand of Fireballs', quantity: 1, charges: { max: 7, used: 6, recharge: 'dawn', rechargeRoll: '1d6+1' } },
  { name: 'Staff of Fire', quantity: 1, requiresAttunement: true, attuned: true },
  { name: 'Spell Scroll (Fireball)', quantity: 1, subtype: 'Level 3' },
  { name: 'Spell Scroll (Cure Wounds)', quantity: 1 },
  { name: 'Spell Scroll (Cone of Cold)', quantity: 1 },
];
const SHEET = {
  characterName: 'Mirela', class: 'Wizard', level: 5, race: 'Elf', proficiencyBonus: 3,
  stats: { intelligence: { score: 16, modifier: 3 } },
  hp: { current: 20, maximum: 20, temporary: 0 },
  spellcasting: { class: 'Wizard', ability: 'Intelligence', slots: { 1: { total: 4, expended: 0 }, 2: { total: 3, expended: 0 }, 3: { total: 2, expended: 0 } } },
};

const inventory = async (): Promise<Row[]> => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { inventory: Row[] }).inventory;
const at = async (name: string) => (await inventory()).findIndex((r) => r.name === name);
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 's'].map((name) =>
    prisma.user.create({ data: { email: `itemuse-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Item ${name}` } })));
  [gmId, playerId, spectatorId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Item use ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mirela', gameSystem: 'FIFTH_EDITION', data: toJson({ ...SHEET, inventory: INVENTORY }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: spectatorId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  // The campaign's own spells, which a name finds before the instance's and the SRD's.
  await prisma.spellTemplate.createMany({ data: [
    { name: 'Fireball', level: 3, campaignId, classes: ['Sorcerer', 'Wizard'] },
    { name: 'Cure Wounds', level: 1, campaignId, classes: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger'] },
    { name: 'Cone of Cold', level: 5, campaignId, classes: ['Sorcerer', 'Wizard'] },
  ] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  spectator = await server.connectAndAuth(await server.loginAs(spectatorId), campaignId);
});

beforeEach(async () => {
  await automation({});
  await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...SHEET, inventory: INVENTORY }) } });
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  spectator?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, spectatorId] } } });
});

describe('ammunition', () => {
  it('spends one arrow an attack, warns at none, and brings half back after the battle', async () => {
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0, weaponName: 'Longbow' }))
      .toEqual({ ok: true, spent: true, ammoIndex: 1, ammoName: 'Arrows', left: 1 });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0 }))
      .toEqual({ ok: true, spent: true, ammoIndex: 1, ammoName: 'Arrows', left: 0, warning: 'That was the last of the Arrows' });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0 }))
      .toEqual({ ok: true, spent: false, ammoIndex: null, ammoName: null, left: 0, warning: 'No arrows left for Longbow' });
    expect((await inventory())[1]).toEqual({ name: 'Arrows', quantity: 0, ammoSpent: 2 });

    expect(await call(player, 'item.ammo.recover', { characterId: charId })).toEqual({ ok: true, recovered: [{ index: 1, name: 'Arrows', count: 1 }] });
    expect((await inventory())[1]).toEqual({ name: 'Arrows', quantity: 1 });
  });

  it('spends nothing under manual, nor under suggest when the player said no', async () => {
    await automation({ ammoCharges: 'manual' });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0 })).toEqual({ ok: true, spent: false, ammoIndex: 1, ammoName: 'Arrows', left: 2 });
    await automation({ ammoCharges: 'suggest' });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0, spend: false })).toMatchObject({ ok: true, spent: false });
    expect((await inventory())[1]).toEqual({ name: 'Arrows', quantity: 2 });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0 })).toMatchObject({ ok: true, spent: true, left: 1 });
  });

  it('refuses a spectator, a changed inventory, and a weapon that fires none', async () => {
    expect(await call(spectator, 'item.ammo.spend', { characterId: charId, weaponIndex: 0 })).toEqual({ ok: false, error: 'Spectators cannot change a character' });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 0, weaponName: 'Shortbow' })).toEqual({ ok: false, error: 'The inventory changed: open the sheet again' });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, weaponIndex: 2 })).toEqual({ ok: false, error: 'Wand of Fireballs does not fire ammunition' });
    expect((await inventory())[1]).toEqual({ name: 'Arrows', quantity: 2 });
  });

  it('lets the GM spend for a player\'s character', async () => {
    expect(await call(gm, 'item.ammo.spend', { characterId: charId, weaponIndex: 0 })).toMatchObject({ ok: true, spent: true, left: 1 });
  });
});

describe('spells cast from items', () => {
  it('spends a wand\'s charge, with the wand\'s DC, and asks for the d20 at its last', async () => {
    expect(await call(player, 'item.charges.cast', { characterId: charId, itemIndex: 2, itemName: 'Wand of Fireballs', spell: 'Fireball' })).toEqual({
      ok: true, spell: 'Fireball', level: 3, charges: 1, from: 'item', saveDc: 15, spent: true, left: 0, lastChargeD20: true,
    });
    expect((await inventory())[2].charges).toEqual({ max: 7, used: 7, recharge: 'dawn', rechargeRoll: '1d6+1' });
    expect(await call(player, 'item.charges.cast', { characterId: charId, itemIndex: 2, spell: 'Fireball' })).toEqual({ ok: false, error: 'Wand of Fireballs has 0 charges left' });
  });

  it('casts from a staff with the wielder\'s numbers, its charges written on a row that kept none', async () => {
    expect(await call(player, 'item.charges.cast', { characterId: charId, itemIndex: 3, spell: 'Fireball' })).toEqual({
      ok: true, spell: 'Fireball', level: 3, charges: 3, from: 'wielder', saveDc: 14, attackBonus: 6, abilityModifier: 3, spent: true, left: 7, lastChargeD20: false,
    });
    expect((await inventory())[3].charges).toEqual({ max: 10, used: 3, recharge: 'dawn', rechargeRoll: '1d6+4' });
  });

  it('only answers under manual, and refuses a spell the item does not cast', async () => {
    await automation({ ammoCharges: 'manual' });
    expect(await call(player, 'item.charges.cast', { characterId: charId, itemIndex: 2, spell: 'Fireball', charges: 1 })).toMatchObject({ ok: true, spent: false, left: 1 });
    expect((await inventory())[2].charges).toMatchObject({ used: 6 });
    expect(await call(player, 'item.charges.cast', { characterId: charId, itemIndex: 3, spell: 'Cone of Cold' })).toEqual({ ok: false, error: 'Staff of Fire does not cast Cone of Cold' });
  });
});

describe('the Spell Scroll', () => {
  it('casts a spell the reader can cast with the scroll\'s numbers, and is used up', async () => {
    const index = await at('Spell Scroll (Fireball)');
    expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: index, itemName: 'Spell Scroll (Fireball)' })).toEqual({
      ok: true, outcome: 'cast', saveDc: 15, attackBonus: 7, spell: 'Fireball', level: 3, usedUp: true,
    });
    expect(await at('Spell Scroll (Fireball)')).toBe(-1);
  });

  it('is unintelligible off the reader\'s class list, and kept; the GM\'s word decides', async () => {
    const index = await at('Spell Scroll (Cure Wounds)');
    expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: index, onClassList: true })).toEqual({
      ok: true, outcome: 'unintelligible', spell: 'Cure Wounds', level: 1, usedUp: false,
    });
    expect(await at('Spell Scroll (Cure Wounds)')).toBe(index);
    expect(await call(gm, 'item.scroll.read', { characterId: charId, itemIndex: index, onClassList: true })).toMatchObject({ ok: true, outcome: 'cast', usedUp: true });
  });

  it('rolls the check above the reader\'s slots, and is used up cast or failed', async () => {
    const index = await at('Spell Scroll (Cone of Cold)');
    const before = await prisma.diceRoll.count({ where: { campaignId } });
    const answer = await call(player, 'item.scroll.read', { characterId: charId, itemIndex: index });
    expect(answer).toMatchObject({ ok: true, spell: 'Cone of Cold', level: 5, usedUp: true, check: { dc: 15 } });
    const total = (answer.check as { total: number }).total;
    expect(answer.outcome).toBe(total >= 15 ? 'cast' : 'failed');
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(before + 1);
    expect(await at('Spell Scroll (Cone of Cold)')).toBe(-1);
  });

  it('files the check as the page files its rolls: the name sent, secret where asked', async () => {
    const index = await at('Spell Scroll (Cone of Cold)');
    const answer = await call(player, 'item.scroll.read', { characterId: charId, itemIndex: index, roll: { characterName: 'Mira', secret: true } });
    expect(answer).toMatchObject({ ok: true, usedUp: true });
    const stored = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } });
    expect(stored).toMatchObject({ characterName: 'Mira', secret: true });
    expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: 0, roll: { expression: '20' } })).toMatchObject({ ok: false });
  });

  it('refuses a row that is no Spell Scroll', async () => {
    expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: 0 })).toEqual({ ok: false, error: 'Longbow is no Spell Scroll' });
  });
});
