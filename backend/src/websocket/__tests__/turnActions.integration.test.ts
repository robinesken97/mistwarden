/**
 * Over the socket (services/turnEconomy.ts, services/reactions.ts): Help that
 * names a creature, the size a Grapple or Shove may reach, and Flyby.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { readEffects } from '../../utils/rules/effects/model';
import { EconomyUseSchema } from '../../validators/economy';
import { afterTokenMoved } from '../../services/tokenMoved';
import { clearOffers, openFor } from '../../services/reactions';
import { clearContests, HELPED, HELPED_AGAINST, type Contest } from '../../services/turnEconomy';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let owlId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; economy?: TurnEconomy; contest?: Contest; warning?: string };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const sheet = (extra: Record<string, unknown> = {}) => ({ characterName: 'Brann', race: 'Human', hp: { current: 10, maximum: 10, temporary: 0 }, ...extra });
const setSheet = (extra: Record<string, unknown>) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet(extra)) } });

type Extra = Record<string, unknown>;
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
/** Brann at x 1, the cultist next to him at x 2, Mira (friendly) at x 3. */
const placeTokens = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, ...changes.brann }),
  tok('cultist', 2, changes.cultist),
  tok('mira', 3, { disposition: 'friendly', ...changes.mira }),
]) } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `actions-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Actions ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Actions ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  owlId = (await prisma.creatureTemplate.create({ data: {
    name: 'Owl', gameSystem: 'FIFTH_EDITION', campaignId, creatureType: 'Tiny beast', statBlock: { traits: [{ name: 'Flyby', description: '' }] },
  } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Loft', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await setSheet({});
  await placeTokens();
  clearOffers();
  clearContests();
  clearState(campaignId);
  setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc'), combatant('mira', 'npc')] });
  gm.emit('initiative.start');
  await sleep(250);
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('Help that names a creature', () => {
  const help = (extra: Extra = {}, socket: ClientSocket = player) =>
    call(socket, 'economy.use', { tokenId: 'brann', action: 'help', help: 'attack', targetTokenId: 'cultist', allyTokenId: 'mira', ...extra });
  const next = async () => { gm.emit('initiative.next'); await sleep(250); };

  it('puts "Helped against" on the enemy, naming the ally, until the helper\'s next turn starts', async () => {
    expect((await help()).economy).toMatchObject({ action: true });
    const [row] = await effects();
    expect(row).toMatchObject({ targetTokenId: 'cultist', clockTokenId: 'brann', remainingRounds: 1 });
    expect(readEffects([row.effect])![0]).toMatchObject({
      name: HELPED_AGAINST, source: { name: 'Help', id: 'mira' }, modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }],
    });
    await next();
    await next(); // Mira's turn: still helped
    expect(await effects()).toHaveLength(1);
    await next(); // Brann's next turn
    expect(await effects()).toHaveLength(0);
  });

  it('gives the ally advantage on ability checks for a task', async () => {
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'help', help: 'check', targetTokenId: 'mira' })).ok).toBe(true);
    const [row] = await effects();
    expect(row.targetTokenId).toBe('mira');
    expect(readEffects([row.effect])![0]).toMatchObject({ name: HELPED, modifiers: [{ kind: 'roll', on: { kind: 'check' }, mode: 'adv' }] });
  });

  it('spends nothing and puts nothing where the enemy is not within 5 feet of the helper', async () => {
    await placeTokens({ cultist: { position: { x: 5, y: 1 } } });
    expect((await help()).error).toBe('Help with an attack needs the enemy within 5 feet of the helper');
    expect(economy('brann')).toMatchObject({ action: false });
    expect(await effects()).toHaveLength(0);
  });

  it('answers a player "Token not found" for a hidden enemy or ally, however far it is', async () => {
    const cases: Array<Record<string, Extra>> = [{ cultist: { visible: false, position: { x: 9, y: 1 } } }, { mira: { visible: false } }];
    for (const hidden of cases) {
      await placeTokens(hidden);
      expect(await help()).toEqual({ ok: false, error: 'Token not found' });
    }
    expect(economy('brann')).toMatchObject({ action: false });
    expect(await effects()).toHaveLength(0);
    // The DM may.
    expect((await help({}, gm)).ok).toBe(true);
  });

  it('refuses the helper as its own ally and the enemy as the ally', async () => {
    expect((await help({ allyTokenId: 'brann' })).error).toBe('A creature cannot help itself');
    expect((await help({ allyTokenId: 'cultist' })).error).toBe('The ally and the enemy must be two creatures');
  });

  it('keeps the slot with spend false and by hand, and still helps; with no creature named it only marks', async () => {
    expect((await help({ spend: false })).economy).toMatchObject({ action: false });
    expect(await effects()).toHaveLength(1);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await automation({ standardActions: 'manual' });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'help', help: 'check', targetTokenId: 'mira' })).economy).toMatchObject({ action: false });
    expect(await effects()).toHaveLength(1);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await automation({ standardActions: 'auto' });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'help' })).economy).toMatchObject({ action: true });
    expect(await effects()).toHaveLength(0);
  });

  it('takes the fields only as a whole and only for Help', () => {
    const ok = (extra: Extra) => EconomyUseSchema.safeParse({ tokenId: 't', action: 'help', ...extra }).success;
    expect(ok({})).toBe(true);
    expect(ok({ help: 'check', targetTokenId: 'a' })).toBe(true);
    expect(ok({ help: 'attack', targetTokenId: 'a', allyTokenId: 'b' })).toBe(true);
    expect(ok({ help: 'attack', targetTokenId: 'a' })).toBe(false);
    expect(ok({ help: 'check', targetTokenId: 'a', allyTokenId: 'b' })).toBe(false);
    expect(ok({ targetTokenId: 'a' })).toBe(false);
    expect(ok({ help: 'check' })).toBe(false);
    expect(ok({ action: 'dodge', help: 'check', targetTokenId: 'a' })).toBe(false);
  });
});

describe('the size a Grapple or Shove reaches: at most one larger (SRD 5.1)', () => {
  const block = (creatureType: string) => ({ statBlock: { creatureType } });
  const contest = (socket: ClientSocket, tokenId: string, targetTokenId: string, kind = 'grapple') =>
    call(socket, 'contest.start', { tokenId, targetTokenId, mapId, kind, spend: false });
  const allowed = async (attacker: Extra, target: Extra) => {
    await placeTokens({ brann: attacker, cultist: target });
    clearContests();
    return (await contest(player, 'brann', 'cultist')).ok;
  };

  it('counts a halfling\'s and a gnome\'s sheet as Small, any other as its footprint', async () => {
    for (const race of ['Lightfoot Halfling', 'Rock Gnome']) {
      await setSheet({ race });
      expect(await allowed({}, block('Medium humanoid'))).toBe(true);
      expect(await allowed({}, block('Large giant'))).toBe(false);
    }
    await setSheet({});
    expect(await allowed({}, block('Large giant'))).toBe(true);
    expect(await allowed({}, block('Huge giant'))).toBe(false);
  });

  it('reads a token without a stat block from its footprint', async () => {
    await setSheet({ race: 'Halfling' });
    expect(await allowed({}, {})).toBe(true);
    expect(await allowed({}, { size: { width: 2, height: 2 } })).toBe(false);
    await setSheet({});
    expect(await allowed({}, { size: { width: 2, height: 2 } })).toBe(true);
    expect(await allowed({}, { size: { width: 3, height: 3 } })).toBe(false);
  });

  it('refuses a player with no word of the size, and warns the DM in the answer alone', async () => {
    await placeTokens({ cultist: block('Huge giant') });
    for (const kind of ['grapple', 'shove']) {
      expect(await contest(player, 'brann', 'cultist', kind)).toEqual({ ok: false, error: `The target is too large to ${kind}` });
    }
    const started = await contest(gm, 'brann', 'cultist');
    expect(started.ok).toBe(true);
    expect(started.warning).toMatch(/more than one size larger/);
    expect(JSON.stringify(started.contest)).not.toMatch(/size|larger|warning/);
    // A Tiny creature against a Medium one, and against a Small one.
    await placeTokens({ cultist: block('Tiny beast') });
    expect((await contest(gm, 'cultist', 'brann')).warning).toBeDefined();
    await setSheet({ race: 'Halfling' });
    expect((await contest(gm, 'cultist', 'brann')).warning).toBeUndefined();
  });

  it('answers a player "Token not found" for a hidden target, whatever its size', async () => {
    await placeTokens({ cultist: { visible: false, ...block('Huge giant') } });
    expect(await contest(player, 'brann', 'cultist')).toEqual({ ok: false, error: 'Token not found' });
  });
});

describe('Flyby: no opportunity attack on a flier that leaves reach (SRD 5.1)', () => {
  const flyby = { statBlock: { traits: [{ name: 'Flyby', description: '' }] } };
  /** Move a token as token.move.end does: stored, then the hook; answers the cards open. */
  async function leave(tokenId: string, x: number) {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    const tokens = readTokens(map.tokens);
    const t = tokens.find((k) => k.id === tokenId)!;
    const from = { ...t.position };
    t.position = { x, y: 1 };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    await afterTokenMoved({ campaignId, mapId, tokenId, from, to: t.position, kind: 'move' });
    return openFor(campaignId, 'GM', gmId).offers;
  }

  it('offers none for Flyby on the stat block, and one while the creature is prone', async () => {
    await placeTokens({ cultist: flyby });
    // Away from Brann (x 1) and, at x 8, from everyone.
    expect(await leave('cultist', 8)).toEqual([]);
    await placeTokens({ cultist: { ...flyby, conditions: ['Prone'] } });
    expect(await leave('cultist', 8)).toContainEqual(expect.objectContaining({ reactorTokenId: 'brann', triggerTokenId: 'cultist' }));
  });

  it('offers none for a sheet in a form with Flyby', async () => {
    expect(await leave('brann', 0)).toContainEqual(expect.objectContaining({ reactorTokenId: 'cultist', triggerTokenId: 'brann' }));
    clearOffers();
    await placeTokens();
    await setSheet({ hp: { current: 10, maximum: 10, temporary: 0, form: { creatureId: owlId, name: 'Owl', current: 1, maximum: 1, mind: 'own' } } });
    expect(await leave('brann', 8)).toEqual([]);
  });
});
