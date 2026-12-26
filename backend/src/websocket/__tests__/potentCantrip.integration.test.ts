// Added for Mistwarden on 2026-12-25.
/**
 * A caster's features in a combat event's save (services/combatEvents.ts), over real sockets:
 * - Potent Cantrip (SRD 5.1, School of Evocation): a creature that passes its save against any cantrip of the wizard takes
 *   half its damage, where the cantrip's row gives none; a levelled spell and a wizard without it change nothing.
 * - A raging caster is told so in the answer and never refused; whoever controls the creature without reading its sheet is not.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
const SPRAY = `Spray ${runId}`;
const BOLT = `Bolt ${runId}`;
let server: WsTestServer;
let gmId: string, aliceId: string, campaignId: string, mapId: string, wizardId: string, npcId: string;
let gm: ClientSocket, alice: ClientSocket;
const heard: CombatEventSent[] = [];

const wizard = (extra: Record<string, unknown> = {}) => ({
  characterName: 'Ysolde', class: 'Wizard', level: 6, classes: [{ name: 'Wizard', level: 6 }], proficiencyBonus: 3, spellcasting: { ability: 'intelligence' }, armorClass: 12,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 14 }])),
  hp: { maximum: 40, current: 40, temporary: 0 }, featuresAndTraits: [], ...extra,
});
const potent = { featuresAndTraits: [{ name: 'Potent Cantrip', description: '' }] };
const rage = { activeEffects: [{ id: 'r', name: 'Rage' }] };
const token = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [],
  position: { x, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 500, max: 500, temp: 0 }, statBlock: { ac: 10, savingThrows: { con: 90 } }, ...extra,
});

type Ack = { ok: boolean; error?: string; eventId?: string; warning?: string };
// Spaced out: a socket may send 10 requests a second (websocket/shared.ts).
const ask = async (socket: ClientSocket, payload: Record<string, unknown>) => {
  await new Promise((r) => setTimeout(r, 120));
  return socket.timeout(10000).emitWithAck('combat.request', { kind: 'save', mapId, actorTokenId: 'pc', ability: 'con', targetTokenIds: ['sure', 'weak'], damage: { expression: '7d1', parts: [{ expression: '7d1', type: 'poison' }] }, ...payload }) as Promise<Ack>;
};
async function resolved(id: string): Promise<CombatEventSent> {
  for (let i = 0; i < 100; i++) {
    const event = heard.filter((e) => e.id === id).at(-1);
    if (event && event.stage !== 'rolled') return event;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`event ${id} never resolved`);
}
const sheetIs = (id: string, data: unknown) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
/** What the creature that passes and the one that fails take of the cast's 7 damage. */
async function taken(name: string, more: Record<string, unknown> = {}, socket = alice) {
  const ack = await ask(socket, { spell: { name, ...(name === BOLT && { slotLevel: 1 }) }, ...more });
  expect(ack).toMatchObject({ ok: true });
  const event = await resolved(ack.eventId!);
  return ['sure', 'weak'].map((id) => event.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === id)?.damage?.amount ?? 0);
}

beforeAll(async () => {
  gmId = (await createTestUser({ email: `potent-gm-${runId}@test.mistwarden.local`, displayName: 'Potent GM' })).id;
  aliceId = (await createTestUser({ email: `potent-alice-${runId}@test.mistwarden.local`, displayName: 'Potent Alice' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Potent ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const character = (userId: string, name: string) => prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } });
  wizardId = (await character(aliceId, 'Ysolde')).id;
  npcId = (await character(gmId, 'Hired mage')).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [npcId] },
    { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [wizardId] },
  ] });
  const row = { campaignId, school: 'Conjuration', classes: ['Druid'], range: '10 feet', duration: 'Instantaneous', castingTime: '1 action', components: 'V, S', saveAbility: 'constitution', saveEffect: 'none' };
  await prisma.spellTemplate.createMany({ data: [{ ...row, name: SPRAY, level: 0 }, { ...row, name: BOLT, level: 1 }] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([
      token('pc', 1, { characterId: wizardId, controlledBy: aliceId, type: 'player', hp: null, statBlock: undefined }),
      token('mage', 2, { characterId: npcId, controlledBy: aliceId, hp: null, statBlock: undefined }),
      token('sure', 3), token('weak', 4, { statBlock: { ac: 10, savingThrows: { con: -90 } } }),
    ]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  alice = await server.connectAndAuth(await server.loginAs(aliceId), campaignId);
  gm.on('combat.event', (e: CombatEventSent) => { heard.push(e); });
});

afterAll(async () => {
  gm?.disconnect();
  alice?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId] } } });
});

describe('Potent Cantrip', () => {
  it('a passed save against a cantrip takes 3 of 7 with it and none without, whatever class the cantrip is of', async () => {
    await sheetIs(wizardId, wizard());
    expect(await taken(SPRAY)).toEqual([0, 7]);
    await sheetIs(wizardId, wizard(potent));
    expect(await taken(SPRAY)).toEqual([3, 7]);
  });

  it('a levelled spell keeps what its row says, and the DM\'s own word stands', async () => {
    expect(await taken(BOLT)).toEqual([0, 7]);
    expect(await taken(SPRAY, { onSuccess: 'none', dc: 15 }, gm)).toEqual([0, 7]);
  });
});

describe('a spell cast while raging', () => {
  const cast = (socket: ClientSocket, more: Record<string, unknown> = {}) => ask(socket, { spell: { name: SPRAY }, ...more });
  it('goes through, and says so to the player and the DM', async () => {
    await sheetIs(wizardId, wizard(rage));
    for (const socket of [alice, gm]) expect(await cast(socket)).toMatchObject({ ok: true, eventId: expect.any(String), warning: expect.stringMatching(/^Raging/) });
    // An area with nobody in it is answered as any other.
    const empty = await cast(alice, { targetTokenIds: [], area: { shape: 'sphere', anchorX: 475, anchorY: 475, sizeFt: 5 } });
    expect(empty).toMatchObject({ ok: true, warning: expect.stringMatching(/^Raging/) });
    await sheetIs(wizardId, wizard());
    expect(await cast(alice)).not.toHaveProperty('warning');
  });

  it('a player who controls a creature whose sheet is the DM\'s learns nothing of its rage', async () => {
    await sheetIs(npcId, wizard(rage));
    expect(await cast(alice, { actorTokenId: 'mage' })).not.toHaveProperty('warning');
    expect(await cast(gm, { actorTokenId: 'mage' })).toMatchObject({ ok: true, warning: expect.stringMatching(/^Raging/) });
  });
});
