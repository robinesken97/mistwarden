// Added for Mistwarden on 2026-12-05.
/**
 * A token linked to a character carries the conditions its sheet records,
 * and the sheet keeps them (utils/sheetConditions.ts): a tick on the sheet
 * reaches the character's tokens on every map of its campaign, and a listed
 * condition set on such a token is written to the sheet. Who may change the
 * sheet's conditions is who may change the sheet; hidden, obscured and
 * out-of-sight tokens still reach players as before.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `csheet-${name}-${runId}@test.mistwarden.local`;

let server: WsTestServer;
let gmId: string, ownerId: string, otherId: string, watcherId: string;
let campaignId: string, mapA: string, mapB: string, mapDark: string;
let heroId: string, looseId: string, horrorId: string;
let gm: ReturnType<typeof request.agent>, owner: ReturnType<typeof request.agent>;
let other: ReturnType<typeof request.agent>, watcher: ReturnType<typeof request.agent>;
let ownerCookie: string, otherCookie: string;

/** A schema-valid Horror d100 sheet. */
const horrorSheet = {
  characterName: 'Wren', profession: 'Scholar', era: '1920s',
  characteristics: { STR: 10, CON: 12, SIZ: 11, DEX: 10, CHA: 13, INT: 16, POW: 14, EDU: 17 },
};

/** A schema-valid 5E sheet with these conditions. */
const sheet = (conditions: string[], exhaustionLevel = 0) => ({
  characterName: 'Aldra', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: {
    strength: { score: 16, modifier: 3 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 10, modifier: 0 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum: 20, current: 20, temporary: 0 },
  conditions,
  exhaustionLevel,
});

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', controlledBy: null, conditions: [] as string[] };
const tokensA = () => [
  { ...base, id: 'hero', name: 'Aldra', position: { x: 1, y: 1 }, characterId: heroId, controlledBy: ownerId, conditions: ['Blessed'] },
  { ...base, id: 'hero-hidden', name: 'Aldra (hidden)', position: { x: 2, y: 1 }, characterId: heroId, visible: false },
  { ...base, id: 'hero-veiled', name: 'Aldra (veiled)', position: { x: 3, y: 1 }, characterId: heroId, obscured: true },
  { ...base, id: 'held', name: 'Aldra (held)', position: { x: 4, y: 1 }, characterId: heroId, controlledBy: otherId },
  { ...base, id: 'loose', name: 'Unassigned', position: { x: 5, y: 1 }, characterId: looseId },
  { ...base, id: 'horror', name: 'Wren', position: { x: 6, y: 1 }, characterId: horrorId },
];
const tokensDark = () => [
  { ...base, id: 'eyes', name: 'Scout', position: { x: 0, y: 0 }, controlledBy: otherId },
  { ...base, id: 'hero-far', name: 'Aldra (far)', position: { x: 9, y: 9 }, characterId: heroId },
];
const mapData = (name: string) => ({
  campaignId, name, imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [],
});

type SentToken = { id: string; conditions: string[] };
const stored = async (mapId: string, tokenId: string) =>
  ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as SentToken[]).find((t) => t.id === tokenId)?.conditions;
const storedSheet = async (id = heroId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
const tokenUrl = (mapId: string, tokenId: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`;
const sentMap = async (agent: ReturnType<typeof request.agent>, mapId: string): Promise<SentToken[]> => {
  const res = await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
  expect(res.status).toBe(200);
  return res.body.map.tokens as SentToken[];
};
/** Wait until `done` holds, checking every 20 ms, for at most 3 s. */
async function waitFor(done: () => boolean): Promise<void> {
  for (let waited = 0; !done(); waited += 20) {
    if (waited > 3000) throw new Error('waitFor: never held');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const signIn = async (name: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: email(name), password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};

beforeAll(async () => {
  [gmId, ownerId, otherId, watcherId] = (await Promise.all(
    ['dm', 'owner', 'other', 'watcher'].map((name) => createTestUser({ email: email(name), displayName: `Sheet ${name}` }))
  )).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Sheet conditions ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  heroId = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([])) } })).id;
  // The owner's, but in no campaign: its token is not coupled.
  looseId = (await prisma.character.create({ data: { userId: ownerId, name: 'Unassigned', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([])) } })).id;
  horrorId = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Wren', gameSystem: 'HORROR_D100', data: toJson(horrorSheet) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [heroId, horrorId] },
      { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: watcherId, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapA = (await prisma.map.create({ data: { fogEnabled: false, ...mapData('A'), tokens: tokensA() } })).id;
  mapB = (await prisma.map.create({ data: { fogEnabled: false, ...mapData('B'), tokens: [{ ...base, id: 'hero-b', name: 'Aldra', position: { x: 1, y: 1 }, characterId: heroId }] } })).id;
  // Lit, dark and lightless: the other player's scout sees its own square, not the far corner.
  mapDark = (await prisma.map.create({ data: { fogEnabled: false, ...mapData('Dark'), tokens: tokensDark(), lightingEnabled: true, globalIllumination: false, lights: [], wallSegments: [] } })).id;

  server = await createWsTestServer();
  [ownerCookie, otherCookie] = await Promise.all([server.loginAs(ownerId), server.loginAs(otherId)]);
  // One after another: the sign-in limiter counts sign-ins arriving together.
  gm = await signIn('dm');
  owner = await signIn('owner');
  other = await signIn('other');
  watcher = await signIn('watcher');
});

beforeEach(async () => {
  await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet([])) } });
  await prisma.character.update({ where: { id: horrorId }, data: { data: toJson(horrorSheet) } });
  await prisma.character.update({ where: { id: looseId }, data: { campaignId: null, data: toJson(sheet([])) } });
  await prisma.map.update({ where: { id: mapA }, data: { tokens: tokensA() } });
  await prisma.map.update({ where: { id: mapB }, data: { tokens: [{ ...base, id: 'hero-b', name: 'Aldra', position: { x: 1, y: 1 }, characterId: heroId }] } });
  await prisma.map.update({ where: { id: mapDark }, data: { tokens: tokensDark() } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapA } });
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { id: { in: [heroId, looseId, horrorId] } } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId, watcherId] } } });
  await prisma.$disconnect();
});

describe('a tick on the sheet', () => {
  it("reaches every token of the character, on every map, keeping each token's own others, and tells the table", async () => {
    const table = await server.connectAndAuth(otherCookie, campaignId);
    const told = waitForEvent<{ characterId: string; tokensChanged: boolean }>(table, 'character.updated');

    const res = await owner.put(`/api/characters/${heroId}`).send({ data: sheet(['poisoned'], 1) });
    expect(res.status).toBe(200);

    expect(await told).toMatchObject({ characterId: heroId, tokensChanged: true });
    expect(await stored(mapA, 'hero')).toEqual(['Exhausted', 'Poisoned', 'Blessed']);
    expect(await stored(mapA, 'hero-hidden')).toEqual(['Exhausted', 'Poisoned']);
    expect(await stored(mapB, 'hero-b')).toEqual(['Exhausted', 'Poisoned']);

    // Taken off the sheet, taken off the tokens; the token's own stays.
    expect((await owner.put(`/api/characters/${heroId}`).send({ data: sheet([], 0) })).status).toBe(200);
    expect(await stored(mapA, 'hero')).toEqual(['Blessed']);
    expect(await stored(mapB, 'hero-b')).toEqual([]);
  });

  it('reaches a player only through tokens the map sends them: never a hidden one, an obscured one\'s identity, or one out of sight', async () => {
    expect((await owner.put(`/api/characters/${heroId}`).send({ data: sheet(['poisoned']) })).status).toBe(200);

    const sent = await sentMap(other, mapA);
    expect(sent.find((t) => t.id === 'hero')?.conditions).toEqual(['Poisoned', 'Blessed']);
    expect(sent.find((t) => t.id === 'hero-hidden')).toBeUndefined();
    expect(sent.find((t) => t.id === 'hero-veiled')?.conditions).toEqual([]);
    expect(JSON.stringify(sent.find((t) => t.id === 'hero-veiled'))).not.toContain(heroId);

    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapDark } });
    expect(await stored(mapDark, 'hero-far')).toEqual(['Poisoned']);
    expect((await sentMap(other, mapDark)).map((t) => t.id)).toEqual(['eyes']);
  });
});

describe('a condition set on a coupled token', () => {
  it("by the DM is written to the sheet, reaches the character's other tokens, and an open sheet hears of it", async () => {
    const sheetOpen = await server.connectAndAuth(ownerCookie, campaignId);
    const told = waitForEvent<{ character: { data: Record<string, unknown> } }>(sheetOpen, 'character.updated');

    const res = await gm.put(tokenUrl(mapA, 'hero')).send({ conditions: ['Blessed', 'prone', 'Exhausted'] });
    expect(res.status).toBe(200);
    expect(res.body.token.conditions).toEqual(['Exhausted', 'Prone', 'Blessed']);

    expect(await storedSheet()).toMatchObject({ conditions: ['prone'], exhaustionLevel: 1 });
    expect((await told).character.data).toMatchObject({ conditions: ['prone'], exhaustionLevel: 1 });
    expect(await stored(mapB, 'hero-b')).toEqual(['Exhausted', 'Prone']);
    expect(await stored(mapA, 'held')).toEqual(['Exhausted', 'Prone']);

    // Taken off the token, taken off the sheet.
    expect((await gm.put(tokenUrl(mapA, 'hero')).send({ conditions: ['Blessed'] })).status).toBe(200);
    expect(await storedSheet()).toMatchObject({ conditions: [], exhaustionLevel: 0 });
    expect(await stored(mapB, 'hero-b')).toEqual([]);
  });

  it('makes a sheet opened before it out of date, so saving that sheet cannot take it off', async () => {
    const opened = (await owner.get(`/api/characters/${heroId}`)).body.character;
    expect((await gm.put(tokenUrl(mapA, 'hero')).send({ conditions: ['Prone'] })).status).toBe(200);

    // The editor saves its whole sheet, from before the mark, with an unrelated change.
    const save = await owner.put(`/api/characters/${heroId}`).send({ data: { ...opened.data, age: '31' }, updatedAt: opened.updatedAt });
    expect(save.status).toBe(409);
    expect((await storedSheet()).conditions).toEqual(['prone']);
    expect(await stored(mapA, 'hero')).toEqual(['Prone']);
  });

  it("reaches the other players live, in the map they are sent: a hidden token not at all, an obscured one without them", async () => {
    const table = await server.connectAndAuth(otherCookie, campaignId);
    type Pushed = { mapId: string; mapData: { tokens: SentToken[] } };
    const pushes: Pushed[] = [];
    table.on('map.changed', (push: Pushed) => pushes.push(push));
    const told = waitForEvent<{ character?: { data: Record<string, unknown> } }>(table, 'character.updated');

    // Marked on the hidden token: the token never reaches the player.
    expect((await gm.put(tokenUrl(mapA, 'hero-hidden')).send({ conditions: ['Poisoned'] })).status).toBe(200);
    await waitFor(() => pushes.some((p) => p.mapData.tokens.find((t) => t.id === 'hero')?.conditions.includes('Poisoned')));

    const last = pushes[pushes.length - 1].mapData.tokens;
    expect(last.find((t) => t.id === 'hero')?.conditions).toEqual(['Poisoned', 'Blessed']);
    expect(last.find((t) => t.id === 'hero-veiled')?.conditions).toEqual([]);
    expect(pushes.every((p) => !p.mapData.tokens.some((t) => t.id === 'hero-hidden'))).toBe(true);
    // The sheet, which every member of the campaign may read, records it, and
    // the character's visible tokens show it: the condition is the character's,
    // whichever of its tokens it was marked on.
    expect((await told).character?.data.conditions).toEqual(['poisoned']);
  });

  it("by the character's owner, on the token they control, is written to the sheet", async () => {
    expect((await owner.put(tokenUrl(mapA, 'hero')).send({ conditions: ['Blessed', 'Stunned'] })).status).toBe(200);
    expect((await storedSheet()).conditions).toEqual(['stunned']);
  });

  it("is refused to a player controlling a token of someone else's character, who may still change the token's others", async () => {
    const refused = await other.put(tokenUrl(mapA, 'held')).send({ conditions: ['Poisoned'] });
    expect(refused.status).toBe(403);
    expect((await storedSheet()).conditions).toEqual([]);
    expect(await stored(mapA, 'held')).toEqual([]);

    expect((await other.put(tokenUrl(mapA, 'held')).send({ conditions: ['Marked'] })).status).toBe(200);
    expect(await stored(mapA, 'held')).toEqual(['Marked']);
    expect((await storedSheet()).conditions).toEqual([]);
  });

  it('is refused to a spectator, as any token change is', async () => {
    expect((await watcher.put(tokenUrl(mapA, 'hero')).send({ conditions: ['Poisoned'] })).status).toBe(403);
    expect((await storedSheet()).conditions).toEqual([]);
  });

  it('stays on the token alone when the character is not of this campaign', async () => {
    expect((await gm.put(tokenUrl(mapA, 'loose')).send({ conditions: ['Poisoned'] })).status).toBe(200);
    expect(await stored(mapA, 'loose')).toEqual(['Poisoned']);
    expect((await storedSheet(looseId)).conditions).toEqual([]);
  });

  it('is shared with the sheet once the character joins the campaign, losing neither side', async () => {
    expect((await gm.put(tokenUrl(mapA, 'loose')).send({ conditions: ['Poisoned', 'Blessed'] })).status).toBe(200);
    await prisma.character.update({ where: { id: looseId }, data: { data: toJson(sheet(['prone'])) } });

    expect((await owner.post(`/api/characters/${looseId}/assign`).send({ campaignId })).status).toBe(200);
    expect((await storedSheet(looseId)).conditions).toEqual(['poisoned', 'prone']);
    expect(await stored(mapA, 'loose')).toEqual(['Poisoned', 'Prone', 'Blessed']);
  });

  it('ticks a Horror d100 sheet, and the sheet unticked takes it off', async () => {
    expect((await gm.put(tokenUrl(mapA, 'horror')).send({ conditions: ['Dying'] })).status).toBe(200);
    expect((await storedSheet(horrorId)).conditions).toMatchObject({ dying: true, majorWound: false });

    const data = { ...(await storedSheet(horrorId)), conditions: { dying: false } };
    expect((await owner.put(`/api/characters/${horrorId}`).send({ data })).status).toBe(200);
    expect(await stored(mapA, 'horror')).toEqual([]);
  });
});

describe('a new token for a character', () => {
  it("carries the sheet's conditions as well as those sent, and never clears the sheet", async () => {
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet(['poisoned'])) } });

    const res = await gm.post(`/api/campaigns/${campaignId}/maps/${mapB}/tokens`)
      .send({ name: 'Aldra', characterId: heroId, position: { x: 3, y: 3 }, conditions: ['Hasted', 'Charmed'] });
    expect(res.status).toBe(201);
    expect(res.body.token.conditions).toEqual(['Charmed', 'Poisoned', 'Hasted']);
    expect((await storedSheet()).conditions).toEqual(['charmed', 'poisoned']);
    expect(await stored(mapA, 'hero')).toEqual(['Charmed', 'Poisoned', 'Blessed']);
  });
});
