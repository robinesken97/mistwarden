// Added for Mistwarden on 2027-01-01.
/**
 * The card each player gets for the DM's rest (services/restOffers.ts), over the real routes and sockets: who is sent one,
 * who may answer, that one card is one rest however it is taken, and what the log says.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupCampaigns, cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { clearRestOffers, NO_REST_OFFERED, OFFER_TTL_MS, openRestOffers, type RestOffer } from '../../services/restOffers';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

const app = createTestApp();
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, aldra: string, brannoc: string, guard: string;

type Body = Record<string, unknown>;
/** Three first level slots spent, or none. */
const spells = (expended: number) => ({ ability: 'intelligence', spells: [], slots: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((level) => [level, level === 1 ? { total: 4, expended } : { total: 0, expended: 0 }])) });
const sheet = (more: Body = {}): Body => ({
  characterName: 'Aldra', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, spellcasting: spells(3), ...more,
});
type Ack = { ok: boolean; error?: string; anyway?: true; offered?: number };
const call = (who: Who, event: string, payload: Body) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Ack>;
const pass = (payload: Body) => call('gm', 'time.pass', payload);
/** What a socket has heard, once everything sent before this call has arrived. */
const told = async (who: Who, event: string) => { await call(who, 'rest.decline', {}); return heard[who].filter(([e]) => e === event).map(([, p]) => p as RestOffer); };
const cardOf = async (who: Who) => (await told(who, 'rest.offer')).at(-1)!;
const lines = async () => (await prisma.message.findMany({ where: { campaignId, type: 'SYSTEM' }, orderBy: { createdAt: 'asc' } })).map((m) => m.content);
/** A rest as the sheet saves it. */
const save = async (who: Who, id: string, more: Body) => {
  const { character } = (await agents[who].get(`/api/characters/${id}`)).body;
  return () => agents[who].put(`/api/characters/${id}`).send({ data: { ...character.data, spellcasting: spells(0) }, updatedAt: character.updatedAt, ...more });
};
const rest = async (who: Who, id: string, more: Body) => (await save(who, id, more))();

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `rests-${who}-${run}@test.mistwarden.local`, displayName: `Rests ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Rests ${run}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  const character = async (who: Who, name: string, npc?: boolean) => (await prisma.character.create({ data: { userId: ids[who], campaignId, name, npc, gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  aldra = await character('alice', 'Aldra');
  brannoc = await character('bob', 'Brannoc');
  guard = await character('gm', 'Guard', true);
  await prisma.campaignMembership.createMany({ data: WHO.map((who) => ({ userId: ids[who], campaignId, role: who === 'gm' ? 'GM' as const : 'PLAYER' as const, characterIds: [] })) });
  server = await createWsTestServer();
  for (const who of WHO) {
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: ids[who] } })).email, password: TEST_PASSWORD })).status).toBe(200);
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => heard[who].push([event, payload]));
  }
});

beforeEach(async () => {
  clearRestOffers();
  for (const id of [aldra, brannoc, guard]) await prisma.character.update({ where: { id }, data: { data: toJson(sheet()) } });
  for (const who of WHO) await told(who, '');
  await prisma.message.deleteMany({ where: { campaignId } });
  for (const who of WHO) heard[who] = [];
});

afterAll(async () => {
  clearRestOffers();
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
});

describe('the DM\'s rest', () => {
  it.each(['short', 'long'] as const)('sends each player the card of their own character (%s), and writes no sheet', async (kind) => {
    expect(await pass({ rest: kind })).toMatchObject({ ok: true, offered: 2 });
    expect(await told('alice', 'rest.offer')).toEqual([{ offerId: expect.any(String), characterId: aldra, name: 'Aldra', rest: kind }]);
    expect((await told('bob', 'rest.offer')).map((o) => o.characterId)).toEqual([brannoc]);
    expect(await told('gm', 'rest.offer')).toEqual([]);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: aldra } })).data).toEqual(sheet());
    expect(await lines()).toEqual([]);
  });

  it('offers nothing for plain time', async () => {
    const answer = await pass({ minutes: 10 });
    expect(answer.ok).toBe(true);
    expect(answer).not.toHaveProperty('offered');
    expect(await told('alice', 'rest.offer')).toEqual([]);
  });

  it('sends the open cards again after a reload, and none that is too old', async () => {
    await pass({ rest: 'long' });
    heard.alice = [];
    sockets.alice.emit('reactions.request_state');
    await new Promise((r) => setTimeout(r, 300));
    expect(await told('alice', 'rest.offer')).toMatchObject([{ characterId: aldra, rest: 'long' }]);
    const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + OFFER_TTL_MS + 1000);
    try { expect(await openRestOffers(campaignId, 'PLAYER', ids.alice)).toEqual([]); } finally { later.mockRestore(); }
  });
});

describe('taking the rest', () => {
  it('saves it, closes the card and says who rested in the log', async () => {
    await pass({ rest: 'long' });
    const { offerId } = await cardOf('alice');
    expect((await rest('alice', aldra, { rest: 'long', restOffer: offerId })).status).toBe(200);
    expect(await told('alice', 'rest.over')).toEqual([{ offerId, characterId: aldra }]);
    expect(await told('bob', 'rest.over')).toEqual([]);
    expect(await lines()).toEqual(['Aldra took a long rest.']);
  });

  it('counts a card once: twice at the same moment, and again later', async () => {
    await pass({ rest: 'long' });
    const { offerId } = await cardOf('alice');
    const take = await save('alice', aldra, { rest: 'long', restOffer: offerId });
    const both = (await Promise.all([take(), take()])).map((r) => r.status).sort();
    expect(both[0]).toBe(200);
    expect([409, 410]).toContain(both[1]);
    // What a client does with the 409: the sheet as stored now, the same card.
    const again = await rest('alice', aldra, { rest: 'long', restOffer: offerId });
    expect([again.status, again.body.code]).toEqual([410, 'REST_TAKEN']);
    expect(await lines()).toEqual(['Aldra took a long rest.']);
  });

  it('counts once over a server restart between the save and its answer; one not taken before it is over', async () => {
    await pass({ rest: 'long' });
    const [alice, bob] = [await cardOf('alice'), await cardOf('bob')];
    expect((await rest('alice', aldra, { rest: 'long', restOffer: alice.offerId })).status).toBe(200);
    // All a restart leaves: what is stored.
    clearRestOffers();
    const again = await rest('alice', aldra, { rest: 'long', restOffer: alice.offerId });
    expect([again.status, again.body.code]).toEqual([410, 'REST_TAKEN']);
    const open = await rest('bob', brannoc, { rest: 'long', restOffer: bob.offerId });
    expect([open.status, open.body.code]).toEqual([410, 'REST_NOT_OFFERED']);
    expect(await lines()).toEqual(['Aldra took a long rest.']);
    expect(JSON.stringify([again.body, (await agents.alice.get(`/api/characters/${aldra}`)).body])).not.toContain(alice.offerId);
  });

  it('is still open after a save that failed at its very end', async () => {
    await pass({ rest: 'long' });
    const { offerId } = await cardOf('alice');
    const name = `fail_${randomUUID().replaceAll('-', '')}`;
    await prisma.$executeRawUnsafe(`CREATE FUNCTION ${name}() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'the save cannot be finished'; END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER ${name} AFTER INSERT ON "RestCardTaken" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."characterId" = '${aldra}') EXECUTE FUNCTION ${name}()`);
    try {
      expect((await rest('alice', aldra, { rest: 'long', restOffer: offerId })).status).toBe(500);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER ${name} ON "RestCardTaken"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION ${name}()`);
    }
    expect(await told('alice', 'rest.over')).toEqual([]);
    expect((await rest('alice', aldra, { rest: 'long', restOffer: offerId })).status).toBe(200);
    expect(await lines()).toEqual(['Aldra took a long rest.']);
  });

  it('closes the card when the sheet\'s own button takes the rest', async () => {
    await pass({ rest: 'short' });
    const { offerId } = await cardOf('alice');
    expect((await rest('alice', aldra, { rest: 'short' })).status).toBe(200);
    expect(await told('alice', 'rest.over')).toEqual([{ offerId, characterId: aldra }]);
    expect((await rest('alice', aldra, { rest: 'short', restOffer: offerId })).status).toBe(410);
  });

  it('sends no card for a rest the sheet took just before, until time passes', async () => {
    expect((await rest('alice', aldra, { rest: 'long' })).status).toBe(200);
    expect(await pass({ rest: 'long' })).toMatchObject({ ok: true, offered: 1 });
    expect(await told('alice', 'rest.offer')).toEqual([]);
    expect(await pass({ rest: 'short' })).toMatchObject({ ok: true, offered: 2 });
  });

  it('is for its own character, and for the rest the DM passed', async () => {
    await pass({ rest: 'short' });
    const [alice, bob] = [await cardOf('alice'), await cardOf('bob')];
    expect((await rest('alice', brannoc, { rest: 'short', restOffer: bob.offerId })).status).toBe(403);
    expect((await rest('alice', aldra, { rest: 'short', restOffer: bob.offerId })).status).toBe(410);
    expect((await rest('alice', aldra, { rest: 'long', restOffer: alice.offerId })).status).toBe(410);
    expect((await agents.alice.put(`/api/characters/${aldra}`).send({ data: sheet(), rest: 'short', restOffer: alice.offerId })).status).toBe(400);
    expect(await lines()).toEqual([]);
  });

  it('is no second long rest to warn of where the DM passed it', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { longRestLimit: true } } });
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet({ longRest: { minutes: 60, passed: true } })) } });
    expect(await pass({ rest: 'long', anyway: true })).toMatchObject({ ok: true });
    const { offerId } = await cardOf('alice');
    const { character } = (await agents.alice.get(`/api/characters/${aldra}`)).body;
    expect((await agents.alice.put(`/api/characters/${aldra}`).send({ data: { ...character.data, longRest: { minutes: 0 } }, updatedAt: character.updatedAt, rest: 'long', restOffer: offerId })).status).toBe(200);
    expect(await told('gm', 'effect.hook')).toEqual([]);
  });

  it('of an NPC sheet is not said in the log', async () => {
    expect((await rest('gm', guard, { rest: 'long' })).status).toBe(200);
    expect(await lines()).toEqual([]);
  });
});

describe('who gets a card', () => {
  const extra: string[] = [];
  const another = async (name: string, more: Body = {}) => { const { id } = await prisma.character.create({ data: { userId: ids.alice, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(more)) } }); extra.push(id); return id; };
  const onMap = async (...tokens: object[]) => {
    const map = await prisma.map.create({ data: { campaignId, name: 'Camp', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson(tokens) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
  };
  const tok = (id: string, characterId: string, more: object = {}) => ({ id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: ids.alice, characterId, type: 'player', ...more });
  const carded = async () => { await pass({ rest: 'long' }); return (await told('alice', 'rest.offer')).map((o) => o.characterId).sort(); };
  afterEach(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { campaignId } });
    await prisma.character.deleteMany({ where: { id: { in: extra.splice(0) } } });
  });

  it('every one of a player\'s on the map, and none beside it', async () => {
    const mira = await another('Mira');
    await another('Left at home');
    await onMap(tok('a', aldra), tok('m', mira));
    expect(await carded()).toEqual([aldra, mira].sort());
  });

  it('with none on the map, the one changed last; a token the player is not sent counts as none', async () => {
    const mira = await another('Mira');
    await onMap(tok('a', aldra, { visible: false }), tok('m', mira));
    expect(await carded()).toEqual([mira]);
    heard.alice = [];
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.character.update({ where: { id: aldra }, data: { name: 'Aldra' } });
    expect(await carded()).toEqual([aldra]);
  });

  it('with none on the map, the one played last, not the one whose long rest the passing time counted on last', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { longRestLimit: true } } });
    try {
      const rested = await another('Rested', { longRest: { minutes: 0 } });
      const mira = await another('Mira');
      // Both can be made within one millisecond, and then neither was played last.
      await prisma.character.update({ where: { id: rested }, data: { updatedAt: new Date(Date.now() - 1000) } });
      expect(await pass({ minutes: 60 })).toMatchObject({ ok: true });
      expect(((await prisma.character.findUniqueOrThrow({ where: { id: rested } })).data as Body).longRest).toMatchObject({ minutes: 60 });
      expect(await pass({ rest: 'short' })).toMatchObject({ ok: true });
      expect((await told('alice', 'rest.offer')).map((o) => o.characterId)).toEqual([mira]);
      // Played again since, it is the one.
      heard.alice = [];
      await prisma.character.update({ where: { id: rested }, data: { name: 'Rested' } });
      expect(await pass({ rest: 'short' })).toMatchObject({ ok: true });
      expect((await told('alice', 'rest.offer')).map((o) => o.characterId)).toEqual([rested]);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    }
  });

  it('nobody dead', async () => {
    await prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet({ hp: { maximum: 30, current: 0, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } })) } });
    expect(await carded()).toEqual([]);
  });
});

describe('the hit points of a long rest', () => {
  const hpNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: aldra } })).data as { hp: { current: number; form?: { current: number } } }).hp;
  const hurt = (more: Body = {}) => prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet({ hp: { maximum: 30, current: 7, temporary: 0, ...more } })) } });
  const aid = { name: 'Aid', source: { kind: 'spell', name: 'Aid' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }], duration: { until: 'manual' } };
  afterEach(async () => {
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
  });

  it('are filled in the one save, to the maximum only the server knows', async () => {
    await hurt();
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aldra, hidden: true, effect: toJson(aid) } });
    expect((await rest('alice', aldra, { rest: 'long', healHitPoints: true })).status).toBe(200);
    expect((await hpNow()).current).toBe(35);
  });

  it('are left as saved for a short rest, under slow healing, and where nothing asks', async () => {
    for (const more of [{ rest: 'short', healHitPoints: true }, { rest: 'long' }]) {
      await hurt();
      expect((await rest('alice', aldra, more)).status).toBe(200);
      expect((await hpNow()).current).toBe(7);
    }
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { longRestHealing: 'slow' } } });
    expect((await rest('alice', aldra, { rest: 'long', healHitPoints: true })).status).toBe(200);
    expect((await hpNow()).current).toBe(7);
  });

  it('are not a player\'s at 0 hit points', async () => {
    await hurt({ current: 0 });
    expect((await rest('alice', aldra, { rest: 'long', healHitPoints: true })).status).toBe(200);
    expect((await hpNow()).current).toBe(0);
  });

  it('fill a form\'s too', async () => {
    await hurt({ form: { creatureId: 'wolf', name: 'Wolf', current: 3, maximum: 11, source: { kind: 'spell', name: 'Polymorph' }, mind: 'own', startedAt: '2027-01-01T00:00:00.000Z', looks: [] } });
    expect((await rest('alice', aldra, { rest: 'long', healHitPoints: true })).status).toBe(200);
    expect((await hpNow()).form?.current).toBe(11);
  });
});

describe('Not now', () => {
  it('closes the card, and the sheet can still rest', async () => {
    await pass({ rest: 'long' });
    const { offerId } = await cardOf('alice');
    expect(await call('alice', 'rest.decline', { offerId })).toEqual({ ok: true });
    expect(await told('alice', 'rest.over')).toEqual([{ offerId, characterId: aldra }]);
    expect(await openRestOffers(campaignId, 'PLAYER', ids.alice)).toEqual([]);
    expect(await lines()).toEqual([]);
    expect((await rest('alice', aldra, { rest: 'long' })).status).toBe(200);
  });

  it('is refused in the same words for another player\'s card and for none', async () => {
    await pass({ rest: 'long' });
    const { offerId } = await cardOf('bob');
    for (const id of [offerId, randomUUID()]) expect(await call('alice', 'rest.decline', { offerId: id })).toEqual({ ok: false, error: NO_REST_OFFERED });
    expect(await openRestOffers(campaignId, 'PLAYER', ids.bob)).toHaveLength(1);
  });
});
