// Added for Mistwarden on 2026-12-18 (C4).
/**
 * The item-use events (websocket/handlers/itemUse.ts, services/itemUse.ts):
 * ammunition spent on an attack and half of it recovered after the battle,
 * a spell cast from a wand or staff with its charges spent, a Spell Scroll
 * read, its check rolled on the server above the reader's slots, a healer's
 * kit and antitoxin used. The
 * campaign's `automation.ammoCharges` and who may.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import * as wsUtils from '../utils';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { saveRoller, saveTags } from '../../services/effectClock';
import { RateLimiter } from '../shared';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState } from '../initiativeState';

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
  // The cases together use items faster than the 50 a second one user may, and no limit is what this file is about.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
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

describe('a wand for some users alone', () => {
  const wand = (gate: object, more: object = {}) => ({ ...INVENTORY[2], ...more, effects: [{ name: 'Wand of Fireballs', source: { kind: 'item', name: 'Wand of Fireballs' }, modifiers: [{ kind: 'itemGate', ...gate }] }] });
  const hold = (row: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...SHEET, inventory: [row] }) } });
  const cast = (socket: ClientSocket) => call(socket, 'item.charges.cast', { characterId: charId, itemIndex: 0, spell: 'Fireball' });
  const used = async () => ((await inventory())[0].charges as { used: number }).used;

  it('casts for its class, and for another is refused with its charge kept, the DM casting on', async () => {
    await hold(wand({ classes: ['Wizard'], level: 5 }));
    expect(await cast(player)).toMatchObject({ ok: true, spent: true });
    await hold(wand({ classes: ['Cleric', 'Druid'] }));
    expect(await cast(player)).toEqual({ ok: false, error: 'Wand of Fireballs is for a Cleric or Druid' });
    expect(await used()).toBe(6);
    expect(await cast(gm)).toMatchObject({ ok: true, warning: 'Wand of Fireballs is for a Cleric or Druid' });
  });

  it('asks for attunement where it says so, and only warns where charges are not automatic', async () => {
    await hold(wand({ attuned: true }, { requiresAttunement: true, attuned: false }));
    expect(await cast(player)).toEqual({ ok: false, error: 'Wand of Fireballs needs attunement' });
    await automation({ ammoCharges: 'suggest' });
    expect(await cast(player)).toMatchObject({ ok: true, warning: 'Wand of Fireballs needs attunement' });
  });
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

  it('is on the reader\'s list where a feature of the character adds the spell to it', async () => {
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    const before = data as { inventory: Row[] };
    const withFeature = { ...before, featuresAndTraits: [{ name: 'Test Lore', listSpells: ['Cure Wounds'], origin: { kind: 'feat', owner: 'Test Lore' } }], inventory: [...before.inventory, { name: 'Spell Scroll (Cure Wounds)', quantity: 1 }] };
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(withFeature) } });
    expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: before.inventory.length })).toMatchObject({ ok: true, outcome: 'cast', spell: 'Cure Wounds' });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(before) } });
  });

  // Mistwarden (2027-01-01): a domain's spell is its cleric's, on the cleric's list or not.
  it('is on the reader\'s list where a feature of the class keeps the spell always prepared', async () => {
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    const before = data as { inventory: Row[]; spellcasting?: { spells?: Row[] } };
    const given = (always: boolean) => ({ ...before, spellcasting: { ...before.spellcasting, spells: [...(before.spellcasting?.spells ?? []), { name: 'Cure Wounds', level: 1, prepared: true, class: 'Wizard', ...(always && { alwaysPrepared: true }) }] }, inventory: [...before.inventory, { name: 'Spell Scroll (Cure Wounds)', quantity: 1 }] });
    const look = async (always: boolean) => {
      await prisma.character.update({ where: { id: charId }, data: { data: toJson(given(always)) } });
      return call(player, 'item.scroll.read', { characterId: charId, itemIndex: before.inventory.length, look: true });
    };
    expect(await look(false)).not.toMatchObject({ outcome: 'cast' });
    expect(await look(true)).toMatchObject({ ok: true, outcome: 'cast', spell: 'Cure Wounds' });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(before) } });
  });

  it('rolls the check above the reader\'s slots, and is used up cast or failed', async () => {
    const index = await at('Spell Scroll (Cone of Cold)');
    const before = await prisma.diceRoll.count({ where: { campaignId } });
    const answer = await call(player, 'item.scroll.read', { characterId: charId, itemIndex: index });
    expect(answer).toMatchObject({ ok: true, spell: 'Cone of Cold', level: 5, usedUp: true, check: { dc: 15 } });
    const total = (answer.check as { total: number }).total;
    expect(answer.outcome).toBe(total >= 15 ? 'cast' : 'failed');
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(before + 1);
    // The opened log row lists what the bonus is: the casting ability.
    const filed = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } });
    expect((filed.breakdown as { terms?: unknown }).terms).toEqual([expect.objectContaining({ kind: 'ability' })]);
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

  describe('with the check rolled with real dice', () => {
    const table = (dice: 'table' | 'app') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice } } });
    const cone = async (typed: unknown, by = player) => call(by, 'item.scroll.read', { characterId: charId, itemIndex: await at('Spell Scroll (Cone of Cold)'), typed });
    afterAll(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }); });

    it.each([[15, 'cast', 'app'], [14, 'failed', 'table'], [-3, 'failed', 'table']] as const)('a total of %s is %s, as a roll of it is, and the log says that it was typed (dice in the %s)', async (total, outcome, where) => {
      await table(where);
      expect(await cone({ total })).toMatchObject({ ok: true, outcome, usedUp: true, check: { total, dc: 15 } });
      const stored = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } });
      expect(stored).toMatchObject({ result: total, kind: 'check', purpose: 'Spell Scroll (Cone of Cold): spellcasting ability check (typed)' });
      expect(await at('Spell Scroll (Cone of Cold)')).toBe(-1);
    });

    it('is refused out of range and to a spectator, and the scroll stays', async () => {
      await table('app');
      const rolls = await prisma.diceRoll.count({ where: { campaignId } });
      for (const typed of [{ total: 100 }, { total: -21 }, { total: 12.5 }, { total: '15' }, { total: 15, natural: 7 }, {}]) expect(await cone(typed)).toMatchObject({ ok: false });
      expect((await cone({ total: 15 }, spectator)).ok).toBe(false);
      // Real dice with no total yet: the server says which check is needed, rolls nothing and keeps the scroll.
      expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: await at('Spell Scroll (Cone of Cold)'), byHand: true })).toMatchObject({ ok: true, outcome: 'check', dc: 15, usedUp: false });
      expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(rolls);
      expect(await at('Spell Scroll (Cone of Cold)')).not.toBe(-1);
    });
  });

  it('is only looked at with `look`: how it would be read, nothing rolled and nothing used up', async () => {
    const before = await prisma.diceRoll.count({ where: { campaignId } });
    const look = async (name: string) => call(player, 'item.scroll.read', { characterId: charId, itemIndex: await at(name), look: true });
    expect(await look('Spell Scroll (Fireball)')).toMatchObject({ ok: true, outcome: 'cast', level: 3, usedUp: false });
    expect(await look('Spell Scroll (Cone of Cold)')).toMatchObject({ ok: true, outcome: 'check', dc: 15, usedUp: false });
    expect(await at('Spell Scroll (Fireball)')).toBeGreaterThan(-1);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(before);
  });

  it('refuses a row that is no Spell Scroll', async () => {
    expect(await call(player, 'item.scroll.read', { characterId: charId, itemIndex: 0 })).toEqual({ ok: false, error: 'Longbow is no Spell Scroll' });
  });
});

describe('adventuring gear used (item.use)', () => {
  const KIT: Row = { name: "Healer's Kit", quantity: 1 };
  const VIAL: Row = { name: 'Antitoxin (vial)', quantity: 2 };
  const dying = { ...SHEET, characterName: 'Oswin', hp: { current: 0, maximum: 12, temporary: 0 }, deathSaves: { successes: 1, failures: 2 } };
  const CANNOT = { ok: false, error: "The healer's kit cannot help that creature" };
  let mapId: string;
  let friendId: string;
  const token = (id: string, more: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token',
    conditions: [], showHpBar: false, type: 'npc', controlledBy: null, hp: null, ...more,
  });
  const saves = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { deathSaves?: unknown }).deathSaves;
  const write = (id: string, data: unknown) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
  const own = (inv: Row[], more: Record<string, unknown> = {}) => write(charId, { ...SHEET, ...more, inventory: inv });
  const use = (socket: ClientSocket, more: Record<string, unknown> = {}) => call(socket, 'item.use', { characterId: charId, itemIndex: 0, ...more });
  const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });

  beforeAll(async () => {
    friendId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Oswin', gameSystem: 'FIFTH_EDITION', data: toJson(dying) } })).id;
    mapId = (await prisma.map.create({
      data: {
        campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
        tokens: toJson([
          token('mirela', { characterId: charId, controlledBy: playerId, type: 'player' }), token('oswin', { characterId: friendId }),
          token('goblin', { hp: { current: 0, max: 7, temp: 0 }, statBlock: { creatureType: 'Small humanoid (goblinoid)' } }),
          token('wolf', { hp: { current: 11, max: 11, temp: 0 }, statBlock: { creatureType: 'Medium beast' } }),
          token('skeleton', { hp: { current: 13, max: 13, temp: 0 }, controlledBy: playerId, statBlock: { creatureType: 'Medium undead' } }),
          token('unseen', { characterId: friendId, visible: false }),
        ]),
      },
    })).id;
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  });
  beforeEach(async () => {
    await write(friendId, dying);
    await own([KIT, VIAL]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { campaignId } });
  });

  it("stabilizes a dying creature the player is sent, for one use of a kit stored without charges", async () => {
    expect(await use(player, { itemName: "Healer's Kit", targetTokenId: 'oswin' })).toEqual({ ok: true, item: 'healersKit', done: true, spent: true, left: 9 });
    expect(await saves(friendId)).toEqual({ successes: 3, failures: 0 });
    expect((await inventory())[0]).toEqual({ ...KIT, charges: { max: 10, used: 1, recharge: 'none' } });
  });

  it('gives the creature 1 hit point besides, by a feature of who stabilizes it', async () => {
    const source = { kind: 'feature', name: 'Test Mender' };
    await own([KIT], { featuresAndTraits: [{ name: 'Test Mender', effects: [{ name: 'Test Mender', source, modifiers: [{ kind: 'knack', does: 'kitHeals' }] }] }] });
    expect(await use(player, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: true });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: friendId } })).data).toMatchObject({ hp: { current: 1 } });
  });

  it('takes one use of two requests at once', async () => {
    const answers = await Promise.all([use(player, { targetTokenId: 'oswin' }), use(player, { targetTokenId: 'oswin' })]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect((await inventory())[0].charges).toMatchObject({ used: 1 });
  });

  it('answers the same request again as the first time, and takes no second use; a refused one is asked anew', async () => {
    const requestId = randomUUID();
    const answers = await Promise.all([1, 2].map(() => use(player, { targetTokenId: 'oswin', requestId })));
    answers.push(await use(player, { targetTokenId: 'oswin', requestId }));
    const first = { ok: true, item: 'healersKit', done: true, spent: true, left: 9 };
    // Only the one that was acted on says nothing of it: the others were answered from memory.
    expect(answers).toEqual([first, { ...first, repeated: true }, { ...first, repeated: true }]);
    expect((await inventory())[0].charges).toMatchObject({ used: 1 });
    // The id is the sender's own: the DM's of the same text is another request.
    expect(await use(gm, { targetTokenId: 'oswin', requestId })).toMatchObject({ ok: true, done: false });
    const again = randomUUID();
    expect(await use(player, { targetTokenId: 'wolf', requestId: again })).toEqual(CANNOT);
    await write(friendId, dying);
    expect(await use(player, { targetTokenId: 'oswin', requestId: again })).toMatchObject({ ok: true, spent: true, left: 8 });
  });

  it('counts once though what follows its write fails, and the same again is told so', async () => {
    const requestId = randomUUID();
    const failing = jest.spyOn(wsUtils, 'emitCharacterUpdated').mockRejectedValueOnce(new Error('no connection'));
    try {
      const first = await use(player, { targetTokenId: 'oswin', requestId });
      expect(first).toMatchObject({ ok: true, spent: true });
      expect(await use(player, { targetTokenId: 'oswin', requestId })).toEqual({ ...first, repeated: true });
    } finally { failing.mockRestore(); }
  });

  it('is used on any token the player is sent, an obscured one too, and on no other', async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    try {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === 'oswin' ? { ...t, obscured: true } : t))) } });
      expect(await use(player, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: true });
      const hidden = await use(player, { targetTokenId: 'unseen' });
      expect(hidden).toEqual({ ok: false, error: 'You cannot see that token' });
      expect(await use(player, { targetTokenId: 'nobody' })).toEqual(hidden);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(map.tokens) } });
    }
  });

  it('is used on no creature under the manual fog, answered as one that is not there; on the player\'s own there, and by the DM on any', async () => {
    const covered = { fogEnabled: true, fogData: toJson({ fogCols: 10, fogRows: 10, cellPx: 50, revealed: new Array(100).fill(false) }) };
    try {
      await prisma.map.update({ where: { id: mapId }, data: covered });
      expect(await use(player, { targetTokenId: 'oswin' })).toEqual({ ok: false, error: 'You cannot see that token' });
      expect(await use(player, { targetTokenId: 'nobody' })).toEqual({ ok: false, error: 'You cannot see that token' });
      expect(await use(player, { itemIndex: 1 })).toMatchObject({ ok: true, item: 'antitoxin', done: true });
      expect(await use(gm, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: true });
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('is used by a character that can act: another one stabilizes the dying, not it itself', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ hp: dying.hp, deathSaves: dying.deathSaves }, 'At 0 hit points: no actions'],
      [{ hp: dying.hp, deathSaves: { successes: 0, failures: 3 } }, 'At 0 hit points: no actions'],
      [{ exhaustionLevel: 6 }, 'Dead: no actions'],
      [{ conditions: ['Stunned'] }, 'Stunned: no actions'],
    ];
    for (const [state, error] of cases) {
      await own([KIT, VIAL], state);
      for (const more of [{}, { targetTokenId: 'oswin' }, { itemIndex: 1 }]) expect(await use(player, more)).toEqual({ ok: false, error });
      expect(await inventory()).toEqual([KIT, VIAL]);
    }
    expect(await saves(friendId)).toEqual(dying.deathSaves);
    expect(await effects()).toEqual([]);
    // Up again, the same character helps the other one.
    await own([KIT]);
    expect(await use(player, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: true });
  });

  it('reads the conditions of its token too, and does not name one only the DM knows of', async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    const mirela = (more: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === 'mirela' ? { ...t, ...more } : t))) } });
    try {
      await mirela({ conditions: ['paralyzed'] });
      expect(await use(player, { targetTokenId: 'oswin' })).toEqual({ ok: false, error: 'Paralyzed: no actions' });
      await mirela({ conditions: ['paralyzed'], hiddenConditions: ['paralyzed'] });
      expect(await use(player, { targetTokenId: 'oswin' })).toEqual({ ok: false, error: 'It cannot act now' });
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(map.tokens) } });
    }
  });

  it('reads the hit points of the form it is in', async () => {
    await own([KIT], { hp: { ...dying.hp, form: { current: 5, maximum: 11 } } });
    expect(await use(player, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: true });
  });

  it('is not used by a surprised character before its first turn ends', async () => {
    const entry = { tokenId: 'mirela', mapId, name: 'Mirela', imageUrl: '', initiative: 10, hp: null, type: 'player' as const, disposition: null, characterId: charId };
    try {
      setState(campaignId, { active: true, round: 1, currentTokenId: 'mirela', combatants: [{ ...entry, surprised: true }] });
      expect(await use(player, { targetTokenId: 'oswin' })).toEqual({ ok: false, error: 'Surprised: no move and no action on its first turn' });
      expect(await use(gm, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: true, warning: 'Surprised: no move and no action on its first turn' });
    } finally {
      clearState(campaignId);
    }
  });

  it("lets the DM go on for a character that cannot act, told so, its counters and the use written together", async () => {
    await own([KIT], { hp: dying.hp, deathSaves: dying.deathSaves });
    expect(await use(gm)).toEqual({ ok: true, item: 'healersKit', done: true, spent: true, left: 9, warning: 'At 0 hit points: no actions' });
    expect(await saves(charId)).toEqual({ successes: 3, failures: 0 });
    expect((await inventory())[0].charges).toMatchObject({ used: 1 });
  });

  it('refuses a player in the same words for the dead, the stable, the standing and one without death saves, and spends nothing', async () => {
    for (const state of [{ deathSaves: { successes: 0, failures: 3 } }, { deathSaves: { successes: 3, failures: 0 } }, { hp: { current: 5, maximum: 12, temporary: 0 } }]) {
      await write(friendId, { ...dying, ...state });
      expect(await use(player, { targetTokenId: 'oswin' })).toEqual(CANNOT);
      expect(await saves(friendId)).toEqual({ ...dying, ...state }.deathSaves);
    }
    for (const targetTokenId of ['goblin', 'wolf']) expect(await use(player, { targetTokenId })).toEqual(CANNOT);
    expect((await inventory())[0]).toEqual(KIT);
  });

  it('refuses a creature the player is not sent as one that is not there', async () => {
    const hidden = await use(player, { targetTokenId: 'unseen' });
    expect(hidden).toEqual({ ok: false, error: 'You cannot see that token' });
    expect(await use(player, { targetTokenId: 'nobody' })).toEqual(hidden);
  });

  it('tells the DM of a creature at 0 without death saves, and the player nothing', async () => {
    const heard: unknown[] = [];
    player.on('effect.hook', (p: unknown) => heard.push(p));
    const told = new Promise<{ text: string }>((resolve) => { gm.once('effect.hook', resolve); });
    expect(await use(player, { targetTokenId: 'goblin' })).toEqual(CANNOT);
    expect((await told).text).toBe("Mirela uses a healer's kit on goblin, which makes no death saves. Nothing was changed or spent.");
    await use(player, { targetTokenId: 'nobody' });
    player.off('effect.hook');
    expect(heard).toEqual([]);
  });

  it('tells the DM why, and refuses nothing', async () => {
    expect(await use(gm, { targetTokenId: 'goblin' })).toEqual({ ok: true, item: 'healersKit', done: false, spent: false, left: 10, warning: 'That creature makes no death saves: nothing was changed' });
    await write(friendId, { ...dying, deathSaves: { successes: 0, failures: 3 } });
    expect(await use(gm, { targetTokenId: 'oswin' })).toMatchObject({ ok: true, done: false, spent: false, warning: 'That creature is dead: nothing was changed' });
    expect((await inventory())[0]).toEqual(KIT);
    await write(friendId, dying);
    await own([{ ...KIT, charges: { max: 10, used: 10, recharge: 'none' } }]);
    expect(await use(player, { targetTokenId: 'oswin' })).toEqual({ ok: false, error: "Healer's Kit has 0 charges left" });
    expect(await use(gm, { targetTokenId: 'oswin' })).toEqual({ ok: true, item: 'healersKit', done: true, spent: false, left: 0, warning: "Healer's Kit has 0 charges left" });
  });

  it('spends nothing under manual, and under suggest where the player said no, but does its work', async () => {
    await automation({ ammoCharges: 'manual' });
    expect(await use(player, { targetTokenId: 'oswin' })).toEqual({ ok: true, item: 'healersKit', done: true, spent: false, left: 10 });
    await automation({ ammoCharges: 'suggest' });
    expect(await use(player, { itemIndex: 1, spend: false })).toEqual({ ok: true, item: 'antitoxin', done: true, spent: false, left: 2 });
    expect(await effects()).toHaveLength(1);
    expect(await inventory()).toEqual([KIT, VIAL]);
  });

  it('puts an hour of antitoxin on who drinks it, one vial for a double request', async () => {
    const answers = await Promise.all([use(player, { itemIndex: 1 }), use(player, { itemIndex: 1 })]);
    expect(answers.filter((a) => a.spent)).toEqual([{ ok: true, item: 'antitoxin', done: true, spent: true, left: 1 }]);
    expect((await inventory())[1]).toEqual({ ...VIAL, quantity: 1 });
    const rows = await effects();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      targetCharacterId: charId, remainingRounds: 600, pending: false,
      effect: { name: 'Antitoxin', modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsPoison'] }] },
    });
  });

  describe('takes the attacks along with their rows', () => {
    const attack = (name: string, inventoryIndex?: number) => ({ name, attackBonus: 4, damageRoll: '1d4+1', ...(inventoryIndex !== undefined && { derivedFrom: { inventoryIndex }, mode: 'manual' }) });
    const CLUB = { name: 'Club', quantity: 1, equipped: true };
    const DAGGER = { name: 'Dagger', quantity: 1, equipped: true };
    const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as Record<string, unknown>;
    const drink = () => use(player, { itemIndex: 0 });
    const read = () => call(player, 'item.scroll.read', { characterId: charId, itemIndex: 0 });

    it.each([['the last antitoxin', VIAL.name, drink], ['a scroll', 'Spell Scroll (Fireball)', read]])('with %s, and nothing else of the sheet changes', async (_what, name, useIt) => {
      const [bite, gone] = [attack('Bite'), attack('Thrown vial', 0)];
      await own([{ name, quantity: 2 }, CLUB, DAGGER, CLUB], { attacks: [bite, gone, attack('Club', 1), attack('Dagger', 2), attack('Club', 3)], notes: 'mine' });
      const before = await stored();
      expect(await useIt()).toMatchObject({ ok: true });
      expect(await stored()).toEqual({ ...before, inventory: [{ name, quantity: 1 }, CLUB, DAGGER, CLUB] });

      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      const answer = await useIt();
      expect(answer).toMatchObject({ ok: true });
      expect(answer).not.toHaveProperty('attacks');
      expect(answer).not.toHaveProperty('sheet');
      const { derivedFrom: _link, ...typed } = gone as typeof gone & { derivedFrom?: unknown };
      expect(await stored()).toEqual({ ...before, inventory: [CLUB, DAGGER, CLUB], attacks: [bite, typed, attack('Club', 0), attack('Dagger', 1), attack('Club', 2)] });
    });

    it('and writes no attacks on a sheet that has none', async () => {
      await own([{ ...VIAL, quantity: 1 }, CLUB]);
      expect(await drink()).toMatchObject({ ok: true, spent: true, left: 0 });
      expect(await stored()).not.toHaveProperty('attacks');
    });
  });

  it('gives advantage on a save against poison, and on no other', async () => {
    expect(await use(player, { itemIndex: 1 })).toMatchObject({ ok: true, done: true });
    const row = { targetCharacterId: charId, targetTokenId: null };
    const poison = await saveRoller(campaignId, row, 'con', [], true, saveTags({ damage: ['poison'] }));
    const cold = await saveRoller(campaignId, row, 'con', [], true, saveTags({ damage: ['cold'] }));
    expect(poison!.mode.mode).toBe('advantage');
    expect(cold!.mode.mode).toBe('normal');
  });

  it("is drunk by a player's own characters only, and does nothing for an undead the DM names", async () => {
    for (const targetTokenId of ['oswin', 'skeleton']) expect(await use(player, { itemIndex: 1, targetTokenId })).toEqual({ ok: false, error: 'Only your own character can drink it' });
    expect(await use(gm, { itemIndex: 1, targetTokenId: 'skeleton' })).toEqual({ ok: true, item: 'antitoxin', done: false, spent: false, left: 2, warning: 'Antitoxin does nothing for an undead: nothing was changed' });
    expect(await effects()).toEqual([]);
    expect(await use(gm, { itemIndex: 1, targetTokenId: 'wolf' })).toMatchObject({ ok: true, done: true, spent: true, left: 1 });
    expect(await effects()).toMatchObject([{ targetTokenId: 'wolf' }]);
  });

  it('refuses another item, a changed inventory, a spectator and a character of someone else', async () => {
    await own([{ name: 'Backpack' }]);
    expect(await use(player)).toEqual({ ok: false, error: 'Backpack is not used this way' });
    expect(await use(player, { itemName: "Healer's Kit" })).toEqual({ ok: false, error: 'The inventory changed: open the sheet again' });
    expect(await use(spectator)).toMatchObject({ ok: false });
    expect(await use(player, { characterId: friendId })).toMatchObject({ ok: false });
  });
});

describe('a Manual or Tome read (item.use)', () => {
  const TOME: Row = { name: 'Tome of Understanding', quantity: 1 };
  const stats = { wisdom: { score: 19, modifier: 4 }, constitution: { score: 14, modifier: 2 } };
  const write = (inv: Row[], more: object = {}) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...SHEET, stats, ...more, inventory: inv }) } });
  const read = (socket: ClientSocket, more: object = {}) => call(socket, 'item.use', { characterId: charId, itemIndex: 0, itemName: TOME.name, ...more });
  const sheetNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { stats: typeof stats; inventory: Row[]; hp: { current: number; maximum: number } };

  it('raises its score by 2 on the sheet, once for two requests at a time, and is used up where the campaign spends by hand', async () => {
    await automation({ ammoCharges: 'manual' });
    await write([TOME, { name: 'Rope' }]);
    const both = await Promise.all([read(player, { spend: false }), read(player)]);
    expect(both.filter((a) => a.ok)).toEqual([{ ok: true, item: 'abilityBook', done: true, spent: true, left: 0, ability: 'wisdom', score: 21 }]);
    const { stats: now, inventory: left } = await sheetNow();
    expect(now).toEqual({ ...stats, wisdom: { score: 21, modifier: 5 } });
    expect(left).toEqual([{ name: 'Rope' }]);
  });

  it('takes one of two, and the hit points of a raised Constitution', async () => {
    await write([{ name: 'Manual of Bodily Health', quantity: 2 }]);
    expect(await read(gm, { itemName: 'Manual of Bodily Health' })).toMatchObject({ ok: true, left: 1, score: 16 });
    expect(await sheetNow()).toMatchObject({ inventory: [{ quantity: 1 }], hp: { current: 25, maximum: 25 } });
  });

  it('is not used up where it does nothing: at 30, none left, for another, by a spectator', async () => {
    await write([TOME], { stats: { ...stats, wisdom: { score: 30, modifier: 10 } } });
    expect(await read(player)).toEqual({ ok: false, error: 'The wisdom score is 30 already, the most a sheet holds' });
    expect(await inventory()).toEqual([TOME]);
    await write([{ ...TOME, quantity: 0 }]);
    expect(await read(gm)).toMatchObject({ ok: false });
    await write([TOME]);
    expect(await read(player, { targetTokenId: 'oswin' })).toMatchObject({ ok: false });
    expect(await read(spectator)).toMatchObject({ ok: false });
    expect((await sheetNow()).stats).toEqual(stats);
  });
});

describe('gear used in play: a hunting trap, restraints, a climber\'s kit', () => {
  const GEAR: Row[] = [{ name: 'Hunting Trap', quantity: 1 }, { name: 'Manacles', quantity: 1 }, { name: "Climber's Kit", quantity: 1 }, { name: 'Rope, hempen (50 feet)', quantity: 1 }, { name: 'Lantern, hooded', quantity: 1 }];
  let mapId: string;
  const token = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
  });
  const use = (socket: ClientSocket, itemIndex: number, targetTokenId?: string) => call(socket, 'item.use', { characterId: charId, itemIndex, ...(targetTokenId && { targetTokenId }) });
  const effects = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => r.effect as { name: string; escape?: unknown; modifiers: unknown[] });

  beforeAll(async () => {
    mapId = (await prisma.map.create({ data: { campaignId, name: 'Woods', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [], fogEnabled: false } })).id;
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  });
  beforeEach(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      token('mirela', 4, 4, { characterId: charId, controlledBy: playerId, type: 'player' }),
      token('awake', 5, 4), token('stunned', 4, 5, { conditions: ['stunned'] }), token('far', 9, 9, { conditions: ['stunned'] }),
    ]) } });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...SHEET, inventory: GEAR }) } });
  });
  afterAll(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { campaignId } });
  });

  it('sets a hunting trap as a trigger on the user\'s square, its DCs kept from the player', async () => {
    const heard: string[] = [];
    player.onAny((_e: string, payload: unknown) => heard.push(JSON.stringify(payload) ?? ''));
    expect(await use(player, 0)).toMatchObject({ ok: true, item: 'huntingTrap', done: true, spent: true, left: 0 });
    await new Promise((r) => setTimeout(r, 300));
    player.offAny();
    expect(await prisma.mapArea.findFirst({ where: { mapId } })).toMatchObject({
      kind: 'trigger', label: 'Hunting Trap', saveAbility: 'dex', saveDc: 13, damage: '1d4', condition: 'grappled', escapeAbility: 'str', escapeDc: 13, anchorX: 225, anchorY: 775, onceOnly: true, hiddenFromPlayers: false,
    });
    expect(heard.join(' ')).toContain('Hunting Trap');
    expect(heard.join(' ')).not.toMatch(/"saveDc":13|"escapeDc":13/);
    expect((await inventory()).some((r) => r.name === 'Hunting Trap' && r.quantity !== 0)).toBe(false);
  });

  it('binds a helpless creature beside the user, not one awake or far off', async () => {
    expect(await use(player, 1, 'awake')).toEqual({ ok: false, error: 'It must be grappled or helpless first, or ask the DM to bind it' });
    expect(await use(player, 1, 'far')).toEqual({ ok: false, error: 'Stand within 5 feet of the creature to bind it' });
    expect(await effects()).toEqual([]);
    expect(await use(player, 1, 'stunned')).toMatchObject({ ok: true, item: 'manacles', spent: true });
    expect(await effects()).toMatchObject([{ name: 'Manacles', escape: { dc: 20, ofSave: true }, modifiers: [{ kind: 'condition', condition: 'restrained' }] }]);
  });

  it('lets the DM bind anyone', async () => {
    expect(await use(gm, 3, 'awake')).toMatchObject({ ok: true, item: 'rope' });
    expect(await effects()).toMatchObject([{ name: 'Rope', escape: { dc: 17, ability: 'str' } }]);
  });

  it('anchors the user with a climber\'s kit, which is not used up', async () => {
    expect(await use(player, 2)).toMatchObject({ ok: true, item: 'climbersKit', spent: false });
    expect(await effects()).toMatchObject([{ name: "Climber's Kit" }]);
    expect(await inventory()).toContainEqual({ name: "Climber's Kit", quantity: 1 });
  });

  it('leaves a hooded lantern lit, hooded or out on the user\'s token', async () => {
    const light = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; light?: unknown }>).find((t) => t.id === 'mirela')!.light;
    const leave = (mode?: string) => call(player, 'item.use', { characterId: charId, itemIndex: 4, ...(mode && { light: mode }) });
    expect(await leave()).toMatchObject({ ok: false });
    for (const [mode, brightRadius, dimRadius, enabled] of [['lit', 6, 12, true], ['hooded', 0, 1, true], ['out', 6, 12, false]] as const) {
      expect(await leave(mode)).toMatchObject({ ok: true, item: 'hoodedLantern', spent: false });
      expect(await light()).toEqual({ brightRadius, dimRadius, color: '#ffcc66', enabled });
    }
  });

  it('uses the last trap once, however many ask at once', async () => {
    const [one, two] = await Promise.all([use(player, 0), use(player, 0)]);
    expect([one.ok, two.ok].sort()).toEqual([false, true]);
    expect(await prisma.mapArea.count({ where: { mapId } })).toBe(1);
  });

  it('still knows its own light once it has burned out', async () => {
    const leave = (mode: string) => call(player, 'item.use', { characterId: charId, itemIndex: 4, light: mode });
    expect(await leave('lit')).toMatchObject({ ok: true });
    const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; light?: object }>;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.light ? { ...t, light: { ...t.light, enabled: false } } : t))) } });
    expect(await leave('out')).toMatchObject({ ok: true });
  });

  it('leaves a light the lantern did not set, burning as it is', async () => {
    const torch = { brightRadius: 4, dimRadius: 8, color: '#ff9933', enabled: true };
    const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string }>;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === 'mirela' ? { ...t, light: torch } : t))) } });
    const light = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; light?: unknown }>).find((t) => t.id === 'mirela')!.light;
    for (const mode of ['lit', 'hooded', 'out']) {
      expect(await call(player, 'item.use', { characterId: charId, itemIndex: 4, light: mode })).toEqual({ ok: false, error: 'Your token carries another light: the DM takes it off first' });
      expect(await light()).toEqual(torch);
    }
  });
});
