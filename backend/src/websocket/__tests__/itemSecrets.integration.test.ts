// Added for Mistwarden on 2026-12-26.
/**
 * Items their player does not know (services/itemSecrets.ts): given, put over a row the sheet has, listed, identified and
 * deleted by the DM; asked about by the player; and what stays through a save, a rename, a move to another campaign and
 * back. What each role is sent is swept in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupCampaigns, cleanupUsers, createTestCampaign, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, expectNoEvent, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { SHEET_SHORT_TEXT_MAX } from '../../validators/game-systems/sheetLimits';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import {
  ALREADY_IDENTIFIED, clearItemQuestions, NAME_THE_STACK, NOT_PLAIN, PLAYER_HAD_SEEN, ROW_CHANGED, ROW_NOT_FOUND, TYPED_BY_HAND, type ItemSecretView,
} from '../../services/itemSecrets';
import { clearCeilings } from '../shared';

jest.setTimeout(30000);

type Agent = request.Agent;
type Row = Record<string, unknown>;

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const SLIM = 'Slim sword with a blue pommel';
const users: string[] = [];
const campaigns: string[] = [];
const items: string[] = [];
let server: WsTestServer;
let gm: { id: string; agent: Agent };
let player: { id: string; agent: Agent };
let campaignId: string;
let heroId: string;
let longswordId: string;
let familyId: string;
let hiddenId: string;

async function signIn(name: string): Promise<{ id: string; agent: Agent }> {
  const user = await createTestUser({ displayName: name });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

async function campaignOf(gmId: string, playerId: string): Promise<string> {
  const { id } = await createTestCampaign(gmId, { gameSystem: 'FIFTH_EDITION' });
  campaigns.push(id);
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId: id, role: 'GM', characterIds: [] }, { userId: playerId, campaignId: id, role: 'PLAYER', characterIds: [] },
  ] });
  return id;
}

const sheet = (inventory: Row[] = [], more: Row = {}) => ({
  ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Row), characterName: 'Mira', inventory, ...more,
});
const setSheet = (inventory: Row[], more: Row = {}) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet(inventory, more)) } });
const inventoryNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { inventory: Row[] }).inventory;
const base = (campaign = campaignId, character = heroId) => `/api/campaigns/${campaign}/characters/${character}`;
const give = (body: object) => gm.agent.post(`${base()}/inventory`).send(body);
const list = async (): Promise<ItemSecretView[]> => {
  const res = await gm.agent.get(`${base()}/item-secrets`);
  expect(res.status).toBe(200);
  return res.body.secrets;
};
const identify = (secretId: string, body: object) => gm.agent.post(`${base()}/item-secrets/${secretId}/identify`).send(body);
/** A +1 longsword given as SLIM; the entry the DM's answer names. */
const giveSlim = async (more: Row = {}, unidentified: Row = {}): Promise<ItemSecretView> => {
  const res = await give({ itemId: longswordId, bonus: 1, ...more, unidentified: { name: SLIM, ...unidentified } });
  expect(res.status).toBe(200);
  return res.body.secret;
};

beforeAll(async () => {
  server = await createWsTestServer();
  gm = await signIn('Secret DM');
  player = await signIn('Secret Player');
  campaignId = await campaignOf(gm.id, player.id);
  const item = async (data: Row) => {
    const { id } = await prisma.itemTemplate.create({ data: { campaignId, name: '', ...data } });
    items.push(id);
    return id;
  };
  longswordId = await item({ name: `Longsword ${run}`, kind: 'weapon', subtype: 'Martial melee', damage: '1d8 slashing', properties: ['Versatile (1d10)'], weightLb: 3, costCp: 1500 });
  familyId = await item({ name: 'Weapon, +1, +2, or +3', kind: 'weapon', subtype: 'any', rarity: 'uncommon (+1), rare (+2), or very rare (+3)' });
  hiddenId = await item({ name: `Whisper Key ${run}`, kind: 'wondrous', rarity: 'rare', requiresAttunement: true, hidden: true, weightLb: 1 });
});

beforeEach(async () => {
  heroId = (await prisma.character.create({ data: { userId: player.id, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
});
afterEach(async () => { await prisma.character.deleteMany({ where: { userId: player.id } }); });

afterAll(async () => {
  await server?.close();
  await prisma.itemTemplate.deleteMany({ where: { id: { in: items } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('giving an item unidentified', () => {
  it('puts the DM\'s words and the weight on the sheet, and what it is before the DM alone', async () => {
    const secret = await giveSlim({}, { notes: 'Cold to the touch' });
    expect(await inventoryNow()).toEqual([{ name: SLIM, notes: 'Cold to the touch', quantity: 1, weight: 3, equippable: true, equipped: false }]);
    expect(secret).toMatchObject({
      kind: 'unidentified', visibleName: SLIM, trueName: `+1 Longsword ${run}, uncommon`, notCounted: ['+1 not counted'],
      givenQuantity: 1, rows: [{ inventoryIndex: 0, quantity: 1 }], trueRow: { bonus: 1, rarity: 'uncommon', libraryItemId: longswordId },
    });
    expect(await list()).toEqual([secret]);
  });

  it('with looksLike takes the plain item\'s fields and link, and hits as it', async () => {
    await giveSlim({}, { looksLike: longswordId });
    const [row] = await inventoryNow();
    expect(row).toMatchObject({ name: SLIM, kind: 'weapon', damage: '1d8 slashing', weight: 3, libraryItemId: longswordId });
    for (const field of ['bonus', 'libraryBonus', 'rarity', 'charges']) expect(row).not.toHaveProperty(field);
    expect(row.requiresAttunement).toBe(false);
  });

  it('is always a row of its own, and an ordinary gift never adds to one of another name', async () => {
    await giveSlim({}, { looksLike: longswordId });
    await giveSlim({}, { looksLike: longswordId });
    expect((await give({ itemId: longswordId })).body).toMatchObject({ added: true });
    expect((await give({ itemId: longswordId })).body).toMatchObject({ added: false, quantity: 2 });
    expect((await inventoryNow()).map((r) => [r.name, r.quantity])).toEqual([[SLIM, 1], [SLIM, 1], [`Longsword ${run}`, 2]]);
  });

  it('refuses a malformed request whole, and an item that is no plain one to look like', async () => {
    for (const unidentified of [null, {}, { name: ' ' }, { name: 'X', rarity: 'rare' }]) {
      expect((await give({ itemId: longswordId, bonus: 1, unidentified })).status).toBe(400);
    }
    const magic = await give({ itemId: longswordId, unidentified: { name: 'Key', looksLike: hiddenId } });
    expect([magic.status, magic.body.message]).toEqual([400, NOT_PLAIN]);
    expect((await give({ itemId: longswordId, unidentified: { name: 'Key', looksLike: familyId } })).status).toBe(400);
    expect((await give({ itemId: longswordId, unidentified: { name: 'Key', looksLike: randomUUID() } })).status).toBe(404);
    expect(await inventoryNow()).toEqual([]);
    expect(await list()).toEqual([]);
  });

  it('writes no entry where the sheet has no room for the row', async () => {
    await setSheet(Array.from({ length: 500 }, (_, i) => ({ name: `Pebble ${i}` })));
    expect((await give({ itemId: longswordId, unidentified: { name: SLIM } })).status).toBe(400);
    expect(await list()).toEqual([]);
  });

  it('is the DM\'s alone, as are the list, Identify and the deletion', async () => {
    const { id } = await giveSlim();
    expect((await player.agent.post(`${base()}/inventory`).send({ itemId: longswordId, unidentified: { name: 'X' } })).status).toBe(403);
    expect((await player.agent.get(`${base()}/item-secrets`)).status).toBe(403);
    expect((await player.agent.post(`${base()}/item-secrets/${id}/identify`).send({ how: 'dm', inventoryIndex: 0, expectedName: SLIM })).status).toBe(403);
    expect((await player.agent.delete(`${base()}/item-secrets/${id}`)).status).toBe(403);
    expect(await list()).toHaveLength(1);
  });
});

describe('a row the sheet has', () => {
  it('is put behind a visible one at its place, and the answer says the player had seen it', async () => {
    await setSheet([{ name: 'Rope' }, { name: '+1 Longsword', quantity: 1, bonus: 1, rarity: 'uncommon', weight: 3, equippable: true, equipped: true, attuned: true }],
      { attacks: [{ name: 'My sword', attackBonus: 7, derivedFrom: { inventoryIndex: 1 }, mode: 'manual' }] });
    const res = await give({ inventoryIndex: 1, expectedName: '+1 Longsword', unidentified: { name: SLIM } });
    expect(res.body).toMatchObject({ message: PLAYER_HAD_SEEN, playerHadSeen: true, typedAttacks: [{ name: 'My sword', note: TYPED_BY_HAND }] });
    expect(await inventoryNow()).toEqual([{ name: 'Rope' }, { name: SLIM, quantity: 1, weight: 3, equippable: true, equipped: true }]);
    // Hidden twice, what it truly is would be lost.
    expect((await give({ inventoryIndex: 1, expectedName: SLIM, unidentified: { name: 'Sword' } })).status).toBe(409);
  });

  it('is refused under another name, and as part of a stack', async () => {
    await setSheet([{ name: 'Arrow +1', quantity: 20 }]);
    const ask = (more: Row) => give({ inventoryIndex: 0, expectedName: 'Arrow +1', unidentified: { name: 'Black arrow' }, ...more });
    expect((await ask({ expectedName: 'Arrow' })).status).toBe(409);
    for (const quantity of [undefined, 1, 19]) expect((await ask({ quantity })).body.message).toBe(NAME_THE_STACK);
    expect((await ask({ quantity: 20 })).status).toBe(200);
    expect(await inventoryNow()).toEqual([expect.objectContaining({ name: 'Black arrow', quantity: 20 })]);
  });
});

describe('identifying', () => {
  it('writes the true row at the same place, keeping the player\'s quantity, notes and hold on it', async () => {
    const { id } = await giveSlim({}, { notes: 'Cold to the touch' });
    const [row] = await inventoryNow();
    await setSheet([{ name: 'Rope' }, { ...row, quantity: 2, equipped: true, attuned: true, notes: 'Cold to the touch\nHums near goblins' }, { name: 'Torch' }],
      { attacks: [{ name: 'Blue sword', attackBonus: 5, derivedFrom: { inventoryIndex: 1 }, mode: 'manual' }, { name: 'Dagger', attackBonus: 4 }] });
    const res = await identify(id, { how: 'spell', inventoryIndex: 1, expectedName: SLIM });
    expect(res.status).toBe(200);
    expect(res.body.typedAttacks).toEqual([{ name: 'Blue sword', note: TYPED_BY_HAND }]);
    const [rope, sword, torch] = await inventoryNow();
    expect([rope, torch]).toEqual([{ name: 'Rope' }, { name: 'Torch' }]);
    expect(sword).toMatchObject({ name: `+1 Longsword ${run}`, bonus: 1, rarity: 'uncommon', libraryItemId: longswordId, quantity: 2, equipped: true, attuned: false });
    expect(sword.notes).toBe('1d8 slashing; Versatile (1d10)\nCold to the touch\nHums near goblins');
    expect(await list()).toEqual([]);
    const line = await prisma.message.findFirstOrThrow({ where: { campaignId }, orderBy: { createdAt: 'desc' } });
    expect(line.content).toBe(`Mira learns what "${SLIM}" is with the Identify spell: +1 Longsword ${run}.`);
  });

  it('drops the stand-in\'s summary from the notes, a weapon\'s and an armor\'s, and keeps what else they say', async () => {
    const item = async (data: Row) => {
      const { id } = await prisma.itemTemplate.create({ data: { campaignId, name: '', ...data } });
      items.push(id);
      return id;
    };
    const greatsword = await item({ name: `Greatsword ${run}`, kind: 'weapon', subtype: 'Martial melee', damage: '2d6 slashing', properties: ['Heavy', 'Two-handed'] });
    const [leather, plate] = [await item({ name: `Leather ${run}`, kind: 'armor', armorClass: '11 + Dex modifier' }), await item({ name: `Plate ${run}`, kind: 'armor', armorClass: '18' })];
    for (const [itemId, looksLike, standIn, own] of [
      [greatsword, longswordId, '1d8 slashing; Versatile (1d10)', '2d6 slashing; Heavy, Two-handed'], [plate, leather, 'AC 11 + Dex modifier', 'AC 18'],
    ]) {
      for (const added of ['', '\nHums near goblins']) {
        await setSheet([]);
        const { id } = (await give({ itemId, unidentified: { name: SLIM, looksLike } })).body.secret;
        const [row] = await inventoryNow();
        expect(row.notes).toBe(standIn);
        await setSheet([{ ...row, notes: `${standIn}${added}` }]);
        expect((await identify(id, { how: 'dm', inventoryIndex: 0, expectedName: SLIM })).status).toBe(200);
        expect((await inventoryNow())[0].notes).toBe(`${own}${added}`);
      }
    }
  });

  it('takes a row renamed to the longest name a sheet holds', async () => {
    const { id } = await giveSlim();
    const long = 'B'.repeat(SHEET_SHORT_TEXT_MAX);
    await setSheet([{ name: long }]);
    expect((await identify(id, { how: 'dm', inventoryIndex: 0, expectedName: long })).status).toBe(200);
  });

  it('done twice at once is done once, and the second answers 409', async () => {
    const { id } = await giveSlim();
    const both = await Promise.all([1, 2].map(() => identify(id, { how: 'dm', inventoryIndex: 0, expectedName: SLIM })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 409)!.body.message).toBe(ALREADY_IDENTIFIED);
    expect(await inventoryNow()).toEqual([expect.objectContaining({ name: `+1 Longsword ${run}`, quantity: 1 })]);
  });

  it('writes nothing where the row at that place has another name', async () => {
    const { id } = await giveSlim();
    const before = await inventoryNow();
    const res = await identify(id, { how: 'dm', inventoryIndex: 0, expectedName: 'Rope' });
    expect([res.status, res.body.message]).toEqual([409, ROW_CHANGED]);
    expect((await identify(id, { how: 'guess', inventoryIndex: 0, expectedName: SLIM })).status).toBe(400);
    expect(await inventoryNow()).toEqual(before);
    expect(await list()).toHaveLength(1);
  });

  it('lists every row of the same name, and takes the one the DM picks', async () => {
    const first = await giveSlim();
    await giveSlim();
    expect((await list()).map((s) => s.rows.map((r) => r.inventoryIndex))).toEqual([[0, 1], [0, 1]]);
    expect((await identify(first.id, { how: 'rest', inventoryIndex: 1, expectedName: SLIM })).status).toBe(200);
    expect((await inventoryNow()).map((r) => r.name)).toEqual([SLIM, `+1 Longsword ${run}`]);
  });

  it('of a renamed or deleted row: the list says so, and the DM picks another, adds a new one or deletes the entry', async () => {
    const [a, b, c] = [await giveSlim(), await giveSlim(), await giveSlim()];
    await setSheet([{ name: 'Bluey', quantity: 1 }]);
    for (const entry of await list()) expect(entry).toMatchObject({ rows: [], note: ROW_NOT_FOUND });
    expect((await identify(a.id, { how: 'attuned', inventoryIndex: 0, expectedName: 'Bluey' })).status).toBe(200);
    expect((await identify(b.id, { how: 'dm', asNewRow: true })).status).toBe(200);
    expect((await gm.agent.delete(`${base()}/item-secrets/${c.id}`)).status).toBe(204);
    expect((await gm.agent.delete(`${base()}/item-secrets/${c.id}`)).status).toBe(404);
    expect((await inventoryNow()).map((r) => r.name)).toEqual([`+1 Longsword ${run}`, `+1 Longsword ${run}`]);
    expect(await list()).toEqual([]);
  });

  it('makes a hidden library item readable for its player, which it was not before', async () => {
    const reads = async () => (await player.agent.get(`/api/campaigns/${campaignId}/items/${hiddenId}`)).status;
    const res = await give({ itemId: hiddenId, unidentified: { name: 'Small key' } });
    expect(await reads()).toBe(404);
    // Nor by a link the player writes: refused as any item not shown is.
    expect((await player.agent.put(`/api/characters/${heroId}`).send({ data: sheet([{ name: 'Small key', libraryItemId: hiddenId }]) })).status).toBe(400);
    expect((await identify(res.body.secret.id, { how: 'dm', inventoryIndex: 0, expectedName: 'Small key' })).status).toBe(200);
    expect(await reads()).toBe(200);
  });
});

describe('an entry stays', () => {
  const stored = () => prisma.itemSecret.findMany({ where: { characterId: heroId } });

  it('as it was through any save of the sheet', async () => {
    await giveSlim();
    const before = await stored();
    for (const agent of [player.agent, gm.agent]) {
      expect((await agent.put(`/api/characters/${heroId}`).send({ data: sheet([{ name: 'Rope' }]) })).status).toBe(200);
      expect(await stored()).toEqual(before);
    }
  });

  it('while the character is away, and fits again when it returns; another campaign takes it away', async () => {
    await giveSlim();
    const assign = (to: string | null) => player.agent.post(`/api/characters/${heroId}/assign`).send({ campaignId: to });
    expect((await assign(null)).status).toBe(200);
    expect((await gm.agent.get(`${base()}/item-secrets`)).status).toBe(404);
    expect((await assign(campaignId)).status).toBe(200);
    expect(await list()).toEqual([expect.objectContaining({ rows: [{ inventoryIndex: 0, quantity: 1 }] })]);

    const elsewhere = await campaignOf(gm.id, player.id);
    expect((await assign(elsewhere)).status).toBe(200);
    expect(await stored()).toEqual([]);
  });

  it('with its own campaign: an invitation accepted into another deletes it, one back into it does not', async () => {
    await giveSlim();
    const [entry] = await stored();
    const guest = await signIn('Secret Guest');
    await prisma.character.update({ where: { id: heroId }, data: { userId: guest.id, campaignId: null } });
    const accept = async (to: string) => {
      const invitation = await prisma.campaignInvitation.create({ data: { campaignId: to, userId: guest.id } });
      return guest.agent.post(`/api/invitations/${invitation.id}/accept`).send({ characterIds: [heroId] });
    };
    expect((await accept(campaignId)).status).toBe(200);
    expect(await stored()).toEqual([entry]);
    await prisma.character.update({ where: { id: heroId }, data: { campaignId: null } });
    expect((await accept(await campaignOf(gm.id, player.id))).status).toBe(200);
    expect(await stored()).toEqual([]);
    await prisma.character.update({ where: { id: heroId }, data: { userId: player.id } });
  });

  it('out of reach of another campaign\'s DM, and goes with its campaign or its character', async () => {
    const elsewhere = await campaignOf(gm.id, player.id);
    await prisma.itemSecret.create({ data: { campaignId: elsewhere, characterId: heroId, kind: 'unidentified', visibleName: SLIM, trueRow: { name: 'Far' } } });
    const [far] = await stored();
    expect(await list()).toEqual([]);
    await setSheet([{ name: SLIM }]);
    expect((await identify(far.id, { how: 'dm', inventoryIndex: 0, expectedName: SLIM })).status).toBe(409);
    expect((await gm.agent.delete(`${base()}/item-secrets/${far.id}`)).status).toBe(404);
    expect((await gm.agent.get(`${base(elsewhere)}/item-secrets`)).status).toBe(404);

    await prisma.campaign.delete({ where: { id: elsewhere } });
    expect(await stored()).toEqual([]);
    await giveSlim();
    await prisma.character.delete({ where: { id: heroId } });
    expect(await stored()).toEqual([]);
  });
});

describe('asking about an item', () => {
  // The ceiling is five in ten seconds for one user, over the whole block.
  beforeEach(() => { clearCeilings(); clearItemQuestions(); });
  let asker: ClientSocket;
  let dm: ClientSocket;
  const ask = (body: object) => asker.timeout(5000).emitWithAck('item.identify.ask', body) as Promise<{ ok: boolean; error?: string }>;

  beforeEach(async () => {
    asker = await server.connectAndAuth(await server.loginAs(player.id), campaignId);
    dm = await server.connectAndAuth(await server.loginAs(gm.id), campaignId);
  });
  afterEach(() => { asker.disconnect(); dm.disconnect(); });

  it('sends the DM a card and tells the player only that they asked, whatever the item is', async () => {
    const { id } = await giveSlim();
    await setSheet([...(await inventoryNow()), { name: 'Rope' }]);
    const answers = [];
    for (const [inventoryIndex, name, secretIds] of [[0, SLIM, [id]], [1, 'Rope', []]] as const) {
      const card = waitForEvent(dm, 'item.identify.asked');
      answers.push(await ask({ characterId: heroId, inventoryIndex, name }));
      expect(await card).toEqual({ characterId: heroId, characterName: 'Mira', userId: player.id, inventoryIndex, name, secretIds });
    }
    expect(answers).toEqual([{ ok: true, asked: true }, { ok: true, asked: true }]);
  });

  it('sends one card for an item while its question is open, and answers the player the same', async () => {
    const { id } = await giveSlim();
    await setSheet([...(await inventoryNow()), { name: 'Rope' }]);
    const cards: Array<{ name: string }> = [];
    dm.on('item.identify.asked', (c: { name: string }) => cards.push(c));
    const slim = { characterId: heroId, inventoryIndex: 0, name: SLIM };
    expect([await ask(slim), await ask(slim), await ask({ ...slim, inventoryIndex: 1, name: 'Rope' })]).toEqual(Array(3).fill({ ok: true, asked: true }));
    await new Promise((r) => setTimeout(r, 300));
    expect(cards.map((c) => c.name)).toEqual([SLIM, 'Rope']);
    // The DM changed what the item is: a question about it is a new one.
    expect((await gm.agent.delete(`${base()}/item-secrets/${id}`)).status).toBe(204);
    const again = waitForEvent(dm, 'item.identify.asked');
    await ask(slim);
    expect(await again).toMatchObject({ name: SLIM, secretIds: [] });
  });

  it('sends a second card half a minute later, for a DM who missed the first', async () => {
    await giveSlim();
    const slim = { characterId: heroId, inventoryIndex: 0, name: SLIM };
    const first = waitForEvent(dm, 'item.identify.asked');
    await ask(slim);
    await first;
    const later = Date.now() + 31_000;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => later);
    try {
      const second = waitForEvent(dm, 'item.identify.asked');
      await ask(slim);
      expect(await second).toMatchObject({ name: SLIM });
    } finally {
      clock.mockRestore();
    }
  });

  it('is refused past five in ten seconds, before anything is read', async () => {
    const answers = [];
    for (let i = 0; i < 6; i++) answers.push(await ask({}));
    expect(answers.map((a) => /at once/.test(a.error ?? ''))).toEqual([false, false, false, false, false, true]);
  });

  it('is refused for a row of another name and for another\'s character', async () => {
    await setSheet([{ name: 'Rope' }]);
    expect(await ask({ characterId: heroId, inventoryIndex: 0, name: SLIM })).toMatchObject({ ok: false });
    const npc = await prisma.character.create({ data: { userId: gm.id, campaignId, name: 'Guard', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([{ name: 'Rope' }])) } });
    expect(await ask({ characterId: npc.id, inventoryIndex: 0, name: 'Rope' })).toMatchObject({ ok: false });
    await prisma.character.delete({ where: { id: npc.id } });
  });

  it('item.secrets.changed goes to the DM on every change of the list, never to the player', async () => {
    const quiet = expectNoEvent(asker, 'item.secrets.changed', 1500);
    const told = async (change: () => Promise<unknown>) => {
      const changed = waitForEvent(dm, 'item.secrets.changed');
      await change();
      expect(await changed).toEqual({ characterId: heroId });
    };
    let id = '';
    await told(async () => { id = (await giveSlim()).id; });
    await told(() => identify(id, { how: 'dm', inventoryIndex: 0, expectedName: SLIM }));
    await told(async () => { id = (await giveSlim()).id; });
    await told(() => gm.agent.delete(`${base()}/item-secrets/${id}`).then((r) => r));
    await quiet;
  });
});

/** Effects on an item's row (services/itemEffects.ts, itemGive.ts, featureMappings.ts): the instance maps the Whisper Key and a belt. */
describe('the effects of an item', () => {
  const KEY = `Whisper Key ${run}`;
  const BELT = `Mist belt ${run}`;
  const effects = (name: string, amount = 1) => [{ name, source: { kind: 'item', name }, modifiers: [{ kind: 'bonus', target: 'save.all', amount }] }];
  const map = (name: string) => prisma.featureMapping.create({ data: { kind: 'item', owner: '*', name: name.toLowerCase(), mapping: toJson({ effects: effects(name) }) } });
  const unmap = () => prisma.featureMapping.deleteMany({ where: { kind: 'item', name: { in: [KEY.toLowerCase(), BELT.toLowerCase()] } } });
  const sync = () => player.agent.post(`/api/characters/${heroId}/feature-sync`).send({});
  const save = (data: Row) => player.agent.put(`/api/characters/${heroId}`).send({ data });

  beforeEach(async () => { await unmap(); await map(KEY); await map(BELT); });
  afterAll(unmap);

  it('come with a gift, alone or in loot, from the instance\'s mapping', async () => {
    expect((await give({ itemId: hiddenId })).status).toBe(200);
    const loot = await gm.agent.post(`/api/campaigns/${campaignId}/loot/give`).send({ requestId: randomUUID(), gives: [{ characterId: heroId, items: [{ name: BELT }] }] });
    expect(loot.status).toBe(200);
    expect(await inventoryNow()).toEqual([expect.objectContaining({ name: KEY, effects: effects(KEY) }), { name: BELT, quantity: 1, effects: effects(BELT) }]);
  });

  it('come with a row a player adds, and stay through a save that does not know of them until one takes them off', async () => {
    expect((await save(sheet([{ name: BELT }, { name: 'Rope' }]))).status).toBe(200);
    expect(await inventoryNow()).toEqual([{ name: BELT, effects: effects(BELT) }, { name: 'Rope' }]);
    // Edited at another place, without the field.
    expect((await save(sheet([{ name: 'Rope' }, { name: BELT, equipped: true }]))).status).toBe(200);
    expect(await inventoryNow()).toEqual([{ name: 'Rope' }, { name: BELT, equipped: true, effects: effects(BELT) }]);
    expect((await save(sheet([{ name: BELT, effects: [] }]))).status).toBe(200);
    expect(await inventoryNow()).toEqual([{ name: BELT, effects: [] }]);
  });

  it('of two rows of one name each keeps its own', async () => {
    await setSheet([{ name: BELT, effects: effects(BELT, 2) }, { name: BELT }]);
    expect((await save(sheet([{ name: BELT, notes: 'a' }, { name: BELT, notes: 'b' }]))).status).toBe(200);
    expect(await inventoryNow()).toEqual([{ name: BELT, notes: 'a', effects: effects(BELT, 2) }, { name: BELT, notes: 'b' }]);
  });

  it('are checked as a feature\'s are', async () => {
    const refused = [{ ...effects('X')[0], source: { kind: 'area', name: 'X' } }];
    for (const data of [sheet([{ name: 'X', effects: refused }]), sheet([], { featuresAndTraits: [{ name: 'X', description: '', effects: refused }] })]) expect((await save(data)).status).toBe(400);
  });

  it('go out with an exported sheet and come back with it', async () => {
    await setSheet([{ name: 'Old lamp', effects: effects('Lamp', 2) }]);
    const { data } = (await player.agent.get(`/api/characters/${heroId}`)).body.character;
    const back = await player.agent.post('/api/characters').send({ name: 'Again', gameSystem: 'FIFTH_EDITION', data });
    expect(back.status).toBe(201);
    expect(back.body.character.data.inventory).toEqual([{ name: 'Old lamp', effects: effects('Lamp', 2) }]);
  });

  it('a re-sync fills a row that has none and overwrites none', async () => {
    await setSheet([{ name: BELT }, { name: BELT, effects: effects(BELT, 3) }]);
    expect((await sync()).body.changes).toEqual([{ item: true, index: 0, feature: BELT, key: 'effects', after: effects(BELT) }]);
    expect(await inventoryNow()).toEqual([{ name: BELT, effects: effects(BELT) }, { name: BELT, effects: effects(BELT, 3) }]);
    expect((await sync()).body.changes).toEqual([]);
  });

  it('of an item its player does not know are on no row until it is identified', async () => {
    const res = await give({ itemId: hiddenId, unidentified: { name: SLIM } });
    expect(res.body.secret).toMatchObject({ notCounted: ['effects not counted'], trueRow: { effects: effects(KEY) } });
    expect((await inventoryNow())[0]).not.toHaveProperty('effects');
    expect((await sync()).body.changes).toEqual([]);
    expect((await save(sheet(await inventoryNow()))).status).toBe(200);
    expect((await inventoryNow())[0]).not.toHaveProperty('effects');
    expect((await identify(res.body.secret.id, { how: 'dm', inventoryIndex: 0, expectedName: SLIM })).status).toBe(200);
    expect((await inventoryNow())[0]).toMatchObject({ name: KEY, effects: effects(KEY) });
  });

  it('leave the sheet with a row made unidentified, and come at Identify where the mapping is newer than the gift', async () => {
    await setSheet([{ name: BELT, quantity: 1, effects: effects(BELT, 2) }]);
    const hide = (name: string) => give({ inventoryIndex: 0, expectedName: BELT, unidentified: { name } });
    expect((await hide(SLIM)).status).toBe(200);
    expect((await inventoryNow())[0]).not.toHaveProperty('effects');
    await setSheet([{ name: BELT, quantity: 1 }]);
    await prisma.itemSecret.deleteMany({ where: { characterId: heroId } });
    const hidden = await hide(SLIM);
    expect((await identify(hidden.body.secret.id, { how: 'dm', inventoryIndex: 0, expectedName: SLIM })).status).toBe(200);
    expect((await inventoryNow())[0]).toMatchObject({ name: BELT, effects: effects(BELT) });
  });

  describe('of a library item', () => {
    const items = () => `/api/campaigns/${campaignId}/items`;
    const write = async (name: string, more: object) => {
      const res = await gm.agent.post(items()).send({ name, kind: 'wondrous', ...more });
      if (res.status === 201) await prisma.itemTemplate.updateMany({ where: { id: res.body.id }, data: { createdById: null } });
      return res;
    };
    afterEach(() => prisma.itemTemplate.deleteMany({ where: { campaignId, name: { startsWith: 'Fx' } } }));

    it('are checked, kept, listed, taken off by an empty list and left alone by a change that does not name them', async () => {
      const made = await write('Fx cloak', { effects: effects('Fx cloak', 2) });
      expect([made.status, made.body.effects]).toEqual([201, effects('Fx cloak', 2)]);
      const listed = async () => ((await player.agent.get(items())).body.items as Row[]).find((i) => i.id === made.body.id)?.effects;
      expect(await listed()).toEqual(effects('Fx cloak', 2));
      const put = (body: object) => gm.agent.put(`${items()}/${made.body.id}`).send(body);
      expect((await put({ costCp: 5 })).body.effects).toEqual(effects('Fx cloak', 2));
      expect((await put({ effects: [{ name: 'X', source: { kind: 'item', name: 'X' }, modifiers: [{ kind: 'unknown' }] }] })).status).toBe(400);
      expect((await player.agent.put(`${items()}/${made.body.id}`).send({ effects: [] })).status).toBe(403);
      expect((await put({ effects: [] })).body.effects).toBeNull();
    });

    it('go onto the row given, before the instance\'s mapping for the name', async () => {
      const own = await prisma.itemTemplate.create({ data: { campaignId, name: BELT, kind: 'wondrous', effects: toJson(effects('Own', 4)) } });
      expect((await give({ itemId: own.id })).status).toBe(200);
      expect((await inventoryNow())[0]).toMatchObject({ name: BELT, effects: effects('Own', 4) });
      await prisma.itemTemplate.delete({ where: { id: own.id } });
    });

    it('of a magic variant are its base\'s and its entry\'s, and stay with the item while it is unidentified', async () => {
      const base = await write('Fx mail', { kind: 'armor', armorCategory: 'heavy', baseAc: 16, effects: effects('Base') });
      const entry = await prisma.itemTemplate.create({ data: { campaignId, name: 'Fx Adamantine Armor', kind: 'armor', subtype: 'Armor (medium or heavy, but not hide)', rarity: 'uncommon', effects: toJson(effects('Entry')) } });
      const given = await give({ itemId: entry.id, baseItemId: base.body.id });
      expect(given.status).toBe(200);
      expect((await inventoryNow())[0].effects).toEqual([...effects('Base'), ...effects('Entry')]);
      const hidden = await give({ itemId: base.body.id, unidentified: { name: SLIM } });
      expect((await inventoryNow())[1]).not.toHaveProperty('effects');
      expect(hidden.body.secret.trueRow.effects).toEqual(effects('Base'));
    });

    it('go with the campaign\'s own version of a server item', async () => {
      const server = await prisma.itemTemplate.create({ data: { name: `Fx server ${run}`, kind: 'ring', effects: toJson(effects('Server')) } });
      const res = await gm.agent.post(`${items()}/${server.id}/override`).send({});
      expect([res.status, res.body.effects]).toEqual([201, effects('Server')]);
      await prisma.itemTemplate.deleteMany({ where: { name: `Fx server ${run}` } });
    });

    it('taken off as the row follows its library item leave the instance\'s mapping, taken off by hand they leave none', async () => {
      const row = { name: BELT, librarySyncedAt: '2026-12-01T00:00:00.000Z', effects: effects('Own', 4) };
      await setSheet([row]);
      expect((await save(sheet([{ ...row, effects: [] }]))).status).toBe(200);
      expect((await inventoryNow())[0].effects).toEqual([]);
      await setSheet([row]);
      expect((await save(sheet([{ ...row, librarySyncedAt: '2026-12-02T00:00:00.000Z', effects: [] }]))).status).toBe(200);
      expect((await inventoryNow())[0].effects).toEqual(effects(BELT));
    });
  });
});
