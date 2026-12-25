// Added for Mistwarden on 2026-12-25.
/**
 * Hiding and surprise over the socket (services/stealth.ts): who may ask what, what is kept and when it goes.
 * What players are never sent stands in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearStealth, NOT_YOURS, type HiddenAgainst } from '../../services/stealth';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, specId: string, campaignId: string, mapId: string, otherMapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, spec: ClientSocket;

type Answer = { ok: boolean; error?: string; total?: number; rollId?: string; hidden?: HiddenAgainst[]; surprised?: string[]; unknown?: string[] };
const call = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(5000).emitWithAck(event, payload) as Promise<Answer>;
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const tokens = () => [
  tok('brann', { controlledBy: playerId, characterId: charId, type: 'player', disposition: null }),
  tok('goblin', { statBlock: { senses: 'passive Perception 9', skills: { stealth: 6 } } }),
  tok('ooze', { statBlock: { senses: 'blindsight 60 ft.' } }),
  tok('crate', { type: 'object' }),
  tok('kept', { controlledBy: playerId, visible: false, statBlock: { skills: { stealth: 1 } } }),
];
const place = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
const order = (...ids: string[]) => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: ids.map(combatant) });
const hiding = async () => (await call(gm, 'stealth.compare')).hidden!.map((h) => h.tokenId);
const rules = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: value } });
/** A bonus no passive Perception of these creatures reaches, whatever the d20 shows. */
const hideWell = () => prisma.character.update({ where: { id: charId }, data: { data: toJson(data(30)) } });
const data = (stealth: number) => ({
  characterName: 'Brann', proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 },
  stats: { dexterity: { score: 14 }, wisdom: { score: 14 } }, skills: { stealth: { bonus: stealth }, perception: { proficient: true } },
});

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 's'].map((name) =>
    prisma.user.create({ data: { email: `stealth-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Stealth ${name}` } })));
  [gmId, playerId, specId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Stealth ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(data(5)) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  const map = (name: string) => prisma.map.create({ data: { campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } });
  mapId = (await map('Crypt')).id;
  otherMapId = (await map('Road')).id;
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  spec = await server.connectAndAuth(await server.loginAs(specId), campaignId);
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, rules: {}, automation: {} } });
  await prisma.character.update({ where: { id: charId }, data: { data: toJson(data(5)) } });
  await place(tokens());
  clearStealth(campaignId);
  clearState(campaignId);
});

afterAll(async () => {
  for (const s of [gm, player, spec]) s?.disconnect();
  await server?.close();
  clearStealth(campaignId);
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, specId] } } });
});

describe('stealth.roll', () => {
  it('rolls for the player\'s own token from its sheet, secret, and answers with the total alone', async () => {
    const answer = await call(player, 'stealth.roll', { tokenId: 'brann' });
    expect(answer).toEqual({ ok: true, tokenId: 'brann', total: expect.any(Number), rollId: expect.any(String) });
    const row = await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } });
    expect(row).toMatchObject({ expression: '1d20+5', result: answer.total, secret: true, kind: 'check', userId: playerId });
    expect(await hiding()).toEqual(['brann']);
  });

  it('rolls for a creature from its stat block, with the mode the DM picked, and keeps the latest', async () => {
    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    const answer = await call(gm, 'stealth.roll', { tokenId: 'goblin', mode: 'disadvantage' });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).toMatchObject({ expression: '2d20kl1+6', secret: true });
    expect((await call(gm, 'stealth.compare')).hidden).toEqual([expect.objectContaining({ tokenId: 'goblin', total: answer.total })]);
  });

  it('asks the DM for a bonus it cannot read, and takes it from nobody else', async () => {
    expect((await call(gm, 'stealth.roll', { tokenId: 'ooze' })).error).toMatch(/no Stealth bonus/);
    const answer = await call(gm, 'stealth.roll', { tokenId: 'ooze', bonus: -2 });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.rollId } })).toMatchObject({ expression: '1d20-2' });
    expect(await call(player, 'stealth.roll', { tokenId: 'brann', bonus: 30 })).toEqual({ ok: false, error: 'Only the DM can give the Stealth bonus' });
  });

  it('tells a player the same of another\'s token, a hidden one and none at all', async () => {
    for (const event of ['stealth.roll', 'stealth.clear']) {
      for (const tokenId of ['goblin', 'kept', 'nothing-here']) expect(await call(player, event, { tokenId })).toEqual({ ok: false, error: NOT_YOURS });
    }
    expect(await hiding()).toEqual([]);
  });

  it('refuses a spectator, an object, a token on no shown map and an unknown field', async () => {
    expect((await call(spec, 'stealth.roll', { tokenId: 'brann' })).error).toBe('Spectators cannot act in a fight');
    expect((await call(gm, 'stealth.roll', { tokenId: 'crate' })).ok).toBe(false);
    expect((await call(gm, 'stealth.roll', { tokenId: 'nothing-here' })).ok).toBe(false);
    expect((await call(player, 'stealth.roll', { tokenId: 'brann', total: 40 })).ok).toBe(false);
  });
});

describe('stealth.clear and what else ends a total', () => {
  it('the token\'s player clears their own, the DM every one', async () => {
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    expect((await call(player, 'stealth.clear')).ok).toBe(false);
    expect(await call(player, 'stealth.clear', { tokenId: 'brann' })).toEqual({ ok: true });
    // The answer does not tell whether there was one.
    expect(await call(player, 'stealth.clear', { tokenId: 'brann' })).toEqual({ ok: true });
    expect(await hiding()).toEqual(['goblin']);
    expect((await call(gm, 'stealth.clear')).ok).toBe(true);
    expect(await hiding()).toEqual([]);
  });

  it('the end of the fight, another map shown, and the token taken off the map', async () => {
    order('brann', 'goblin');
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    // The event has no acknowledgement: the emptied order says it is done.
    const ended = new Promise<void>((resolve) => { gm.on('initiative.state', (s: { combatants: unknown[] }) => { if (!s.combatants.length) resolve(); }); });
    gm.emit('initiative.end');
    await ended;
    expect(await hiding()).toEqual([]);

    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: otherMapId } });
    expect(await hiding()).toEqual([]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
    expect(await hiding()).toEqual([]);

    await call(gm, 'stealth.roll', { tokenId: 'goblin' });
    await place(tokens().filter((t) => t.id !== 'goblin'));
    expect(await hiding()).toEqual([]);
  });
});

describe('stealth.compare', () => {
  it('sets each hidden token against the other side alone, with the DM\'s modes, and an unknown one as unknown', async () => {
    await hideWell();
    const { total } = await call(player, 'stealth.roll', { tokenId: 'brann' });
    const { hidden } = await call(gm, 'stealth.compare', { modes: { goblin: 'advantage' } });
    expect(hidden).toEqual([{
      tokenId: 'brann', name: 'brann', total, opponents: [
        { tokenId: 'goblin', name: 'goblin', passive: 14, mode: 'advantage', notices: false },
        { tokenId: 'ooze', name: 'ooze', passive: null, mode: 'normal', notices: null },
        { tokenId: 'kept', name: 'kept', passive: null, mode: 'normal', notices: null },
      ],
    }]);
  });

  it('changes no token and marks nobody', async () => {
    order('brann', 'goblin');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    const before = [(await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens, JSON.stringify(getState(campaignId))];
    await call(gm, 'stealth.compare');
    await call(gm, 'surprise.suggest');
    expect([(await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens, JSON.stringify(getState(campaignId))]).toEqual(before);
  });

  it('is the DM\'s alone, as surprise.suggest is, whatever is hidden', async () => {
    for (const event of ['stealth.compare', 'surprise.suggest']) {
      for (const socket of [player, spec]) {
        const none = await call(socket, event);
        expect(none).toEqual({ ok: false, error: expect.stringMatching(/^Only the DM/) });
        await call(gm, 'stealth.roll', { tokenId: 'goblin' });
        expect(await call(socket, event)).toEqual(none);
      }
    }
  });
});

describe('surprise.suggest', () => {
  it('names the combatants that notice no opponent, as initiative.start takes them', async () => {
    order('brann', 'goblin', 'ooze');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    const answer = await call(gm, 'surprise.suggest');
    expect(answer).toEqual({ ok: true, surprised: ['goblin'], unknown: ['ooze'] });
    expect((await call(gm, 'initiative.start', { surprised: answer.surprised })).ok).toBe(true);
    expect(getState(campaignId).combatants.filter((c) => c.surprised).map((c) => c.tokenId)).toEqual(['goblin']);
  });

  it('names nobody where nobody hides, and leaves a creature outside the order out', async () => {
    order('brann', 'goblin');
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
    order('brann');
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
  });

  it('refuses an empty order, and names nobody under the 2024 rule', async () => {
    expect((await call(gm, 'surprise.suggest')).ok).toBe(false);
    order('brann', 'goblin');
    await hideWell();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    await rules({ surprise: '2024-disadvantage-initiative' });
    expect(await call(gm, 'surprise.suggest')).toEqual({ ok: true, surprised: [], unknown: [] });
  });
});
