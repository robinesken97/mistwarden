// Added for Mistwarden on 2026-12-19.
/**
 * Follow-up to statBlockSaveSecret.integration.test.ts (PR #447):
 *
 * - The server's "GM alone" rolls (a plain creature's save, a hidden zone's damage, a recharge) are made as the member
 *   who holds the GM seat, not as `Campaign.ownerId`: after a hand-over the owner is a player and gets none of them,
 *   live or in the dice history; the GM does.
 * - The caster of a zone (its author, a player) is told whether a creature saved, by the outcome word alone
 *   (`effect.hook`): only of a creature they are sent whose save is secret, nothing of a hidden creature or row, no number.
 *   A player's glyph is always hidden (mapAreas playersGlyph), so its caster is told nothing.
 *
 * Requires PostgreSQL at DATABASE_URL.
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
import { clearState } from '../initiativeState';
import { gmRoller } from '../../services/dice';

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `gmseat-${name}-${runId}@test.mistwarden.local`;

// `owner` created the campaign and handed the GM seat to `gm`: still the owner, a player now.
type Who = 'gm' | 'owner' | 'alice';
const WHO: Who[] = ['gm', 'owner', 'alice'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], owner: [], alice: [] };
let campaignId: string, mapId: string, pcId: string;

const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', hp: { current: 60, max: 60, temp: 0 },
  statBlock: { savingThrows: { dex: 23 }, abilities: { dex: 12 } }, ...extra,
});
// `ghost` is hidden from the players; the save bonus +23 is the sentinel.
const tokens = () => [tok('orc', 2, 2), tok('ghost', 2, 4, { visible: false }), tok('imp', 2, 6), tok('bat', 2, 8), tok('elk', 2, 10), tok('fox', 2, 12), tok('veil', 2, 14, { name: 'Veilwalker', nameHidden: true }), tok('pc', 2, 16, { controlledBy: ids.owner, characterId: pcId, type: 'player', hp: null, statBlock: undefined })];

type Roll = { id: string; userId: string; result: number; kind: string | null; purpose: string | null; label: string | null; secret: boolean };
const sheet = {
  characterName: 'Aldra', class: 'Wizard', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: {
    strength: { score: 10, modifier: 0 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
};
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; id?: string; error?: string }>;
/** The rolls `who` was sent whose purpose names `name`, by event. */
const rollsTo = (who: Who, name: string, event = 'dice.rolled') =>
  heard[who].filter(([e, p]) => e === event && !!(p as Roll).purpose?.includes(name)).map(([, p]) => p as Roll);
const historyOf = async (who: Who, name: string) =>
  ((await agents[who].get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body as { rolls: Roll[] }).rolls.filter((r) => !!r.purpose?.includes(name));
/** What the caster was told about `name`: the `effect.hook` payloads. */
const toldAbout = (who: Who, name: string) => heard[who].filter(([e, p]) => e === 'effect.hook' && String((p as { text?: string }).text).startsWith(`${name}:`)).map(([, p]) => p as Record<string, unknown>);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
/** Before a check that a socket was sent nothing: a public roll made last has reached every socket (emits arrive in order). */
async function barrier(): Promise<void> {
  const label = `barrier ${randomUUID().slice(0, 8)}`;
  expect(await ask('gm', 'dice.roll', { expression: '1d1', label })).toMatchObject({ ok: true });
  await until(() => WHO.every((who) => heard[who].some(([e, p]) => e === 'dice.rolled' && (p as Roll).label === label)), 'the barrier roll on every socket');
}
// Letters only, so a digit in a payload is never the name's.
const named = (base: string) => `${base} ${[...randomUUID().slice(0, 6)].map((c) => String.fromCharCode(97 + (parseInt(c, 16) || 0))).join('')}`;

async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = new Promise<void>((resolve) => sockets.gm.once('token.moved', () => resolve()));
  sockets.gm.emit('token.move.start', { tokenId, mapId });
  sockets.gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}

/** A damage zone with a Dexterity save on cell (15, y), entered by `tokenId`, placed by the GM and authored by `author`. */
async function zoneSave(tokenId: string, y: number, name: string, extra: Record<string, unknown> = {}, author?: Who): Promise<void> {
  const { x, y: cy } = centre(15, y);
  expect(await ask('gm', 'area:add', {
    mapId, area: { shape: 'sphere', anchorX: x, anchorY: cy, sizeFt: 5, exact: true, element: 'none', effect: 'damage', label: name, damage: '2d10', damageType: 'radiant', saveAbility: 'dex', saveDc: 27, ...extra },
  })).toMatchObject({ ok: true });
  if (author) await prisma.mapArea.updateMany({ where: { mapId, label: name }, data: { authorId: ids[author] } });
  await move(tokenId, 15, y);
}

/** A trigger on cell (10, y), crossed by `tokenId`, then resolved by the GM; hidden from the players unless `shown`. */
async function triggerSave(tokenId: string, y: number, name: string, shown: boolean, author?: Who): Promise<void> {
  const { x, y: cy } = centre(10, y);
  expect(await ask('gm', 'area:add', {
    mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: cy, exact: false, element: 'fire', label: name, damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: 27, hiddenFromPlayers: !shown },
  })).toMatchObject({ ok: true });
  if (author) await prisma.mapArea.updateMany({ where: { mapId, label: name }, data: { authorId: ids[author] } });
  await move(tokenId, 8, y);
  const before = heard.gm.filter(([e]) => e === 'trigger.fired').length;
  await move(tokenId, 12, y);
  await until(() => heard.gm.filter(([e]) => e === 'trigger.fired').length > before, 'trigger.fired');
  const card = heard.gm.filter(([e]) => e === 'trigger.fired').at(-1)![1] as { id: string };
  expect(await ask('gm', 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true });
}

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Seat ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Seat ${runId}`, ownerId: ids.owner, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', automation: { effects: 'suggest', attackDamage: 'suggest' } } })).id;
  pcId = (await prisma.character.create({ data: { userId: ids.owner, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.owner, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [] },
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
  clearState(campaignId);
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

describe('after a GM-seat hand-over (the owner is a player)', () => {
  it('a plain creature\'s zone save and a hidden zone\'s damage go to the GM, not to the old GM', async () => {
    const name = named('Rune');
    await zoneSave('orc', 2, name, { audience: 'GM' });
    await until(() => rollsTo('gm', name).some((r) => r.kind === 'save') && rollsTo('gm', name).some((r) => r.kind === 'damage'), 'the GM\'s copies');
    await barrier();
    for (const who of ['owner', 'alice'] as const) {
      expect(rollsTo(who, name)).toEqual([]);
      expect(rollsTo(who, name, 'dice.rolled.secret')).toEqual([]);
      expect(await historyOf(who, name)).toEqual([]);
    }
    const mine = rollsTo('gm', name);
    expect(mine.map((r) => r.userId)).toEqual([ids.gm, ids.gm]);
    expect(mine.every((r) => r.secret)).toBe(true);
    expect((await historyOf('gm', name)).map((r) => r.userId)).toEqual([ids.gm, ids.gm]);
  });

  it('the roller is the GM seat; with two GM rows the one seated first; with none, nobody', async () => {
    expect(await gmRoller(campaignId)).toEqual({ campaignId, userId: ids.gm, role: 'GM' });
    const seat = (userId: string, data: { role?: 'GM' | 'PLAYER'; joinedAt?: Date }) => prisma.campaignMembership.update({ where: { userId_campaignId: { userId, campaignId } }, data });
    try {
      await seat(ids.gm, { joinedAt: new Date('2026-01-01') });
      await seat(ids.alice, { role: 'GM', joinedAt: new Date('2026-06-01') });
      expect((await gmRoller(campaignId))?.userId).toBe(ids.gm);
      await prisma.campaignMembership.updateMany({ where: { campaignId, role: 'GM' }, data: { role: 'PLAYER' } });
      expect(await gmRoller(campaignId)).toBeNull();
    } finally {
      await seat(ids.alice, { role: 'PLAYER' });
      await seat(ids.gm, { role: 'GM' });
    }
  });
});

describe('the caster of a zone learns the outcome word', () => {
  it('the player who placed it is told Success or Fail of a visible creature, the text and nothing else', async () => {
    const name = named('Wall');
    await zoneSave('orc', 6, name, {}, 'alice');
    await until(() => toldAbout('alice', name).length > 0 && rollsTo('gm', name).some((r) => r.kind === 'save'), 'the outcome word');
    await barrier();
    const told = toldAbout('alice', name);
    expect(told).toHaveLength(1);
    // The GM's roll: the bonus +23 and the DC 27 are the sentinels, and the total is what the word must not carry.
    const total = rollsTo('gm', name).find((r) => r.kind === 'save')!.result;
    expect(told[0]).toEqual({ effect: name, text: `${name}: orc ${total >= 27 ? 'Success' : 'Fail'}`, tokenId: 'orc' });
    expect(JSON.stringify(told[0])).not.toMatch(new RegExp(`\\b(23|27|${total})\\b`));
    // (A visible zone's damage roll is public, as before: it carries no save.)
    expect(rollsTo('alice', name).filter((r) => r.kind === 'save')).toEqual([]);
    expect(rollsTo('alice', name, 'dice.rolled.secret')).toEqual([]);
    expect(toldAbout('owner', name)).toEqual([]);
  });

  it('a creature whose name is withheld is named as the caster is sent it: "Unknown creature"', async () => {
    const name = named('Mist');
    await zoneSave('veil', 14, name, {}, 'alice');
    await until(() => toldAbout('alice', name).length > 0, 'the outcome word');
    await barrier();
    expect(toldAbout('alice', name)).toEqual([expect.objectContaining({ text: expect.stringMatching(new RegExp(`^${name}: Unknown creature (Success|Fail)$`)) })]);
    expect(JSON.stringify(heard.alice.filter(([e]) => e === 'effect.hook'))).not.toContain('Veilwalker');
  });

  it('a player character\'s save is public anyway: the caster gets the roll, no extra word', async () => {
    const name = named('Burn');
    await zoneSave('pc', 16, name, {}, 'alice');
    await until(() => rollsTo('alice', name).some((r) => r.kind === 'save'), 'the public save');
    await barrier();
    expect(rollsTo('alice', name).filter((r) => r.kind === 'save')).toHaveLength(1);
    expect(toldAbout('alice', name)).toEqual([]);
  });

  it.each([
    ['a creature the caster is not sent', async (name: string) => zoneSave('ghost', 4, name, {}, 'alice')],
    ['a hidden zone', async (name: string) => zoneSave('imp', 10, name, { audience: 'GM' }, 'alice')],
    ['a hidden glyph', async (name: string) => triggerSave('bat', 12, name, false, 'alice')],
  ])('%s: the caster is told nothing', async (_what, run) => {
    const name = named('Hush');
    await run(name);
    await until(() => rollsTo('gm', name).some((r) => r.kind === 'save'), 'the save');
    await barrier();
    expect(toldAbout('alice', name)).toEqual([]);
    expect(heard.alice.filter(([e, p]) => e === 'effect.hook' && String((p as { text?: string }).text).includes(name))).toEqual([]);
    expect(rollsTo('alice', name).filter((r) => r.kind === 'save')).toEqual([]);
  });

  it('a zone the GM placed tells no player', async () => {
    const name = named('Pit');
    await zoneSave('elk', 14, name);
    await until(() => rollsTo('gm', name).some((r) => r.kind === 'save'), 'the save');
    await barrier();
    expect(toldAbout('alice', name)).toEqual([]);
  });
});
