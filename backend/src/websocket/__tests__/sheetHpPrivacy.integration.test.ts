// Added for Mistwarden on 2026-12-18.
/**
 * A character sheet reaches a player only where they may read it
 * (services/sheetHp.ts): the GM and the owner always, every member for a
 * player's character. Of an NPC sheet a non-GM gets nothing but its hit
 * points, and those only where the token rule already sends them the hit
 * points of a token bound to it (its bar on, or theirs).
 *
 * Sentinel: the NPC sheet holds hit points no other number in the test has
 * (maximum 9887), and its bound token its own, different ones. It also holds
 * a name, picture, Armor Class, spell, item, note and a concentration save
 * found nowhere else (NPC_SHEET). Every payload a player or spectator socket
 * receives, and every GET body they are sent, is searched for both.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `sheethp-${name}-${runId}@test.mistwarden.local`;
// Bounded, so the hex of an id never matches: in JSON the numbers stand between `:` or `[` and `,`, `}` or `]`.
const SENTINEL = /[^\w-](9887|7331|7330|7329)[^\w-]/;
const PC_MAX = 5151;
// The NPC sheet's other fields: its name and picture differ from its token's, so a sheet name arriving is the sheet's.
const NPC_NAME = 'Orvane Thistle';
// Its numbers bounded as SENTINEL's are: a random id can hold 8123 or 8117 (a flaky run before 19.12.).
const NPC_SHEET = /Orvane Thistle|sentinel-npc-pic|[^\w-](8123|8117)[^\w-]|Velkro Lantern|Quorble Key|Kestrel note 5521/;

let server: WsTestServer;
let gmId: string, aliceId: string, bobId: string, specId: string;
let campaignId: string, mapId: string, npcId: string, pcId: string;
let gmAgent: ReturnType<typeof request.agent>, bobAgent: ReturnType<typeof request.agent>, specAgent: ReturnType<typeof request.agent>;
const sockets: Record<'gm' | 'alice' | 'bob' | 'spec', ClientSocket> = {} as never;
const heard: Record<'gm' | 'alice' | 'bob' | 'spec', Array<[string, unknown]>> = { gm: [], alice: [], bob: [], spec: [] };
const PLAYERS = ['alice', 'bob', 'spec'] as const;

/** A schema-valid 5E sheet with these hit points. */
const sheet = (name: string, current: number, maximum: number) => ({
  characterName: name, class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: {
    strength: { score: 16, modifier: 3 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 10, modifier: 0 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum, current, temporary: 0 },
  deathSaves: { successes: 0, failures: 0 },
  hitDice: [{ class: 'fighter', die: 'd10', maximum: 3, remaining: 3 }],
});
/** The NPC's sheet: these hit points, and the fields NPC_SHEET looks for. */
const npcSheet = (current: number, maximum: number) => ({
  ...sheet(NPC_NAME, current, maximum),
  armorClass: 8123,
  spellcasting: { spells: [{ level: 1, name: 'Velkro Lantern', prepared: true, ritual: false, concentration: true }] },
  inventory: [{ name: 'Quorble Key', quantity: 1 }],
  backstory: 'Kestrel note 5521',
  concentration: { spell: 'Velkro Lantern', pendingSaves: [{ dc: 8117, damage: 3 }] },
});

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[] };
const tokens = (npc: Record<string, unknown> = {}) => [
  // The bound token's own hit points differ from the sheet's, so a sheet number arriving is the sheet's.
  { ...base, id: 'npc', name: 'Warden', position: { x: 1, y: 1 }, characterId: npcId, controlledBy: null, type: 'npc', hp: { current: 5, max: 6, temp: 0 }, showHpBar: false, ...npc },
  { ...base, id: 'pc', name: 'Aldra', position: { x: 2, y: 2 }, characterId: pcId, controlledBy: aliceId, type: 'player', hp: null, showHpBar: false },
];
const tokenUrl = (tokenId: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`;
const signIn = async (name: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: email(name), password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const heardText = (who: keyof typeof heard) => JSON.stringify(heard[who]);
const hpEvents = (who: keyof typeof heard, characterId: string) =>
  heard[who].filter(([event, payload]) => event === 'character.hp.updated' && (payload as { characterId?: string }).characterId === characterId)
    .map(([, payload]) => payload as { hp: { current: number; max: number } | null });
const sheetEvents = (who: keyof typeof heard, characterId: string) =>
  heard[who].filter(([event, payload]) => event === 'character.updated' && (payload as { characterId?: string }).characterId === characterId);
const clear = () => { for (const who of Object.keys(heard) as Array<keyof typeof heard>) heard[who] = []; };
const setBar = async (on: boolean) => {
  const res = await gmAgent.put(tokenUrl('npc')).send({ showHpBar: on });
  expect(res.status).toBe(200);
};

beforeAll(async () => {
  [gmId, aliceId, bobId, specId] = (await Promise.all(
    ['dm', 'alice', 'bob', 'spec'].map((name) => createTestUser({ email: email(name), displayName: `HP ${name}` })),
  )).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Sheet HP ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  npcId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: NPC_NAME, tokenImageUrl: '/api/assets/sentinel-npc-pic', gameSystem: 'FIFTH_EDITION', data: toJson(npcSheet(7331, 9887)) } })).id;
  pcId = (await prisma.character.create({ data: { userId: aliceId, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra', 4242, PC_MAX)) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [npcId] },
      { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [pcId] },
      { userId: bobId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson(tokens()),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });

  server = await createWsTestServer();
  for (const [who, id] of [['gm', gmId], ['alice', aliceId], ['bob', bobId], ['spec', specId]] as const) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(id), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
  // One after another: the sign-in limiter counts sign-ins arriving together.
  gmAgent = await signIn('dm');
  bobAgent = await signIn('bob');
  specAgent = await signIn('spec');
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId, bobId, specId] } } });
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: npcId }, data: { data: toJson(npcSheet(7331, 9887)) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await setBar(false);
  await quiet();
  clear();
});

describe('the sentinels', () => {
  it('never match inside a random id, whatever hex it holds', () => {
    for (const id of ['00008117-0000-4000-8000-000000008123', 'a8117b00-8123-4000-8000-000000000000', '00000000-0000-4000-8000-0000000081178123']) {
      expect(JSON.stringify({ id })).not.toMatch(NPC_SHEET);
      expect(JSON.stringify({ id })).not.toMatch(SENTINEL);
    }
    expect(JSON.stringify({ armorClass: 8123, dc: 8117 })).toMatch(NPC_SHEET);
  });
});

describe('an NPC sheet with its token\'s bar off', () => {
  it('reaches no player or spectator socket across an HP change, a full-sheet save and an initiative update; the GM gets all of it', async () => {
    // A hit point change.
    const hit = waitForEvent<{ hp: { max: number } }>(sockets.gm, 'character.hp.updated');
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    expect((await hit).hp.max).toBe(9887);
    // A full-sheet save by the GM.
    const saved = waitForEvent<{ character: { data: { hp: { maximum: number } } } }>(sockets.gm, 'character.updated');
    expect((await gmAgent.put(`/api/characters/${npcId}`).send({ data: npcSheet(7329, 9887) })).status).toBe(200);
    expect((await saved).character.data.hp.maximum).toBe(9887);
    // Temporary hit points.
    const temporary = waitForEvent(sockets.gm, 'character.hp.updated');
    sockets.gm.emit('character.hp.temporary', { characterId: npcId, temporary: 5 });
    await temporary;
    // The order, with the NPC in it.
    const order = waitForEvent(sockets.gm, 'initiative.state');
    sockets.gm.emit('initiative.add', { tokenId: 'npc', mapId });
    await order;
    await quiet();

    for (const who of PLAYERS) {
      expect(heardText(who)).not.toMatch(SENTINEL);
      expect(heardText(who)).not.toMatch(NPC_SHEET);
      // Not even a numberless event says the creature was hit.
      expect(hpEvents(who, npcId)).toHaveLength(0);
      // Nor the sheet: not on the save, nor on the concentration save the hit set (owesSave).
      expect(sheetEvents(who, npcId)).toHaveLength(0);
    }
    // The players did hear the order.
    expect(heard.bob.some(([event]) => event === 'initiative.state')).toBe(true);
    expect(heardText('gm')).toMatch(/9887/);
    expect(heardText('gm')).toMatch(/Velkro Lantern/);
    expect(sheetEvents('gm', npcId).length).toBeGreaterThan(0);
  });

  it('is left out of every GET a player or a spectator makes; the GM\'s have it', async () => {
    for (const agent of [bobAgent, specAgent]) {
      // The sheet is answered as if it were not there.
      const one = await agent.get(`/api/characters/${npcId}`);
      expect(one.status).toBe(404);
      expect(JSON.stringify(one.body)).not.toMatch(NPC_SHEET);
      for (const url of [`/api/campaigns/${campaignId}/characters`, `/api/campaigns/${campaignId}`, '/api/campaigns', `/api/campaigns/${campaignId}/maps/${mapId}`]) {
        const res = await agent.get(url);
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toMatch(SENTINEL);
        expect(JSON.stringify(res.body)).not.toMatch(NPC_SHEET);
      }
      // Not listed: no "View Character Sheet" on its token, and no id under the GM.
      const campaign = (await agent.get(`/api/campaigns/${campaignId}`)).body.campaign as { characters: Array<{ id: string }>; memberships: Array<{ userId: string; characterIds: string[] }> };
      expect(campaign.characters.map((c) => c.id)).toEqual([pcId]);
      expect(campaign.memberships.find((m) => m.userId === gmId)?.characterIds).toEqual([]);
      expect(campaign.memberships.find((m) => m.userId === aliceId)?.characterIds).toEqual([pcId]);
      const roster = (await agent.get(`/api/campaigns/${campaignId}/characters`)).body as { roster: Array<{ characters: Array<{ id: string }> }>; tokenSheets: unknown[] };
      expect(roster.roster.flatMap((m) => m.characters.map((c) => c.id))).toEqual([pcId]);
      expect(roster.tokenSheets).toEqual([]);
    }
    for (const url of [`/api/characters/${npcId}`, `/api/campaigns/${campaignId}/characters`]) {
      const body = JSON.stringify((await gmAgent.get(url)).body);
      expect(body).toMatch(/9887/);
      expect(body).toMatch(/Orvane Thistle/);
    }
    const gmCampaign = (await gmAgent.get(`/api/campaigns/${campaignId}`)).body.campaign as { characters: Array<{ id: string }>; memberships: Array<{ userId: string; characterIds: string[] }> };
    expect(gmCampaign.characters.map((c) => c.id).sort()).toEqual([npcId, pcId].sort());
    expect(gmCampaign.memberships.find((m) => m.userId === gmId)?.characterIds).toEqual([npcId]);
  });
});

describe('an NPC sheet with its token\'s bar on', () => {
  it('turning the bar on sends the players the sheet\'s current hit points, and later changes reach them', async () => {
    await setBar(true);
    await quiet();
    for (const who of PLAYERS) expect(hpEvents(who, npcId).at(-1)?.hp).toMatchObject({ current: 7331, max: 9887 });
    expect(hpEvents('gm', npcId)).toHaveLength(0);

    const told = waitForEvent<{ characterId: string; hp: { current: number } }>(sockets.bob, 'character.hp.updated');
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    expect((await told).hp.current).toBe(7330);

    // The sheet stays the GM's; its hit points come with the roster, for the map's bar.
    expect((await bobAgent.get(`/api/characters/${npcId}`)).status).toBe(404);
    const roster = await bobAgent.get(`/api/campaigns/${campaignId}/characters`);
    expect(roster.body.tokenSheets).toEqual([{ id: npcId, hp: expect.objectContaining({ current: 7330, max: 9887 }) }]);
    expect(JSON.stringify(roster.body)).not.toMatch(NPC_SHEET);
    for (const who of PLAYERS) {
      expect(heardText(who)).not.toMatch(NPC_SHEET);
      expect(sheetEvents(who, npcId)).toHaveLength(0);
    }
  });

  it('turning it off again tells the players to drop the numbers, and sends nothing further', async () => {
    await setBar(true);
    await quiet();
    clear();
    await setBar(false);
    await quiet();
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId).map((e) => e.hp)).toEqual([null]);
      expect(heardText(who)).not.toMatch(SENTINEL);
    }
    clear();
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    await waitForEvent(sockets.gm, 'character.hp.updated');
    await quiet();
    for (const who of PLAYERS) expect(hpEvents(who, npcId)).toHaveLength(0);
  });
});

describe('numbers a player kept from a bar that was on', () => {
  it('are dropped when the GM hides the token and turns its bar off in one change', async () => {
    await setBar(true);
    await quiet();
    clear();
    expect((await gmAgent.put(tokenUrl('npc')).send({ showHpBar: false, visible: false })).status).toBe(200);
    await quiet();
    for (const who of PLAYERS) expect(hpEvents(who, npcId).map((e) => e.hp)).toEqual([null]);
  });

  it('are dropped when the token is removed, and a token placed again with its bar off sends none', async () => {
    await setBar(true);
    await quiet();
    clear();
    expect((await gmAgent.delete(tokenUrl('npc'))).status).toBe(200);
    await quiet();
    for (const who of PLAYERS) expect(hpEvents(who, npcId).map((e) => e.hp)).toEqual([null]);
    clear();
    const placed = await gmAgent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ ...tokens()[0], id: undefined });
    expect(placed.status).toBe(201);
    await quiet();
    // They never had its numbers: nothing to drop, and the sheet named to nobody (services/sheetHp.ts sheetIdsSentTo).
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId)).toEqual([]);
      expect(heardText(who)).not.toMatch(SENTINEL);
    }
  });
});

describe('a name the GM hides while the bar is on, and shows again', () => {
  type Sent = { mapData: { tokens: Array<{ id: string; name: string; characterId: string | null; hp?: { current: number } | null }> } };
  const onMap = (who: (typeof PLAYERS)[number]) => heard[who].filter(([event]) => event === 'map.changed').map(([, p]) => (p as Sent).mapData.tokens.find((t) => t.id === 'npc'));
  const put = async (nameHidden: boolean) => {
    clear();
    expect((await gmAgent.put(tokenUrl('npc')).send({ nameHidden })).status).toBe(200);
    await quiet();
  };

  it('takes the numbers from the sheet\'s id to the token, a hit after it too, and back', async () => {
    await setBar(true);
    await quiet();
    await put(true);
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId).map((e) => e.hp)).toEqual([null]);
      expect(onMap(who).at(-1)).toMatchObject({ name: '', characterId: null, hp: { max: 9887 } });
    }
    clear();
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    await waitForEvent(sockets.gm, 'character.hp.updated');
    await quiet();
    for (const who of PLAYERS) {
      expect(heardText(who)).not.toContain(npcId);
      expect(onMap(who)).toHaveLength(1);
      expect(onMap(who)[0]).toMatchObject({ hp: { max: 9887 } });
    }
    expect((await bobAgent.get(`/api/campaigns/${campaignId}/characters`)).body.tokenSheets).toEqual([]);
    await put(false);
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId)).toMatchObject([{ hp: { max: 9887 } }]);
      expect(onMap(who).at(-1)).toMatchObject({ name: 'Warden', characterId: npcId });
    }
  });
});

describe('what the table hears of an NPC sheet besides the sheet', () => {
  const down = async () => {
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...npcSheet(0, 9887), concentration: null }) } });
  };

  it('its death save is rolled secretly, and the order tells no player it was made', async () => {
    await down();
    // A fight with the NPC acting.
    sockets.gm.emit('initiative.add', { tokenId: 'npc', mapId });
    await waitForEvent(sockets.gm, 'initiative.state');
    sockets.gm.emit('initiative.set', { tokenId: 'npc', mapId, value: 12 });
    await waitForEvent(sockets.gm, 'initiative.state');
    sockets.gm.emit('initiative.start');
    await waitForEvent(sockets.gm, 'initiative.state');
    await quiet();
    clear();
    const marked = waitForEvent<{ deathSaveRolled?: boolean }>(sockets.gm, 'initiative.state');
    const rolled = waitForEvent<{ purpose?: string; secret?: boolean }>(sockets.gm, 'dice.rolled');
    sockets.gm.emit('deathSave.roll', { characterId: npcId });
    expect(await rolled).toMatchObject({ purpose: 'Death Saving Throw', secret: true });
    expect((await marked).deathSaveRolled).toBe(true);
    await quiet();
    for (const who of PLAYERS) {
      expect(heard[who].some(([event]) => event === 'dice.rolled')).toBe(false);
      const states = heard[who].filter(([event]) => event === 'initiative.state').map(([, state]) => state as { deathSaveRolled?: boolean });
      expect(states.length).toBeGreaterThan(0);
      expect(states.some((state) => state.deathSaveRolled)).toBe(false);
      expect(heardText(who)).not.toMatch(NPC_SHEET);
    }
    // Nor does the stored log tell them.
    for (const agent of [bobAgent, specAgent]) {
      const log = await agent.get(`/api/campaigns/${campaignId}/dice-rolls`);
      expect(log.status).toBe(200);
      expect(JSON.stringify(log.body)).not.toMatch(NPC_SHEET);
      expect(JSON.stringify(log.body)).not.toMatch(/Death Saving Throw/);
    }
  });

  it('a player\'s hit that drops it is told to them only where they may read its hit points', async () => {
    const strike = async () => {
      await prisma.character.update({ where: { id: npcId }, data: { data: toJson(npcSheet(7331, 9887)) } });
      clear();
      const told = waitForEvent(sockets.gm, 'creature.reducedToZero');
      sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -7331, attackerCharacterId: pcId });
      await told;
      await quiet();
    };
    await strike();
    expect(heard.alice.some(([event]) => event === 'creature.reducedToZero')).toBe(false);
    await setBar(true);
    await strike();
    expect(heard.alice.some(([event]) => event === 'creature.reducedToZero')).toBe(true);
    for (const who of ['bob', 'spec'] as const) expect(heard[who].some(([event]) => event === 'creature.reducedToZero')).toBe(false);
    // It names the creature as its token does (Warden), never by its sheet's name (Orvane Thistle); the GM knows the sheet.
    const named = (who: 'gm' | 'alice') => heard[who].find(([event]) => event === 'creature.reducedToZero')?.[1] as { targetName: string };
    expect(named('alice').targetName).toBe('Warden');
    expect(heardText('alice')).not.toMatch(NPC_SHEET);
    expect(named('gm').targetName).toBe(NPC_NAME);
  });

  it('names a creature whose token hides its name as unknown, never by its sheet', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens({ nameHidden: true, showHpBar: true })) } });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(npcSheet(7331, 9887)) } });
    await quiet();
    clear();
    const told = waitForEvent(sockets.alice, 'creature.reducedToZero');
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -7331, attackerCharacterId: pcId });
    expect(await told).toMatchObject({ targetName: 'Unknown creature' });
    await quiet();
    expect(heardText('alice')).not.toMatch(NPC_SHEET);
  });
});

describe('a public roll from an NPC sheet', () => {
  type Rolled = { id: string; characterName: string | null; breakdown?: Record<string, unknown> };
  const rollFrom = async (payload: Record<string, unknown> = { tokenId: 'npc', mapId }) => {
    const toGm = waitForEvent<Rolled>(sockets.gm, 'dice.rolled');
    sockets.gm.emit('dice.roll', { expression: '1d20', characterName: NPC_NAME, characterId: npcId, purpose: 'Constitution Save', kind: 'save', secret: false, ...payload });
    const gmCopy = await toGm;
    await quiet();
    return gmCopy;
  };
  const rolledTo = (who: keyof typeof heard) => heard[who].filter(([event]) => event === 'dice.rolled').map(([, roll]) => roll as Rolled);
  const history = async (agent: ReturnType<typeof request.agent>) => (await agent.get(`/api/campaigns/${campaignId}/dice-rolls`)).body.rolls as Rolled[];

  it('names the creature by its token to a player, live and in the history; the GM keeps the sheet\'s name', async () => {
    const gmCopy = await rollFrom();
    expect(gmCopy.characterName).toBe(NPC_NAME);
    for (const who of PLAYERS) {
      expect(rolledTo(who).map((r) => r.characterName)).toEqual(['Warden']);
      expect(heardText(who)).not.toMatch(NPC_SHEET);
    }
    for (const agent of [bobAgent, specAgent]) {
      const log = await history(agent);
      expect(log.map((r) => r.characterName)).toEqual(['Warden']);
      expect(JSON.stringify(log)).not.toMatch(NPC_SHEET);
      expect(JSON.stringify(log)).not.toContain('"sheet"');
    }
    const gmLog = await history(gmAgent);
    expect(gmLog.map((r) => r.characterName)).toEqual([NPC_NAME]);
    expect(JSON.stringify(gmLog)).not.toContain('"sheet"');
    // The same without a token on the roll: the token bound to the sheet that the player is sent names it.
    clear();
    await rollFrom({});
    for (const who of PLAYERS) expect(rolledTo(who).map((r) => r.characterName)).toEqual(['Warden']);
  });

  it('keeps the sheet\'s name for the player controlling the token, and for no other', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens({ controlledBy: aliceId })) } });
    await quiet();
    clear();
    await rollFrom();
    expect(rolledTo('alice').map((r) => r.characterName)).toEqual([NPC_NAME]);
    for (const who of ['bob', 'spec'] as const) expect(rolledTo(who).map((r) => r.characterName)).toEqual(['Warden']);
    const aliceAgent = await signIn('alice');
    expect((await history(aliceAgent)).map((r) => r.characterName)).toEqual([NPC_NAME]);
    expect((await history(bobAgent)).map((r) => r.characterName)).toEqual(['Warden']);
  });

  it('leaves a player\'s own sheet\'s name as it was', async () => {
    const toBob = waitForEvent<Rolled>(sockets.bob, 'dice.rolled');
    sockets.gm.emit('dice.roll', { expression: '1d20', characterName: 'Aldra', characterId: pcId, secret: false });
    expect((await toBob).characterName).toBe('Aldra');
  });
});

describe('the GM making and deleting an NPC sheet', () => {
  it('tells only the GM to refetch the roster', async () => {
    const made = await gmAgent.post('/api/characters').send({ name: 'Ilsk Morrow', campaignId, gameSystem: 'FIFTH_EDITION', data: sheet('Ilsk Morrow', 10, 10) });
    expect(made.status).toBe(201);
    const id = (made.body.character as { id: string }).id;
    expect((await gmAgent.delete(`/api/characters/${id}`)).status).toBe(200);
    await quiet();
    expect(heard.gm.filter(([event]) => event === 'roster.updated')).toHaveLength(2);
    for (const who of PLAYERS) {
      expect(heard[who].some(([event]) => event === 'roster.updated')).toBe(false);
      expect(heardText(who)).not.toContain(id);
    }
  });
});

describe('a token of it the players are not sent', () => {
  const namesNpc = (who: keyof typeof heard) => heardText(who).includes(npcId);
  // Only the player's token on the table: no token sent to them names the sheet.
  const withoutNpcToken = async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tokens()[1]]) } });
    clear();
  };

  it('placed hidden, given a bar and removed again, names the sheet to no player', async () => {
    await withoutNpcToken();
    const placed = await gmAgent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ ...tokens()[0], id: undefined, visible: false });
    expect(placed.status).toBe(201);
    const id = (placed.body.token as { id: string }).id;
    expect((await gmAgent.put(tokenUrl(id)).send({ showHpBar: true })).status).toBe(200);
    expect((await gmAgent.delete(tokenUrl(id))).status).toBe(200);
    await quiet();
    for (const who of PLAYERS) expect(namesNpc(who)).toBe(false);
  });

  it('on a map the table is not shown names the sheet to no player', async () => {
    await withoutNpcToken();
    const prepared = (await prisma.map.create({
      data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) },
    })).id;
    const placed = await gmAgent.post(`/api/campaigns/${campaignId}/maps/${prepared}/tokens`).send({ ...tokens()[0], id: undefined, showHpBar: true });
    expect(placed.status).toBe(201);
    await quiet();
    for (const who of PLAYERS) expect(namesNpc(who)).toBe(false);
    await prisma.map.delete({ where: { id: prepared } });
  });

  it('a sheet change that repaints its tokens tells who is sent one, without the sheet, and nobody once it is hidden', async () => {
    const conditionsTo = async (conditions: string[]) => {
      expect((await gmAgent.put(`/api/characters/${npcId}`).send({ data: { ...npcSheet(7331, 9887), conditions } })).status).toBe(200);
      await quiet();
    };
    await conditionsTo(['Prone']);
    // Its bar is off, so its tokens name the sheet to no player (services/sheetHp.ts sheetIdsSentTo): told only that the map changed.
    const repaints = (who: keyof typeof heard) => heard[who].filter(([event]) => event === 'character.updated').map(([, payload]) => payload);
    for (const who of PLAYERS) {
      expect(repaints(who)).toEqual([{ tokensChanged: true }]);
      expect(sheetEvents(who, npcId)).toHaveLength(0);
      expect(heardText(who)).not.toMatch(NPC_SHEET);
      expect(heardText(who)).not.toContain(npcId);
    }
    expect((await gmAgent.put(tokenUrl('npc')).send({ visible: false })).status).toBe(200);
    await quiet();
    clear();
    await conditionsTo([]);
    for (const who of PLAYERS) expect(sheetEvents(who, npcId)).toHaveLength(0);
  });
});

describe('an NPC sheet the GM hands a player to play', () => {
  it('the player controlling its token reads it whole; the others get its hit points only with the bar on', async () => {
    expect((await gmAgent.put(tokenUrl('npc')).send({ controlledBy: bobId })).status).toBe(200);
    await quiet();
    // Told to refetch the campaign's sheets, which now list it.
    expect(heard.bob.some(([event]) => event === 'roster.updated')).toBe(true);
    const one = await bobAgent.get(`/api/characters/${npcId}`);
    expect(one.status).toBe(200);
    expect(JSON.stringify(one.body)).toMatch(NPC_SHEET);
    expect(one.body.character.data.hp).toMatchObject({ maximum: 9887 });
    const campaign = (await bobAgent.get(`/api/campaigns/${campaignId}`)).body.campaign as { characters: Array<{ id: string }> };
    expect(campaign.characters.map((c) => c.id)).toContain(npcId);
    clear();
    // A change reaches them whole.
    expect((await gmAgent.put(`/api/characters/${npcId}`).send({ data: npcSheet(7330, 9887) })).status).toBe(200);
    await quiet();
    const sent = sheetEvents('bob', npcId).at(-1)?.[1] as { character?: { data: { armorClass: number } } } | undefined;
    expect(sent?.character?.data.armorClass).toBe(8123);
    for (const who of ['alice', 'spec'] as const) {
      expect(heardText(who)).not.toMatch(NPC_SHEET);
      expect(heardText(who)).not.toMatch(SENTINEL);
      expect(sheetEvents(who, npcId)).toHaveLength(0);
    }
    expect((await specAgent.get(`/api/characters/${npcId}`)).status).toBe(404);

    // The bar on: the others get the hit points, nothing more.
    clear();
    await setBar(true);
    await quiet();
    expect(hpEvents('alice', npcId).at(-1)?.hp).toMatchObject({ max: 9887 });
    expect(heardText('alice')).not.toMatch(NPC_SHEET);
    expect((await specAgent.get(`/api/characters/${npcId}`)).status).toBe(404);

    // Taken back: the player who played it no longer reads it.
    clear();
    expect((await gmAgent.put(tokenUrl('npc')).send({ controlledBy: null, showHpBar: false })).status).toBe(200);
    await quiet();
    expect(heard.bob.some(([event]) => event === 'roster.updated')).toBe(true);
    expect((await bobAgent.get(`/api/characters/${npcId}`)).status).toBe(404);
  });
});

describe('an NPC token a player controls on a map the table is not shown', () => {
  it('opens the sheet to them once the table switches to that map, and not before', async () => {
    const prepared = (await prisma.map.create({
      data: {
        campaignId, name: 'Barrow', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [],
        tokens: toJson([{ ...tokens()[0], id: 'companion', controlledBy: bobId }]),
      },
    })).id;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tokens()[1]]) } });
    expect((await bobAgent.get(`/api/characters/${npcId}`)).status).toBe(404);
    clear();
    expect((await gmAgent.put(`/api/campaigns/${campaignId}/maps/${prepared}/set-current`)).status).toBe(200);
    await quiet();
    expect(heard.bob.some(([event]) => event === 'roster.updated')).toBe(true);
    expect((await bobAgent.get(`/api/characters/${npcId}`)).status).toBe(200);
    expect((await specAgent.get(`/api/characters/${npcId}`)).status).toBe(404);
    clear();
    expect((await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/set-current`)).status).toBe(200);
    await quiet();
    expect(heard.bob.some(([event]) => event === 'roster.updated')).toBe(true);
    expect((await bobAgent.get(`/api/characters/${npcId}`)).status).toBe(404);
    await prisma.map.delete({ where: { id: prepared } });
  });
});

describe('a player\'s character', () => {
  it('reaches another player and a spectator, as before', async () => {
    const told = waitForEvent<{ characterId: string; hp: { max: number } }>(sockets.bob, 'character.hp.updated');
    const watched = waitForEvent<{ characterId: string; hp: { max: number } }>(sockets.spec, 'character.hp.updated');
    sockets.gm.emit('character.hp.update', { characterId: pcId, delta: -1 });
    expect((await told).hp.max).toBe(PC_MAX);
    expect((await watched).hp.max).toBe(PC_MAX);
    const one = await bobAgent.get(`/api/characters/${pcId}`);
    expect(one.body.character.data.hp.maximum).toBe(PC_MAX);
  });
});

describe('joining the table', () => {
  it('sends a player who joins nothing of the NPC sheet\'s hit points', async () => {
    const late = await server.connectClient(await server.loginAs(bobId));
    const got: Array<[string, unknown]> = [];
    late.onAny((event: string, payload: unknown) => { got.push([event, payload]); });
    const joined = waitForEvent(late, 'authenticated');
    late.emit('authenticate', { campaignId });
    await joined;
    late.emit('initiative.request_state');
    await quiet();
    expect(got.length).toBeGreaterThan(0);
    expect(JSON.stringify(got)).not.toMatch(SENTINEL);
    expect(JSON.stringify(got)).not.toMatch(NPC_SHEET);
    late.disconnect();
  });
});

describe('an obscured NPC token the GM reveals to one player', () => {
  beforeEach(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens({ obscured: true, revealedTo: [bobId] })) } });
    await quiet();
    clear();
  });

  it('with the bar off: the player it is revealed to is sent no hit points of the sheet', async () => {
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    await waitForEvent(sockets.gm, 'character.hp.updated');
    await quiet();
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId)).toHaveLength(0);
      expect(heardText(who)).not.toMatch(SENTINEL);
      expect(heardText(who)).not.toMatch(NPC_SHEET);
    }
  });

  it('with the bar on: the player it is revealed to is, the others, who see only a masked shape, are not', async () => {
    await setBar(true);
    await quiet();
    expect(hpEvents('bob', npcId).at(-1)?.hp).toMatchObject({ max: 9887 });
    for (const who of ['alice', 'spec'] as const) {
      expect(hpEvents(who, npcId)).toHaveLength(0);
      expect(heardText(who)).not.toMatch(SENTINEL);
      expect(heardText(who)).not.toMatch(NPC_SHEET);
    }
  });
});
