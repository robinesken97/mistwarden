// Added for Mistwarden on 2026-12-22.
/**
 * What a roll belongs to, as each reader is sent it, live and from the dice history (services/dice.ts, services/rollFight.ts,
 * utils/logVisibility.ts rollFactsSentTo): the attack of a damage roll, a critical hit and its range, and the round, the
 * turn and the token of a running fight.
 *
 * The table: an unlit map everyone reads whole. Alice's wizard, Bob's champion (Improved Critical), an ogre in the open,
 * one whose name is kept, one hidden, and one on a map the table is not showing. Dave joins after the rolls.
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
import { rollForMember } from '../../services/dice';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(120000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `rolllinks-${name}-${runId}@test.mistwarden.local`;

type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
type Fight = { round: number; turn: { tokenId: string; name: string; realName?: string } | null; tokenId?: string };
type Roll = { id: string; characterName: string | null; breakdown: object; attackRollId?: string; critical?: true; critMin?: number; fight?: Fight };

let server: WsTestServer;
let campaignId = '';
let otherCampaignId = '';
let mapId = '';
let cellarId = '';
let aliceSheet = '';
let bobSheet = '';
const ids = {} as Record<Who | 'dave', string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard = { gm: [], alice: [], bob: [] } as Record<Who, Roll[]>;

const stats = { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 };
const sheet = (name: string, more: object = {}) => ({
  characterName: name, class: 'Fighter', classes: [{ name: 'Fighter', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2,
  acMode: 'manual', armorClass: 12, stats, hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...more,
});
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null, hp: { current: 9, max: 9, temp: 0 } };

const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
};

/** A roll as a client sends it, by the service the socket and the REST route share (the socket's own limit is 30 a minute); its id. */
async function roll(who: Who, data: object, random?: () => number): Promise<string> {
  const made = await rollForMember(server.io, { campaignId, userId: ids[who], role: who === 'gm' ? 'GM' : 'PLAYER' }, { expression: '1d20', ...data }, undefined, random);
  if (!made.ok) throw new Error(made.error);
  return (made as { roll: Roll }).roll.id;
}
const rollFace = (who: Who, face: number, data: object) => roll(who, { kind: 'attack', ...data }, () => (face - 0.5) / 20);
const live = async (who: Who, id: string): Promise<Roll> => {
  await until(() => heard[who].some((r) => r.id === id), `${who}'s copy`);
  return heard[who].find((r) => r.id === id)!;
};
const historyOf = async (who: Who | 'dave'): Promise<Roll[]> => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
  return ((await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls;
};
const factsOf = ({ attackRollId, critical, critMin, fight }: Roll) => JSON.parse(JSON.stringify({ attackRollId, critical, critMin, fight })) as Partial<Roll>;
/** What each reader is told of a roll beside its dice, the same live and in the history, and nothing of it inside the breakdown. */
async function told(id: string, who: Who): Promise<Partial<Roll>> {
  const now = await live(who, id);
  const later = (await historyOf(who)).find((r) => r.id === id)!;
  expect(factsOf(later)).toEqual(factsOf(now));
  for (const copy of [now, later]) for (const key of ['attackRollId', 'critical', 'critMin', 'fight', 'namedTo']) expect(Object.keys(copy.breakdown)).not.toContain(key);
  return factsOf(now);
}

const combatant = (tokenId: string, characterId: string | null = null, onMap = mapId): CombatantEntry =>
  ({ tokenId, mapId: onMap, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId });
const fightWith = (currentTokenId: string | null, round = 3) => setState(campaignId, {
  ...getState(campaignId), active: true, round, currentTokenId,
  combatants: [combatant('pc', aliceSheet), combatant('champion', bobSheet), combatant('ogre'), combatant('masked'), combatant('lurker'), combatant('cellar', null, cellarId)],
});
const editToken = async (id: string, change: object) => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === id ? { ...t, ...change } : t))) } });
};

beforeAll(async () => {
  for (const who of [...WHO, 'dave'] as const) ids[who] = (await createTestUser({ email: email(who), displayName: `Links ${who}` })).id;
  const campaign = (name: string) => prisma.campaign.create({ data: { name: `${name} ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION', showOlderMessages: true } });
  campaignId = (await campaign('Links')).id;
  otherCampaignId = (await campaign('Elsewhere')).id;
  aliceSheet = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra')) } })).id;
  bobSheet = (await prisma.character.create({
    data: {
      userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION',
      data: toJson(sheet('Brannoc', { featuresAndTraits: [{ name: 'Improved Critical', description: '', modifiers: [{ kind: 'critRange', min: 19 }] }], spellcasting: { spells: [{ name: 'Fire Bolt', level: 0 }] } })),
    },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aliceSheet] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobSheet] },
    ],
  });
  const map = (name: string, tokens: object[]) => prisma.map.create({
    data: { campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 12, height: 12, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens) },
  });
  mapId = (await map('Hall', [
    { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aliceSheet, controlledBy: ids.alice, type: 'player', hp: null },
    { ...base, id: 'champion', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: bobSheet, controlledBy: ids.bob, type: 'player', hp: null },
    { ...base, id: 'ogre', name: 'Ogre', position: { x: 4, y: 4 } },
    { ...base, id: 'masked', name: 'Lord Hask', nameHidden: true, position: { x: 5, y: 4 } },
    { ...base, id: 'lurker', name: 'Lurker', visible: false, position: { x: 6, y: 4 } },
  ])).id;
  cellarId = (await map('Cellar', [{ ...base, id: 'cellar', name: 'Cellar rat', position: { x: 1, y: 1 } }])).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    for (const event of ['dice.rolled', 'dice.rolled.secret']) sockets[who].on(event, (p: Roll) => heard[who].push(p));
  }
});

beforeEach(() => clearState(campaignId));

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  const all = { campaignId: { in: [campaignId, otherCampaignId] } };
  await prisma.diceRoll.deleteMany({ where: all });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: all });
  await prisma.character.deleteMany({ where: { userId: { in: Object.values(ids) } } });
  await prisma.campaign.deleteMany({ where: { id: { in: [campaignId, otherCampaignId] } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('the attack a damage roll belongs to', () => {
  const attack = { kind: 'attack', label: 'Longsword', purpose: 'Longsword Attack', characterName: 'Aldra' };
  const damage = { kind: 'damage', label: 'Longsword', purpose: 'Longsword Damage', characterName: 'Aldra', expression: '1d8+3' };

  it('is stored and sent to everyone who is sent the damage', async () => {
    const attackRollId = await roll('alice', attack);
    const answer = (await sockets.alice.timeout(10000).emitWithAck('dice.roll', { ...damage, attackRollId })) as { ok: boolean; id: string };
    expect(answer).toMatchObject({ ok: true });
    const { id } = answer;
    for (const who of WHO) expect(await told(id, who)).toEqual({ attackRollId });
  });

  it('joins a secret attack and its secret damage, for the GM alone', async () => {
    const attackRollId = await roll('gm', { ...attack, characterName: 'Ogre', secret: true });
    const id = await roll('gm', { ...damage, characterName: 'Ogre', secret: true, attackRollId });
    expect(await told(id, 'gm')).toEqual({ attackRollId });
    expect((await historyOf('alice')).some((r) => r.id === id)).toBe(false);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['another roller\'s attack', () => roll('bob', attack)],
    ['an attack of another campaign', async () => (await prisma.diceRoll.create({ data: { campaignId: otherCampaignId, userId: ids.alice, expression: '1d20', result: 9, breakdown: {}, kind: 'attack', characterName: 'Aldra' } })).id],
    ['a secret attack, the damage open', () => roll('alice', { ...attack, secret: true })],
    ['another creature\'s attack', () => roll('alice', { ...attack, characterName: 'Pellow' })],
    ['a roll that is no attack', () => roll('alice', { ...attack, kind: 'check' })],
    ['a die rolled alone for an attack', () => roll('alice', { ...attack, expression: '1d6' })],
    ['a row from before kinds', async () => (await prisma.diceRoll.create({ data: { campaignId, userId: ids.alice, expression: '1d20', result: 9, breakdown: {}, characterName: 'Aldra', purpose: 'Longsword Attack' } })).id],
    ['an id that is no roll', () => Promise.resolve(randomUUID())],
    ['no id at all, a number', () => Promise.resolve(7)],
    ['no id at all, too long', () => Promise.resolve('x'.repeat(5000))],
    ['an old client that sends none', () => Promise.resolve(undefined)],
  ])('is dropped, the roll made: %s', async (_what, from) => {
    const id = await roll('alice', { ...damage, attackRollId: await from() });
    for (const who of WHO) expect(await told(id, who)).toEqual({});
  });

  it('is dropped for a roll that is no damage', async () => {
    const id = await roll('alice', { ...damage, kind: 'custom', attackRollId: await roll('alice', attack) });
    expect(await told(id, 'gm')).toEqual({});
  });
});

describe('a critical hit', () => {
  it('is said for a natural 20, and for a 19 only by the character\'s range', async () => {
    const aldra = { purpose: 'Longsword Attack', characterId: aliceSheet, characterName: 'Aldra' };
    expect(await told(await rollFace('alice', 20, aldra), 'bob')).toEqual({ critical: true });
    expect(await told(await rollFace('alice', 19, aldra), 'bob')).toEqual({});
  });

  it('tells the range to the GM and the roller, the hit to all', async () => {
    const brannoc = { purpose: 'Longsword Attack', characterId: bobSheet, characterName: 'Brannoc' };
    const hit = await rollFace('bob', 19, brannoc);
    expect(await told(hit, 'gm')).toEqual({ critical: true, critMin: 19 });
    expect(await told(hit, 'bob')).toEqual({ critical: true, critMin: 19 });
    expect(await told(hit, 'alice')).toEqual({ critical: true });
    const plain = await rollFace('bob', 18, brannoc);
    expect(await told(plain, 'bob')).toEqual({ critMin: 19 });
    expect(await told(plain, 'alice')).toEqual({});
  });

  it('counts the range of the token\'s character too, and never for a spell attack or a sheet the roller may not use', async () => {
    const token = { purpose: 'Longsword Attack (Advantage)', tokenId: 'champion', mapId, characterName: 'Brannoc' };
    expect(await told(await rollFace('gm', 19, token), 'gm')).toEqual({ critical: true, critMin: 19 });
    expect(await told(await rollFace('bob', 19, { purpose: 'Fire Bolt Attack (Advantage)', characterId: bobSheet, characterName: 'Brannoc' }), 'bob')).toEqual({});
  });

  it('is said for no other roll', async () => {
    expect(await told(await rollFace('alice', 20, { kind: 'save', purpose: 'Dexterity Save', characterId: aliceSheet }), 'gm')).toEqual({});
  });
});

describe('the fight a roll is made in', () => {
  const asAldra = () => ({ kind: 'check', label: 'Athletics', purpose: 'Athletics', characterName: 'Aldra', characterId: aliceSheet });

  it('is not there outside a fight, whatever the client says', async () => {
    const id = await roll('alice', { ...asAldra(), fight: { round: 9, turn: { tokenId: 'lurker', name: 'Lurker' } } });
    for (const who of WHO) expect(await told(id, who)).toEqual({});
  });

  it('is the server\'s: the round, the turn and the token that rolled', async () => {
    fightWith('ogre');
    const id = await roll('alice', { ...asAldra(), fight: { round: 9 } });
    for (const who of WHO) expect(await told(id, who)).toEqual({ fight: { round: 3, turn: { tokenId: 'ogre', name: 'Ogre' }, tokenId: 'pc' } });
  });

  it('keeps the round and the turn as they were', async () => {
    fightWith('ogre', 1);
    const id = await roll('alice', asAldra());
    fightWith('pc', 2);
    expect(await told(id, 'bob')).toMatchObject({ fight: { round: 1, turn: { tokenId: 'ogre' } } });
  });

  it('names no hidden creature\'s turn to a player, nor once it is shown', async () => {
    fightWith('lurker');
    const id = await roll('alice', asAldra());
    const check = async () => {
      expect(await told(id, 'gm')).toEqual({ fight: { round: 3, turn: { tokenId: 'lurker', name: 'Unknown creature', realName: 'Lurker' }, tokenId: 'pc' } });
      for (const who of ['alice', 'bob'] as const) expect(await told(id, who)).toEqual({ fight: { round: 3, turn: null, tokenId: 'pc' } });
    };
    await check();
    await editToken('lurker', { visible: true });
    await check();
    await editToken('lurker', { visible: false });
  });

  it('names a creature hidden later as it was', async () => {
    fightWith('ogre');
    const id = await roll('alice', asAldra());
    await editToken('ogre', { visible: false, name: 'Ogre chief' });
    expect(await told(id, 'bob')).toMatchObject({ fight: { turn: { tokenId: 'ogre', name: 'Ogre' } } });
    await editToken('ogre', { visible: true, name: 'Ogre' });
  });

  it('names a creature whose name is kept as the turn order does, its own name to the GM alone', async () => {
    fightWith('masked');
    const id = await roll('alice', asAldra());
    expect(await told(id, 'gm')).toMatchObject({ fight: { turn: { tokenId: 'masked', name: 'Unknown creature', realName: 'Lord Hask' } } });
    for (const who of ['alice', 'bob'] as const) expect(await told(id, who)).toMatchObject({ fight: { turn: { tokenId: 'masked', name: 'Unknown creature' } } });
    expect(JSON.stringify([await live('alice', id), await historyOf('alice')])).not.toContain('Lord Hask');
  });

  it('names no turn on a map the table is not showing', async () => {
    fightWith('cellar');
    const id = await roll('alice', asAldra());
    expect(await told(id, 'gm')).toMatchObject({ fight: { turn: { tokenId: 'cellar', name: 'Cellar rat' } } });
    expect(await told(id, 'bob')).toEqual({ fight: { round: 3, turn: null, tokenId: 'pc' } });
  });

  it('says which token rolled only to who is sent it by name', async () => {
    fightWith('ogre');
    const turn = { tokenId: 'ogre', name: 'Ogre' };
    const id = await roll('gm', { kind: 'check', purpose: 'Stealth', characterName: 'Lord Hask', tokenId: 'masked', mapId });
    expect(await told(id, 'gm')).toEqual({ fight: { round: 3, turn, tokenId: 'masked' } });
    for (const who of ['alice', 'bob'] as const) expect(await told(id, who)).toEqual({ fight: { round: 3, turn } });
  });

  it('is kept on an initiative rolled while the fight runs', async () => {
    fightWith('lurker');
    sockets.gm.emit('initiative.roll', { tokenId: 'ogre', mapId });
    const of = (who: Who) => heard[who].filter((r) => (r as { kind?: string }).kind === 'initiative').at(-1);
    await until(() => WHO.every((who) => of(who)), 'the initiative roll');
    expect(await told(of('gm')!.id, 'gm')).toMatchObject({ fight: { round: 3, turn: { tokenId: 'lurker' }, tokenId: 'ogre' } });
    expect(await told(of('bob')!.id, 'bob')).toEqual({ fight: { round: 3, turn: null, tokenId: 'ogre' } });
  });

  it('tells a member who joins later the round alone, and an old row nothing', async () => {
    fightWith('ogre');
    const id = await roll('alice', asAldra());
    const old = (await prisma.diceRoll.create({ data: { campaignId, userId: ids.alice, expression: '1d20', result: 9, breakdown: { rolls: [] }, characterName: 'Aldra' } })).id;
    await prisma.campaignMembership.create({ data: { userId: ids.dave, campaignId, role: 'PLAYER', characterIds: [] } });
    const read = await historyOf('dave');
    expect(factsOf(read.find((r) => r.id === id)!)).toEqual({ fight: { round: 3, turn: null } });
    expect(factsOf(read.find((r) => r.id === old)!)).toEqual({});
  });
});
