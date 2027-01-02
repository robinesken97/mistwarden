// Added for Mistwarden on 2026-12-19.
/**
 * A zone's dice per member (services/areaZones.ts zoneDamage, utils/logVisibility.ts): whoever is sent the creature when
 * the dice meet it gets the roll, live, in the dice history and in the players' AI summary; nobody else does. One
 * spectator, or one player whose character is not on the map, takes the dice away from no one.
 *
 * Over real sockets, GET dice-rolls and visibleLog. Every "was sent nothing" is read after barrier(), beside a check that
 * the GM was sent it. Requires PostgreSQL at DATABASE_URL.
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
import { clearOffers } from '../../services/reactions';
import { clearPushesMade } from '../../services/pushGrants';
import { clearRammed } from '../../services/areaMove';
import { visibleLog } from '../../services/playerAi';
import * as effects from '../../services/effects';

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `zonedice-${name}-${runId}@test.mistwarden.local`;
/** carl: a spectator. dina: a player whose character is not on the map. */
type Who = 'gm' | 'alice' | 'bob' | 'carl' | 'dina';
const WHO: Who[] = ['gm', 'alice', 'bob', 'carl', 'dina'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard = { gm: [], alice: [], bob: [], carl: [], dina: [] } as Record<Who, Array<[string, unknown]>>;
let campaignId: string, mapId: string, bobPc: string;

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 10, modifier: 0 }, constitution: { score: 10, modifier: 0 },
  intelligence: { score: 10, modifier: 0 }, wisdom: { score: 10, modifier: 0 }, charisma: { score: 10, modifier: 0 },
};
const sheet = (name: string) => ({
  characterName: name, classes: [{ name: 'Fighter', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3,
  acMode: 'manual', armorClass: 12, stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
});

const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
type TestToken = { id: string; position: { x: number; y: number } } & Record<string, unknown>;
const tokens = (): TestToken[] => [
  { ...base, id: 'ilse', name: 'Ilse', position: { x: 3, y: 5 }, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bran', name: 'Brannoc', position: { x: 17, y: 5 }, controlledBy: ids.bob, type: 'player', hp: null, ...(bobPc && { characterId: bobPc }) },
  { ...base, id: 'orc', name: 'Grishnak', position: { x: 4, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: { ac: 10, savingThrows: { con: -30, dex: -30 }, abilities: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } } },
];
const setMap = (over: Record<string, (t: TestToken) => TestToken> = {}, lit = true, wall?: number) => prisma.map.update({
  where: { id: mapId },
  data: {
    lightingEnabled: lit, globalIllumination: true, wallSegments: toJson(wall === undefined ? [] : [{ id: 'w', x1: wall, y1: 0, x2: wall, y2: 1000, type: 'wall' }]),
    tokens: toJson(tokens().map((t) => (over[t.id] ? over[t.id](t) : t))),
  },
});

type Roll = { characterName: string | null; kind: string | null; purpose: string | null; secret: boolean; userId: string | null; userName: string | null; breakdown?: unknown };
type Reply = { ok: boolean; contest?: { id: string } };
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Reply>;
const of = <T = Record<string, unknown>>(who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p as T);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
/** A public roll the GM makes last: once every socket has it, whatever was sent before has arrived too. */
async function barrier(): Promise<void> {
  const label = `barrier ${randomUUID().slice(0, 8)}`;
  expect(await ask('gm', 'dice.roll', { expression: '1d1', label })).toMatchObject({ ok: true });
  await until(() => WHO.every((who) => of<{ label?: string }>(who, 'dice.rolled').some((p) => p.label === label)), 'the barrier roll');
}
const history = async (who: Who) => ((await agents[who].get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;
const ZONE = 'Flaming Sphere';
/** The rolls of one purpose each member was sent, live (a GM's copy of a secret roll included) and in the dice history: `kind name`. */
async function rollsFor(who: Who, purpose: string): Promise<{ live: string[]; stored: string[]; ai: string[] }> {
  const told = (rolls: Roll[]) => rolls.filter((r) => r.purpose?.includes(purpose)).map((r) => `${r.kind} ${r.characterName}`).sort();
  // The AI summary holds a line per roll, by the roller's character name: the same rolls as the history.
  const ai = (await summary(who)).split('\n').filter((l) => l.includes(purpose)).map((l) => /\] (.+?) rolled /.exec(l)![1]).sort();
  return { live: told([...of<Roll>(who, 'dice.rolled'), ...of<Roll>(who, 'dice.rolled.secret')]), stored: told(await history(who)), ai };
}
const zoneRolls = (who: Who) => rollsFor(who, ZONE);
const both = (rolls: string[]) => ({ live: rolls, stored: rolls, ai: rolls.map((r) => r.replace(/^\w+ /, '')).sort() });
const summary = (who: Who) => visibleLog(campaignId, ids[who], who === 'gm', new Date(0), new Date());

const zone = (x: number, y: number) => ({
  shape: 'sphere' as const, anchorX: centre(x, y).x, anchorY: centre(x, y).y, sizeFt: 5, exact: true, label: ZONE, damage: '2d6', damageType: 'fire',
  saveAbility: 'dex', saveDc: 14, authorId: ids.gm,
});
const put = (x: number, y: number) => prisma.mapArea.create({ data: { mapId, ...zone(x, y) } });
/** A token walks into a sphere at (x, y), and the zone's last line, `area.damage`, arrives. */
const walksIn = async (tokenId: string, x: number, y: number) => {
  await put(x, y);
  const moved = new Promise<void>((resolve) => { sockets.gm.once('token.moved', () => resolve()); });
  sockets.gm.emit('token.move.start', { tokenId, mapId });
  sockets.gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
  await until(() => of('gm', 'area.damage').length === 1, 'area.damage');
  await barrier();
};
const orcWalksIn = () => walksIn('orc', 4, 8);

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Dice ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `ZoneDice ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  bobPc = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Brannoc')) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM' }, { userId: ids.alice, campaignId, role: 'PLAYER' }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobPc] },
    { userId: ids.carl, campaignId, role: 'SPECTATOR' }, { userId: ids.dina, campaignId, role: 'PLAYER' },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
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
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  clearPushesMade();
  clearRammed();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await setMap();
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' }, rules: {}, playersSeeTargetNumbers: false } });
  await barrier();
  for (const who of WHO) heard[who] = [];
});

describe('a contest\'s roll on a lit map, per member', () => {
  it('names its creature to the players who are sent it only, live, in the history and in the AI summary', async () => {
    await setMap({}, true, 600);
    const started = await ask('gm', 'contest.start', { tokenId: 'orc', targetTokenId: 'ilse', mapId, kind: 'grapple' });
    expect(started).toMatchObject({ ok: true });
    expect(await ask('gm', 'contest.roll', { contestId: started.contest!.id, side: 'attacker', skill: 'athletics', expression: '1d20+3' })).toMatchObject({ ok: true });
    await barrier();
    expect(await rollsFor('alice', 'Grapple')).toEqual(both(['check Grishnak']));
    for (const who of ['bob', 'carl', 'dina'] as const) expect(await rollsFor(who, 'Grapple')).toEqual(both([]));
    expect(await rollsFor('gm', 'Grapple')).toEqual(both(['check Grishnak']));
    expect(await summary('alice')).toContain('Grishnak rolled 1d20+3 (Athletics (Grapple))');
    for (const who of ['bob', 'carl', 'dina'] as const) expect(await summary(who)).not.toContain('Grishnak');
  });
});

describe('what the audience copy tells', () => {
  /** A member's live and stored copies of the rolls with this purpose. */
  const copies = async (who: Who, purpose: string) => [
    ...of<Roll>(who, 'dice.rolled').filter((r) => r.purpose?.includes(purpose)),
    ...(await history(who)).filter((r) => r.purpose?.includes(purpose)),
  ];

  it('an obscured creature a player controls: a member sent the shape reads neither its name nor who controls it, live or stored', async () => {
    await setMap({ orc: (t) => ({ ...t, obscured: true, controlledBy: ids.bob }) });
    await orcWalksIn();
    const shapeCopies = await copies('alice', 'damage');
    expect(shapeCopies).toHaveLength(2);
    for (const roll of shapeCopies.filter((r) => r.purpose?.includes(ZONE))) {
      expect(roll).toMatchObject({ characterName: 'Unknown creature', userId: null, userName: null, secret: false });
      expect(JSON.stringify(roll)).not.toMatch(new RegExp(`Grishnak|${ids.bob}|Dice bob`));
    }
    // Its controller reads it whole, and as no secret: the roll goes to others as well.
    const own = (await copies('bob', ZONE)).filter((r) => r.kind === 'damage');
    expect(own).toHaveLength(2);
    for (const roll of own) expect(roll).toMatchObject({ characterName: 'Grishnak', userId: ids.bob, secret: false });
    expect(await summary('alice')).not.toMatch(/Grishnak|Dice bob/);
  });

  it('a contest roll a player makes is no secret to them where it goes to others', async () => {
    await setMap({}, true);
    const started = await ask('gm', 'contest.start', { tokenId: 'bran', targetTokenId: 'ilse', mapId, kind: 'grapple', spend: false });
    expect(started).toMatchObject({ ok: true });
    // Carl and Dina are sent nothing, so the roll is kept; Alice and Bob are sent Brannoc.
    expect(await ask('bob', 'contest.roll', { contestId: started.contest!.id, side: 'attacker', skill: 'athletics', expression: '1d20+3' })).toMatchObject({ ok: true });
    await barrier();
    for (const roll of await copies('bob', 'Grapple')) expect(roll).toMatchObject({ secret: false, userId: ids.bob });
    expect(await copies('bob', 'Grapple')).toHaveLength(2);
    expect(await rollsFor('alice', 'Grapple')).toEqual(both(['check Brannoc']));
    for (const who of ['carl', 'dina'] as const) expect(await rollsFor(who, 'Grapple')).toEqual(both([]));
  });

  it('a lit table where only the spectator is sent nothing: the players read the dice, the spectator does not', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...base, id: 'dina', name: 'Dina', position: { x: 6, y: 5 }, controlledBy: ids.dina, type: 'player', hp: null }]) } });
    await orcWalksIn();
    for (const who of ['alice', 'bob', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both(['damage Grishnak']));
    expect(await zoneRolls('carl')).toEqual(both([]));
  });
});

describe('a zone\'s dice on a lit map, per member', () => {
  it('a spectator and a player with no token on the map take the dice from no one who is sent the orc', async () => {
    await setMap({ bran: (t) => ({ ...t, position: { x: 6, y: 5 } }) });
    await orcWalksIn();
    for (const who of ['alice', 'bob'] as const) expect(await zoneRolls(who)).toEqual(both(['damage Grishnak']));
    for (const who of ['carl', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Grishnak', 'save Grishnak']));
  });

  it('a player character\'s dice and its public save go to every player who is sent it, a spectator or a tokenless player or not', async () => {
    await walksIn('bran', 17, 8);
    for (const who of ['alice', 'bob'] as const) expect(await zoneRolls(who)).toEqual(both(['damage Brannoc', 'save Brannoc']));
    for (const who of ['carl', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Brannoc', 'save Brannoc']));
    // The DC is the GM's to read in the label; a player who is sent the roll reads "the save DC".
    expect(JSON.stringify(heard.alice)).not.toMatch(/DC 14/);
  });

  it('a halfling\'s save rolls a natural 1 again (Lucky), and names the rule to no one where a member is sent the character as a shape only', async () => {
    const lucky = { ...sheet('Brannoc'), featuresAndTraits: [{ name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['save'], atMost: 1 } }] };
    await prisma.character.update({ where: { id: bobPc }, data: { data: toJson(lucky) } });
    const ones = jest.spyOn(Math, 'random').mockReturnValue(0);
    const save = (who: Who) => of<Roll>(who, 'dice.rolled').find((r) => r.kind === 'save');
    try {
      await walksIn('bran', 17, 8);
      expect(save('alice')?.purpose).toContain('(Lucky: 1 → 1)');
      await prisma.mapArea.deleteMany({ where: { mapId } });
      for (const who of WHO) heard[who] = [];
      await setMap({ bran: (t) => ({ ...t, obscured: true }) });
      await walksIn('bran', 17, 8);
      expect(save('alice')).toMatchObject({ characterName: 'Unknown creature', purpose: expect.stringContaining('(Reroll: 1 → 1)') });
      expect(JSON.stringify([save('alice'), (await history('alice')).filter((r) => r.characterName === 'Unknown creature')])).not.toContain('Lucky');
    } finally {
      ones.mockRestore();
      await prisma.character.update({ where: { id: bobPc }, data: { data: toJson(sheet('Brannoc')) } });
    }
  });

  it('a player character only its player is sent keeps its dice and its save to that player', async () => {
    await setMap({}, true, 600);
    await walksIn('bran', 17, 8);
    expect(await zoneRolls('bob')).toEqual(both(['damage Brannoc', 'save Brannoc']));
    for (const who of ['alice', 'carl', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both([]));
  });

  it('a split party: who is sent the orc gets its dice, who is not gets none', async () => {
    await setMap({}, true, 600);
    await orcWalksIn();
    expect(await zoneRolls('alice')).toEqual(both(['damage Grishnak']));
    for (const who of ['bob', 'carl', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Grishnak', 'save Grishnak']));
  });

  it('a creature a player controls out of the others\' sight: its controller keeps the dice and the save, the player sent it gets the dice', async () => {
    await setMap({ orc: (t) => ({ ...t, controlledBy: ids.bob }), bran: (t) => ({ ...t, position: { x: 4, y: 7 } }) }, true, 600);
    await orcWalksIn();
    expect(await zoneRolls('bob')).toEqual(both(['damage Grishnak', 'save Grishnak']));
    expect(await zoneRolls('alice')).toEqual(both(['damage Grishnak']));
    for (const who of ['carl', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both([]));
  });

  it('a creature sent only as a shape reads "Unknown creature" to who is sent the shape', async () => {
    await setMap({ orc: (t) => ({ ...t, obscured: true }) });
    await orcWalksIn();
    expect(await zoneRolls('alice')).toEqual(both(['damage Unknown creature']));
    expect(await zoneRolls('bob')).toEqual(both(['damage Unknown creature']));
    for (const who of ['carl', 'dina'] as const) expect(await zoneRolls(who)).toEqual(both([]));
    // The GM's rows are stored under the placeholder too; the name itself is `realName`, theirs alone.
    expect(await zoneRolls('gm')).toEqual(both(['damage Unknown creature', 'save Unknown creature']));
  });

  it('is never read by a member who is sent nothing, nor does the roll carry who it was sent to', async () => {
    await setMap({}, true, 600);
    await orcWalksIn();
    const ours = (rolls: Roll[]) => rolls.filter((r) => r.purpose?.includes(ZONE));
    const aliceLive = ours([...of<Roll>('alice', 'dice.rolled')]);
    const aliceStored = ours(await history('alice'));
    expect(aliceLive).toHaveLength(1);
    expect(aliceStored).toHaveLength(1);
    // The roll is the GM's, shown to Alice as a public roll: no secret mark, no member ids.
    expect(aliceStored[0].secret).toBe(false);
    expect(aliceLive[0].secret).toBe(false);
    // The GM's copy says that members are sent it too, and theirs does not say so.
    for (const copies of [ours([...of<Roll>('gm', 'dice.rolled'), ...of<Roll>('gm', 'dice.rolled.secret')]), ours(await history('gm'))]) {
      expect(copies.filter((r) => r.kind === 'damage')).toMatchObject([{ secret: true, toMembers: true }]);
    }
    for (const text of [JSON.stringify(aliceLive), JSON.stringify(aliceStored)]) {
      expect(text).not.toMatch(/sentTo|shapeOnly|toMembers/);
      for (const who of WHO.filter((w) => w !== 'gm')) expect(text).not.toContain(ids[who]);
    }
    expect(JSON.stringify(heard.bob)).not.toContain('Grishnak');
  });

  it('is in the AI summary of who is sent the orc, and in no one else\'s', async () => {
    await setMap({}, true, 600);
    await orcWalksIn();
    expect(await summary('alice')).toContain(`Grishnak rolled 2d6 (${ZONE} damage (fire))`);
    for (const who of ['bob', 'carl', 'dina'] as const) expect(await summary(who)).not.toContain('Grishnak');
    // The GM's own summary holds it too.
    expect(await summary('gm')).toContain('Grishnak rolled 2d6');
  });

  it('under the map\'s manual fog: the dice are the GM\'s, and the player whose zone it is hears no outcome; with the fog lifted both do', async () => {
    const fogAt = (cells: Array<[number, number]>) => {
      const revealed = new Array(400).fill(true);
      for (const [x, y] of cells) revealed[(19 - y) * 20 + x] = false;
      return prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 20, cellPx: 50, revealed }) } });
    };
    try {
      for (const [cells, drawn] of [[[[4, 8]], false], [[], true]] as Array<[Array<[number, number]>, boolean]>) {
        await setMap({}, false);
        await fogAt(cells);
        await prisma.mapArea.deleteMany({ where: { mapId } });
        for (const who of WHO) heard[who] = [];
        await prisma.mapArea.create({ data: { mapId, ...zone(4, 8), authorId: ids.alice } });
        const moved = new Promise<void>((resolve) => { sockets.gm.once('token.moved', () => resolve()); });
        sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
        sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 4, y: 8 });
        await moved;
        await until(() => of('gm', 'area.damage').length === 1, 'area.damage');
        await barrier();
        const rolls = (who: Who) => of<Roll>(who, 'dice.rolled').filter((r) => r.purpose?.includes(ZONE) && r.kind === 'damage');
        for (const who of ['alice', 'bob', 'carl'] as const) expect(rolls(who)).toHaveLength(drawn ? 1 : 0);
        expect(of('alice', 'effect.hook')).toHaveLength(drawn ? 1 : 0);
      }
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('costs the sight pass once for the creature', async () => {
    const spy = jest.spyOn(effects, 'seenBy');
    try {
      await setMap({}, true, 600);
      await orcWalksIn();
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('costs the sight pass once for the creature, a player\'s zone with its caster told too', async () => {
    const spy = jest.spyOn(effects, 'seenBy');
    try {
      await setMap({}, true, 600);
      await prisma.mapArea.create({ data: { mapId, ...zone(4, 8), authorId: ids.alice } });
      const moved = new Promise<void>((resolve) => { sockets.gm.once('token.moved', () => resolve()); });
      sockets.gm.emit('token.move.start', { tokenId: 'orc', mapId });
      sockets.gm.emit('token.move.end', { tokenId: 'orc', mapId, x: 4, y: 8 });
      await moved;
      await until(() => of('gm', 'area.damage').length === 1, 'area.damage');
      expect(spy.mock.calls.length).toBeLessThanOrEqual(1);
    } finally {
      spy.mockRestore();
    }
  });
});
