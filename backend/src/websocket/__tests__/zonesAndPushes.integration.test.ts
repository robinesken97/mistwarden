// Added for Mistwarden on 2026-12-19.
/**
 * Zones, pushes and the turn clock read together, over real sockets and in the stored history (the dice history and the
 * chat, GET): what a member is told of a creature they are not sent, and how long a granted push holds.
 *
 * - A zone's dice (services/areaZones.ts zoneDamage), by every way it meets a creature: the table's where every player is
 *   sent the creature; else the GM's, the controlling player's and each player's who is sent it (the save beside them
 *   the GM's and the controlling player's); zoneDiceMembers.integration.test.ts reads that per member.
 * - A push's chat line (services/forcedMove.ts): the players' only where each is sent the creature pushed, and without the
 *   spell and the caster of a secret event; the GM's always whole.
 * - A surprised caster does not move its area (services/areaMove.ts).
 * - A granted push (services/pushGrants.ts) holds until its caster's own next turn begins, however late its event resolves,
 *   and is made once.
 *
 * Every "was sent nothing" is read after barrier(), beside a check that the GM was sent it. Requires PostgreSQL at DATABASE_URL.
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
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { clearOffers } from '../../services/reactions';
import { clearPushesMade } from '../../services/pushGrants';
import { clearRammed } from '../../services/areaMove';
import { everyPlayerSees } from '../../services/forcedMove';
import { visibleLog } from '../../services/playerAi';

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `zonepush-${name}-${runId}@test.mistwarden.local`;
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let campaignId: string, mapId: string, lockId: string, bobPc: string, npcId: string;

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 10, modifier: 0 }, constitution: { score: 10, modifier: 0 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 10, modifier: 0 }, charisma: { score: 16, modifier: 3 },
};
const sheet = (name: string, over: Record<string, unknown> = {}) => ({
  characterName: name, classes: [{ name: 'Warlock', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, spellcastingAbility: 'charisma',
  acMode: 'manual', armorClass: 12, stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...over,
});
const warlock = () => sheet('Aldra', { featuresAndTraits: [{ name: 'Repelling Blast', description: '' }] });
const npcWizard = () => sheet('Orvane', { spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] } });

const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
type TestToken = { id: string; position: { x: number; y: number } } & Record<string, unknown>;
const tokens = (): TestToken[] => [
  { ...base, id: 'lock', name: 'Aldra', position: { x: 3, y: 5 }, characterId: lockId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 17, y: 5 }, characterId: bobPc, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'mage', name: 'Robed Man', position: { x: 5, y: 5 }, characterId: npcId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
  { ...base, id: 'orc', name: 'Grishnak', position: { x: 4, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: { ac: 10, savingThrows: { con: -30, dex: -30 }, abilities: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } } },
];
const placed = (at: Record<string, [number, number]>) => tokens().map((t) => (at[t.id] ? { ...t, position: { x: at[t.id][0], y: at[t.id][1] } } : t));
/** A lit map with a wall across it at `x` px: who stands on one side is not sent who stands on the other. */
const wallAt = (x: number, at: Record<string, [number, number]> = {}) => prisma.map.update({
  where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'w', x1: x, y1: 0, x2: x, y2: 1000, type: 'wall' }]), tokens: toJson(placed(at)) },
});

const entry = (tokenId: string, type: 'player' | 'npc', characterId: string | null = null): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId });
const fight = (order: CombatantEntry[], current: string) => setState(campaignId, { active: true, round: 1, currentTokenId: current, turnId: `turn-${current}`, combatants: order });

type Reply = { ok: boolean; error?: string; id?: string; eventId?: string; groupId?: string | null; moved?: boolean; result?: Record<string, unknown> };
type Roll = { characterName: string | null; kind: string | null; purpose: string | null; secret: boolean };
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
/** The zone's dice and saves each member was sent, live (a GM's copy of a secret roll included) and in the dice history: `kind name`. */
async function zoneRolls(who: Who): Promise<{ live: string[]; stored: string[] }> {
  const told = (rolls: Roll[]) => rolls.filter((r) => r.purpose?.includes(ZONE)).map((r) => `${r.kind} ${r.characterName}`).sort();
  return { live: told([...of<Roll>(who, 'dice.rolled'), ...of<Roll>(who, 'dice.rolled.secret')]), stored: told(await history(who)) };
}
const both = (rolls: string[]) => ({ live: rolls, stored: rolls });

const ZONE = 'Flaming Sphere';
const zone = (x: number, y: number, over: Record<string, unknown> = {}) => ({
  shape: 'sphere' as const, anchorX: centre(x, y).x, anchorY: centre(x, y).y, sizeFt: 5, exact: true, label: ZONE, damage: '2d6', damageType: 'fire',
  saveAbility: 'dex', saveDc: 14, authorId: ids.gm, ...over,
});
const put = (x: number, y: number, over: Record<string, unknown> = {}) => prisma.mapArea.create({ data: { mapId, ...zone(x, y, over) } });
const walk = async (tokenId: string, x: number, y: number) => {
  const moved = new Promise<void>((resolve) => { sockets.gm.once('token.moved', () => resolve()); });
  sockets.gm.emit('token.move.start', { tokenId, mapId });
  sockets.gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
};
/** Waits for the zone's `area.damage` line, the last thing it sends. */
const dealt = () => until(() => of('gm', 'area.damage').length === 1, 'area.damage');

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Zone ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Zone ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', showOlderMessages: true } })).id;
  const make = async (userId: string, name: string, data: unknown) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(data) } })).id;
  lockId = await make(ids.alice, 'Aldra', warlock());
  bobPc = await make(ids.bob, 'Brannoc', sheet('Brannoc'));
  npcId = await make(ids.gm, 'Orvane', npcWizard());
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [npcId] },
    { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [lockId] },
    { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobPc] },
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
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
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
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), lightingEnabled: false, globalIllumination: true, wallSegments: toJson([]) } });
  await prisma.character.update({ where: { id: lockId }, data: { data: toJson(warlock()) } });
  await prisma.character.update({ where: { id: npcId }, data: { data: toJson(npcWizard()) } });
  await prisma.character.update({ where: { id: bobPc }, data: { data: toJson(sheet('Brannoc')) } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' }, rules: {} } });
  await barrier();
  for (const who of WHO) heard[who] = [];
});

describe('a zone\'s dice on a creature some player is not sent', () => {
  /** Each way a zone meets the orc at (4, 5): Alice is sent the orc there, Bob, behind the wall, is not. */
  const ways: Record<string, () => Promise<unknown>> = {
    'entering it': async () => {
      await put(4, 8);
      await walk('orc', 4, 8);
    },
    'starting its turn in it': async () => {
      fight([entry('mage', 'npc', npcId), entry('orc', 'npc')], 'mage');
      expect(await ask('gm', 'area:add', { mapId, area: { kind: 'area', ...zone(4, 5, { damageWhen: 'enter', authorId: undefined }) } })).toMatchObject({ ok: true });
      expect(await ask('gm', 'initiative.next', {})).toMatchObject({ ok: true });
    },
    'ending its turn by it': async () => {
      fight([entry('orc', 'npc'), entry('mage', 'npc', npcId)], 'orc');
      await put(4, 6, { damageWhen: 'turnEnd' });
      expect(await ask('gm', 'initiative.next', {})).toMatchObject({ ok: true });
    },
    'travelling in it': async () => {
      await put(4, 8, { damageWhen: 'moved', sizeFt: 10 });
      await walk('orc', 4, 8);
    },
    'being rammed by it': async () => {
      const area = await put(4, 9, { damageWhen: 'turnEnd' });
      expect(await ask('gm', 'area.move', { mapId, areaId: area.id, to: centre(4, 5) })).toMatchObject({ ok: true, result: { rammed: 'orc' } });
    },
    'a shown trigger the GM resolves': async () => {
      expect(await ask('gm', 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: centre(4, 8).x, anchorY: centre(4, 8).y, exact: false, element: 'fire', label: ZONE, damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: 14, hiddenFromPlayers: false } })).toMatchObject({ ok: true });
      await walk('orc', 4, 8);
      await until(() => of('gm', 'trigger.fired').length === 1, 'trigger.fired');
      expect(await ask('gm', 'trigger.resolve', { id: of('gm', 'trigger.fired')[0].id, choice: 'resolve' })).toMatchObject({ ok: true });
    },
  };

  it.each(Object.keys(ways))('%s: the dice go to who is sent the creature, live and in the history; the save is the GM\'s', async (way) => {
    await wallAt(600);
    await ways[way]();
    await dealt();
    await barrier();
    expect(await zoneRolls('bob')).toEqual(both([]));
    expect(await zoneRolls('alice')).toEqual(both(['damage Grishnak']));
    expect(await zoneRolls('gm')).toEqual(both(['damage Grishnak', 'save Grishnak']));
  });

  it.each(Object.keys(ways))('%s: the dice are the whole table\'s where every player is sent the creature', async (way) => {
    await ways[way]();
    await dealt();
    await barrier();
    for (const who of ['alice', 'bob'] as const) expect(await zoneRolls(who)).toEqual(both(['damage Grishnak']));
    expect(await zoneRolls('gm')).toEqual(both(['damage Grishnak', 'save Grishnak']));
  });

  it('a sphere its player rams into a creature round the corner: the dice say no more than the move\'s answer', async () => {
    await wallAt(200, { lock: [3, 5], bob: [1, 9], orc: [9, 9] });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 200, y1: 150, x2: 200, y2: 1000, type: 'wall' }]) } });
    const area = await put(7, 9, { damageWhen: 'turnEnd', authorId: ids.alice });
    expect(await ask('alice', 'area.move', { mapId, areaId: area.id, to: centre(12, 9) })).toMatchObject({ ok: true, result: { rammed: null, stoppedBy: 'early' } });
    await dealt();
    await barrier();
    for (const who of ['alice', 'bob'] as const) {
      expect(await zoneRolls(who)).toEqual(both([]));
      expect(JSON.stringify(heard[who])).not.toContain('Grishnak');
      expect(of(who, 'effect.hook')).toEqual([]);
    }
    expect(await zoneRolls('gm')).toEqual(both(['damage Grishnak', 'save Grishnak']));
  });

  it('a split party: a player\'s own character behind a wall keeps its dice and its save, and who is not sent it gets neither', async () => {
    await wallAt(600);
    await put(17, 8);
    await walk('bob', 17, 8);
    await dealt();
    await barrier();
    expect(await zoneRolls('bob')).toEqual(both(['damage Brannoc', 'save Brannoc']));
    expect(await zoneRolls('alice')).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Brannoc', 'save Brannoc']));
  });

  it('a player character every player is sent keeps both the table\'s', async () => {
    await put(17, 8);
    await walk('bob', 17, 8);
    await dealt();
    await barrier();
    for (const who of WHO) expect(await zoneRolls(who)).toEqual(both(['damage Brannoc', 'save Brannoc']));
  });

  it('a player\'s plain creature out of the others\' sight: its controller and the GM', async () => {
    await wallAt(600);
    // Two squares off: one square off stands on the 5 ft zone's edge, inside it already (areaZones.ts: entering is a way in).
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, position: { x: 15, y: 8 }, controlledBy: ids.bob } : t))) } });
    await put(17, 8);
    await walk('orc', 17, 8);
    await dealt();
    await barrier();
    expect(await zoneRolls('bob')).toEqual(both(['damage Grishnak', 'save Grishnak']));
    expect(await zoneRolls('alice')).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Grishnak', 'save Grishnak']));
  });

  it('a hidden plain creature of a player\'s own: its dice and its save stay the GM\'s', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, visible: false, controlledBy: ids.bob } : t))) } });
    await put(4, 8);
    await walk('orc', 4, 8);
    await dealt();
    await barrier();
    for (const who of ['alice', 'bob'] as const) expect(await zoneRolls(who)).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Unknown creature', 'save Unknown creature']));
  });

  it('a hidden token of a player\'s own stays the GM\'s: it is not sent to them', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'bob' ? { ...t, visible: false } : t))) } });
    await put(17, 8);
    await walk('bob', 17, 8);
    await dealt();
    await barrier();
    for (const who of ['alice', 'bob'] as const) expect(await zoneRolls(who)).toEqual(both([]));
    expect(await zoneRolls('gm')).toEqual(both(['damage Unknown creature', 'save Brannoc']));
  });
});

describe('the chat line of a push', () => {
  type Line = { content: string; type?: string; metadata: Record<string, unknown> | null };
  const push = (who: Who, data: Record<string, unknown>) => ask(who, 'token.push', { mapId, feet: 10, direction: 'away', ...data });
  const live = (who: Who) => of<Line>(who, 'chat.system').map((m) => m.content);
  const stored = async (who: Who) => ((await agents[who].get(`/api/campaigns/${campaignId}/messages`).expect(200)).body as { messages: Line[] }).messages;
  /** What each member reads of it, oldest first, live and in the stored chat alike. */
  const lines = async (who: Who) => {
    const kept = (await stored(who)).map((m) => m.content).reverse();
    expect(kept).toEqual(live(who));
    return kept;
  };
  const thunderwave = async (who: Who, data: Record<string, unknown>) => {
    const asked = await ask(who, 'combat.request', { kind: 'save', mapId, ability: 'con', dc: 30, spell: { name: 'Thunderwave', slotLevel: 1 }, ...data });
    expect(asked).toMatchObject({ ok: true });
    return asked.eventId!;
  };

  it('a creature one player is not sent: the GM\'s line alone, granted or free', async () => {
    await wallAt(600, { mage: [8, 8] });
    const eventId = await thunderwave('gm', { actorTokenId: 'lock', targetTokenIds: ['orc'] });
    await until(() => of('gm', 'combat.event').some((e) => e.id === eventId && (e.stage === 'resolved' || e.stage === 'applied')), 'the save');
    expect(await push('alice', { tokenId: 'orc', fromTokenId: 'lock', eventId })).toMatchObject({ ok: true, result: { movedFt: 10 } });
    expect(await push('gm', { tokenId: 'orc', fromTokenId: 'lock', feet: 5, source: 'Thunderwave' })).toMatchObject({ ok: true, result: { movedFt: 5 } });
    await barrier();
    expect(await lines('gm')).toEqual(['Grishnak is pushed 10 ft away from Aldra (Thunderwave).', 'Grishnak is pushed 5 ft away from Aldra (Thunderwave).']);
    for (const who of ['alice', 'bob'] as const) {
      expect(of(who, 'chat.system')).toEqual([]);
      expect(await stored(who)).toEqual([]);
      expect(await visibleLog(campaignId, ids[who], false, new Date(0), new Date())).not.toContain('pushed');
    }
    expect((await stored('gm'))[0].metadata).not.toHaveProperty('gmContent');
    // The GM's own summary holds the lines only they are sent, in their fuller words.
    const gmLog = await visibleLog(campaignId, ids.gm, true, new Date(0), new Date());
    expect(gmLog).toContain('Grishnak is pushed 10 ft away from Aldra (Thunderwave).');
  });

  it('a creature pushed into a player\'s sight: the GM\'s line alone, as they were not sent it when the spell met it', async () => {
    // Bob looks past the lower end of the wall: he is sent cell (8, 0), not (8, 2).
    await wallAt(600, { orc: [8, 2], mage: [8, 4] });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 600, y1: 0, x2: 600, y2: 850, type: 'wall' }]) } });
    expect(await everyPlayerSees(campaignId, 'orc')).toBe(false);
    expect(await push('gm', { tokenId: 'orc', fromTokenId: 'mage', source: 'Thunderwave' })).toMatchObject({ ok: true, result: { movedFt: 10 } });
    expect(await everyPlayerSees(campaignId, 'orc')).toBe(true);
    await barrier();
    for (const who of ['alice', 'bob'] as const) expect(await lines(who)).toEqual([]);
    expect(await lines('gm')).toEqual(['Grishnak is pushed 10 ft away from Robed Man (Thunderwave).']);
  });

  it('a creature every player is sent: one line for all, beside the chat\'s other lines', async () => {
    // Rows of the kinds the filter must leave alone: no metadata, and metadata without the GM's line.
    await prisma.message.create({ data: { campaignId, type: 'SYSTEM', content: 'plain', createdAt: new Date(1) } });
    await prisma.message.create({ data: { campaignId, type: 'SYSTEM', content: 'tagged', metadata: { action: 'x' }, createdAt: new Date(2) } });
    expect(await push('gm', { tokenId: 'orc', fromTokenId: 'lock', direction: 'toward', feet: 5 })).toMatchObject({ ok: true });
    expect(await push('gm', { tokenId: 'mage', fromTokenId: 'orc', feet: 10, source: 'Thunderwave' })).toMatchObject({ ok: true });
    await barrier();
    for (const who of WHO) {
      expect((await stored(who)).map((m) => m.content)).toEqual([
        'Robed Man is pushed 10 ft away from Grishnak (Thunderwave).', 'Grishnak is not pulled: another creature is in the way.', 'tagged', 'plain',
      ]);
      expect(live(who)).toContain('Robed Man is pushed 10 ft away from Grishnak (Thunderwave).');
    }
  });

  it('a secret event: the players read the push, not the spell nor who cast it; the GM reads both', async () => {
    const eventId = await thunderwave('gm', { actorTokenId: 'orc', targetTokenIds: ['mage'], secret: true });
    await until(() => of('gm', 'combat.event').some((e) => e.id === eventId && (e.stage === 'resolved' || e.stage === 'applied')), 'the save');
    expect(await push('gm', { tokenId: 'mage', fromTokenId: 'orc', eventId, source: 'Thunderwave' })).toMatchObject({ ok: true, result: { movedFt: 10 } });
    await barrier();
    for (const who of ['alice', 'bob'] as const) {
      expect(of(who, 'combat.event')).toEqual([]);
      expect(await lines(who)).toEqual(['Robed Man is pushed 10 ft away from a point.']);
      expect(JSON.stringify([of(who, 'chat.system'), await stored(who)])).not.toMatch(/Thunderwave|Grishnak|gmContent/);
    }
    expect(await lines('gm')).toEqual(['Robed Man is pushed 10 ft away from Grishnak (Thunderwave).']);
  });

  it('a pusher one player is not sent is not named to the players', async () => {
    // Both characters and the orc stand east of the wall, the mage west of it.
    await wallAt(600, { lock: [14, 5], orc: [15, 11], mage: [10, 11] });
    expect(await push('gm', { tokenId: 'orc', fromTokenId: 'mage', feet: 5 })).toMatchObject({ ok: true });
    await barrier();
    for (const who of ['alice', 'bob'] as const) expect(await lines(who)).toEqual(['Grishnak is pushed 5 ft away from a point.']);
    expect(await lines('gm')).toEqual(['Grishnak is pushed 5 ft away from Robed Man.']);
  });
});

describe('a surprised caster and its area', () => {
  const surprised = async (rules: Record<string, unknown> = {}) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(rules) } });
    fight([{ ...entry('lock', 'player', lockId), surprised: true }, entry('mage', 'npc', npcId)], 'lock');
    return put(7, 9, { damageWhen: 'turnEnd', authorId: ids.alice });
  };
  const bonus = () => getState(campaignId).combatants[0].economy?.bonus ?? false;

  it('does not move it on its first turn, and spends nothing; the GM may', async () => {
    const area = await surprised();
    expect(await ask('alice', 'area.move', { mapId, areaId: area.id, to: centre(9, 9) })).toEqual({ ok: false, error: 'Surprised: no move and no action on its first turn.' });
    expect(bonus()).toBe(false);
    expect((await prisma.mapArea.findUniqueOrThrow({ where: { id: area.id } })).anchorX).toBe(centre(7, 9).x);
    expect(await ask('gm', 'area.move', { mapId, areaId: area.id, to: centre(9, 9) })).toMatchObject({ ok: true, moved: true });
  });

  it('moves it where the table plays surprise as disadvantage on initiative', async () => {
    const area = await surprised({ surprise: '2024-disadvantage-initiative' });
    expect(await ask('alice', 'area.move', { mapId, areaId: area.id, to: centre(9, 9) })).toMatchObject({ ok: true, moved: true });
    expect(bonus()).toBe(true);
  });
});

describe('a granted push and the turns that pass', () => {
  const OVER = 'That push has passed: it holds until its caster\'s next turn begins.';
  type Sent = { id: string; stage: string; targets: Array<{ outcome?: string }> };
  const push = (who: Who, eventId: string, tokenId = 'mage', preview = false) => ask(who, 'token.push', { mapId, tokenId, fromTokenId: 'lock', feet: 10, direction: 'away', eventId, ...(preview && { preview }) });
  const blast = (data: Record<string, unknown> = {}) => ({
    kind: 'attack', mapId, actorTokenId: 'lock', targetTokenId: 'mage', roll: { expression: '1d1+29' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'force' }] }, spell: { name: 'Eldritch Blast' }, ...data,
  });
  const last = (who: Who, id: string) => of<Sent>(who, 'combat.event').filter((e) => e.id === id).at(-1);
  const resolved = (who: Who, id: string) => until(() => ['resolved', 'applied'].includes(last(who, id)?.stage ?? ''), `the event resolved for ${who}`);
  /** The warlock last in the order: its End turn begins the next round. */
  const warlockLast = () => fight([entry('mage', 'npc', npcId), entry('bob', 'player', bobPc), entry('lock', 'player', lockId)], 'lock');
  /** Aldra hits the robed mage, who has Shield: the GM's card is open. */
  const hitWithCard = async () => {
    const asked = await ask('alice', 'combat.request', blast());
    expect(asked).toMatchObject({ ok: true });
    await until(() => of('gm', 'reaction.offer').length === 1, 'the Shield card');
    return asked.eventId!;
  };
  const skipCard = async () => expect(await ask('gm', 'reaction.resolve', { id: of('gm', 'reaction.offer')[0].id, choice: 'skip' })).toMatchObject({ ok: true });
  const next = async () => expect(await ask('gm', 'initiative.next', {})).toMatchObject({ ok: true });

  it('is made after the caster\'s End turn began the next round with the card still open, once', async () => {
    warlockLast();
    const eventId = await hitWithCard();
    expect(await push('alice', eventId)).toEqual({ ok: false, error: 'Its rolls are not all in yet.' });
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'lock', turnId: 'turn-lock' })).toMatchObject({ ok: true });
    await skipCard();
    await resolved('alice', eventId);
    expect(getState(campaignId).round).toBe(2);
    expect(await push('alice', eventId)).toMatchObject({ ok: true, moved: true, result: { movedFt: 10 } });
    expect(await push('alice', eventId)).toEqual({ ok: false, error: 'That push is already made.' });
    expect(await push('gm', eventId)).toEqual({ ok: false, error: 'That push is already made.' });
  });

  it('is made after the GM\'s Next skipped the card and began the next round', async () => {
    warlockLast();
    const eventId = await hitWithCard();
    expect(await ask('gm', 'initiative.next', { turnId: 'turn-lock', skipCards: true })).toMatchObject({ ok: true });
    await resolved('alice', eventId);
    expect(await push('alice', eventId)).toMatchObject({ ok: true, moved: true });
  });

  it('is made after a save another player rolled once the turn had passed', async () => {
    warlockLast();
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'lock', targetTokenIds: ['orc', 'bob'], ability: 'con', dc: 25, spell: { name: 'Thunderwave', slotLevel: 1 } });
    await until(() => of('bob', 'combat.save.prompt').length === 1, 'Bob\'s save prompt');
    expect(await ask('alice', 'initiative.endTurn', { tokenId: 'lock', turnId: 'turn-lock' })).toMatchObject({ ok: true });
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'fail' })).toMatchObject({ ok: true });
    await resolved('alice', eventId!);
    expect(await push('alice', eventId!, 'orc')).toMatchObject({ ok: true });
  });

  it('is over as the caster\'s own next turn begins, not a turn sooner', async () => {
    warlockLast();
    const eventId = await hitWithCard();
    await skipCard();
    await resolved('alice', eventId);
    await next();
    await next();
    expect(getState(campaignId)).toMatchObject({ round: 2, currentTokenId: 'bob' });
    expect(await push('alice', eventId, 'mage', true)).toMatchObject({ ok: true });
    await next();
    expect(getState(campaignId)).toMatchObject({ round: 2, currentTokenId: 'lock' });
    for (const who of ['alice', 'gm'] as const) expect(await push(who, eventId)).toEqual({ ok: false, error: OVER });
  });

  it('outside a fight, the beams of one cast do not end each other\'s push; any other event does', async () => {
    const one = await ask('alice', 'combat.request', blast());
    await resolved('alice', one.eventId!);
    const miss = await ask('alice', 'combat.request', blast({ groupId: one.groupId, roll: { expression: '1d1+1' } }));
    expect(miss).toMatchObject({ ok: true, groupId: one.groupId });
    await resolved('alice', miss.eventId!);
    expect(last('alice', miss.eventId!)?.targets[0].outcome).toBe('miss');
    expect(await push('alice', one.eventId!, 'mage', true)).toMatchObject({ ok: true });
    // A later event of no group: the next action at the table has happened.
    const other = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'con', dc: 10 });
    await resolved('gm', other.eventId!);
    expect((await prisma.combatEvent.findUniqueOrThrow({ where: { id: other.eventId! } })).groupId).toBeNull();
    expect(await push('alice', one.eventId!)).toEqual({ ok: false, error: 'That push has passed: another roll was resolved since.' });
  });
});
