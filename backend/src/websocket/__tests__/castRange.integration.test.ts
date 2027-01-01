// Added for Mistwarden on 2027-01-01.
/**
 * A spell's range at a cast on the map (services/castRange.ts), over real sockets: a target past the range is asked
 * back or warned of by the campaign's `effects` automation, the DM may pass it, and nothing is judged without a
 * distance or for a creature the player is not sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, emitPatiently, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, aliceId: string, campaignId: string, mapId: string, casterId: string;
let gm: ClientSocket, alice: ClientSocket;
const BOLT = `Bolt ${runId}`;
const OWN = `Own ${runId}`;

const creature = (id: string, x: number) => ({
  id, name: id, imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[],
  position: { x, y: 5 }, controlledBy: null as string | null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: { ac: 10 },
});

type Ack = { ok: boolean; error?: string; anyway?: true; range?: true; warning?: string; eventId?: string; groupId?: string };
const cast = async (socket: ClientSocket, target: string, more: Record<string, unknown> = {}, spell = BOLT) => {
  await new Promise((r) => setTimeout(r, 120));
  return emitPatiently<Ack>(socket, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'pc', targetTokenIds: [target], spell: { name: spell }, ...more });
};
const effects = (mode: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: mode } } });
const FAR = `Out of range: ${BOLT} reaches 30 ft`;

beforeAll(async () => {
  gmId = (await createTestUser({ email: `range-gm-${runId}@test.mistwarden.local`, displayName: 'Range GM' })).id;
  aliceId = (await createTestUser({ email: `range-alice-${runId}@test.mistwarden.local`, displayName: 'Range Alice' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Range ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  casterId = (await prisma.character.create({ data: { userId: aliceId, campaignId, name: 'Ysolde', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Ysolde' }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [casterId] },
  ] });
  const spell = { campaignId, level: 1, school: 'Evocation', classes: ['Wizard'], duration: 'Instantaneous', castingTime: '1 action', components: 'V, S' };
  await prisma.spellTemplate.createMany({ data: [{ ...spell, name: BOLT, range: '30 feet' }, { ...spell, name: OWN, range: 'Self' },
    { ...spell, name: 'Spiritual Weapon', range: '30 feet', attackType: 'MELEE' }, { ...spell, name: 'Chain Lightning', range: '30 feet' }] });
  // 6 squares are 30 feet.
  const tokens = [
    { ...creature('pc', 0), characterId: casterId, controlledBy: aliceId, type: 'player', disposition: 'friendly' },
    creature('near', 6), creature('far', 7), { ...creature('unseen', 15), visible: false },
  ];
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Field', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  alice = await server.connectAndAuth(await server.loginAs(aliceId), campaignId);
});

afterAll(async () => {
  gm?.disconnect();
  alice?.disconnect();
  await server?.close();
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId] } } });
});

describe('a spell cast past its range', () => {
  it('goes on within the range and for a spell on its caster', async () => {
    await effects('auto');
    expect(await cast(alice, 'near')).toMatchObject({ ok: true });
    expect(await cast(alice, 'far', {}, OWN)).toMatchObject({ ok: true });
  });

  it('auto: refuses a player, and asks the DM, who may pass it', async () => {
    await effects('auto');
    expect(await cast(alice, 'far')).toEqual({ ok: false, error: FAR });
    expect(await cast(alice, 'far', { beyondRange: true })).toEqual({ ok: false, error: FAR });
    expect(await cast(gm, 'far')).toEqual({ ok: false, error: FAR, anyway: true, range: true });
    expect(await cast(gm, 'far', { beyondRange: true })).toMatchObject({ ok: true, warning: FAR });
  });

  it('goes by the longer range a feature gives that spell, and no other', async () => {
    await effects('auto');
    const reaching = (spell: string) => prisma.character.update({ where: { id: casterId }, data: { data: toJson({ characterName: 'Ysolde', featuresAndTraits: [{ name: 'Test Focus', description: '',
      effects: [{ name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, modifiers: [{ kind: 'spellMod', mod: { do: 'range', spell, feet: 60 } }] }] }] }) } });
    await reaching(BOLT.toLowerCase());
    expect(await cast(alice, 'far')).toMatchObject({ ok: true });
    await reaching('bless');
    expect(await cast(alice, 'far')).toEqual({ ok: false, error: FAR });
  });

  it('suggest: asks a player, who may cast anyway', async () => {
    await effects('suggest');
    expect(await cast(alice, 'far')).toEqual({ ok: false, error: FAR, anyway: true, range: true });
    // A yes to another question (a missing material) does not answer this one.
    expect(await cast(alice, 'far', { anyway: true })).toEqual({ ok: false, error: FAR, anyway: true, range: true });
    expect(await cast(alice, 'far', { beyondRange: true })).toMatchObject({ ok: true, warning: FAR });
  });

  it('asks about a later attack of a cast, which goes on in its group once answered', async () => {
    await effects('suggest');
    const ray = (target: string, more: Record<string, unknown> = {}) => cast(alice, target, { kind: 'attack', targetTokenIds: undefined, targetTokenId: target, roll: { expression: '1d20+5' }, ...more });
    const first = await ray('near');
    expect(first).toMatchObject({ ok: true });
    const groupId = first.groupId;
    expect(await ray('far', { groupId })).toEqual({ ok: false, error: FAR, anyway: true, range: true });
    expect(await ray('far', { groupId, beyondRange: true })).toMatchObject({ ok: true, groupId });
  });

  it('judges no attack of a thing the spell made, which strikes from its own space', async () => {
    await effects('auto');
    expect(await cast(alice, 'far', { kind: 'attack', targetTokenIds: undefined, targetTokenId: 'far', roll: { expression: '1d20+5' } }, 'Spiritual Weapon')).toMatchObject({ ok: true });
  });

  it('judges the first target alone where the others are measured from it', async () => {
    await effects('auto');
    expect(await cast(alice, 'near', { targetTokenIds: ['near', 'far'] }, 'Chain Lightning')).toMatchObject({ ok: true });
    expect(await cast(alice, 'far', { targetTokenIds: ['far', 'near'] }, 'Chain Lightning')).toEqual({ ok: false, error: 'Out of range: Chain Lightning reaches 30 ft' });
  });

  it('manual: warns and goes on', async () => {
    await effects('manual');
    expect(await cast(alice, 'far')).toMatchObject({ ok: true, warning: FAR });
  });

  it('says nothing of a range for a creature the player is not sent', async () => {
    await effects('auto');
    const answer = await cast(alice, 'unseen');
    expect(answer).toEqual(await cast(alice, 'nobody'));
    expect(answer.error).not.toContain('range');
  });

  it('answers a request sent again as it was answered, wherever the creature stands now', async () => {
    await effects('auto');
    const requestId = randomUUID();
    expect(await cast(alice, 'near', { requestId })).toMatchObject({ ok: true });
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    const moved = (map.tokens as Array<{ id: string; position: { x: number; y: number } }>).map((t) => (t.id === 'near' ? { ...t, position: { x: 12, y: 5 } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(moved) } });
    expect(await cast(alice, 'near', { requestId })).toMatchObject({ ok: true, repeated: true });
  });
});
