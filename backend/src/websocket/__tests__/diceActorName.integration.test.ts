// Added for Mistwarden on 2026-12-19.
/**
 * The creature a roll is made for is named to each reader by the rule the combat event names its actor by
 * (services/combatEventView.ts): its public name (tokenPublicName) to a member the map sends that token, "Unknown
 * creature" to any other. Live, in the dice history, after a rejoin and in the players' AI summary; the export is the
 * GM's alone and holds no rolls.
 *
 * Kept as before: an obscured creature a player controls keeps its name on that player's own roll (and in the combat
 * event they are sent), and a GM's own public roll that is no combat roll goes out as the GM made it.
 *
 * The table: a lit map, a wall down the middle. West: Alice's wizard, a training post, and Bob's owl (obscured, so
 * Alice is sent it as a shape only). East: Bob's fighter, a plain stat block brute, a token bound to the GM's NPC sheet,
 * and a second plain creature. Carl (a player) and the spectator have no token, so a lit map sends them none.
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
import { readZip } from '../../__tests__/helpers/zipFixtures';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';
import { visibleLog } from '../../services/playerAi';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(120000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `actorname-${name}-${runId}@test.mistwarden.local`;

type Who = 'gm' | 'alice' | 'bob' | 'carl' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'carl', 'spec'];
const MEMBERS = WHO.filter((w) => w !== 'gm');

const BRUTE = 'Gorrak';
const WARDEN_TOKEN = 'Sentry Hask';
const WARDEN_SHEET = 'Captain Vex';
const OWL = 'Pellow';
const OPEN = 'Mott';
const UNKNOWN = 'Unknown creature';
const PC = 'Brannoc';
const HOUND = 'Brindle';

let server: WsTestServer;
let campaignId = '';
let mapId = '';
const ids = {} as Record<Who, string>;
const cookies = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard = { gm: [], alice: [], bob: [], carl: [], spec: [] } as Record<Who, Array<[string, unknown]>>;

const FRAME = { width: 12, height: 12, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { ac: 10, abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 }, creatureType: 'Medium humanoid' };
const stats = { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 };
const sheet = (name: string) => ({
  characterName: name, class: 'Fighter', classes: [{ name: 'Fighter', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2,
  acMode: 'manual', armorClass: 12, stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
});

type Roll = { id: string; characterName: string | null; purpose: string | null; label: string | null; combatEventId?: string; realName?: string };
type Reply = { ok: boolean; error?: string; eventId?: string };

async function ask(who: Who, event: string, payload?: unknown): Promise<Reply> {
  return (await sockets[who].timeout(10000).emitWithAck(event, payload)) as Reply;
}
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
async function join(who: Who): Promise<void> {
  sockets[who] = await server.connectAndAuth(cookies[who], campaignId);
  sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
}
const liveRolls = (who: Who) => heard[who].filter(([e]) => e === 'dice.rolled' || e === 'dice.rolled.secret').map(([, p]) => p as Roll);

/** A public roll made last, waited for on every socket: what was sent before it has arrived. */
async function barrier(): Promise<void> {
  const label = `barrier ${randomUUID().slice(0, 8)}`;
  expect(await ask('gm', 'dice.roll', { expression: '1d1', label })).toMatchObject({ ok: true });
  await until(() => WHO.every((who) => liveRolls(who).some((r) => r.label === label)), 'the barrier roll on every socket');
}

const attack = (actorTokenId: string) => ({
  kind: 'attack', mapId, actorTokenId, targetTokenId: 'post', roll: { expression: '1d1+19' },
  damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] },
});

/** Each step's rolls: by its combat event, or by the plain roll's label. */
const made = {
  brute: '', warden: '', owl: '', owlCheck: `Owl check ${runId}`, openRoll: `Open roll ${runId}`,
  fighter: '', fighterCheck: `Fighter check ${runId}`, pcHidden: '', pcObscured: '', pcNameHidden: '', pcSpirit: '',
};
const LABELLED = new Set(['owlCheck', 'openRoll', 'fighterCheck']);
const ofStep = (step: keyof typeof made, rolls: Roll[]) => rolls.filter((r) => (LABELLED.has(step) ? r.label === made[step] : r.combatEventId === made[step]));

/** What each member is told of each step's creature: the name each copy of its rolls carries, none where they are sent none. */
const EXPECTED: Record<keyof typeof made, Record<Who, string | null>> = {
  // A plain creature behind the wall: Bob is sent it, Alice only the target.
  brute: { gm: BRUTE, alice: UNKNOWN, bob: BRUTE, carl: null, spec: null },
  // An NPC sheet's creature: its sheet's name to the GM, who reads the sheet whole; its token's to who is sent the token.
  warden: { gm: WARDEN_SHEET, alice: UNKNOWN, bob: WARDEN_TOKEN, carl: null, spec: null },
  // Bob's obscured owl: his own roll keeps its name; Alice is sent it as a shape only.
  owl: { gm: OWL, alice: UNKNOWN, bob: OWL, carl: null, spec: null },
  // Bob's own public roll for the owl, no combat roll: to the whole table, named only to who is sent the owl.
  owlCheck: { gm: OWL, alice: UNKNOWN, bob: OWL, carl: UNKNOWN, spec: UNKNOWN },
  // The GM's own public roll, no combat roll: as the GM made it.
  openRoll: { gm: OPEN, alice: OPEN, bob: OPEN, carl: OPEN, spec: OPEN },
  // A player character every member reads (Mistwarden, 2026-12-20): its name to all, east of the wall or not.
  fighter: { gm: PC, alice: PC, bob: PC, carl: null, spec: null },
  fighterCheck: { gm: PC, alice: PC, bob: PC, carl: PC, spec: PC },
  // A player character's token that may not be named stays unnamed (the GM's copy carries `realName`). A hidden one's roll is secret.
  pcHidden: { gm: UNKNOWN, alice: null, bob: null, carl: null, spec: null },
  pcObscured: { gm: UNKNOWN, alice: UNKNOWN, bob: UNKNOWN, carl: null, spec: null },
  pcNameHidden: { gm: UNKNOWN, alice: UNKNOWN, bob: UNKNOWN, carl: null, spec: null },
  pcSpirit: { gm: UNKNOWN, alice: UNKNOWN, bob: UNKNOWN, carl: null, spec: null },
};
const STEPS = Object.keys(EXPECTED) as Array<keyof typeof EXPECTED>;
/** The names a member must not read anywhere, by what EXPECTED tells them. */
const kept = (who: Who) => (who === 'gm' ? [] : [BRUTE, WARDEN_TOKEN, WARDEN_SHEET, OWL].filter((name) => !STEPS.some((s) => EXPECTED[s][who] === name)));

function expectNamed(who: Who, rolls: Roll[]): void {
  // Every step at once, so a failure shows each creature's names side by side.
  const names = (step: keyof typeof EXPECTED) => [...new Set(ofStep(step, rolls).map((r) => r.characterName))];
  expect(Object.fromEntries(STEPS.map((step) => [step, names(step)]))).toEqual(Object.fromEntries(STEPS.map((step) => [step, EXPECTED[step][who] === null ? [] : [EXPECTED[step][who]]])));
  const text = JSON.stringify(rolls);
  expect(kept(who).filter((name) => text.includes(name))).toEqual([]);
  if (who !== 'gm') expect(text).not.toContain('"realName"');
}

const agentOf = async (who: Who) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
const history = async (who: Who) => ((await (await agentOf(who)).get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Actor ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Actor names ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', showOlderMessages: true } })).id;
  const aliceSheet = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra')) } })).id;
  const bobSheet = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Brannoc')) } })).id;
  const npcSheet = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: WARDEN_SHEET, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(WARDEN_SHEET)) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [npcSheet] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aliceSheet] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobSheet] },
      { userId: ids.carl, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  const tokens = [
    { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aliceSheet, controlledBy: ids.alice, type: 'player', hp: null },
    { ...base, id: 'post', name: 'Post', position: { x: 3, y: 3 }, controlledBy: null, type: 'npc', disposition: 'neutral', hp: { current: 50, max: 50, temp: 0 }, statBlock: block },
    { ...base, id: 'owl', name: OWL, obscured: true, position: { x: 2, y: 4 }, controlledBy: ids.bob, type: 'npc', disposition: 'friendly', hp: { current: 5, max: 5, temp: 0 }, statBlock: block },
    { ...base, id: 'fighter', name: 'Brannoc', position: { x: 9, y: 9 }, characterId: bobSheet, controlledBy: ids.bob, type: 'player', hp: null },
    { ...base, id: 'brute', name: BRUTE, position: { x: 8, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: block },
    { ...base, id: 'warden', name: WARDEN_TOKEN, position: { x: 9, y: 2 }, characterId: npcSheet, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
    ...([['pcHidden', { visible: false }, 1, 3], ['pcObscured', { obscured: true }, 1, 4], ['pcNameHidden', { nameHidden: true }, 1, 5], ['pcSpirit', { layer: 'spirit' }, 2, 5]] as const)
      .map(([id, flag, x, y]) => ({ ...base, id, name: PC, position: { x, y }, characterId: bobSheet, controlledBy: null, type: 'player', hp: null, ...flag })),
    { ...base, id: 'hound', name: HOUND, position: { x: 10, y: 9 }, controlledBy: ids.bob, type: 'npc', disposition: 'friendly', hp: { current: 5, max: 5, temp: 0 }, statBlock: block },
    { ...base, id: 'open', name: OPEN, position: { x: 10, y: 6 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: block },
  ];
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: FRAME.width, height: FRAME.height, gridSize: FRAME.gridSize, fogEnabled: false, annotations: [],
      tokens: toJson(tokens), lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'wall', x1: 300, y1: 0, x2: 300, y2: 600, type: 'wall' }]),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, automation: { effects: 'suggest', attackDamage: 'suggest' } } });

  server = await createWsTestServer();
  for (const who of WHO) cookies[who] = await server.loginAs(ids[who]);
  for (const who of WHO) await join(who);

  for (const [step, actor, by] of [
    ['brute', 'brute', 'gm'], ['warden', 'warden', 'gm'], ['owl', 'owl', 'bob'], ['fighter', 'fighter', 'bob'],
    ['pcHidden', 'pcHidden', 'gm'], ['pcObscured', 'pcObscured', 'gm'], ['pcNameHidden', 'pcNameHidden', 'gm'], ['pcSpirit', 'pcSpirit', 'gm'],
  ] as const) {
    const asked = await ask(by, 'combat.request', attack(actor));
    expect({ step, asked }).toMatchObject({ step, asked: { ok: true } });
    made[step] = asked.eventId!;
    // The attack hits (20 against Armor Class 10): its damage is rolled too.
    await until(() => ofStep(step, liveRolls('gm')).length >= 2, `${step}'s dice`);
  }
  expect(await ask('bob', 'dice.roll', { expression: '1d20+3', purpose: `${OWL} Perception`, label: made.owlCheck, characterName: OWL, tokenId: 'owl', mapId })).toMatchObject({ ok: true });
  expect(await ask('bob', 'dice.roll', { expression: '1d20+2', purpose: `${PC} Athletics`, label: made.fighterCheck, characterName: PC, tokenId: 'fighter', mapId })).toMatchObject({ ok: true });
  expect(await ask('gm', 'dice.roll', { expression: '1d20+1', purpose: `${OPEN} Perception`, label: made.openRoll, characterName: OPEN, tokenId: 'open', mapId })).toMatchObject({ ok: true });
  await barrier();
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('the creature a roll is made for, named per reader', () => {
  it.each(WHO)('live: %s reads each creature only where the map sends it to them', (who) => {
    expectNamed(who, liveRolls(who));
  });

  it.each(WHO)('in the dice history: %s reads the same names as live', async (who) => {
    expectNamed(who, await history(who));
  });

  it.each(WHO)('after a rejoin: %s reads the same names', async (who) => {
    sockets[who].disconnect();
    await join(who);
    expectNamed(who, await history(who));
  });

  it.each(WHO)('in the AI summary: %s is told no name the history keeps from them', async (who) => {
    const log = await visibleLog(campaignId, ids[who], who === 'gm', new Date(0), new Date());
    for (const name of kept(who)) expect({ who, name, found: log.includes(name) }).toEqual({ who, name, found: false });
    // The purpose a client wrote the name into is told without it too.
    const owlLine = log.split('\n').find((l) => l.includes('Perception') && !l.includes(OPEN));
    expect(owlLine).toContain(`${EXPECTED.owlCheck[who]} Perception`);
    if (EXPECTED.brute[who] !== null) expect(log).toContain(`${EXPECTED.brute[who]} rolled`);
  });

  it.each(MEMBERS)('in the export: %s may not download it', async (who) => {
    expect((await (await agentOf(who)).get(`/api/campaigns/${campaignId}/export`)).status).toBe(403);
  });

  it('in the export: the GM\'s archive holds no roll', async () => {
    const res = await (await agentOf('gm')).get(`/api/campaigns/${campaignId}/export`).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const text = (await readZip(res.body as Buffer)).map((e) => e.data.toString('utf8')).join('\n');
    const rollIds = (await prisma.diceRoll.findMany({ where: { campaignId }, select: { id: true } })).map((r) => r.id);
    expect(rollIds.length).toBeGreaterThan(0);
    for (const id of rollIds) expect(text).not.toContain(id);
  });

  it('names Bob\'s obscured owl to Bob in the combat event of his own attack, and to Alice as an unknown creature', () => {
    const actorOf = (who: Who) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === made.owl).map(([, p]) => (p as CombatEventSent).actor);
    expect(actorOf('bob').length).toBeGreaterThan(0);
    for (const actor of actorOf('bob')) expect(actor).toMatchObject({ name: OWL });
    expect(actorOf('alice').length).toBeGreaterThan(0);
    for (const actor of actorOf('alice')) expect(actor).toMatchObject({ name: UNKNOWN });
  });
});

/**
 * A roll every present member is sent the creature of still stores who they are (Mistwarden, 2026-12-20): a member who
 * joins the campaign later was sent nothing of it, and reads it as an unknown creature in the history and the AI summary.
 */
describe('a member who joins after the roll', () => {
  let daveId = '';
  const label = `Hound check ${runId}`;
  beforeAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
    expect(await ask('bob', 'dice.roll', { expression: '1d20+2', purpose: `${HOUND} Perception`, label, characterName: HOUND, tokenId: 'hound', mapId })).toMatchObject({ ok: true });
    await barrier();
    daveId = (await createTestUser({ email: email('dave'), displayName: 'Actor dave' })).id;
    await prisma.campaignMembership.create({ data: { userId: daveId, campaignId, role: 'PLAYER', characterIds: [] } });
  });
  afterAll(async () => {
    await prisma.campaignMembership.deleteMany({ where: { userId: daveId } });
    await prisma.user.deleteMany({ where: { id: daveId } });
  });

  it('names the creature live to every member who was there, the spectator too', () => {
    for (const who of WHO) expect({ who, names: liveRolls(who).filter((r) => r.label === label).map((r) => r.characterName) }).toEqual({ who, names: [HOUND] });
  });

  it('names it in the history to who was there, and not to who joined later', async () => {
    const of = (rolls: Roll[]) => rolls.filter((r) => r.label === label).map((r) => [r.characterName, r.purpose]);
    expect(of(await history('alice'))).toEqual([[HOUND, `${HOUND} Perception`]]);
    const dave = request.agent(app);
    expect((await dave.post('/api/auth/login').send({ email: email('dave'), password: TEST_PASSWORD })).status).toBe(200);
    const rolls = ((await dave.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;
    expect(of(rolls)).toEqual([[UNKNOWN, `${UNKNOWN} Perception`]]);
    expect(await visibleLog(campaignId, daveId, false, new Date(0), new Date())).not.toContain(HOUND);
  });
});
