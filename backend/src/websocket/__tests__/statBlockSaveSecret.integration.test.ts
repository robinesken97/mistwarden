// Added for Mistwarden on 2026-12-19.
/**
 * A plain creature's save (a stat block, no sheet) rolled outside a combat event, by a trigger's Resolve or a zone's
 * dice (services/effectClock.ts rollRowSave; a turn hook's in effectClock.test.ts): the roll names the creature's save
 * bonus in its expression and the DC in its label, so it is the GMs' and the controlling player's alone, as a combat
 * event sends it (services/combatEventView.ts readsSave). Live and in the dice history alike.
 *
 * - No player controls it: the GM alone; no player, no spectator.
 * - A player controls it: that player (their roll) and the GM (dice.rolled.secret); no other player, no spectator.
 * - A hidden trigger's save is the GM's alone, whoever controls the creature, a PC's included.
 * - The DC is in the label only where the roll reaches the GMs alone, or `playersSeeTargetNumbers` is on.
 * - A PC (a sheet every member reads) keeps its save the table's.
 *
 * Found by roleLeakSweep.integration.test.ts. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { clearState, setState } from '../initiativeState';

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `sbsave-${name}-${runId}@test.mistwarden.local`;

type Who = 'gm' | 'alice' | 'carl' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'carl', 'spec'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], carl: [], spec: [] };
let campaignId: string, mapId: string, pcId: string;

const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', hp: { current: 60, max: 60, temp: 0 }, ...extra,
});
// The save bonuses are the sentinels: +23 the orc's, +17 the wolf's (Dexterity and Wisdom).
const tokens = () => [
  tok('orc', 2, 2, { statBlock: { savingThrows: { dex: 23 }, abilities: { dex: 12 } } }),
  tok('wolf', 2, 4, { controlledBy: ids.alice, statBlock: { savingThrows: { dex: 17, wis: 17 }, abilities: { dex: 15, wis: 12 } } }),
  tok('pc', 2, 6, { controlledBy: ids.alice, characterId: pcId, type: 'player', hp: null }),
];
const sheet = {
  characterName: 'Aldra', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: {
    strength: { score: 10, modifier: 0 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
};

type Roll = { id: string; userId: string; kind: string | null; purpose: string | null; expression: string; label: string | null; secret: boolean };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; id?: string; error?: string }>;
/** The save rolls `who` was sent for `name` (a trigger's or zone's label), by event. */
const savesTo = (who: Who, name: string, event = 'dice.rolled') =>
  heard[who].filter(([e, p]) => e === event && (p as Roll).kind === 'save' && !!(p as Roll).purpose?.includes(name)).map(([, p]) => p as Roll);
const historyOf = async (who: Who, name: string) =>
  ((await agents[who].get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body as { rolls: Roll[] }).rolls.filter((r) => r.kind === 'save' && !!r.purpose?.includes(name));
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
/**
 * Before a check that a socket was sent nothing: the GM makes a public roll now, and every socket is waited for until it
 * has it. A socket's emits arrive in the order they were sent, so whatever the save sent a socket has arrived by then.
 */
async function barrier(): Promise<void> {
  const label = `barrier ${randomUUID().slice(0, 8)}`;
  expect(await ask('gm', 'dice.roll', { expression: '1d1', label })).toMatchObject({ ok: true });
  await until(() => WHO.every((who) => heard[who].some(([e, p]) => e === 'dice.rolled' && (p as Roll).label === label)), 'the barrier roll on every socket');
}
const switchTo = (on: boolean) => prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: on } });
const shownTrigger = (tokenId: string, y: number, name: string) => triggerSave(tokenId, y, name, true);

async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = new Promise<void>((resolve) => sockets.gm.once('token.moved', () => resolve()));
  sockets.gm.emit('token.move.start', { tokenId, mapId });
  sockets.gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}

/** A trigger on cell (10, y), crossed by `tokenId` from (8, y) to (12, y), then resolved by the GM; hidden from the players unless `shown`. */
async function triggerSave(tokenId: string, y: number, name: string, shown = false): Promise<void> {
  const { x, y: cy } = centre(10, y);
  const placed = await ask('gm', 'area:add', {
    mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: cy, exact: false, element: 'fire', label: name, damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: 27, hiddenFromPlayers: !shown },
  });
  expect(placed).toMatchObject({ ok: true });
  await move(tokenId, 8, y);
  const before = heard.gm.filter(([e]) => e === 'trigger.fired').length;
  await move(tokenId, 12, y);
  await until(() => heard.gm.filter(([e]) => e === 'trigger.fired').length > before, 'trigger.fired');
  const card = heard.gm.filter(([e]) => e === 'trigger.fired').at(-1)![1] as { id: string };
  expect(await ask('gm', 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true });
}

/** A damage zone with a Dexterity save on cell (15, y), entered by `tokenId`; `extra` sets more of the area (its audience). */
async function zoneSave(tokenId: string, y: number, name: string, extra: Record<string, unknown> = {}): Promise<void> {
  const { x, y: cy } = centre(15, y);
  const placed = await ask('gm', 'area:add', {
    mapId, area: { shape: 'sphere', anchorX: x, anchorY: cy, sizeFt: 5, exact: true, element: 'none', effect: 'damage', label: name, damage: '2d10', damageType: 'radiant', saveAbility: 'dex', saveDc: 27, ...extra },
  });
  expect(placed).toMatchObject({ ok: true });
  await move(tokenId, 15, y);
}

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Save ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Save ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', automation: { effects: 'suggest', attackDamage: 'suggest' } } })).id;
  pcId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [pcId] },
      { userId: ids.carl, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: FRAME.width, height: FRAME.height, gridSize: FRAME.gridSize, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('a plain creature no player controls', () => {
  it.each([
    ['a trigger\'s', triggerSave, 2],
    ['a zone\'s', zoneSave, 2],
  ] as const)('%s save on it goes to the GM alone, live and in the history', async (_what, roll, y) => {
    const name = `Rune ${randomUUID().slice(0, 6)}`;
    await roll('orc', y, name);
    await until(() => savesTo('gm', name).length > 0, 'the GM\'s copy');
    await barrier();
    expect(savesTo('gm', name)).toEqual([expect.objectContaining({ expression: expect.stringContaining('+23'), label: expect.stringContaining('DC 27'), secret: true })]);
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(savesTo(who, name)).toEqual([]);
      expect(savesTo(who, name, 'dice.rolled.secret')).toEqual([]);
      expect(await historyOf(who, name)).toEqual([]);
    }
    expect(await historyOf('gm', name)).toHaveLength(1);
  });
});

describe('a plain creature a player controls', () => {
  afterEach(() => switchTo(false));

  it.each([
    ['a shown trigger\'s', shownTrigger, 4],
    ['a zone\'s', zoneSave, 4],
  ] as const)('%s save on it goes to that player and the GM, to no other member, live and in the history; no DC in the label', async (_what, roll, y) => {
    const name = `Ward ${randomUUID().slice(0, 6)}`;
    await roll('wolf', y, name);
    await until(() => savesTo('alice', name).length > 0 && savesTo('gm', name, 'dice.rolled.secret').length > 0, 'Alice\'s and the GM\'s copies');
    await barrier();
    // Rolled as Alice's: hers live, the GM's audit copy. playersSeeTargetNumbers is off: the label names no DC.
    expect(savesTo('alice', name)).toEqual([expect.objectContaining({ userId: ids.alice, expression: expect.stringContaining('+17'), secret: true })]);
    expect(savesTo('alice', name)[0].label).not.toMatch(/DC 27/);
    expect(savesTo('gm', name, 'dice.rolled.secret')).toHaveLength(1);
    for (const who of ['carl', 'spec'] as const) {
      expect(savesTo(who, name)).toEqual([]);
      expect(await historyOf(who, name)).toEqual([]);
    }
    expect(await historyOf('alice', name)).toEqual([expect.not.objectContaining({ label: expect.stringMatching(/DC 27/) })]);
    expect(await historyOf('gm', name)).toHaveLength(1);
  });

  it('names the DC in that player\'s label once playersSeeTargetNumbers is on', async () => {
    await switchTo(true);
    const name = `Ward ${randomUUID().slice(0, 6)}`;
    await zoneSave('wolf', 8, name);
    await until(() => savesTo('alice', name).length > 0, 'Alice\'s copy');
    expect(savesTo('alice', name)[0].label).toMatch(/DC 27/);
  });

  it('keeps a hidden trigger\'s save on it the GM\'s alone: that player is sent nothing, not its name nor its DC', async () => {
    const name = `Glyph ${randomUUID().slice(0, 6)}`;
    await triggerSave('wolf', 10, name);
    await until(() => savesTo('gm', name).length > 0, 'the GM\'s copy');
    await barrier();
    expect(savesTo('gm', name)).toEqual([expect.objectContaining({ userId: ids.gm, expression: expect.stringContaining('+17'), label: expect.stringContaining('DC 27'), secret: true })]);
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(JSON.stringify(heard[who])).not.toContain(name);
      expect(await historyOf(who, name)).toEqual([]);
    }
  });
});

describe('a PC, a sheet every member reads', () => {
  it('keeps its zone save the table\'s, without the DC while playersSeeTargetNumbers is off', async () => {
    const name = `Beam ${randomUUID().slice(0, 6)}`;
    await zoneSave('pc', 6, name);
    await until(() => savesTo('carl', name).length > 0, 'Carl\'s copy');
    expect(savesTo('carl', name)[0]).toMatchObject({ secret: false });
    expect(savesTo('carl', name)[0].label).not.toMatch(/DC 27/);
    expect(savesTo('spec', name)).toHaveLength(1);
    expect(await historyOf('carl', name)).toHaveLength(1);
  });

  it('keeps a hidden trigger\'s save on it the GM\'s alone', async () => {
    const name = `Glyph ${randomUUID().slice(0, 6)}`;
    await triggerSave('pc', 12, name);
    await until(() => savesTo('gm', name).length > 0, 'the GM\'s copy');
    await barrier();
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(JSON.stringify(heard[who])).not.toContain(name);
      expect(await historyOf(who, name)).toEqual([]);
    }
  });
});

describe('what the first round of tests left out', () => {
  afterEach(() => switchTo(false));

  it('keeps a shown trigger\'s save on a creature no player controls the GM\'s alone, the DC in its label', async () => {
    const name = `Rune ${randomUUID().slice(0, 6)}`;
    await shownTrigger('orc', 14, name);
    await until(() => savesTo('gm', name).length > 0, 'the GM\'s copy');
    await barrier();
    expect(savesTo('gm', name)).toEqual([expect.objectContaining({ userId: ids.gm, expression: expect.stringContaining('+23'), label: expect.stringContaining('DC 27'), secret: true })]);
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(savesTo(who, name)).toEqual([]);
      expect(savesTo(who, name, 'dice.rolled.secret')).toEqual([]);
      expect(await historyOf(who, name)).toEqual([]);
    }
    expect(await historyOf('gm', name)).toHaveLength(1);
  });

  it('sends a turn hook\'s save on a creature a player controls to that player and the GM alone, live and in the history', async () => {
    const name = `Hold ${randomUUID().slice(0, 6)}`;
    const hold = {
      name, source: { kind: 'spell', name: 'Hold Person' }, duration: { rounds: 10 }, modifiers: [{ kind: 'condition', condition: 'paralyzed' }],
      hooks: [{ at: 'turnStart', of: 'target', action: { save: { ability: 'wis', dc: 27 }, onSuccess: 'end' } }],
    };
    expect(await ask('gm', 'effect.apply', { targets: [{ tokenId: 'wolf' }], effect: hold })).toMatchObject({ ok: true });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [{ tokenId: 'wolf', mapId, name: 'wolf', imageUrl: '', initiative: 20, hp: null, type: 'npc', disposition: null, characterId: null }] });
    try {
      sockets.gm.emit('initiative.start'); // the wolf's turn starts: its Wisdom save
      await until(() => savesTo('alice', name).length > 0 && savesTo('gm', name, 'dice.rolled.secret').length > 0, 'Alice\'s and the GM\'s copies');
      await barrier();
      expect(savesTo('alice', name)).toEqual([expect.objectContaining({ userId: ids.alice, expression: expect.stringContaining('+17'), secret: true })]);
      expect(savesTo('alice', name)[0].label).not.toMatch(/DC 27/);
      for (const who of ['carl', 'spec'] as const) {
        expect(savesTo(who, name)).toEqual([]);
        expect(await historyOf(who, name)).toEqual([]);
      }
      expect(await historyOf('alice', name)).toHaveLength(1);
      expect(await historyOf('gm', name)).toHaveLength(1);
    } finally {
      clearState(campaignId);
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });

  it('keeps a hidden zone\'s (audience GM) save the GM\'s alone, on a creature a player controls too', async () => {
    const name = `Shroud ${randomUUID().slice(0, 6)}`;
    // A Wisdom save: a Dexterity save of the wolf, paralyzed if the Hold Person above held, fails with no roll.
    await zoneSave('wolf', 16, name, { audience: 'GM', saveAbility: 'wis' });
    await until(() => savesTo('gm', name).length > 0, 'the GM\'s copy');
    await barrier();
    expect(savesTo('gm', name)).toEqual([expect.objectContaining({ userId: ids.gm, expression: expect.stringContaining('+17'), label: expect.stringContaining('DC 27'), secret: true })]);
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(JSON.stringify(heard[who])).not.toContain(name);
      expect(await historyOf(who, name)).toEqual([]);
    }
  });

  it('names the DC in a PC\'s public zone save once playersSeeTargetNumbers is on', async () => {
    await switchTo(true);
    const name = `Beam ${randomUUID().slice(0, 6)}`;
    await zoneSave('pc', 18, name);
    await until(() => savesTo('carl', name).length > 0, 'Carl\'s copy');
    expect(savesTo('carl', name)[0]).toMatchObject({ secret: false, label: expect.stringContaining('DC 27') });
    expect(savesTo('spec', name)).toHaveLength(1);
    expect((await historyOf('carl', name))[0]).toMatchObject({ label: expect.stringContaining('DC 27') });
  });
});
