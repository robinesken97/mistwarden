// Added for Mistwarden on 2026-12-26.
/**
 * What a character set in motion ends when it goes (services/characterLeaving.ts), whichever way: unassigned, its player
 * leaves or is removed, it is deleted, or its player's account is. Nobody would be left to end the hold on the orc, the
 * grapple, the control of the captain, the wall, the wolves or the readied spell.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { deleteAccount } from '../../services/accountDeletion';
import { clearOffers, endOffer, offerOpen, offerReaction } from '../../services/reactions';
import { clearState, getState, setState } from '../../websocket/initiativeState';
import { readTokens, toJson } from '../../utils/prisma-json';

jest.setTimeout(60000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let gm: ReturnType<typeof request.agent>;
let playerId: string;
let player: ReturnType<typeof request.agent>;
let campaignId: string;
let mapId: string;
let mira: string;
let priest: string;
const users: string[] = [];
const campaigns: string[] = [];

const sheet = (concentration: object | null) => toJson({ ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as object), concentration });
const tok = (id: string, more: object = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...more,
});
const spell = (name: string, condition?: string) => toJson({ name, source: { kind: 'spell', name }, modifiers: condition ? [{ kind: 'condition', condition }] : [] });
const summon = (name: string, concentration: boolean) => ({ casterCharacterId: mira, casterTokenId: 'mira', spell: name, slotLevel: 3, concentration, effectId: null, castAt: null });
const area = (concentrationOf: string, label: string) => prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'line', anchorX: 100, anchorY: 100, sizeFt: 50, widthFt: 5, exact: true, label, concentrationOf } });
const tokens = async () => new Map(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => [t.id, t]));
const concentration = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { concentration?: { spell: string } | null }).concentration?.spell ?? null;

async function signedIn(name: string) {
  const user = await createTestUser({ displayName: name });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

beforeAll(async () => {
  ({ id: gmId, agent: gm } = await signedIn('Table DM'));
  server = await createWsTestServer();
});

beforeEach(async () => {
  ({ id: playerId, agent: player } = await signedIn('Table player'));
  campaignId = (await createTestCampaign(gmId, { name: `Leaves ${randomUUID().slice(0, 8)}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  campaigns.push(campaignId);
  mira = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: sheet({ spell: 'Fireball', holding: 'readied' }) } })).id;
  priest = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Priest', gameSystem: 'FIFTH_EDITION', data: sheet({ spell: 'Bless' }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [priest] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [mira] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([
      tok('mira', { characterId: mira, controlledBy: playerId, type: 'player' }), tok('orc', { conditions: ['Paralyzed'] }), tok('captain', { controlledBy: playerId }),
      tok('wolf', { summon: summon('Conjure Animals', true) }), tok('skeleton', { summon: summon('Animate Dead', false) }),
    ]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: ['mira', 'orc'].map((tokenId) => ({
    tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'mira' ? mira : null,
    ...(tokenId === 'mira' && { economy: { action: true, bonus: false, reaction: false, movementFt: 0, readied: { trigger: 'The door opens', spell: { name: 'Fireball', slotLevel: 3 } } } }),
  })) });
});

afterEach(() => { clearOffers(); clearState(campaignId); });

afterAll(async () => {
  await server?.close();
  await prisma.campaign.updateMany({ where: { id: { in: campaigns } }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId: { in: campaigns } } });
  await prisma.character.deleteMany({ where: { userId: { in: users } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
});

const WAYS: Array<[string, () => Promise<unknown>]> = [
  ['is unassigned', async () => expect((await player.post(`/api/characters/${mira}/assign`).send({ campaignId: null })).status).toBe(200)],
  ['goes with its player, who leaves', async () => expect((await player.post(`/api/campaigns/${campaignId}/leave`)).status).toBe(200)],
  ['goes with its player, whom the DM removes', async () => expect((await gm.delete(`/api/campaigns/${campaignId}/members/${playerId}`)).status).toBe(200)],
  ['is deleted', async () => expect((await player.delete(`/api/characters/${mira}`)).status).toBe(200)],
  ["goes with its player's account", async () => expect(await deleteAccount(playerId)).toMatchObject({ deleted: true })],
];

describe.each(WAYS)('a character that %s', (_way, go) => {
  it('ends the effects it cast, held and carried: conditions and control go back, another caster stops concentrating', async () => {
    const row = (data: object) => prisma.activeEffect.create({ data: { campaignId, ...data } as never });
    await row({ targetTokenId: 'orc', sourceCharacterId: mira, concentrationOf: mira, setConditions: ['paralyzed'], effect: spell('Hold Person', 'paralyzed') });
    await row({ targetTokenId: 'orc', sourceCharacterId: mira, effect: toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }) });
    await row({ targetTokenId: 'captain', sourceCharacterId: mira, control: { controlledBy: playerId, returnsTo: null, endsOnDamage: false, held: true }, effect: spell('Dominate Person') });
    await row({ targetCharacterId: mira, sourceCharacterId: priest, concentrationOf: priest, effect: spell('Bless') });
    const other = await row({ targetTokenId: 'orc', sourceCharacterId: priest, effect: spell('Bane') });

    await go();

    expect((await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => r.id)).toEqual([other.id]);
    const now = await tokens();
    expect(now.get('orc')!.conditions).toEqual([]);
    expect(now.get('captain')!.controlledBy).toBeNull();
    expect(await concentration(priest)).toBeNull();
  });

  it('ends the areas it held and the creatures its concentration summoned, and no others', async () => {
    await area(mira, 'Wall of Fire');
    const other = await area(priest, 'Spike Growth');

    await go();

    expect((await prisma.mapArea.findMany({ where: { mapId } })).map((a) => a.id)).toEqual([other.id]);
    // The raised skeleton is held by no concentration: it stays until its day is over.
    expect([...(await tokens()).keys()]).toEqual(['mira', 'orc', 'captain', 'skeleton']);
  });

  it('loses the spell it readied, and its open cards go on as Skip', async () => {
    const io = server.io;
    const card = (reactorTokenId: string, more: object = {}) => ({ reactorTokenId, mapId, reactorName: reactorTokenId, triggerTokenId: null, triggerName: null, text: 'x', mode: 'auto' as const, kind: 'ready' as const, ...more });
    const ready = (await offerReaction(io, campaignId, { controlledBy: playerId }, card('mira'), null))!;
    const closed: string[] = [];
    const event = (await offerReaction(io, campaignId, { controlledBy: playerId }, card('mira', { kind: 'event', eventId: 'e1' }), null, async (at, offer, choice, by) => {
      closed.push(`${choice} ${by}`);
      await endOffer(at, offer.id, choice, by);
      return { ok: true };
    }))!;
    const orcs = (await offerReaction(io, campaignId, { controlledBy: null }, card('orc'), null))!;

    await go();

    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'mira')?.economy?.readied).toBeUndefined();
    expect([ready, event, orcs].map((o) => offerOpen(o.id))).toEqual([false, false, true]);
    expect(closed).toEqual(['skip dm']);
    // On its own sheet too nothing waits to be let go.
    const kept = await prisma.character.findUnique({ where: { id: mira } });
    if (kept) expect(kept.data).toMatchObject({ concentration: null });
  });
});

describe('a member taken out', () => {
  const control = () => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'captain', appliedById: gmId, effect: spell('Dominate Person'), control: { controlledBy: playerId, returnsTo: null, endsOnDamage: false, held: true } } });

  it.each<[string, () => Promise<unknown>]>([
    ['leaving', async () => expect((await player.post(`/api/campaigns/${campaignId}/leave`)).status).toBe(200)],
    ['with the account', async () => expect(await deleteAccount(playerId)).toMatchObject({ deleted: true })],
  ])('gives back a creature that somebody else\'s effect had handed them, %s, and the effect stays', async (_, goes) => {
    const { id } = await control();
    await goes();
    expect((await tokens()).get('captain')!.controlledBy).toBeNull();
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).control).toBeNull();
  });
});

describe('a member made a spectator', () => {
  it('keeps the character, and what it set in motion stands: the DM acts for it', async () => {
    await area(mira, 'Wall of Fire');
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'orc', sourceCharacterId: mira, concentrationOf: mira, effect: spell('Hold Person') } });
    const offer = (await offerReaction(server.io, campaignId, { controlledBy: playerId }, { kind: 'ready', reactorTokenId: 'mira', mapId, reactorName: 'mira', triggerTokenId: null, triggerName: null, text: 'x', mode: 'auto' }, null))!;
    expect((await gm.put(`/api/campaigns/${campaignId}/members/${playerId}/role`).send({ role: 'SPECTATOR' })).status).toBe(200);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: mira } })).campaignId).toBe(campaignId);
    expect([await prisma.activeEffect.count({ where: { campaignId } }), await prisma.mapArea.count({ where: { mapId } }), offerOpen(offer.id)]).toEqual([1, 1, true]);
  });
});
