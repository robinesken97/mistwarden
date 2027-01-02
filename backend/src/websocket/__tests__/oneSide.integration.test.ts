// Added for Mistwarden on 2026-12-26.
/**
 * Whose side a creature is on, one answer everywhere (services/sides.ts), over real sockets and routes, with the tokens the app places:
 * every sheet's is a player's kind of token, a villain's too, with no disposition and nobody controlling it.
 *
 * - Which sheets are a player's character: by the mark, and one without it by its owner.
 * - Opportunity attacks and Pack Tactics count a villain with a sheet as the foe it is.
 * - A villain's summons are hostile whatever the request says.
 * - A change of disposition, of controller or of the sheet's mark changes who an aura reaches at once.
 * - An attack turned on an obscured creature is rolled as it looks: its state shows in neither the d20 nor a critical hit.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { readTokens, toJson } from '../../utils/prisma-json';
import { syncZones } from '../../services/areaZones';
import { clearOffers, opportunityAttacksAfterMove, type ReactionOffer } from '../../services/reactions';
import { characterSheets, sidesOf } from '../../services/sides';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState, setState } from '../initiativeState';
import type { Token } from '../shared';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `oneside-${name}-${runId}@test.mistwarden.local`;
let server: WsTestServer;
let [gm, player] = [] as unknown as [ClientSocket, ClientSocket];
let http: ReturnType<typeof request.agent>;
let [gmId, playerId, otherId, campaignId, mapId, heroId, friendId, villainId, skeletonId] = Array<string>(9).fill('');
const events: CombatEvent[] = [];
const offers: ReactionOffer[] = [];
const heard: string[] = [];
const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const sheet = (extra: Extra = {}) => ({ ...blank, race: 'Human', class: 'Fighter', level: 5, classes: [{ name: 'Fighter', level: 5 }], proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 }, armorClass: 14, acMode: 'manual', ...extra });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
/** As the app places a sheet (frontend utils/characterTokenDrag.ts), nobody controlling it. */
const placed = (id: string, characterId: string, x: number, extra: Extra = {}) => tok(id, x, { type: 'player', characterId, hp: null, ...extra });
const hero = (x: number) => placed('hero', heroId, x, { controlledBy: playerId });
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 90, max: 90, temp: 0 }, statBlock: { ac: 10, creatureType: 'Medium beast' }, ...extra });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const fight = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null })) } as never);
const call = (socket: ClientSocket, event: string, payload: unknown) => socket.timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string }>;
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(value) } });
const mark = (npc: boolean | null, id = villainId) => prisma.character.update({ where: { id }, data: { npc } });
async function eventually<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: email('gm') }), await createTestUser({ email: email('p') })];
  [gmId, playerId, otherId] = [g.id, p.id, (await createTestUser({ email: email('o') })).id];
  http = request.agent(app);
  expect((await http.post('/api/auth/login').send({ email: g.email, password: TEST_PASSWORD })).status).toBe(200);
  campaignId = (await prisma.campaign.create({ data: { name: `One side ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const make = async (userId: string, name: string, npc: boolean) => (await prisma.character.create({ data: { userId, campaignId, name, npc, gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  [heroId, friendId, villainId] = [await make(playerId, 'Vela', false), await make(playerId, 'Tam', false), await make(gmId, 'Vhar', true)];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [villainId] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId, friendId] }, { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  skeletonId = (await prisma.creatureTemplate.create({ data: { campaignId, name: 'Skeleton', createdById: gmId, challengeRating: '1/4', creatureType: 'undead', statBlock: toJson({ ac: 13, hpMax: 13 }) } as never })).id;
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => { events.push(e); });
  gm.on('reaction.offer', (o: ReactionOffer) => { offers.push(o); });
  player.onAny((event: string, payload: unknown) => { heard.push(JSON.stringify([event, payload])); });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await mark(true);
  for (const list of [events, offers, heard]) list.length = 0;
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId, otherId]);
});

describe('which sheets are a player\'s character', () => {
  const side = async (characterId: string, extra: Extra = {}) => (await sidesOf(campaignId, [placed('t', characterId, 1, extra) as unknown as Token])).get('t');

  it('by the mark, and one without it by its owner', async () => {
    expect([await side(villainId), await side(friendId)]).toEqual(['hostile', 'party']);
    await mark(null);
    await mark(null, friendId);
    expect([await side(villainId), await side(friendId)]).toEqual(['hostile', 'party']);
    expect(await characterSheets(campaignId, [{ id: villainId, userId: gmId }, { id: friendId, userId: playerId }])).toEqual(new Set([friendId]));
    await mark(false, friendId);
  });

  it('a character of the DM\'s own is one where it is made or marked so, and friendly it is on the party\'s side as it is', async () => {
    const put = await http.put(`/api/characters/${villainId}`).send({ npc: false });
    expect(put.status).toBe(200);
    expect(await side(villainId)).toBe('party');
    await mark(true);
    expect(await side(villainId, { disposition: 'friendly' })).toBe('party');
    const made = await http.post('/api/characters').send({ name: 'Own', campaignId, gameSystem: 'FIFTH_EDITION', npc: false, data: sheet() });
    expect(made.status).toBe(201);
    expect(await side(made.body.character.id)).toBe('party');
  });

  it('a sheet that is not in the campaign is nobody\'s character', async () => {
    expect(await side(randomUUID())).toBe('hostile');
  });

  it('the DM\'s campaign says which are, a player\'s does not', async () => {
    const own = (await http.get(`/api/campaigns/${campaignId}`)).body.campaign.characters as Array<{ id: string; npc?: boolean }>;
    expect(own.filter((c) => [villainId, heroId].includes(c.id)).map((c) => [c.id === villainId, c.npc]).sort()).toEqual([[false, false], [true, true]]);
    const theirs = request.agent(app);
    await theirs.post('/api/auth/login').send({ email: email('p'), password: TEST_PASSWORD });
    const text = JSON.stringify((await theirs.get(`/api/campaigns/${campaignId}`)).body);
    expect(text).toContain(heroId);
    expect(text).not.toMatch(new RegExp(`"npc"|${villainId}`));
  });
});

describe('a villain with a sheet, as the app places it', () => {
  it('is offered an opportunity attack as a hero leaves its reach, and a hero\'s friend is not', async () => {
    await automation({ opportunityAttacks: 'suggest' });
    await place(hero(4), placed('vhar', villainId, 1), placed('tam', friendId, 1, { position: { x: 1, y: 2 } }));
    fight('hero', 'vhar', 'tam');
    expect(await opportunityAttacksAfterMove(server.io, { campaignId, mapId, tokenId: 'hero', from: { x: 2, y: 1 }, to: { x: 4, y: 1 }, byUserId: playerId, kind: 'move' } as never)).toBe(1);
    expect((await eventually(() => offers, (o) => o.length > 0)).map((o) => o.reactorTokenId)).toEqual(['vhar']);
  });

  it('an object neither offers one as it is dragged away nor takes one, whatever its disposition', async () => {
    await automation({ opportunityAttacks: 'suggest' });
    const leaves = (id: string) => opportunityAttacksAfterMove(server.io, { campaignId, mapId, tokenId: id, from: { x: 2, y: 1 }, to: { x: 4, y: 1 }, byUserId: gmId, kind: 'move' } as never);
    for (const disposition of [null, 'hostile']) {
      const crate = (x: number) => tok('crate', x, { type: 'object', disposition });
      await place(hero(1), crate(4));
      fight('hero', 'crate');
      expect([disposition, await leaves('crate')]).toEqual([disposition, 0]);
      await place(hero(4), crate(1));
      expect([disposition, await leaves('hero')]).toEqual([disposition, 0]);
    }
    // A creature in the crate's place is offered on.
    await place(hero(1), foe('crate', 4));
    expect(await leaves('crate')).toBe(1);
  });

  it('is an ally to Pack Tactics, and a hero beside the target is none', async () => {
    await automation({ effects: 'auto', attackDamage: 'suggest' });
    const wolf = foe('wolf', 3, { statBlock: { ac: 13, creatureType: 'Medium beast', traits: [{ name: 'Pack Tactics', description: 'The wolf has advantage on an attack roll against a creature if at least one of the wolf\'s allies is within 5 feet of the creature and the ally isn\'t incapacitated.' }] } });
    const mode = async (beside: Extra) => {
      await place(hero(2), wolf, beside);
      const { eventId } = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'wolf', targetTokenId: 'hero', roll: { expression: '1d20+4' } });
      return (await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.roll))!.roll!.mode;
    };
    expect(await mode(placed('vhar', villainId, 1))).toBe('advantage');
    expect(await mode(placed('tam', friendId, 1))).toBeUndefined();
  });

  it('summons hostile creatures, whatever the request says; a friend\'s are friendly', async () => {
    const raise = async (casterCharacterId: string, casterTokenId: string | null) => {
      await place(placed('vhar', villainId, 1), placed('tam', friendId, 5));
      const res = await http.post(`/api/campaigns/${campaignId}/maps/${mapId}/summons`).send({
        casterCharacterId, casterTokenId, spell: 'Animate Dead', slotLevel: 3, option: 0,
        tokens: [{ name: 'Skeleton', imageUrl: '', position: { x: 2, y: 1 }, size: { width: 1, height: 1 }, type: 'npc', disposition: 'friendly', showHpBar: true, hp: { current: 13, max: 13, temp: 0 }, creatureTemplateId: skeletonId }],
      });
      expect(res.body.message ?? res.status).not.toMatch?.(/required/);
      const made = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.name === 'Skeleton');
      return [made?.disposition, made?.showHpBar];
    };
    expect(await raise(villainId, 'vhar')).toEqual(['hostile', false]);
    expect(await raise(villainId, null)).toEqual(['hostile', false]);
    expect(await raise(friendId, 'tam')).toEqual(['friendly', true]);
  });
});

describe('a changed side', () => {
  const inAura = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).flatMap((r) => r.targetTokenId ?? (r.targetCharacterId === villainId ? 'vhar' : r.targetCharacterId === heroId ? 'hero' : 'tam')).sort();
  const change = async (id: string, body: Extra) => expect((await http.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send(body)).status).toBe(200);
  beforeEach(async () => {
    await automation({ effects: 'auto' });
    await place(hero(4), placed('vhar', villainId, 3), foe('orc', 5));
    await prisma.mapArea.create({ data: { mapId, kind: 'area', shape: 'sphere', anchorX: 225, anchorY: 425, angle: 0, sizeFt: 30, exact: true, followTokenId: 'hero', effect: 'protection', label: 'Aura of Protection', element: 'none', authorId: gmId, audience: 'ALL' } as never });
    await syncZones(server.io, campaignId, mapId);
    expect(await inAura()).toEqual(['hero']);
  });

  it('by its disposition or its controller is in the aura, or out of it, at once', async () => {
    await change('orc', { disposition: 'friendly' });
    expect(await inAura()).toEqual(['hero', 'orc']);
    await change('orc', { disposition: 'neutral' });
    expect(await inAura()).toEqual(['hero']);
    await change('orc', { controlledBy: playerId });
    expect(await inAura()).toEqual(['hero', 'orc']);
    await change('orc', { controlledBy: null });
    expect(await inAura()).toEqual(['hero']);
  });

  it('by the role of its player, or as that member is removed', async () => {
    const role = async (to: string) => expect((await http.put(`/api/campaigns/${campaignId}/members/${otherId}/role`).send({ role: to })).status).toBe(200);
    await change('orc', { controlledBy: otherId });
    expect(await inAura()).toEqual(['hero', 'orc']);
    await role('SPECTATOR');
    expect(await inAura()).toEqual(['hero']);
    await role('PLAYER');
    expect(await inAura()).toEqual(['hero', 'orc']);
    try {
      expect((await http.delete(`/api/campaigns/${campaignId}/members/${otherId}`)).status).toBe(200);
      expect(await inAura()).toEqual(['hero']);
    } finally {
      await prisma.campaignMembership.create({ data: { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] } });
    }
  });

  it('by the mark of its sheet too', async () => {
    expect((await http.put(`/api/characters/${villainId}`).send({ npc: false })).status).toBe(200);
    expect(await inAura()).toEqual(['hero', 'vhar']);
    expect((await http.put(`/api/characters/${villainId}`).send({ npc: true })).status).toBe(200);
    expect(await inAura()).toEqual(['hero']);
  });
});

describe('an attack turned on an obscured creature (Stand Against the Tide)', () => {
  let dice: jest.SpyInstance | undefined;
  afterEach(() => { dice?.mockRestore(); });
  const hunter = () => sheet({ classes: [{ name: 'Ranger', level: 15, subclass: 'Hunter' }], armorClass: 60, acMode: 'manual', featuresAndTraits: [{ name: "Superior Hunter's Defense: Stand Against the Tide", description: '' }] });
  const turned = async (ogre: Extra, expression: string) => {
    clearState(campaignId);
    for (const list of [events, offers]) list.length = 0;
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(hunter()) } });
    await place(hero(1), foe('orc', 2), foe('ogre', 3, ogre));
    fight('orc', 'hero', 'ogre');
    dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    const { eventId } = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', roll: { expression, own: {} }, weapon: { name: 'Greataxe' }, weaponAttack: { range: 5, properties: [] }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } });
    const card = (await eventually(() => offers.find((o) => o.eventId === eventId), Boolean))!;
    expect(await call(player, 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: true });
    const again = (await eventually(() => events.filter((e) => e.targets[0]?.creature.tokenId === 'ogre').at(-1), (e) => !!e?.roll && e.stage === 'applied'))!;
    dice.mockRestore();
    return { mode: again.roll!.mode, critical: again.targets[0].critical };
  };

  it('is rolled as it looks: its conditions are in neither the d20 nor a critical hit', async () => {
    await automation({ effects: 'auto', attackDamage: 'auto', reactions: 'auto' });
    const held = { conditions: ['Paralyzed'] };
    expect(await turned(held, '1d20+20')).toEqual({ mode: 'advantage', critical: true });
    // The hunter's player alone was shown who it is; the roll is the whole table's.
    expect(await turned({ ...held, obscured: true, revealedTo: [playerId] }, '1d20+20')).toEqual({ mode: undefined, critical: undefined });
  });

  it('of a player: another player\'s obscured creature beside the new target changes no roll', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'auto' }, rules: { flanking: true } } });
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet()) } });
    await prisma.character.update({ where: { id: villainId }, data: { data: toJson(hunter()) } });
    // The hero misses the villain, a hunter, who turns the blow on the ogre; the familiar stands behind the ogre.
    const mode = async (familiar: Extra) => {
      clearState(campaignId);
      for (const list of [events, offers]) list.length = 0;
      await place(hero(2), placed('vhar', villainId, 1), foe('ogre', 3), tok('familiar', 4, { controlledBy: otherId, hp: { current: 5, max: 5, temp: 0 }, ...familiar }));
      fight('hero', 'vhar', 'ogre');
      dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
      const { eventId } = await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'vhar', roll: { expression: '1d20+20', own: {} }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5, properties: [] } });
      const card = (await eventually(() => offers.find((o) => o.eventId === eventId), Boolean))!;
      const option = card.options!.find((o) => o.key.endsWith('>ogre'))!.key;
      expect(await call(gm, 'reaction.resolve', { id: card.id, choice: 'use', option })).toMatchObject({ ok: true });
      const again = (await eventually(() => events.filter((e) => e.targets[0]?.creature.tokenId === 'ogre').at(-1), (e) => !!e?.roll))!;
      dice.mockRestore();
      return again.roll!.mode;
    };
    expect(await mode({})).toBe('advantage');
    expect(await mode({ obscured: true })).toBeUndefined();
    // Shown to the attacker's player, it counts for them.
    expect(await mode({ obscured: true, revealedTo: [playerId] })).toBe('advantage');
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
  });
});
