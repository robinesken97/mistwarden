// Added for Mistwarden on 2026-12-25.
/**
 * A stat block creature's concentration (services/creatureConcentration.ts, services/concentration.ts), over the live
 * events: begun by its cast and by an area placed for it, once per accepted cast; a second one ends the first by the
 * campaign's setting; ended by hand, by a failed save, at 0 hit points, incapacitated, with its token and by a long rest,
 * with the effects and areas it holds up; the Constitution save its damage asks for. The player who controls the
 * creature is told nothing of it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { TEST_PASSWORD, createTestUser } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { clearOffers } from '../../services/reactions';
import { CAST_SAVE_MS } from '../../services/areaConcentration';
import { onAreaTurn } from '../../services/areaZones';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let agent: ReturnType<typeof request.agent>;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let player: ClientSocket;
const spells: Record<string, string> = {};

type Concentration = { spell: string; librarySpellId?: string; round?: number; pendingSaves?: Array<{ dc: number; damage: number }>; effects: string[]; areas: string[] };
type Answer = { ok: boolean; error?: string; anyway?: true; repeated?: true; id?: string; eventId?: string; groupId?: string | null; warning?: string; creature?: { concentration: Concentration | null } };
const heard: Array<{ event: string; payload: unknown }> = [];
const toGm: Array<{ event: string; payload: { text?: string; tokenId?: string; total?: number | null; passed?: boolean; ended?: boolean; dc?: number; damage?: number; spell?: string } }> = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (ok: () => boolean | Promise<boolean>, ms = 4000) => {
  const end = Date.now() + ms;
  while (!(await ok()) && Date.now() < end) await sleep(25);
};
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const combatant = (tokenId: string, initiative: number): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc', disposition: 'hostile', characterId: null,
});
/** A Constitution save this high never fails, one this low always does. */
const block = (con: number, extra: object = {}) => ({
  ac: 12, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 }, savingThrows: { con }, gameSystem: 'FIFTH_EDITION', ...extra,
});
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', hp: { current: 60, max: 60, temp: 0 }, ...extra,
});
/** The caster, its player's to control, and two creatures its spells are put on. */
const setTokens = (con = 50, extra: Record<string, unknown> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('mage', { statBlock: block(con), controlledBy: playerId, ...extra }),
  tok('gob', { position: { x: 3, y: 1 }, statBlock: block(0) }), tok('gob2', { position: { x: 4, y: 1 }, statBlock: block(0) }),
]) } });
const tokenOf = async (id = 'mage') => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const held = async () => (await tokenOf())?.creatureState?.concentration ?? null;
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', ...value } } });
const rowsHeld = () => prisma.activeEffect.findMany({ where: { campaignId, concentrationOf: 'mage' }, orderBy: { createdAt: 'asc' } });
const areasHeld = () => prisma.mapArea.findMany({ where: { mapId, concentrationOf: 'mage' } });
const nameOf = (row: { effect: unknown }) => (row.effect as { name: string }).name;
/** A cast that puts an effect on creatures (Bless, Bane). */
const cast = (name: string, more: Record<string, unknown> = {}, socket = gm) =>
  call(socket, 'combat.request', { kind: 'effect', mapId, actorTokenId: 'mage', targetTokenIds: ['gob', 'gob2'], spell: { id: spells[name], name, slotLevel: 1 }, ...more });
/** A cast only told. */
const say = (name: string, more: Record<string, unknown> = {}, socket = gm) =>
  call(socket, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'mage', targetTokenIds: [], spell: { id: spells[name], name }, ...more });
const place = (name: string, more: Record<string, unknown> = {}, socket = gm) =>
  call(socket, 'area:add', { mapId, area: { shape: 'sphere', anchorX: 300, anchorY: 300, sizeFt: 20, label: name, spellId: spells[name], concentrationOf: 'mage', ...more } });
const hurt = (amount: number) => call(gm, 'token.damage', { mapId, tokenId: 'mage', parts: [{ amount }] });
const change = (concentration: object) => call(gm, 'token.creature.update', { mapId, tokenId: 'mage', concentration });
const results = () => toGm.filter((m) => m.event === 'concentration.result').map((m) => m.payload);

beforeAll(async () => {
  const user = await createTestUser({ email: `ccn-gm-${runId}@test.mistwarden.local`, displayName: 'Ccn gm' });
  gmId = user.id;
  playerId = (await prisma.user.create({ data: { email: `ccn-p-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'Ccn p' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Ccn ${runId}`, ownerId: gmId, gameSystem: 'FIFTH_EDITION', vibeSettings: {} } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  for (const [name, concentration] of [['Bless', true], ['Bane', true], ['Web', true], ['Shield of Faith', true], ['Hold Person', true], ['Entangle', true], ['Mage Armor', false]] as const) {
    spells[name] = (await prisma.spellTemplate.create({ data: { name, campaignId, level: 1, concentration } })).id;
  }
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  agent = request.agent(createTestApp());
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((event: string, payload: (typeof toGm)[number]['payload']) => toGm.push({ event, payload }));
  player.onAny((event: string, payload: unknown) => heard.push({ event, payload }));
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await setTokens();
  await automation({ concentration: 'auto' });
  // Ten requests a second at most (websocket/shared.ts), and what the test before left to run is over.
  await sleep(450);
  heard.length = 0;
  toGm.length = 0;
});

afterEach(() => {
  // Whatever the player heard, it never named the state, the save or the notice.
  expect(JSON.stringify(heard)).not.toMatch(/creatureState|pendingSaves|statBlock|is concentrating|its concentration/);
  for (const event of ['token.creature.state', 'concentration.result', 'effect.hook']) expect(heard.map((h) => h.event)).not.toContain(event);
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('a cast through combat.request', () => {
  it('sets what it concentrates on, with the round and what it holds up, for the GM alone', async () => {
    setState(campaignId, { active: true, round: 3, currentTokenId: 'mage', combatants: [combatant('mage', 20), combatant('gob', 5)] });
    expect(await cast('Bless')).toMatchObject({ ok: true });
    expect(await held()).toMatchObject({ spell: 'Bless', librarySpellId: spells.Bless, round: 3 });
    const rows = await rowsHeld();
    expect(rows.map((r) => r.targetTokenId).sort()).toEqual(['gob', 'gob2']);
    const read = await call(gm, 'token.creature.get', { mapId, tokenId: 'mage' });
    expect(read.creature!.concentration).toMatchObject({ spell: 'Bless', round: 3, areas: [] });
    expect(read.creature!.concentration!.effects.sort()).toEqual(rows.map((r) => r.id).sort());
    expect(await call(player, 'token.creature.get', { mapId, tokenId: 'mage' })).toMatchObject({ ok: false });
    expect(await call(player, 'token.creature.update', { mapId, tokenId: 'mage', concentration: { end: true } })).toMatchObject({ ok: false });
    expect(await held()).not.toBeNull();
  });

  it('leaves it alone for a spell without concentration, for one refused, and by hand', async () => {
    await say('Mage Armor');
    expect(await held()).toBeNull();
    expect(await cast('Bless', { targetTokenIds: ['nobody'] })).toMatchObject({ ok: false });
    expect(await held()).toBeNull();
    await automation({ concentration: 'manual' });
    expect(await say('Bless')).toMatchObject({ ok: true });
    expect(await held()).toBeNull();
    // By hand the GM says so.
    expect((await change({ start: { spell: 'Bless' } })).creature!.concentration).toMatchObject({ spell: 'Bless' });
  });

  it('counts once for a request sent again', async () => {
    const requestId = randomUUID();
    await cast('Bless', { requestId });
    const first = await held();
    await cast('Bane', {});
    expect(await cast('Bless', { requestId })).toMatchObject({ ok: true, repeated: true });
    expect(first).toMatchObject({ spell: 'Bless' });
    expect(await held()).toMatchObject({ spell: 'Bane' });
  });

  it('auto: a second one ends the first and what it held, never what the new one put on', async () => {
    await cast('Bless');
    expect(await cast('Bane')).toMatchObject({ ok: true });
    expect(await held()).toMatchObject({ spell: 'Bane' });
    expect((await rowsHeld()).map(nameOf)).toEqual(['Bane', 'Bane']);
  });

  it('the same spell again begins anew: a target left out of the new cast loses it', async () => {
    await automation({ concentration: 'suggest' });
    await cast('Bless');
    const first = await held();
    expect(await cast('Bless', { targetTokenIds: ['gob'], spell: { id: spells.Bless, name: 'Bless', slotLevel: 2 } })).toMatchObject({ ok: true });
    expect((await rowsHeld()).map((r) => r.targetTokenId)).toEqual(['gob']);
    expect((await held())!.startedAt).not.toBe(first!.startedAt);
  });

  it('suggest: the GM is asked before anything is done, and a yes casts it', async () => {
    await automation({ concentration: 'suggest' });
    await cast('Bless');
    expect(await cast('Bane')).toEqual({ ok: false, error: 'mage is concentrating on Bless. Casting Bane ends it.', anyway: true });
    expect(await held()).toMatchObject({ spell: 'Bless' });
    expect((await rowsHeld()).map(nameOf)).toEqual(['Bless', 'Bless']);
    expect(await cast('Bane', { anyway: true })).toMatchObject({ ok: true });
    expect(await held()).toMatchObject({ spell: 'Bane' });
    expect((await rowsHeld()).map(nameOf)).toEqual(['Bane', 'Bane']);
  });

  it('suggest: asks in the same words whatever the cast is aimed at, and changes nothing until the yes', async () => {
    await automation({ concentration: 'suggest' });
    await cast('Bless');
    const spell = { id: spells.Web, name: 'Web', slotLevel: 2 };
    const at = { mapId, actorTokenId: 'mage', spell };
    const asks: Record<string, object> = {
      nothing: { ...at, kind: 'cast', targetTokenIds: [] },
      creature: { ...at, kind: 'effect', targetTokenIds: ['gob'] },
      attack: { ...at, kind: 'attack', targetTokenId: 'gob', roll: { expression: '1d20+5' } },
      save: { ...at, kind: 'save', targetTokenIds: ['gob'], ability: 'dex', dc: 12 },
      area: { ...at, kind: 'save', targetTokenIds: [], ability: 'dex', dc: 12, area: { shape: 'cube', anchorX: 175, anchorY: 75, sizeFt: 20 } },
      'empty area': { ...at, kind: 'save', targetTokenIds: [], ability: 'dex', dc: 12, area: { shape: 'cube', anchorX: 850, anchorY: 850, sizeFt: 5 } },
    };
    const question = { ok: false, error: 'mage is concentrating on Bless. Casting Web ends it.', anyway: true };
    for (const [what, payload] of Object.entries(asks)) expect({ what, ...(await call(gm, 'combat.request', payload)) }).toEqual({ what, ...question });
    expect(await held()).toMatchObject({ spell: 'Bless' });
    expect(await rowsHeld()).toHaveLength(2);
  });

  it('a player who controls it is answered the same whether it holds a spell or none; the GM is told what ended', async () => {
    await automation({ concentration: 'suggest' });
    const shape = ({ eventId: _id, ...rest }: Answer) => rest;
    const free = shape(await say('Bane', {}, player));
    await until(async () => (await held())?.spell === 'Bane');
    await until(() => heard.some((h) => h.event === 'combat.event'));
    const events = () => heard.map((h) => h.event).filter((e) => e !== 'initiative.state');
    const before = events();
    heard.length = 0;
    const holding = shape(await say('Bless', {}, player));
    await until(async () => (await held())?.spell === 'Bless');
    await until(() => heard.some((h) => h.event === 'combat.event'));
    expect(holding).toEqual(free);
    expect(events()).toEqual(before);
    await until(() => toGm.some((m) => m.event === 'effect.hook'));
    expect(toGm.find((m) => m.event === 'effect.hook')!.payload.text).toBe('mage casts Bless: its concentration on Bane ended.');
  });
});

describe('a player going on with a spell of a creature they control (goesOn)', () => {
  const hidden = () => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'mage', sourceTokenId: 'mage', concentrationOf: 'mage', hidden: true, effect: toJson({ ...srdSpellEffect('bless'), name: 'Bane', source: { kind: 'spell', name: 'Bane' } }) } });
  const states: Record<string, () => Promise<unknown>> = {
    nothing: async () => {}, 'the state': () => setTokens(50, { creatureState: { concentration: { spell: 'Bane', startedAt: new Date().toISOString() } } }), 'a hidden row': hidden,
  };

  it.each(['suggest', 'auto'])('%s: is answered and counted the same whatever it concentrates on; the DM alone is told where the spell does not run', async (standardActions) => {
    await automation({ concentration: 'auto', standardActions });
    const got: Record<string, unknown> = {};
    for (const [name, put] of Object.entries(states)) {
      await setTokens();
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await put();
      setState(campaignId, { active: true, round: 1, currentTokenId: 'mage', combatants: [combatant('mage', 20), combatant('gob', 5)] });
      toGm.length = 0;
      const { eventId, ...answer } = await say('Bane', { goesOn: { slot: 'action' } }, player);
      await sleep(150);
      expect(eventId).toEqual(expect.any(String));
      const { counted, ...economy } = getState(campaignId).combatants.find((c) => c.tokenId === 'mage')!.economy!;
      // Counted under the event's own id.
      got[name] = { answer, economy, counted: counted?.map(({ id, ...took }) => ({ ...took, own: id === eventId })) };
      const told = toGm.filter((m) => m.event === 'effect.hook').map((m) => m.payload.text);
      expect({ name, told }).toEqual({ name, told: name === 'nothing' ? ['mage goes on with Bane, which does not run on it.'] : [] });
    }
    expect(got.nothing).toMatchObject({ answer: { ok: true, groupId: null }, economy: { action: true } });
    expect(got['the state']).toEqual(got.nothing);
    expect(got['a hidden row']).toEqual(got.nothing);
  });

  it('the DM is still answered by what runs', async () => {
    await automation({ concentration: 'auto', standardActions: 'suggest' });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'mage', combatants: [combatant('mage', 20)] });
    expect((await say('Bane', { goesOn: { slot: 'action' } })).warning).toContain('Bane does not run on this creature');
  });
});

describe('a cast whose save still waits', () => {
  /** Hold Person on a creature of the player's, whose save waits for them. */
  const hold = (more: Record<string, unknown> = {}, socket = gm) => call(socket, 'combat.request', {
    kind: 'save', mapId, actorTokenId: 'mage', targetTokenIds: ['gob'], ability: 'wis', dc: 30, spell: { id: spells['Hold Person'], name: 'Hold Person', slotLevel: 2 }, ...more,
  });
  const fail = async (eventId?: string) => {
    expect(await call(player, 'combat.save', { eventId, tokenId: 'gob', choice: 'fail' })).toMatchObject({ ok: true });
    await sleep(250);
  };
  const held2 = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).map(nameOf).sort();
  beforeEach(async () => {
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === 'gob' ? { ...t, controlledBy: playerId } : t))) } });
  });

  it('puts its effect on while the concentration holds', async () => {
    await fail((await hold()).eventId);
    expect(await held2()).toEqual(['Hold Person']);
    expect(await held()).toMatchObject({ spell: 'Hold Person' });
  });

  it('puts nothing on once the concentration has ended', async () => {
    const { eventId } = await hold();
    await change({ end: true });
    await fail(eventId);
    expect(await held2()).toEqual([]);
  });

  it('puts nothing on once another concentration spell was cast', async () => {
    const { eventId } = await hold();
    await cast('Bless', { targetTokenIds: ['gob2'] });
    await fail(eventId);
    expect(await held2()).toEqual(['Bless']);
    expect(await held()).toMatchObject({ spell: 'Bless' });
  });

  it('puts nothing on once the same spell was cast again', async () => {
    const { eventId } = await hold();
    await hold({ targetTokenIds: ['gob2'] });
    await until(async () => (await held2()).length > 0);
    await fail(eventId);
    expect((await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => r.targetTokenId)).toEqual(['gob2']);
  });

  it('a second cast answered at once puts its own on', async () => {
    await cast('Bless');
    await hold({ targetTokenIds: ['gob2'] });
    await until(async () => (await held2()).includes('Hold Person'));
    expect(await held2()).toEqual(['Hold Person']);
  });

  it('another game system: goes on, as a cast begins no concentration there', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FANTASY_D20' } });
    try {
      await fail((await hold()).eventId);
      expect(await held2()).toEqual(['Hold Person']);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FIFTH_EDITION' } });
    }
  });

  it('manual: goes on, as the app keeps no concentration there', async () => {
    await automation({ concentration: 'manual' });
    await fail((await hold()).eventId);
    expect(await held2()).toEqual(['Hold Person']);
  });
});

describe('an area placed for it', () => {
  it('begins the concentration, and the pieces of the same spell belong to it', async () => {
    const first = await place('Web');
    expect(first).toMatchObject({ ok: true });
    const begun = await held();
    expect(begun).toMatchObject({ spell: 'Web', librarySpellId: spells.Web });
    await place('Web', { anchorX: 500 });
    expect((await held())!.startedAt).toBe(begun!.startedAt);
    expect(await areasHeld()).toHaveLength(2);
    expect((await call(gm, 'token.creature.get', { mapId, tokenId: 'mage' })).creature!.concentration!.areas).toHaveLength(2);
  });

  it('is the cast\'s own, before or after the cast', async () => {
    await say('Web');
    const begun = await held();
    await place('Web');
    expect((await held())!.startedAt).toBe(begun!.startedAt);
    await say('Web');
    expect(await areasHeld()).toHaveLength(1);
    // And a `start` of the spell held already, as a cast without a target sends it.
    expect(await change({ start: { spell: 'Web', librarySpellId: spells.Web } })).toMatchObject({ ok: true });
    expect(await areasHeld()).toHaveLength(1);
  });

  it('a start of the spell held already ends the older casting and keeps what the area just placed put on', async () => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(tokens).map((t) => (t.id === 'gob2' ? { ...t, position: { x: 12, y: 1 } } : t))) } });
    const entangle = (anchorX: number) => place('Entangle', { shape: 'cube', anchorX, anchorY: 925, saveAbility: 'str', saveDc: 30 });
    const on = async (id: string) => (await tokenOf(id)).conditions;
    const old = await entangle(175);
    await until(async () => (await on('gob')).includes('Restrained'));
    await prisma.mapArea.update({ where: { id: old.id! }, data: { createdAt: new Date(Date.now() - CAST_SAVE_MS - 1000) } });
    const fresh = await entangle(625);
    await until(async () => (await on('gob2')).includes('Restrained'));
    const begun = await held();
    expect(await change({ start: { spell: 'Entangle', librarySpellId: spells.Entangle } })).toMatchObject({ ok: true });
    await until(async () => !(await on('gob')).length);
    expect((await areasHeld()).map((a) => a.id)).toEqual([fresh.id]);
    expect([await on('gob'), await on('gob2')]).toEqual([[], ['Restrained']]);
    expect((await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => r.targetTokenId)).toEqual(['gob2']);
    expect((await held())!.startedAt).not.toBe(begun!.startedAt);
  });

  it.each([['Entangle', 'str'], ['Web', 'dex']] as const)('%s cast again over the same creature holds it on, until the new area ends too', async (name, saveAbility) => {
    const cube = (anchorX: number) => place(name, { shape: 'cube', anchorX, anchorY: 925, saveAbility, saveDc: 30 });
    const on = async (id: string) => (await tokenOf(id)).conditions;
    const rows = () => prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: { in: ['gob', 'gob2'] }, effect: { path: ['modifiers', '0', 'kind'], equals: 'condition' } } });
    // Both creatures stand in the first area, only gob in the second.
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(tokens).map((t) => (t.id === 'gob2' ? { ...t, position: { x: 5, y: 1 } } : t))) } });
    const old = await cube(225);
    if (name === 'Web') {
      // It saves as its turn starts.
      setState(campaignId, { active: true, round: 1, currentTokenId: 'gob', combatants: [combatant('gob', 5), combatant('gob2', 4)], turnId: 'one' });
      await onAreaTurn(server.io, campaignId, { prev: null, next: 'gob', roundWrapped: false });
      await onAreaTurn(server.io, campaignId, { prev: 'gob', next: 'gob2', roundWrapped: false });
    }
    await until(async () => (await on('gob')).includes('Restrained') && (await on('gob2')).includes('Restrained'));
    expect([await on('gob'), await on('gob2')]).toEqual([['Restrained'], ['Restrained']]);
    await prisma.mapArea.update({ where: { id: old.id! }, data: { createdAt: new Date(Date.now() - CAST_SAVE_MS - 1000) } });
    const fresh = await cube(125);
    expect(await say(name)).toMatchObject({ ok: true });
    await until(async () => !(await on('gob2')).length);
    await sleep(300);
    expect((await areasHeld()).map((a) => a.id)).toEqual([fresh.id]);
    expect([await on('gob'), await on('gob2')]).toEqual([['Restrained'], []]);
    expect((await rows()).map((r) => (r.effect as { source: { id: string } }).source.id)).toEqual([expect.stringContaining(fresh.id!)]);
    await change({ end: true });
    await until(async () => !(await on('gob')).length);
    expect([await on('gob'), await rows()]).toEqual([[], []]);
  });

  it('auto: takes the place of another spell; suggest: asks while one is held', async () => {
    await cast('Bless');
    await place('Web');
    expect(await held()).toMatchObject({ spell: 'Web' });
    expect(await rowsHeld()).toHaveLength(0);
    await automation({ concentration: 'suggest' });
    // Asked as for a cast, in the same words, and placed on a yes.
    expect(await place('Bane')).toMatchObject({ ok: false, error: 'mage is concentrating on Web. Casting Bane ends it.', anyway: true });
    expect((await areasHeld()).map((a) => a.label)).toEqual(['Web']);
    expect(await held()).toMatchObject({ spell: 'Web' });
    expect(await call(gm, 'area:add', { mapId, anyway: true, area: { shape: 'sphere', anchorX: 300, anchorY: 300, sizeFt: 20, label: 'Bane', spellId: spells.Bane, concentrationOf: 'mage' } })).toMatchObject({ ok: true });
    expect((await areasHeld()).map((a) => a.label)).toEqual(['Bane']);
    expect(await held()).toMatchObject({ spell: 'Bane' });
  });

  it('a player is answered as for an id that is nobody', async () => {
    const theirs = await place('Web', {}, player);
    expect(theirs.ok).toBe(false);
    expect(await place('Web', { concentrationOf: 'nobody' }, player)).toEqual(theirs);
    expect(await held()).toBeNull();
  });

  it('no player is told whose it is', async () => {
    await place('Web');
    await until(() => heard.some((h) => h.event === 'area:added'));
    expect(heard.find((h) => h.event === 'area:added')!.payload).toMatchObject({ area: { label: 'Web', concentrationOf: null } });
  });

  it('erased as the last of its spell, it ends the concentration', async () => {
    const [one, two] = [await place('Web'), await place('Web', { anchorX: 500 })];
    await call(gm, 'area:remove', { mapId, areaId: one.id });
    expect(await held()).not.toBeNull();
    await call(gm, 'area:remove', { mapId, areaId: two.id });
    expect(await held()).toBeNull();
  });
});

describe('its end', () => {
  const begin = async () => { await cast('Bless'); await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 10, label: 'Bless', concentrationOf: 'mage' } }); };
  const gone = async () => { await until(async () => !(await areasHeld()).length); expect([await rowsHeld(), await areasHeld()]).toEqual([[], []]); };

  it('by hand ends the effects and areas it holds up, and nothing else', async () => {
    await begin();
    const other = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'gob', sourceTokenId: 'mage', effect: toJson(srdSpellEffect('mage armor')) } });
    expect((await change({ end: true })).creature!.concentration).toBeNull();
    await gone();
    expect(await prisma.activeEffect.count({ where: { id: other.id } })).toBe(1);
    expect(await change({ end: true })).toMatchObject({ ok: false, error: 'It concentrates on nothing' });
  });

  it('comes with the end of the last effect that is the whole spell', async () => {
    await cast('Bless');
    const rows = await rowsHeld();
    await call(gm, 'effect.end', { id: rows[0].id });
    expect(await held()).not.toBeNull();
    await call(gm, 'effect.end', { id: rows[1].id });
    await until(async () => !(await held()));
    expect(await held()).toBeNull();
  });

  it('auto: comes at 0 hit points, by damage and by hand', async () => {
    await begin();
    await hurt(60);
    await until(async () => !(await held()));
    expect(await held()).toBeNull();
    await gone();
    expect(results()).toEqual([]);
    await setTokens();
    await begin();
    await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mage`).send({ hp: { current: 0, max: 60, temp: 0 } }).expect(200);
    expect(await held()).toBeNull();
    await gone();
  });

  it('auto: comes with a condition that incapacitates', async () => {
    await begin();
    await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mage`).send({ conditions: ['Stunned'] }).expect(200);
    expect(await held()).toBeNull();
    await gone();
  });

  it('suggest: at 0 hit points the GM is told once, and ends it', async () => {
    await automation({ concentration: 'suggest' });
    // Held by no effect and no area: the state alone says so.
    await say('Bless');
    await hurt(60);
    await until(() => toGm.some((m) => m.event === 'effect.hook' && !!m.payload.text?.includes('End Bless by hand')));
    expect(await held()).toMatchObject({ spell: 'Bless' });
    expect((await held())!.pendingSaves).toBeUndefined();
    expect(toGm.filter((m) => m.event === 'effect.hook')).toHaveLength(1);
  });

  it('comes with its token: the areas go as the effects do', async () => {
    await begin();
    await agent.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mage`).expect(200);
    await gone();
  });

  it('comes with a long rest, not with a short one', async () => {
    await begin();
    await call(gm, 'time.pass', { rest: 'short' });
    await sleep(300);
    expect(await held()).not.toBeNull();
    // Of no effect: what only the state and an area hold ends too.
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    gm.emit('time.pass', { rest: 'long' });
    await until(async () => !(await held()));
    expect(await held()).toBeNull();
    await gone();
  });

  it('tells a player nothing where what ends is hidden from them', async () => {
    await cast('Bless', { secret: true });
    await sleep(200);
    heard.length = 0;
    await change({ end: true });
    await sleep(200);
    expect(heard).toEqual([]);
  });
});

describe('damage', () => {
  it('suggest: owes one save for each hit, DC 10 or half the damage, and the GM\'s card has it', async () => {
    await automation({ concentration: 'suggest' });
    await say('Bless');
    toGm.length = 0;
    await hurt(8);
    await hurt(26);
    expect((await held())!.pendingSaves).toEqual([{ dc: 10, damage: 8 }, { dc: 13, damage: 26 }]);
    await until(() => toGm.filter((m) => m.event === 'token.creature.state').length > 1);
    expect(results()).toEqual([]);
    // Rolled on the GM's word, with the stat block's own bonus, secret; a success keeps it.
    const answer = await change({ save: 'roll' });
    expect(answer.creature!.concentration!.pendingSaves).toEqual([{ dc: 13, damage: 26 }]);
    const roll = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } });
    expect(roll).toMatchObject({ expression: '1d20+50', secret: true, purpose: 'Constitution Save (Concentration)' });
    await until(() => results().length > 0);
    expect(results()).toEqual([expect.objectContaining({ tokenId: 'mage', spell: 'Bless', passed: true, ended: false, dc: 10, damage: 8, total: roll.result })]);
    expect((await change({ save: 'dismiss' })).creature!.concentration!.pendingSaves).toBeUndefined();
    expect(await change({ save: 'roll' })).toMatchObject({ ok: false, error: 'It owes no concentration save' });
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(1);
  });

  it('suggest: a failure leaves the end to the GM', async () => {
    await setTokens(-50);
    await automation({ concentration: 'suggest' });
    await cast('Bless');
    await hurt(8);
    await change({ save: 'roll' });
    await until(() => results().length > 0);
    expect(results()[0]).toMatchObject({ passed: false, ended: false });
    // The offer is kept on the token until it is answered; no roll takes it again.
    expect(await held()).toMatchObject({ spell: 'Bless', pendingSaves: [{ dc: 10, damage: 8, total: results()[0].total }] });
    expect(await change({ save: 'roll' })).toMatchObject({ ok: false, error: 'It owes no concentration save' });
    // Answered twice at once (two windows): the second answer finds no offer and leaves the next save owed.
    await hurt(8);
    await change({ save: 'dismiss', offer: true });
    expect(await change({ save: 'dismiss', offer: true })).toMatchObject({ ok: true });
    expect((await held())!.pendingSaves).toEqual([{ dc: 10, damage: 8 }]);
    await change({ save: 'dismiss' });
    expect((await held())!.pendingSaves).toBeUndefined();
  });

  it('auto: rolls by itself, and a failure ends the spell', async () => {
    await cast('Bless');
    await hurt(8);
    await until(() => results().length > 0);
    expect(results()[0]).toMatchObject({ passed: true, ended: false });
    await until(async () => !(await held())?.pendingSaves);
    expect(await held()).toMatchObject({ spell: 'Bless' });
    await setTokens(-50, { creatureState: { concentration: await held() } });
    toGm.length = 0;
    await hurt(8);
    await until(async () => !(await held()));
    expect(await held()).toBeNull();
    expect(await rowsHeld()).toHaveLength(0);
    await until(() => results().length > 0);
    expect(results()[0]).toMatchObject({ passed: false, ended: true, spell: 'Bless' });
  });

  it('counts proficiency, an effect\'s dice, and advantage and disadvantage on the save', async () => {
    await automation({ concentration: 'suggest' });
    await setTokens(5);
    await say('Bless');
    const on = (mode: 'adv' | 'dis') => prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'mage', effect: toJson({ name: mode, source: { kind: 'manual', name: mode }, modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'con' }, mode }] }) } });
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'mage', effect: toJson(srdSpellEffect('bane')) } });
    await on('adv');
    await hurt(8);
    await change({ save: 'roll' });
    expect(await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } })).toMatchObject({ expression: '2d20kh1-1d4+5', purpose: expect.stringContaining('Advantage') });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await on('dis');
    await hurt(8);
    await change({ save: 'roll' });
    expect(await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } })).toMatchObject({ expression: '2d20kl1+5' });
  });

  it('is what the GM lowers by hand too, temporary hit points counted; a lower maximum and healing are not', async () => {
    await automation({ concentration: 'suggest' });
    await setTokens(50, { hp: { current: 60, max: 60, temp: 5 } });
    await say('Bless');
    const put = (hp: object) => agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/mage`).send({ hp }).expect(200);
    await put({ current: 30, max: 60, temp: 0 });
    expect((await held())!.pendingSaves).toEqual([{ dc: 17, damage: 35 }]);
    await put({ current: 50, max: 60, temp: 0 });
    await put({ current: 40, max: 40, temp: 0 });
    expect((await held())!.pendingSaves).toHaveLength(1);
  });

  it('asks nothing of a creature that concentrates on nothing', async () => {
    await hurt(8);
    await sleep(100);
    expect((await tokenOf()).creatureState).toBeUndefined();
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });
});

describe('a copied map', () => {
  it('starts without it, and its areas are nobody\'s: the end at the source reaches nothing in the copy', async () => {
    await place('Web');
    const { body } = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({}).expect(201);
    const copyId = (body.map ?? body).id as string;
    const copy = await prisma.map.findUniqueOrThrow({ where: { id: copyId }, include: { areas: true } });
    expect(readTokens(copy.tokens).map((t) => t.creatureState)).toEqual([undefined, undefined, undefined]);
    expect(copy.areas).toMatchObject([{ label: 'Web', concentrationOf: null }]);
    await change({ end: true });
    expect(await prisma.mapArea.count({ where: { mapId: copyId } })).toBe(1);
  });

  it('nor does a token placed with a state of its own', async () => {
    await say('Bless');
    const { id: _id, ...mage } = await tokenOf();
    const res = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ ...mage, name: 'copy' });
    expect(res.status).toBe(201);
    const copy = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.name === 'copy');
    expect(copy).toMatchObject({ name: 'copy', statBlock: { ac: 12 } });
    expect(copy).not.toHaveProperty('creatureState');
  });
});
