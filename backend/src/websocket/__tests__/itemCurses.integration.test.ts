// Added for Mistwarden on 2026-12-25.
/**
 * Cursed items (services/itemCurses.ts) and the attunement limit: what a save of the sheet is refused, keeps and reveals,
 * what the DM sets, reveals, lifts and removes, and how a curse goes with an unidentified item. That a player learns
 * nothing of a curse before it shows itself is swept in roleLeakSweep.integration.test.ts too.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupCampaigns, cleanupUsers, createTestCampaign, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

type Agent = request.Agent;
type Row = Record<string, unknown>;

const app = createTestApp();
const AXE = 'Notched axe';
const TEXT = 'You will not part with the axe.';
const CURSE = { text: TEXT, bindsAttunement: true, bindsWearing: false, revealOn: 'attune' };
const SHOWN = { text: TEXT, bindsAttunement: true, bindsWearing: false };
const users: string[] = [];
const campaigns: string[] = [];
let server: WsTestServer;
let gm: { id: string; agent: Agent };
let player: { id: string; agent: Agent };
let campaignId: string;
let heroId: string;
let itemId: string;

async function signIn(name: string): Promise<{ id: string; agent: Agent }> {
  const user = await createTestUser({ displayName: name });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const sheet = (inventory: Row[] = []) => ({ ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Row), characterName: 'Mira', inventory });
const hero = () => prisma.character.findUniqueOrThrow({ where: { id: heroId } });
const setSheet = async (inventory: Row[]) => { await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet(inventory)) } }); };
const inventoryNow = async () => ((await hero()).data as { inventory: Row[] }).inventory;
/** A save as the page makes it, with the version it loaded, or (`blind`) as an old client's, without. */
const save = async (inventory: Row[], who: 'player' | 'gm' = 'player', blind = false) =>
  (who === 'gm' ? gm : player).agent.put(`/api/characters/${heroId}`).send({ data: sheet(inventory), ...(!blind && { updatedAt: (await hero()).updatedAt.toISOString() }) });
const base = () => `/api/campaigns/${campaignId}/characters/${heroId}`;
const curses = (rest: string, body: object) => gm.agent.post(`${base()}/item-curses/${rest}`).send(body);
const setCurse = (body: object) => gm.agent.put(`${base()}/item-curses`).send(body);
const cursed = async (inventoryIndex: number, curse: object = CURSE, expectedName = AXE): Promise<string> => {
  const res = await setCurse({ inventoryIndex, expectedName, curse });
  expect([res.status, res.body.revealed]).toEqual([200, false]);
  return res.body.id;
};
const list = async () => (await gm.agent.get(`${base()}/item-secrets`)).body.secrets as Array<Row & { id: string }>;
const axe = (more: Row = {}): Row => ({ name: AXE, quantity: 1, requiresAttunement: true, attuned: false, equipped: false, ...more });
const ring = (n: number, attuned = true): Row => ({ name: `Ring ${n}`, requiresAttunement: true, attuned });

beforeAll(async () => {
  server = await createWsTestServer();
  gm = await signIn('Curse DM');
  player = await signIn('Curse Player');
  campaignId = (await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' })).id;
  campaigns.push(campaignId);
  await prisma.campaignMembership.createMany({ data: [
    { userId: gm.id, campaignId, role: 'GM', characterIds: [] }, { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  itemId = (await prisma.itemTemplate.create({ data: { campaignId, name: AXE, kind: 'weapon', damage: '1d12 slashing', requiresAttunement: true, rarity: 'rare' } })).id;
});
beforeEach(async () => {
  heroId = (await prisma.character.create({ data: { userId: player.id, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
});
afterEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { userId: { in: [player.id, gm.id] } } });
});
afterAll(async () => {
  await server?.close();
  await prisma.itemTemplate.deleteMany({ where: { campaignId } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('the attunement limit', () => {
  const three = [ring(1), ring(2), ring(3), ring(4, false)];

  it('refuses a player the fourth, and lets one end as another starts', async () => {
    await setSheet(three);
    const fourth = await save([ring(1), ring(2), ring(3), ring(4)]);
    expect([fourth.status, fourth.body.code]).toEqual([403, 'ATTUNEMENT_FULL']);
    expect((await save([ring(1, false), ring(2), ring(3), ring(4)])).status).toBe(200);
  });

  it('lets a sheet stored with four stay, and the DM attune more', async () => {
    await setSheet([ring(1), ring(2), ring(3), ring(4), ring(5, false)]);
    expect((await save([ring(1), ring(2), ring(3), ring(4), { ...ring(5, false), notes: 'x' }])).status).toBe(200);
    expect((await save([ring(1), ring(2), ring(3), ring(4), ring(5)])).status).toBe(403);
    expect((await save([ring(1), ring(2), ring(3), ring(4), ring(5)], 'gm')).status).toBe(200);
  });

  it('counts what the table\'s effects add to it', async () => {
    await setSheet(three);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: { name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'attunementMax', amount: 1 }] } } });
    expect((await save([ring(1), ring(2), ring(3), ring(4)])).status).toBe(200);
  });
});

describe('a curse nobody knows of', () => {
  it('writes nothing to the character: the player\'s open sheet still saves', async () => {
    await setSheet([axe()]);
    const before = await hero();
    const id = await cursed(0);
    expect((await setCurse({ secretId: id, curse: { ...CURSE, text: 'Other' } })).status).toBe(200);
    expect(await list()).toEqual([{ id, kind: 'curse', visibleName: AXE, curse: { ...CURSE, text: 'Other' }, rows: [{ inventoryIndex: 0, quantity: 1 }] }]);
    expect((await curses('remove', { inventoryIndex: 0, expectedName: AXE })).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await hero()).toEqual(before);
  });

  it('refuses no save: worn, taken off, renamed and thrown away as any item', async () => {
    await setSheet([axe({ attuned: true, equipped: true })]);
    await cursed(0, { ...CURSE, bindsWearing: true });
    for (const row of [axe({ attuned: true }), axe(), axe({ quantity: 0 }), axe({ name: 'Old axe' })]) expect((await save([row])).status).toBe(200);
    expect((await save([])).status).toBe(200);
  });

  it('is the DM\'s alone to set, reveal, lift and remove, one to an item', async () => {
    await setSheet([axe()]);
    const url = `${base()}/item-curses`;
    expect((await player.agent.put(url).send({ inventoryIndex: 0, expectedName: AXE, curse: CURSE })).status).toBe(403);
    for (const rest of ['remove', 'reveal', 'lift']) expect((await player.agent.post(`${url}/${rest}`).send({ inventoryIndex: 0, expectedName: AXE })).status).toBe(403);
    const id = await cursed(0);
    expect(await cursed(0, { ...CURSE, text: 'Again' })).toBe(id);
    expect(await list()).toHaveLength(1);
    expect((await setCurse({ inventoryIndex: 0, expectedName: 'Rope', curse: CURSE })).status).toBe(409);
    expect((await setCurse({ inventoryIndex: 0, expectedName: AXE, curse: { text: '' } })).status).toBe(400);
    expect((await setCurse({ secretId: randomUUID(), curse: CURSE })).status).toBe(404);
  });
});

describe('a curse shows itself', () => {
  it.each([['with the version it loaded', false], ['of an old client, without one', true]])('when a save %s attunes the item', async (_how, blind) => {
    await setSheet([axe(), { name: 'Rope' }]);
    await cursed(0);
    const res = await save([axe({ attuned: true }), { name: 'Rope' }], 'player', blind);
    expect(res.status).toBe(200);
    expect(res.body.character.data.inventory[0]).toEqual(axe({ attuned: true, curse: SHOWN }));
    expect(await inventoryNow()).toEqual([axe({ attuned: true, curse: SHOWN }), { name: 'Rope' }]);
    expect(await list()).toEqual([]);
  });

  it('when it is put on, where that is what it waits for, and not before', async () => {
    await setSheet([axe()]);
    await cursed(0, { ...CURSE, revealOn: 'equip' });
    await save([axe({ attuned: true })]);
    expect((await inventoryNow())[0]).not.toHaveProperty('curse');
    await save([axe({ attuned: true, equipped: true })]);
    expect((await inventoryNow())[0].curse).toEqual(SHOWN);
  });

  it('not on an item attuned already, nor by dm: then only when the DM says so', async () => {
    await setSheet([axe({ attuned: true })]);
    const id = await cursed(0);
    await save([axe({ attuned: true, notes: 'x' })]);
    expect((await inventoryNow())[0]).not.toHaveProperty('curse');
    await setCurse({ secretId: id, curse: { ...CURSE, revealOn: 'dm' } });
    await save([axe()]);
    await save([axe({ attuned: true })]);
    expect((await inventoryNow())[0]).not.toHaveProperty('curse');
    expect((await curses('reveal', { secretId: id, inventoryIndex: 0, expectedName: AXE })).status).toBe(200);
    expect((await inventoryNow())[0].curse).toEqual(SHOWN);
    expect((await curses('reveal', { secretId: id, inventoryIndex: 0, expectedName: AXE })).status).toBe(409);
  });

  it('not on a refused save, whose entry stays', async () => {
    await setSheet([axe(), ring(1), ring(2), ring(3)]);
    await cursed(0);
    expect((await save([axe({ attuned: true }), ring(1), ring(2), ring(3)])).status).toBe(403);
    const stale = await player.agent.put(`/api/characters/${heroId}`).send({ data: sheet([axe({ attuned: true })]), updatedAt: new Date(0).toISOString() });
    expect(stale.status).toBe(409);
    expect(await list()).toHaveLength(1);
  });

  it('not on a row renamed before; the DM picks it', async () => {
    await setSheet([axe()]);
    const id = await cursed(0);
    await save([axe({ name: 'Bessie' })]);
    await save([axe({ name: 'Bessie', attuned: true })]);
    expect(await inventoryNow()).toEqual([axe({ name: 'Bessie', attuned: true })]);
    expect((await list())[0].rows).toEqual([]);
    expect((await curses('reveal', { secretId: id, inventoryIndex: 0, expectedName: 'Bessie' })).status).toBe(200);
    expect((await inventoryNow())[0].curse).toEqual(SHOWN);
  });

  describe('on the sockets', () => {
    let owner: ClientSocket;
    let dm: ClientSocket;
    const heard = { owner: [] as Array<[string, unknown]>, dm: [] as Array<[string, unknown]> };
    const of = (who: 'owner' | 'dm') => heard[who].filter(([event]) => event.startsWith('item.'));
    const settled = async () => { for (const s of [owner, dm]) { await new Promise((done) => { s.once('pong', done); s.emit('ping'); }); } };
    beforeEach(async () => {
      owner = await server.connectAndAuth(await server.loginAs(player.id), campaignId);
      dm = await server.connectAndAuth(await server.loginAs(gm.id), campaignId);
      heard.owner = []; heard.dm = [];
      owner.onAny((event: string, payload: unknown) => heard.owner.push([event, payload]));
      dm.onAny((event: string, payload: unknown) => heard.dm.push([event, payload]));
    });
    afterEach(() => { owner.disconnect(); dm.disconnect(); });

    it('tells the DM and the owner once the save stands', async () => {
      await setSheet([axe()]);
      await cursed(0);
      await save([axe({ attuned: true })]);
      await settled();
      const told = ['item.curse.revealed', { characterId: heroId, characterName: 'Mira', inventoryIndex: 0, name: AXE, curse: SHOWN }];
      expect(of('owner')).toEqual([told]);
      expect(of('dm')).toEqual([['item.secrets.changed', { characterId: heroId }], told, ['item.secrets.changed', { characterId: heroId }]]);
    });

    it('tells the DM alone when the item is renamed and attuned at once', async () => {
      await setSheet([axe()]);
      const id = await cursed(0);
      expect((await save([axe({ name: 'Bessie', attuned: true })])).status).toBe(200);
      await settled();
      expect(of('owner')).toEqual([]);
      expect(of('dm').at(-1)).toEqual(['item.curse.notice', { characterId: heroId, characterName: 'Mira', name: AXE, secretId: id, revealOn: 'attune', why: 'gone' }]);
      expect(await list()).toHaveLength(1);
    });

    it('reveals nothing where two rows could be meant, and tells the DM alone', async () => {
      await setSheet([axe(), axe()]);
      const id = await cursed(1);
      expect((await save([axe(), axe({ attuned: true })])).status).toBe(200);
      await settled();
      expect((await inventoryNow()).some((r) => 'curse' in r)).toBe(false);
      expect(of('owner')).toEqual([]);
      expect(of('dm').at(-1)).toEqual(['item.curse.notice', { characterId: heroId, characterName: 'Mira', name: AXE, secretId: id, revealOn: 'attune', why: 'unclear' }]);
      expect((await setCurse({ inventoryIndex: 0, expectedName: AXE, curse: CURSE })).status).toBe(409);
    });
  });
});

describe('a cursed item laid down', () => {
  let dm: ClientSocket;
  let owner: ClientSocket;
  const notices: unknown[] = [];
  const toOwner: string[] = [];
  const settled = async () => { for (const s of [owner, dm]) await new Promise((done) => { s.once('pong', done); s.emit('ping'); }); };
  beforeEach(async () => {
    owner = await server.connectAndAuth(await server.loginAs(player.id), campaignId);
    dm = await server.connectAndAuth(await server.loginAs(gm.id), campaignId);
    notices.length = 0; toOwner.length = 0;
    dm.on('item.curse.notice', (payload) => notices.push(payload));
    owner.onAny((event: string) => { if (event.startsWith('item.')) toOwner.push(event); });
  });
  afterEach(() => { owner.disconnect(); dm.disconnect(); });

  it('is told to the DM alone while its curse is hidden: taken off, given away or used up', async () => {
    const [worn, other] = [axe({ attuned: true, equipped: true }), { name: 'Rope' }];
    for (const [rows, says] of [
      [[{ ...worn, notes: 'x' }, other], []], [[{ ...worn, attuned: false }, other], []],
      [[{ ...worn, equipped: false }, other], ['laidDown']], [[{ ...worn, quantity: 0 }, other], ['laidDown']], [[other], ['laidDown']], [[{ ...worn, name: 'Bessie' }, other], ['gone']],
    ] as Array<[Row[], string[]]>) {
      await prisma.itemSecret.deleteMany({ where: { characterId: heroId } });
      await setSheet([worn, other]);
      const id = await cursed(0);
      notices.length = 0;
      expect((await save(rows)).status).toBe(200);
      await settled();
      expect(notices).toEqual(says.map((why) => ({ characterId: heroId, characterName: 'Mira', name: AXE, secretId: id, revealOn: 'attune', why })));
    }
    // Neither the DM's own doing nor a curse everyone knows of.
    notices.length = 0;
    await setSheet([worn, other]);
    await save([other], 'gm');
    await setSheet([{ ...worn, curse: SHOWN }]);
    await save([{ ...worn, equipped: false, curse: SHOWN }]);
    await settled();
    expect(notices).toEqual([]);
    expect(toOwner).toEqual([]);
  });
});

describe('a curse the row shows', () => {
  const bound = (more: Row = {}) => axe({ attuned: true, equipped: true, curse: SHOWN, ...more });
  const { curse: _none, ...withoutCurse } = bound();

  it.each([
    ['ends the attunement', [bound({ attuned: false })]], ['sets the quantity 0', [bound({ quantity: 0 })]],
    ['renames it', [bound({ name: 'Bessie' })]], ['deletes it', []],
    ['ends the attunement and names no curse, as an old client does', [{ ...withoutCurse, attuned: false }]],
  ])('refuses a player\'s save that %s, with a version or without, and not the DM\'s', async (_what, rows) => {
    await setSheet([bound()]);
    for (const blind of [false, true]) {
      const res = await save(rows, 'player', blind);
      expect([res.status, res.body.code]).toEqual([403, 'ITEM_CURSED']);
      expect(res.body.message).toContain(AXE);
    }
    expect(await inventoryNow()).toEqual([bound()]);
    expect((await save(rows, 'gm')).status).toBe(200);
  });

  it('holds what it says it holds: the wearing where it binds that', async () => {
    await setSheet([bound()]);
    expect((await save([bound({ equipped: false })])).status).toBe(200);
    const worn = { ...SHOWN, bindsAttunement: false, bindsWearing: true };
    await setSheet([bound({ curse: worn })]);
    expect((await save([bound({ curse: worn, equipped: false })])).status).toBe(403);
    expect((await save([bound({ curse: worn, attuned: false })])).status).toBe(200);
  });

  it('stays through any save of a player, who can write none of their own', async () => {
    await setSheet([bound(), { name: 'Rope' }]);
    for (const row of [withoutCurse, bound({ curse: { ...SHOWN, text: 'Nothing', bindsAttunement: false } }), bound({ curse: { ...SHOWN, lifted: true } })]) {
      expect((await save([row, { name: 'Rope', curse: SHOWN }])).status).toBe(200);
      expect(await inventoryNow()).toEqual([bound(), { name: 'Rope' }]);
    }
  });

  it('stays through a save of the DM that does not name it, and is theirs to change by its route', async () => {
    await setSheet([bound()]);
    expect((await save([withoutCurse], 'gm')).status).toBe(200);
    expect(await inventoryNow()).toEqual([bound()]);
    expect((await setCurse({ inventoryIndex: 0, expectedName: AXE, curse: { ...CURSE, text: 'Worse' } })).body).toMatchObject({ revealed: true, curse: { text: 'Worse' } });
    expect((await curses('remove', { inventoryIndex: 0, expectedName: AXE })).status).toBe(200);
    expect(await inventoryNow()).toEqual([withoutCurse]);
  });

  it('leaves a second, hidden curse on an item of the same name to be changed, removed and revealed', async () => {
    const other = axe({ notes: 'the other' });
    await setSheet([bound(), other]);
    const id = await cursed(1);
    expect((await setCurse({ secretId: id, curse: { ...CURSE, text: 'By entry' } })).body).toMatchObject({ revealed: false, id });
    expect(await cursed(1, { ...CURSE, text: 'By row' })).toBe(id);
    await save([bound(), { ...other, attuned: true }], 'gm');
    expect((await inventoryNow())[1]).not.toHaveProperty('curse');
    expect((await curses('remove', { inventoryIndex: 1, expectedName: AXE })).status).toBe(200);
    expect(await list()).toEqual([]);
    // Where every row shows one, the entry is about none of them.
    await setSheet([axe()]);
    const left = await cursed(0);
    await setSheet([bound()]);
    expect((await setCurse({ secretId: left, curse: CURSE })).status).toBe(409);
    // It can go, all the same.
    expect((await curses('remove', { secretId: left })).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await inventoryNow()).toEqual([bound()]);
  });

  it('does not keep the hidden curse of another item of the same name from showing itself by the player\'s save', async () => {
    // Two copies cannot be attuned at once, so the hidden one waits for being worn.
    await setSheet([bound(), axe()]);
    await cursed(1, { ...CURSE, text: 'The other', revealOn: 'equip' });
    expect((await save([bound(), axe({ equipped: true })])).status).toBe(200);
    expect((await inventoryNow()).map((r) => (r.curse as Row | undefined)?.text)).toEqual([TEXT, 'The other']);
    expect(await list()).toEqual([]);
  });

  it('is judged against the sheet stored now, not the one read when the save came in', async () => {
    await setSheet([axe({ attuned: true })]);
    const id = await cursed(0);
    const both = await Promise.all([curses('reveal', { secretId: id, inventoryIndex: 0, expectedName: AXE }), save([axe()], 'player', true)]);
    const [row] = await inventoryNow();
    // Revealed first, the save was refused; saved first, the curse is on an item no longer attuned.
    expect([both[1].status, row.attuned]).toEqual(both[1].status === 403 ? [403, true] : [200, false]);
    expect(row.curse).toEqual(SHOWN);
  });

  it('lifted, stays on the item, which comes off and can go, and binds again once attuned', async () => {
    await setSheet([bound({ hand: 'main', curse: { ...SHOWN, bindsWearing: true } })]);
    expect((await curses('lift', { inventoryIndex: 0, expectedName: AXE })).status).toBe(200);
    const lifted = axe({ curse: { ...SHOWN, bindsWearing: true, lifted: true } });
    expect(await inventoryNow()).toEqual([lifted]);
    expect((await curses('lift', { inventoryIndex: 0, expectedName: AXE })).status).toBe(409);
    expect((await save([{ ...lifted, notes: 'x' }])).status).toBe(200);
    expect((await save([{ ...lifted, attuned: true }])).status).toBe(200);
    expect((await inventoryNow())[0].curse).toEqual({ ...SHOWN, bindsWearing: true });
    expect((await save([lifted])).status).toBe(403);
  });

  it('attuned by a player as the DM lifts it: either the one or the other came last', async () => {
    await setSheet([bound()]);
    const [lift, attune] = await Promise.all([curses('lift', { inventoryIndex: 0, expectedName: AXE }), save([bound()], 'player', true)]);
    expect([lift.status, attune.status]).toEqual([200, 200]);
    const [row] = await inventoryNow();
    expect((row.curse as Row).lifted === true).toBe(row.attuned === false);
  });

  it('takes no gift onto its row, and goes with a copy of the character, which takes no entry along', async () => {
    const gift = () => gm.agent.post(`${base()}/inventory`).send({ itemId });
    await gift();
    await setCurse({ inventoryIndex: 0, expectedName: AXE, curse: CURSE });
    await save([{ ...(await inventoryNow())[0], attuned: true }]);
    expect((await gift()).body).toMatchObject({ added: true, quantity: 1 });
    await cursed(1);
    const copy = await player.agent.post(`/api/characters/${heroId}/copy`);
    expect(copy.body.character.data.inventory.map((r: Row) => r.curse)).toEqual([SHOWN, undefined]);
    expect(await prisma.itemSecret.count({ where: { characterId: copy.body.character.id } })).toBe(0);
  });

  it('holds nobody outside a campaign, where no DM could lift it', async () => {
    await setSheet([bound()]);
    await prisma.character.update({ where: { id: heroId }, data: { campaignId: null } });
    expect((await save([])).status).toBe(200);
  });
});

describe('a curse and an unidentified item', () => {
  const NAME = 'Slim axe';
  const gift = async (more: Row = {}) => (await gm.agent.post(`${base()}/inventory`).send({ itemId, unidentified: { name: NAME }, curse: CURSE, ...more })).body.secret as { id: string };
  const identify = (id: string, more: Row = {}) => gm.agent.post(`${base()}/item-secrets/${id}/identify`).send({ how: 'dm', inventoryIndex: 0, expectedName: NAME, ...more });

  it('given with it lies with the true item, and shows itself on the visible row, which stays unidentified', async () => {
    const { id } = await gift();
    const [row] = await inventoryNow();
    expect(row).not.toHaveProperty('curse');
    await save([{ ...row, attuned: true }]);
    expect((await inventoryNow())[0]).toMatchObject({ name: NAME, curse: SHOWN });
    const [entry] = await list();
    expect(entry).toMatchObject({ id, kind: 'unidentified' });
    expect(entry.trueRow).not.toHaveProperty('curse');
    // Identified, it keeps the curse and the attunement it holds.
    expect((await identify(id)).body.curse).toEqual({ ...SHOWN, revealed: true });
    expect((await inventoryNow())[0]).toMatchObject({ name: AXE, curse: SHOWN, attuned: true });
  });

  it('identified without the curse keeps it the DM\'s, in an entry of its own, which is not identified again', async () => {
    const { id } = await gift();
    const res = await identify(id);
    expect(res.body.curse).toEqual({ ...CURSE, revealed: false });
    expect((await inventoryNow())[0]).not.toHaveProperty('curse');
    const [entry] = await list();
    expect(entry).toMatchObject({ kind: 'curse', visibleName: AXE, curse: CURSE, rows: [{ inventoryIndex: 0, quantity: 1 }] });
    expect((await identify(entry.id, { expectedName: AXE })).status).toBe(409);
    expect(await list()).toEqual([entry]);
  });

  it('identified with it shows it at once; by default only where the item\'s text says so', async () => {
    await identify((await gift()).id, { curseToo: true });
    expect((await inventoryNow())[0].curse).toEqual(SHOWN);
    const armor = await prisma.itemTemplate.create({ data: { campaignId, name: 'Armor of Vulnerability', kind: 'wondrous' } });
    for (const [how, told] of [['spell', true], ['attuned', true], ['rest', false], ['dm', false]] as const) {
      await setSheet([]);
      const { id } = await gift({ itemId: armor.id });
      expect((await identify(id, { how })).body.curse.revealed).toBe(told);
    }
  });

  it('made of a cursed row takes its curse along; one whose curse is known is refused', async () => {
    await setSheet([axe()]);
    await cursed(0);
    const hide = () => gm.agent.post(`${base()}/inventory`).send({ inventoryIndex: 0, expectedName: AXE, unidentified: { name: NAME } });
    expect((await hide()).status).toBe(200);
    expect(await list()).toEqual([expect.objectContaining({ kind: 'unidentified', trueRow: expect.objectContaining({ name: AXE, curse: CURSE }) })]);
    await setSheet([axe({ curse: SHOWN })]);
    expect((await hide()).status).toBe(400);
  });

  it('gives the item and says so where looking for older entries fails', async () => {
    const find = jest.spyOn(prisma.itemSecret, 'findMany').mockRejectedValueOnce(new Error('gone away'));
    const res = await gm.agent.post(`${base()}/inventory`).send({ itemId });
    find.mockRestore();
    expect([res.status, res.body.added]).toEqual([200, true]);
    expect(res.body).not.toHaveProperty('matchingEntries');
    expect(await inventoryNow()).toHaveLength(1);
  });

  it('left behind by an item that is gone, is named in the answer to a gift it would be taken for', async () => {
    const plain = () => gm.agent.post(`${base()}/inventory`).send({ itemId });
    expect((await plain()).body).not.toHaveProperty('matchingEntries');
    const id = await cursed(0);
    await setSheet([]);
    expect((await plain()).body.matchingEntries).toEqual([{ id, kind: 'curse', visibleName: AXE }]);
  });

  it('is named in the answer to shared loot too, by character, for the rows that are new and each once', async () => {
    const other = await prisma.character.create({ data: { userId: gm.id, campaignId, name: 'Other', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } });
    try {
      const loot = async (items: object[], requestId = randomUUID()) => gm.agent.post(`/api/campaigns/${campaignId}/loot/give`).send({ requestId, gives: [heroId, other.id].map((characterId) => ({ characterId, items })) });
      const given = { status: 200, body: { message: 'Given', characterIds: [heroId, other.id] } };
      await setSheet([axe({ libraryItemId: itemId })]);
      const curse = await cursed(0);
      // More of a row that is there says nothing, as with a single gift.
      const more = await loot([{ itemId }]);
      expect([more.status, more.body]).toEqual([given.status, given.body]);
      await setSheet([]);
      const { id } = await gift({ curse: false });
      await setSheet([]);
      const requestId = randomUUID();
      const items = [{ itemId }, { itemId }, { name: NAME, quantity: 1 }, { name: NAME, quantity: 1 }, { name: 'Rope', quantity: 1 }];
      const matchingEntries = { [heroId]: [{ id: curse, kind: 'curse', visibleName: AXE }, { id, kind: 'unidentified', visibleName: NAME }] };
      expect((await loot(items, requestId)).body).toEqual({ ...given.body, matchingEntries });
      expect((await loot(items, requestId)).body).toEqual({ ...given.body, matchingEntries });

      await setSheet([]);
      const find = jest.spyOn(prisma.itemSecret, 'findMany').mockRejectedValue(new Error('gone away'));
      const res = await loot([{ itemId }]).finally(() => find.mockRestore());
      expect([res.status, res.body]).toEqual([given.status, given.body]);
      expect(await inventoryNow()).toHaveLength(1);
    } finally {
      await prisma.character.delete({ where: { id: other.id } });
    }
  });

  it('a gift with a curse alone is a row of its own, and a malformed curse gives nothing', async () => {
    const give = (curse: unknown) => gm.agent.post(`${base()}/inventory`).send({ itemId, curse });
    await gm.agent.post(`${base()}/inventory`).send({ itemId });
    expect((await give(CURSE)).body).toMatchObject({ added: true, secret: { kind: 'curse', curse: CURSE } });
    expect((await give(null)).status).toBe(400);
    expect(await inventoryNow()).toHaveLength(2);
  });
});

describe('the cursed items of SRD 5.1', () => {
  const NAMES = ['Armor of Vulnerability', 'Berserker Axe', 'Demon Armor', 'Shield of Missile Attraction'] as const;
  const ids: Record<string, string> = {};
  const give = (name: string, more: object = {}) => gm.agent.post(`${base()}/inventory`).send({ itemId: ids[name], ...more });
  const curseGiven = async (name: string, curse?: unknown) => (await give(name, { unidentified: { name: 'Odd thing', ...(curse !== undefined && { curse }) } })).body.secret.trueRow.curse;
  beforeAll(async () => {
    for (const name of NAMES) ids[name] = (await prisma.itemTemplate.create({ data: { campaignId, name, kind: 'wondrous', rarity: 'rare', requiresAttunement: true } })).id;
  });

  it('come unidentified with their own curse: a short text, what it binds and when it shows itself', async () => {
    const own = Object.fromEntries(await Promise.all(NAMES.map(async (name) => [name, await curseGiven(name)] as const)));
    for (const name of NAMES) expect(own[name]).toEqual({ text: expect.stringMatching(/\S/), bindsAttunement: true, bindsWearing: name === 'Demon Armor', revealOn: name === 'Demon Armor' ? 'equip' : 'attune' });
    expect(JSON.stringify(await inventoryNow())).not.toMatch(/curse|axe|armor|shield/i);
  });

  it('take what the DM writes, the rest their own; and none where the DM says so', async () => {
    expect(await curseGiven('Demon Armor', { text: 'It whispers.' })).toEqual({ text: 'It whispers.', bindsAttunement: true, bindsWearing: true, revealOn: 'equip' });
    expect(await curseGiven('Demon Armor', { bindsWearing: false })).toMatchObject({ text: expect.stringContaining('demons'), bindsWearing: false });
    expect(await curseGiven('Demon Armor', false)).toBeUndefined();
    const plain = (curse: object) => gm.agent.post(`${base()}/inventory`).send({ itemId, unidentified: { name: 'Odd axe', curse } });
    expect((await plain({ text: 'Mine' })).body.secret.trueRow.curse).toEqual({ text: 'Mine', bindsAttunement: false, bindsWearing: false, revealOn: 'attune' });
    expect((await plain({ bindsWearing: true })).status).toBe(400);
  });

  it('are known under the name a campaign gave its version too', async () => {
    const base_ = await prisma.itemTemplate.create({ data: { name: 'Armor of Vulnerability', source: `test-${randomUUID()}`, kind: 'wondrous' } });
    const own = await prisma.itemTemplate.create({ data: { campaignId, baseItemId: base_.id, name: 'Old Faithful', kind: 'wondrous' } });
    const send = (more: object) => gm.agent.post(`${base()}/inventory`).send({ itemId: own.id, ...more });
    const refused = await send({});
    expect([refused.status, refused.body.message]).toEqual([400, expect.stringMatching(/^Old Faithful is cursed/)]);
    const { secret } = (await send({ unidentified: { name: 'Odd mail' } })).body;
    expect(secret.trueRow).toMatchObject({ name: 'Old Faithful', curse: { bindsAttunement: true } });
    // And its curse is told by the Identify spell, as that armor's text says.
    const told = await gm.agent.post(`${base()}/item-secrets/${secret.id}/identify`).send({ how: 'spell', inventoryIndex: 0, expectedName: 'Odd mail' });
    expect(told.body.curse.revealed).toBe(true);
    await prisma.itemTemplate.deleteMany({ where: { id: { in: [own.id, base_.id] } } });
  });

  it('take their curse when a row the sheet has is made unidentified, unless one is there or the DM says otherwise', async () => {
    const hide = async (row: Row, curse?: unknown, before?: () => Promise<unknown>) => {
      await prisma.itemSecret.deleteMany({ where: { characterId: heroId } });
      await setSheet([row]);
      await before?.();
      const res = await gm.agent.post(`${base()}/inventory`).send({ inventoryIndex: 0, expectedName: row.name, unidentified: { name: 'Odd thing', ...(curse !== undefined && { curse }) } });
      expect(res.status).toBe(200);
      return res.body.secret.trueRow.curse;
    };
    const demon = { name: 'Demon Armor (Plate)' };
    expect(await hide(demon)).toMatchObject({ bindsWearing: true, revealOn: 'equip' });
    expect(await hide({ name: 'My mail', libraryItemId: ids['Demon Armor'] })).toMatchObject({ bindsWearing: true });
    expect(await hide(demon, false)).toBeUndefined();
    expect(await hide(demon, { text: 'Mine' })).toMatchObject({ text: 'Mine', bindsWearing: true });
    expect(await hide(demon, undefined, () => cursed(0, CURSE, demon.name))).toEqual(CURSE);
    expect(await list()).toHaveLength(1);
    expect(await hide(axe())).toBeUndefined();
  });

  it('are refused without unidentified, which the answer names', async () => {
    for (const more of [{}, { curse: CURSE }]) {
      const res = await give('Berserker Axe', more);
      expect([res.status, res.body.message]).toEqual([400, expect.stringContaining('unidentified')]);
    }
    // Among other loot too, of which then nothing is given.
    const loot = await gm.agent.post(`/api/campaigns/${campaignId}/loot/give`).send({ requestId: randomUUID(), gives: [{ characterId: heroId, coins: { gp: 5 }, items: [{ itemId }, { itemId: ids['Berserker Axe'] }] }] });
    expect([loot.status, loot.body.message]).toEqual([400, expect.stringContaining('Berserker Axe is cursed')]);
    expect(await inventoryNow()).toEqual([]);
  });
});

describe('the death of a character attuned to something', () => {
  let dm: ClientSocket;
  let owner: ClientSocket;
  const died: unknown[] = [];
  const heardByOwner: string[] = [];
  const settled = async () => { for (const s of [owner, dm]) await new Promise((done) => { s.once('pong', done); s.emit('ping'); }); };
  const dying = (more: Row = {}) => ({ ...sheet([axe({ attuned: true }), ring(1), { name: 'Rope' }]), hp: { maximum: 10, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 2 }, ...more });
  const store = (data: Row) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(data) } });
  const put = async (data: Row) => { expect((await player.agent.put(`/api/characters/${heroId}`).send({ data })).status).toBe(200); await settled(); };
  const failures = async () => ((await hero()).data as { deathSaves: { failures: number } }).deathSaves.failures;
  const until = async (check: () => boolean | Promise<boolean>) => { for (let i = 0; i < 100 && !(await check()); i++) await new Promise((r) => setTimeout(r, 50)); };
  beforeEach(async () => {
    owner = await server.connectAndAuth(await server.loginAs(player.id), campaignId);
    dm = await server.connectAndAuth(await server.loginAs(gm.id), campaignId);
    died.length = 0; heardByOwner.length = 0;
    dm.on('character.died', (payload) => died.push(payload));
    owner.onAny((event: string) => heardByOwner.push(event));
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'auto' } } });
  });
  afterEach(() => {
    expect(heardByOwner).not.toContain('character.died');
    owner.disconnect(); dm.disconnect();
  });

  it('is told to the DM alone, once, when a save of the sheet brings it, and changes nothing', async () => {
    await store(dying());
    await put(dying({ notes: 'x' }));
    expect(died).toEqual([]);
    await put(dying({ deathSaves: { successes: 0, failures: 3 } }));
    await put(dying({ deathSaves: { successes: 0, failures: 3 }, notes: 'x' }));
    expect(died).toEqual([{ characterId: heroId, attuned: 2 }]);
    expect((await inventoryNow()).map((r) => r.attuned)).toEqual([true, true, undefined]);
    died.length = 0;
    await store({ ...dying(), inventory: [{ name: 'Rope' }] });
    await put({ ...dying({ exhaustionLevel: 6 }), inventory: [{ name: 'Rope' }] });
    expect(died).toEqual([]);
    await store(dying());
    await put(dying({ exhaustionLevel: 6 }));
    expect(died).toHaveLength(1);
  });

  it('is told when damage at 0 hit points brings it', async () => {
    await store(dying());
    dm.emit('character.hp.update', { characterId: heroId, delta: -3 });
    await until(() => died.length > 0);
    expect(await failures()).toBe(3);
    expect(died).toEqual([{ characterId: heroId, attuned: 2 }]);
  });

  it('is told when a death save brings it', async () => {
    await store(dying());
    owner.emit('deathSave.roll', { characterId: heroId, result: 5 });
    await until(async () => (await failures()) === 3 && died.length > 0);
    expect(died).toEqual([{ characterId: heroId, attuned: 2 }]);

    // Where the DM confirms death saves, once they have.
    died.length = 0;
    await store(dying());
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'suggest' } } });
    const proposed = waitForEvent<{ proposals: Array<{ id: string }> }>(dm, 'deathSave.proposals');
    owner.emit('deathSave.roll', { characterId: heroId, result: 5 });
    const { proposals } = await proposed;
    expect(died).toEqual([]);
    dm.emit('deathSave.accept', { characterId: heroId, proposalId: proposals[0].id });
    await until(() => died.length > 0);
    expect(died).toEqual([{ characterId: heroId, attuned: 2 }]);
  });
});
