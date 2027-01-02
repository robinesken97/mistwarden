// Added for Mistwarden on 2026-12-18.
/**
 * A character's form (services/transform.ts): Wild Shape and the spells.
 * Start (a use spent, the tokens' picture and size, the row that times it),
 * the two layers of hit points through `character.hp.update`, and every way
 * it ends: Revert, 0 hit points with the rest carried over, its rounds, the
 * row ended by hand; True Polymorph lasting once it ran its whole hour; an
 * instance mapping that widens the limits.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { speedsOfTokens } from '../../services/creatureSpeeds';
import { deleteAccount } from '../../services/accountDeletion';
import { endForm, startForm, withStoredForm } from '../../services/transform';
import { onTurnChange } from '../../services/effectClock';
import { changeInventory } from '../../services/itemGive';
import { sensesOf } from '../../utils/visibilityRule';
import { clearState, getState, setState } from '../initiativeState';
import { clearCeilings } from '../shared';
import { emitCharacterUpdated, getSocketInstance } from '../utils';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let druid: string;
let wizard: string;
let wolf: string;
let hawk: string;
let bear: string;
let gm: ClientSocket;
let owner: ClientSocket;
let other: ClientSocket;

type Answer = { ok: boolean; error?: string; form?: Record<string, unknown> | null; view?: Record<string, unknown> | null; remainingRounds?: number | null; picture?: string | null; canRevert?: boolean };
const callOnce = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
// The server lets one user start or revert a form ten times a second, whatever sockets they use (shared.ts SOCKET_CEILINGS),
// and a fast run passes that across tests. A refused event is not counted, so ask again until it is answered for real.
const SHAPE_CEILING = /^Too many (shape changes|requests for forms)/;
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const deadline = Date.now() + 5000;
  for (;;) {
    const answer = await callOnce(socket, event, payload);
    if (!SHAPE_CEILING.test(answer.error ?? '') || Date.now() > deadline) return answer;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};

const druidSheet = (level: number, uses = 0) => toJson({
  characterName: 'Fern', class: 'Druid', level, race: 'Human', proficiencyBonus: 2, classes: [{ name: 'Druid', level, subclass: 'Circle of Test' }],
  stats: {
    strength: { score: 8, modifier: -1 }, dexterity: { score: 14, modifier: 2 }, constitution: { score: 13, modifier: 1 },
    intelligence: { score: 12, modifier: 1 }, wisdom: { score: 16, modifier: 3 }, charisma: { score: 10, modifier: 0 },
  },
  hp: { current: 20, maximum: 27, temporary: 0 },
  featuresAndTraits: [{ name: 'Wild Shape', uses: { max: 2, used: uses, recharge: 'short' } }],
});
const beast = (name: string, cr: string, hpMax: number, speed: string, imageUrl: string | null, size = { width: 1, height: 1 }) => prisma.creatureTemplate.create({
  data: {
    name, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: cr, creatureType: `${size.width > 1 ? 'Large' : 'Medium'} beast`, imageUrl, size,
    statBlock: { ac: 13, hpMax, speed, abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.' }] },
  },
});
const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as {
  hp: { current: number; maximum: number; temporary: number; form?: { current: number; maximum: number; effectId?: string; permanent?: true } };
  featuresAndTraits?: Array<{ uses?: { used: number } }>;
};
const tokens = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const druidToken = async () => (await tokens()).find((t) => t.id === 'fern')!;
const rows = () => prisma.activeEffect.findMany({ where: { campaignId } });
const reset = async (level = 4, uses = 0) => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: druid }, data: { data: druidSheet(level, uses) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(startTokens) } });
};
const startTokens = [
  { id: 'fern', name: 'Fern', imageUrl: '/api/assets/tokens/fern', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: '', type: 'player' },
];

beforeAll(async () => {
  const users = await Promise.all(['gm', 'owner', 'other'].map((name) =>
    prisma.user.create({ data: { email: `form-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Form ${name}` } })));
  [gmId, ownerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Forms ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  druid = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Fern', gameSystem: 'FIFTH_EDITION', data: druidSheet(4) } })).id;
  wizard = (await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Wren', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Wren', level: 9, concentration: null, hp: { current: 40, maximum: 40, temporary: 0 } }) } })).id;
  startTokens[0].characterId = druid;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [druid] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [wizard] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Glade', fogEnabled: false, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson(startTokens),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  wolf = (await beast(`Wolf ${runId}`, '1/4', 11, '40 ft.', '/api/assets/tokens/wolf')).id;
  hawk = (await beast(`Hawk ${runId}`, '0', 1, '10 ft., fly 60 ft.', null)).id;
  bear = (await beast(`Bear ${runId}`, '1', 34, '40 ft., climb 30 ft.', '/api/assets/tokens/bear', { width: 2, height: 2 })).id;
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
});

afterAll(async () => {
  for (const s of [gm, owner, other]) s?.disconnect();
  await server?.close();
  await prisma.featureMapping.deleteMany({ where: { owner: 'circle of test' } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { id: { in: [wolf, hawk, bear] } } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId] } } });
});

const gmAgent = async () => {
  const signed = await createTestUser({ email: `form-editor-${runId}-${randomUUID().slice(0, 4)}@test.mistwarden.local`, displayName: 'Form editor' });
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: signed.id } });
  await prisma.user.update({ where: { id: gmId }, data: { passwordHash } });
  const agent = request.agent(createTestApp());
  expect((await agent.post('/api/auth/login').send({ email: `form-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
  await prisma.user.delete({ where: { id: signed.id } });
  return agent;
};

describe('Wild Shape', () => {
  beforeEach(() => reset());

  it('starts: a use spent, the form\'s hit points on top, the token\'s picture, a row for its hours, the table told', async () => {
    const started = waitForEvent<{ characterId: string; name: string }>(gm, 'character.form.started');
    const answer = await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } });
    expect(answer).toMatchObject({ ok: true, form: { name: `Wolf ${runId}`, current: 11, maximum: 11, mind: 'own', source: { kind: 'feature', name: 'Wild Shape' } } });
    expect(await started).toMatchObject({ characterId: druid, name: `Wolf ${runId}` });
    const sheet = await sheetOf(druid);
    expect(sheet.hp).toMatchObject({ current: 20, maximum: 27, form: { current: 11, maximum: 11 } });
    expect(sheet.featuresAndTraits?.[0].uses?.used).toBe(1);
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/wolf');
    const [row] = await rows();
    // Half of druid level 4: two hours.
    expect(row).toMatchObject({ id: sheet.hp.form!.effectId, targetCharacterId: druid, remainingRounds: 1200, concentrationOf: null });
    expect(answer.view).toMatchObject({ abilities: { str: { score: 12, from: 'form' }, wis: { score: 16, from: 'own' } }, ac: 13 });
  });

  // SRD 5.1, Wild Shape: none of your own special senses unless the new form has it too.
  const withSenses = async (senses: string, run: () => Promise<void>) => {
    const block = (await prisma.creatureTemplate.findUniqueOrThrow({ where: { id: wolf } })).statBlock as object;
    await prisma.creatureTemplate.update({ where: { id: wolf }, data: { statBlock: toJson({ ...block, senses }) } });
    try {
      await run();
    } finally {
      await prisma.creatureTemplate.update({ where: { id: wolf }, data: { statBlock: toJson(block) } });
    }
  };
  const takeForm = async () => expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);

  it('the form\'s senses stand in place of the token\'s own while it lasts', () => withSenses('blindsight 60 ft.', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...startTokens[0], sightRadius: 12, ignoresMagicalDarkness: true }]) } });
    await takeForm();
    expect((await druidToken()).formSight).toEqual({ darkvision: 0, blindsight: 12, truesight: 0 });
    expect(sensesOf(await druidToken(), 50)).toMatchObject({ darkvisionPx: 0, blindsightPx: 600, ignoresDark: false });
    // What an effect on the creature gives stays.
    expect(sensesOf({ ...(await druidToken()), effectSightRadius: 6 }, 50).darkvisionPx).toBe(300);
    expect((await call(owner, 'character.form.revert', { characterId: druid })).ok).toBe(true);
    expect((await druidToken()).formSight).toBeUndefined();
    expect(sensesOf(await druidToken(), 50)).toMatchObject({ darkvisionPx: 600, blindsightPx: 0, ignoresDark: true });
  }));

  it.each(['revert', 'zero', 'duration'] as const)('an item given during the form leaves the stored form whole, and the senses end with it (%s)', (how) => withSenses('blindsight 60 ft.', async () => {
    await takeForm();
    const before = (await sheetOf(druid)).hp.form;
    const given = await changeInventory(campaignId, druid, (inventory) => { inventory.push({ id: randomUUID(), name: 'Rope', quantity: 1 }); return { body: {} }; });
    expect(given.status).toBe(200);
    expect((await sheetOf(druid)).hp.form).toEqual(before);
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    if (how === 'revert') await call(owner, 'character.form.revert', { characterId: druid });
    if (how === 'zero') gm.emit('character.hp.update', { characterId: druid, delta: -50 });
    if (how === 'duration') gm.emit('time.pass', { minutes: 120 }, () => undefined);
    expect(await ended).toMatchObject({ reason: how });
    expect((await druidToken()).formSight).toBeUndefined();
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
  }));

  it('a token placed or a map copied while the form lasts has the form\'s senses, and loses them with it', () => withSenses('blindsight 60 ft.', async () => {
    await takeForm();
    const signed = await createTestUser({ email: `form-placer-${runId}@test.mistwarden.local`, displayName: 'Form placer' });
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: signed.id } });
    await prisma.user.update({ where: { id: gmId }, data: { passwordHash } });
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `form-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const added = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ name: 'Fern again', characterId: druid, position: { x: 3, y: 3 }, size: { width: 1, height: 1 } });
    expect(added.status).toBeLessThan(300);
    const copy = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
    expect(copy.status).toBeLessThan(300);
    const all = async () => (await prisma.map.findMany({ where: { campaignId } })).flatMap((m) => readTokens(m.tokens).filter((t) => t.characterId === druid));
    expect((await all()).map((t) => t.formSight?.blindsight)).toEqual([12, 12, 12, 12]);
    expect((await call(owner, 'character.form.revert', { characterId: druid })).ok).toBe(true);
    expect((await all()).filter((t) => t.formSight !== undefined)).toEqual([]);
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
    await prisma.user.delete({ where: { id: signed.id } });
  }));

  describe('under an effect that changes the size', () => {
    const grows = { name: 'Test Growth', source: { kind: 'spell', name: 'Test Growth' }, modifiers: [{ kind: 'size', steps: 1 }] };
    const grow = async () => (await call(gm, 'effect.apply', { targets: [{ characterId: druid }], effect: grows }) as Answer & { applied: string[] }).applied[0];
    const shrink = (id: string) => call(gm, 'effect.end', { id });
    const isSide = async (side: number) => {
      const until = Date.now() + 5000;
      while ((await druidToken()).size.width !== side && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
      expect((await druidToken()).size).toEqual({ width: side, height: side });
    };
    const become = async () => expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: bear, source: { kind: 'feature' } })).ok).toBe(true);
    const leave = { 'by hand': () => call(owner, 'character.form.revert', { characterId: druid }), 'by damage': async () => { gm.emit('character.hp.update', { characterId: druid, delta: -35 }); } };
    beforeEach(async () => {
      await prisma.creatureTemplate.update({ where: { id: bear }, data: { size: { width: 2, height: 2 } } });
      await reset(8);
    });

    it.each(['by hand', 'by damage'] as const)('the druid has its own size again where the effect ended during the form (%s)', async (how) => {
      const id = await grow();
      await isSide(2);
      await become();
      await isSide(3);
      await shrink(id);
      await isSide(2);
      await leave[how]();
      await isSide(1);
    });

    it.each(['by hand', 'by damage'] as const)('and is enlarged still where the form ended first, whichever began first (%s)', async (how) => {
      for (const first of ['form', 'effect']) {
        await reset(8);
        if (first === 'form') await become();
        const id = await grow();
        if (first === 'effect') await become();
        await isSide(3);
        await leave[how]();
        await isSide(2);
        await shrink(id);
        await isSide(1);
      }
    });

    it.each(['a passing hour', 'a change of turn'])('has its own size again where both run out in %s', async (how) => {
      for (const [side, steps] of [[0.5, 1], [2, -1]]) {
        await prisma.creatureTemplate.update({ where: { id: bear }, data: { size: { width: side, height: side } } });
        await become();
        await isSide(side);
        await call(gm, 'effect.apply', { targets: [{ characterId: druid }], effect: { ...grows, modifiers: [{ kind: 'size', steps }] } });
        // A Tiny form grows to Small, a Large one shrinks to Medium: one square either way.
        await isSide(1);
        await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 1, clockTokenId: 'fern' } });
        if (how === 'a passing hour') await new Promise((resolve) => { gm.emit('time.pass', { minutes: 60 }, resolve); });
        else await onTurnChange(getSocketInstance(), campaignId, { prev: null, next: 'fern', roundWrapped: true });
        const until = Date.now() + 5000;
        while (((await rows()).length > 0 || (await sheetOf(druid)).hp.form) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 200));
        expect(await rows()).toHaveLength(0);
        await isSide(1);
        await reset(8);
      }
    });

    it('has its own size in the new scale where the map\'s feet per square changed during a form, its player told of the sheet', async () => {
      const agent = await gmAgent();
      const scale = async (feetPerSquare: number) => expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ feetPerSquare })).status).toBe(200);
      await become();
      const told = waitForEvent<{ characterId: string }>(owner, 'character.updated');
      await scale(10);
      expect(await told).toMatchObject({ characterId: druid });
      await isSide(1);
      await leave['by hand']();
      await isSide(0.5);
      await scale(5);
      await isSide(1);
    });
  });

  const tokenUrl = (id: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`;

  it('gives every token of the character the senses, though only twenty keep a look', () => withSenses('blindsight 60 ft.', async () => {
    const many = Array.from({ length: 22 }, (_, i) => ({ ...startTokens[0], id: `fern-${i}` }));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(many) } });
    await takeForm();
    expect((await tokens()).filter((t) => t.formSight?.blindsight === 12)).toHaveLength(22);
    expect((await call(owner, 'character.form.revert', { characterId: druid })).ok).toBe(true);
    expect((await tokens()).filter((t) => t.formSight !== undefined)).toEqual([]);
  }));

  it.each(['another token', 'the library'])('a token placed where the sheet holds no copy of the creature takes the senses from %s', (from) => withSenses('blindsight 60 ft.', async () => {
    await takeForm();
    const sheet = await sheetOf(druid);
    delete (sheet.hp.form as { creature?: unknown }).creature;
    await prisma.character.update({ where: { id: druid }, data: { data: toJson(sheet) } });
    if (from === 'the library') await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([]) } });
    const added = await (await gmAgent()).post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ name: 'Later', characterId: druid, position: { x: 3, y: 3 }, size: { width: 1, height: 1 } });
    expect(added.status).toBeLessThan(300);
    expect((await tokens()).at(-1)?.formSight).toEqual({ darkvision: 0, blindsight: 12, truesight: 0 });
  }));

  it('what the DM sets during the form changes the form\'s values, and the character\'s own are back after it', () => withSenses('blindsight 60 ft.', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...startTokens[0], sightRadius: 8 }]) } });
    await takeForm();
    const saved = await (await gmAgent()).put(tokenUrl('fern')).send({ sightRadius: 4, blindsightRadius: 3, truesightRadius: 2, ignoresMagicalDarkness: true });
    expect(saved.status).toBe(200);
    expect(sensesOf(await druidToken(), 50)).toMatchObject({ darkvisionPx: 200, blindsightPx: 150, truesightPx: 100, ignoresDark: true });
    expect((await call(owner, 'character.form.revert', { characterId: druid })).ok).toBe(true);
    expect(sensesOf(await druidToken(), 50)).toMatchObject({ darkvisionPx: 400, blindsightPx: 0, truesightPx: 0, ignoresDark: false });
  }));

  it('keeps the senses\' reach in feet where the map\'s scale changes or the token moves to a map of another', () => withSenses('blindsight 60 ft.', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...startTokens[0], sightRadius: 8, effectSightRadius: 4 }]) } });
    await takeForm();
    const agent = await gmAgent();
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ feetPerSquare: 10 })).status).toBe(200);
    expect(await druidToken()).toMatchObject({ sightRadius: 4, effectSightRadius: 2, formSight: { blindsight: 6 } });
    const wide = await prisma.map.create({ data: { campaignId, name: 'Plain', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, feetPerSquare: 5, annotations: [], tokens: toJson([]) } });
    expect((await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/move`).send({ tokenIds: ['fern'], targetMapId: wide.id })).status).toBe(200);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: wide.id } })).tokens)[0]).toMatchObject({ sightRadius: 8, effectSightRadius: 4, formSight: { blindsight: 12 } });
    await prisma.map.delete({ where: { id: wide.id } });
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 5 } });
  }));

  it('meets the form\'s defenses with each type of one hit, and changes the form\'s hit points once', async () => {
    const block = (await prisma.creatureTemplate.findUniqueOrThrow({ where: { id: wolf } })).statBlock as object;
    await prisma.creatureTemplate.update({ where: { id: wolf }, data: { statBlock: toJson({ ...block, damageResistances: 'cold' }) } });
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const told = waitForEvent<{ defense?: { line: string } }>(gm, 'character.hp.updated');
    expect(await call(gm, 'character.hp.update', { characterId: druid, parts: [{ amount: 6, type: 'cold' }, { amount: 5, type: 'piercing' }] })).toMatchObject({ ok: true });
    expect((await told).defense?.line).toBe('Resisted: cold ×½ (6 → 3)');
    expect((await sheetOf(druid)).hp).toMatchObject({ current: 20, form: { current: 3 } });
    await prisma.creatureTemplate.update({ where: { id: wolf }, data: { statBlock: toJson(block) } });
  });

  it('refuses a creature over the challenge rating, a speed not allowed yet, a use none is left of, and a second form', async () => {
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: bear, source: { kind: 'feature' } })).toMatchObject({ ok: false, error: expect.stringMatching(/above the 1\/2/) });
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: hawk, source: { kind: 'feature' } })).toMatchObject({ ok: false, error: expect.stringMatching(/flying speed/) });
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).toMatchObject({ ok: false, error: expect.stringMatching(/in a form already/) });
    await reset(4, 2);
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).toMatchObject({ ok: false, error: expect.stringMatching(/No uses of Wild Shape left/) });
    expect(await rows()).toHaveLength(0);
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
  });

  it('at druid 20 (Archdruid) takes any number of forms: no use is spent, none left is no bar', async () => {
    await reset(20, 2);
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    expect((await sheetOf(druid)).featuresAndTraits?.[0].uses?.used).toBe(2);
  });

  it('at druid 20 without Archdruid, replaced by an optional feature, needs a use left', async () => {
    await reset(20, 2);
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: druid } });
    const sheet = data as { featuresAndTraits: unknown[] };
    const other = { name: 'Test Other', replaces: 'Archdruid', origin: { kind: 'class', owner: 'Druid' } };
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, featuresAndTraits: [...sheet.featuresAndTraits, other] }) } });
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).toMatchObject({ ok: false, error: expect.stringMatching(/No uses of Wild Shape left/) });
  });

  it('refuses a creature of a library source the campaign does not list, as one that is not there', async () => {
    const tag = `custom:hidden-${runId}`;
    await prisma.librarySource.create({ data: { tag, edition: '2014' } });
    await prisma.campaignSource.create({ data: { campaignId, tag, allowed: false } });
    const hidden = await prisma.creatureTemplate.create({ data: { ...(await prisma.creatureTemplate.findUniqueOrThrow({ where: { id: wolf } })), id: undefined, statBlock: { ac: 13, hpMax: 11, speed: '40 ft.' }, size: { width: 1, height: 1 }, name: `Hidden Wolf ${runId}`, source: tag } });
    try {
      // The GM's call: the owner's are capped at ten a second, and the next tests spend them.
      expect(await call(gm, 'character.form.start', { characterId: druid, creatureId: hidden.id, source: { kind: 'feature' } })).toEqual({ ok: false, error: 'Creature not found' });
      expect(await rows()).toHaveLength(0);
    } finally {
      await prisma.creatureTemplate.delete({ where: { id: hidden.id } });
      await prisma.librarySource.delete({ where: { tag } });
    }
  });

  it('is another player\'s to start on their own character only', async () => {
    expect(await call(other, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).toMatchObject({ ok: false, error: expect.stringMatching(/your own character/) });
  });

  it('damage takes the form first; past 0 the rest reaches the own hit points and the form ends', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const first = waitForEvent<{ hp: Record<string, unknown> }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: druid, delta: -4 });
    expect((await first).hp).toEqual({ current: 20, max: 27, temp: 0, form: { current: 7, max: 11 } });
    expect((await sheetOf(druid)).hp).toMatchObject({ current: 20, form: { current: 7 } });

    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    const second = waitForEvent<{ hp: Record<string, unknown> }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: druid, delta: -10 });
    expect((await second).hp).toEqual({ current: 17, max: 27, temp: 0 });
    expect(await ended).toMatchObject({ reason: 'zero' });
    expect((await sheetOf(druid)).hp.form).toBeUndefined();
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
    expect(await rows()).toHaveLength(0);
  });

  it('healing heals the form, not the own hit points', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const hurt = waitForEvent(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: druid, delta: -6 });
    await hurt;
    const healed = waitForEvent<{ hp: Record<string, unknown> }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: druid, delta: 3 });
    expect((await healed).hp).toMatchObject({ current: 20, form: { current: 8 } });
  });

  it('a change of hit points answers whoever asks for one: taken, or refused with nothing stored', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    expect(await call(owner, 'character.hp.update', { characterId: druid, delta: -4 })).toEqual({ ok: true });
    expect((await sheetOf(druid)).hp).toMatchObject({ current: 20, form: { current: 7 } });
    expect(await call(other, 'character.hp.update', { characterId: druid, delta: -4 })).toMatchObject({ ok: false });
    expect((await sheetOf(druid)).hp).toMatchObject({ current: 20, form: { current: 7 } });
  });

  it('Revert puts the token and the own hit points back as they were and ends the row', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    expect(await call(owner, 'character.form.revert', { characterId: druid })).toEqual({ ok: true });
    expect(await ended).toMatchObject({ reason: 'revert' });
    expect((await sheetOf(druid)).hp).toEqual({ current: 20, maximum: 27, temporary: 0 });
    expect(await druidToken()).toMatchObject({ imageUrl: '/api/assets/tokens/fern', size: { width: 1, height: 1 } });
    expect(await rows()).toHaveLength(0);
  });

  it('ends when its hours run out', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    gm.emit('time.pass', { minutes: 120 }, () => undefined);
    expect(await ended).toMatchObject({ reason: 'duration' });
    expect((await sheetOf(druid)).hp.form).toBeUndefined();
  });

  it('takes the bonus action where a mapping says so, gives it back where the form is refused, and the action of no other druid', async () => {
    const start = (creatureId: string) => call(gm, 'character.form.start', { characterId: druid, creatureId, source: { kind: 'feature' } });
    const order = () => setState(campaignId, { active: true, round: 1, currentTokenId: 'fern', turnId: randomUUID(), combatants: [{ tokenId: 'fern', mapId, name: 'Fern', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: druid }] });
    const turn = () => { const e = getState(campaignId).combatants[0]?.economy; return [!!e?.action, !!e?.bonus]; };
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto' } } });
    try {
      order();
      expect(await start(wolf)).toMatchObject({ ok: true });
      expect(turn()).toEqual([false, false]);
      await reset();
      await prisma.featureMapping.create({ data: { kind: 'subclass', owner: 'circle of test', name: 'test swiftness', mapping: { transform: { class: 'druid', action: 'bonus' } } } });
      order();
      expect(await start(bear)).toMatchObject({ ok: false });
      expect(turn()).toEqual([false, false]);
      const began = await start(wolf);
      expect(began).toMatchObject({ ok: true });
      expect(began).not.toHaveProperty('warning');
      expect(turn()).toEqual([false, true]);
      // The way back is one too: with none left its player is refused, the DM is told, and one over already takes nothing.
      const back = (socket: ClientSocket) => call(socket, 'character.form.revert', { characterId: druid });
      expect(await back(owner)).toMatchObject({ ok: false });
      expect((await sheetOf(druid)).hp.form).toBeDefined();
      expect(await back(gm)).toMatchObject({ ok: true, warning: expect.any(String) });
      expect((await sheetOf(druid)).hp.form).toBeUndefined();
      order();
      expect(await back(owner)).toMatchObject({ ok: true });
      expect(turn()).toEqual([false, false]);
      expect(await start(wolf)).toMatchObject({ ok: true });
      order();
      expect(await back(owner)).toMatchObject({ ok: true });
      expect(turn()).toEqual([false, true]);
      // Nothing of the turn where hit points end it.
      await reset();
      order();
      expect(await start(wolf)).toMatchObject({ ok: true });
      order();
      await endForm(getSocketInstance(), campaignId, druid, 'zero');
      expect(turn()).toEqual([false, false]);
      // Used already: the DM's start is told so.
      await reset();
      order();
      expect(await start(wolf)).toMatchObject({ ok: true });
      await endForm(getSocketInstance(), campaignId, druid, 'ended');
      expect(await start(wolf)).toMatchObject({ ok: true, warning: expect.any(String) });
    } finally {
      clearState(campaignId);
      await prisma.featureMapping.deleteMany({ where: { owner: 'circle of test' } });
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
      await reset();
    }
  });

  it('an instance mapping of another feature widens the limits by class level', async () => {
    await prisma.featureMapping.create({ data: { kind: 'subclass', owner: 'circle of test', name: 'test forms', mapping: { transform: { class: 'druid', maxCr: [{ level: 2, cr: 1 }] } } } });
    try {
      // The GM's start: the player's own are past their ceiling of ten a second by now.
      const answer = await call(gm, 'character.form.start', { characterId: druid, creatureId: bear, source: { kind: 'feature' } });
      expect(answer).toMatchObject({ ok: true, form: { current: 34 } });
      // The size follows the form: a Large bear covers two squares by two.
      expect((await druidToken()).size).toEqual({ width: 2, height: 2 });
      // And so do its speeds.
      const speeds = await speedsOfTokens(prisma, campaignId, [await druidToken()], null);
      expect(speeds.get('fern')).toMatchObject({ walk: 40, climb: 30 });
    } finally {
      await prisma.featureMapping.deleteMany({ where: { owner: 'circle of test' } });
    }
  });
});

describe('the spells', () => {
  beforeEach(() => reset());

  it('Polymorph: the caster\'s concentration holds it, the mind is the form\'s, ending the row ends the form', async () => {
    const answer = await call(other, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: wizard } });
    expect(answer).toMatchObject({ ok: false, error: expect.stringMatching(/your own character/) });
    // Nor by the word of its owner: a cast at the table says who cast it (castForms.integration.test.ts).
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: druid } })).toMatchObject({ ok: false, error: expect.stringMatching(/ask the DM/) });
    const cast = await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: wizard } });
    expect(cast).toMatchObject({ ok: true, form: { mind: 'form', source: { kind: 'spell', name: 'Polymorph' } }, view: { abilities: { wis: { score: 12, from: 'form' } } } });
    const [row] = await rows();
    expect(row).toMatchObject({ concentrationOf: wizard, remainingRounds: 600, sourceCharacterId: wizard });
    expect((await sheetOf(druid)).featuresAndTraits?.[0].uses?.used).toBe(0);
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    expect(await call(gm, 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    expect(await ended).toMatchObject({ reason: 'ended' });
    expect((await sheetOf(druid)).hp.form).toBeUndefined();
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
  });

  it('Polymorph ends with the caster\'s concentration, a failed save breaking it', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'auto' } } });
    await prisma.character.update({ where: { id: wizard }, data: { data: toJson({ characterName: 'Wren', level: 9, hp: { current: 40, maximum: 40, temporary: 0 }, concentration: { spell: 'Polymorph', pendingSaves: [{ dc: 99, damage: 198 }] } }) } });
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: wizard } })).ok).toBe(true);
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    other.emit('concentration.roll', { characterId: wizard });
    expect(await ended).toMatchObject({ reason: 'ended' });
    expect((await sheetOf(druid)).hp.form).toBeUndefined();
    expect(await rows()).toHaveLength(0);
  });

  it.each([['reverted by hand', 'revert'], ['its hit points at 0', 'zero']] as const)('Polymorph, %s: the caster\'s concentration on it ends', async (_how, reason) => {
    await prisma.character.update({ where: { id: wizard }, data: { data: toJson({ characterName: 'Wren', level: 9, hp: { current: 40, maximum: 40, temporary: 0 }, concentration: { spell: 'Polymorph' } }) } });
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: wizard } })).ok).toBe(true);
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    if (reason === 'revert') await call(gm, 'character.form.revert', { characterId: druid });
    else gm.emit('character.hp.update', { characterId: druid, delta: -500 });
    expect(await ended).toMatchObject({ reason });
    expect(await rows()).toHaveLength(0);
    expect((await sheetOf(wizard) as { concentration?: unknown }).concentration).toBeNull();
  });

  it.each(['revert', 'zero'] as const)('a caster in its own form (%s): the last sheet sent no longer concentrates', async (reason) => {
    await prisma.character.update({ where: { id: wizard }, data: { data: toJson({ characterName: 'Wren', level: 9, hp: { current: 40, maximum: 40, temporary: 0 }, concentration: { spell: 'Polymorph' } }) } });
    expect((await call(gm, 'character.form.start', { characterId: wizard, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: wizard } })).ok).toBe(true);
    const sent: Array<{ characterId: string; data?: { concentration?: unknown } }> = [];
    const listen = (event: string, payload: (typeof sent)[number]) => { if (event === 'character.updated') sent.push(payload); };
    other.onAny(listen);
    const ended = waitForEvent(gm, 'character.form.ended');
    if (reason === 'revert') await call(gm, 'character.form.revert', { characterId: wizard });
    else gm.emit('character.hp.update', { characterId: wizard, delta: -12 });
    await ended;
    await call(other, 'effect.end', { id: randomUUID() });
    other.offAny(listen);
    expect((await sheetOf(wizard) as { concentration?: unknown }).concentration).toBeNull();
    expect(JSON.stringify(sent.at(-1))).toContain('"concentration":null');
  });

  it('True Polymorph held for its whole hour lasts until dispelled: a row with no clock keeps it, and ending that row ends it', async () => {
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: bear, source: { kind: 'spell', name: 'True Polymorph', casterCharacterId: wizard } })).ok).toBe(true);
    const lasting = waitForEvent<{ permanent?: boolean }>(gm, 'character.form.started');
    gm.emit('time.pass', { minutes: 60 }, () => undefined);
    expect(await lasting).toMatchObject({ permanent: true });
    const sheet = await sheetOf(druid);
    expect(sheet.hp.form).toMatchObject({ permanent: true, current: 34 });
    const [row] = await rows();
    expect(row).toMatchObject({ id: sheet.hp.form!.effectId, remainingRounds: null, concentrationOf: null, effect: { spellLevel: 9, form: true } });
    // Time and rests no longer end it.
    gm.emit('time.pass', { rest: 'long' }, () => undefined);
    await new Promise((r) => setTimeout(r, 500));
    expect((await sheetOf(druid)).hp.form).toMatchObject({ permanent: true });
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/bear');
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    expect(await call(gm, 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    expect(await ended).toMatchObject({ reason: 'ended' });
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
  });

  it('True Polymorph has no effect on a creature with 0 hit points', async () => {
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...(await sheetOf(druid)), hp: { current: 0, maximum: 27, temporary: 0 } }) } });
    expect(await call(gm, 'character.form.start', { characterId: druid, creatureId: bear, source: { kind: 'spell', name: 'True Polymorph', casterCharacterId: wizard } })).toMatchObject({ ok: false, error: expect.stringMatching(/0 hit points/) });
  });

  it('a spell that does not transform is refused', async () => {
    expect(await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Fireball' } })).toMatchObject({ ok: false, error: expect.stringMatching(/not a spell that transforms/) });
  });
});

describe('Wild Shape and a druid who cannot act (SRD 5.1)', () => {
  beforeEach(() => reset());
  const condition = (name: string) => ({ name: `Test ${name}`, source: { kind: 'spell', name: `Test ${name}` }, modifiers: [{ kind: 'condition', condition: name }] });
  const give = async (name: string) => expect((await call(gm, 'effect.apply', { targets: [{ characterId: druid }], effect: condition(name) })).ok).toBe(true);

  it.each([
    ['at 0 hit points', { hp: { current: 0, maximum: 27, temporary: 0 } }, /0 hit points/],
    ['unconscious', { conditions: ['unconscious'] }, /unconscious/],
    ['incapacitated by another condition', { conditions: ['paralyzed'] }, /paralyzed/],
    ['dead of exhaustion', { exhaustionLevel: 6 }, /dead/],
  ])('does not start %s, for the owner or the GM: no use spent, no form', async (_how, change, why) => {
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...(await sheetOf(druid)), ...change }) } });
    for (const who of [owner, gm]) {
      expect(await call(who, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).toEqual({ ok: false, error: expect.stringMatching(why) });
    }
    const sheet = await sheetOf(druid);
    expect(sheet.hp.form).toBeUndefined();
    expect(sheet.featuresAndTraits?.[0].uses?.used).toBe(0);
    expect(await rows()).toHaveLength(0);
  });

  it('ends by itself when the druid falls unconscious, by a spell too: the looks are back, its row is gone', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const ended = waitForEvent<Record<string, unknown>>(gm, 'character.form.ended');
    await give('unconscious');
    expect(await ended).toEqual({ characterId: druid, name: `Wolf ${runId}`, reason: 'ended' });
    const sheet = await sheetOf(druid);
    expect(sheet.hp).toEqual({ current: 20, maximum: 27, temporary: 0 });
    expect((sheet as { conditions?: string[] }).conditions).toEqual(['unconscious']);
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
    expect((await rows()).map((r) => (r.effect as { name: string }).name)).toEqual(['Test unconscious']);
  });

  it('ends by itself when the druid dies of exhaustion', async () => {
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const ended = waitForEvent<Record<string, unknown>>(gm, 'character.form.ended');
    const row = await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...(await sheetOf(druid)), exhaustionLevel: 6 }) } });
    await emitCharacterUpdated(campaignId, row, {});
    expect(await ended).toEqual({ characterId: druid, name: `Wolf ${runId}`, reason: 'ended' });
    expect((await sheetOf(druid)).hp.form).toBeUndefined();
  });

  it.each([
    ['Wild Shape', { kind: 'feature' }, 'paralyzed'],
    ['Polymorph', { kind: 'spell', name: 'Polymorph' }, 'unconscious'],
  ])('%s lasts while the character is %s', async (_name, source, held) => {
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source })).ok).toBe(true);
    await give(held);
    // The end would follow the sheet's send; wait past it.
    await new Promise((r) => setTimeout(r, 400));
    expect((await sheetOf(druid)).hp.form).toMatchObject({ current: 11 });
  });
});

describe('the campaign\'s own creatures', () => {
  let own = '';
  beforeAll(async () => {
    own = (await beast(`Own Fox ${runId}`, '0', 3, '40 ft.', null)).id;
    await prisma.creatureTemplate.update({ where: { id: own }, data: { campaignId, source: 'homebrew' } });
  });
  afterAll(() => prisma.creatureTemplate.deleteMany({ where: { id: own } }));
  beforeEach(() => reset());

  it('are the GM\'s to choose: a player is answered as for an id that is not there', async () => {
    const unknown = await call(owner, 'character.form.start', { characterId: druid, creatureId: randomUUID(), source: { kind: 'feature' } });
    expect(unknown).toEqual({ ok: false, error: 'Creature not found' });
    expect(await call(owner, 'character.form.start', { characterId: druid, creatureId: own, source: { kind: 'feature' } })).toEqual(unknown);
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: own, source: { kind: 'feature' } })).ok).toBe(true);
  });
});

describe('character.form.options', () => {
  beforeEach(async () => { clearCeilings(); await reset(); });
  const made: string[] = [];
  const tag2024 = `custom:new-${runId}`;
  afterAll(async () => {
    await prisma.creatureTemplate.deleteMany({ where: { id: { in: made } } });
    await prisma.librarySource.deleteMany({ where: { tag: tag2024 } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { contentPolicy: '2014-only' } });
  });
  type Option = { id: string; name: string; challengeRating: string | null; creatureType: string | null; speed: string | null };
  /** This run's creatures of the answer: the test database may hold others. */
  const options = async (socket: ClientSocket, characterId = druid) => {
    const answer = await call(socket, 'character.form.options', { characterId }) as Answer & { options?: Option[] };
    return { ...answer, options: answer.options?.filter((o) => o.name.includes(runId)) };
  };

  it('lists the beasts the druid may become now, by challenge and then name; more with its level', async () => {
    made.push((await beast(`Adder ${runId}`, '1/4', 2, '30 ft.', null)).id);
    expect(await options(owner)).toEqual({ ok: true, limit: { maxCr: 0.5, types: ['beast'], noSpeeds: ['fly'] }, options: [
      { id: made[0], name: `Adder ${runId}`, challengeRating: '1/4', creatureType: 'Medium beast', speed: '30 ft.' },
      { id: wolf, name: `Wolf ${runId}`, challengeRating: '1/4', creatureType: 'Medium beast', speed: '40 ft.' },
    ] });
    await reset(8);
    expect((await options(owner)).options?.map((o) => o.name)).toEqual([`Hawk ${runId}`, `Adder ${runId}`, `Wolf ${runId}`, `Bear ${runId}`]);
  });

  it('reads no stat block of a creature its columns rule out already', async () => {
    const find = jest.spyOn(prisma.creatureTemplate, 'findMany');
    try {
      expect((await options(owner)).options?.map((o) => o.id)).toContain(wolf);
      const asked = find.mock.calls.map(([args]) => args as { select?: { statBlock?: boolean }; where?: unknown }).filter((a) => a.select?.statBlock);
      const read = JSON.stringify(asked.map((a) => a.where));
      expect(read).toContain(wolf);
      expect(read).not.toContain(bear);
    } finally {
      find.mockRestore();
    }
  });

  it('is answered twenty times a minute', async () => {
    const answers = [];
    // Five a second at most: the fifth waits for the next.
    for (let i = 0; i < 21; i++) {
      if (i > 0 && i % 5 === 0) await new Promise((r) => setTimeout(r, 1050));
      answers.push(await call(owner, 'character.form.options', { characterId: druid }));
    }
    expect(answers.map((a) => a.ok)).toEqual([...Array(20).fill(true), false]);
  });

  it('shows a beast printed in both editions once, in the campaign\'s edition', async () => {
    await prisma.librarySource.create({ data: { tag: tag2024, edition: '2024' } });
    const newer = await beast(`Wolf ${runId}`, '1/4', 11, '40 ft.', null);
    made.push(newer.id);
    await prisma.creatureTemplate.update({ where: { id: newer.id }, data: { source: tag2024 } });
    const wolves = async () => (await options(owner)).options?.filter((o) => o.name.startsWith('Wolf')).map((o) => o.id);
    // 2014 only: the newer print is not listed at all.
    expect(await wolves()).toEqual([wolf]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { contentPolicy: '2024-legacy-fallback' } });
    expect(await wolves()).toEqual([newer.id]);
    // The newer print is no beast: the older one of the name does not come back for it.
    await prisma.creatureTemplate.update({ where: { id: newer.id }, data: { creatureType: 'Medium celestial' } });
    expect(await wolves()).toEqual([]);
  });

  it('lists two books\' beasts that read the same once, and two that differ twice', async () => {
    const book = async (speed: string) => {
      const row = await beast(`Stag ${runId}`, '1/4', 9, speed, null);
      made.push(row.id);
      await prisma.creatureTemplate.update({ where: { id: row.id }, data: { source: `custom:${row.id}` } });
    };
    const stags = async () => (await options(owner)).options?.filter((o) => o.name.startsWith('Stag'));
    await book('40 ft.');
    await book('40 ft.');
    expect(await stags()).toHaveLength(1);
    await book('50 ft.');
    expect((await stags())?.map((o) => o.speed).sort()).toEqual(['40 ft.', '50 ft.']);
  });

  it('answers with the same one of two that read the same, however the database holds them', async () => {
    const twins: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const row = await beast(`Elk ${runId}`, '1/4', 9, '40 ft.', null);
      made.push(row.id);
      twins.push(row.id);
      await prisma.creatureTemplate.update({ where: { id: row.id }, data: { source: `custom:${row.id}` } });
    }
    const listed = async () => (await options(owner)).options?.filter((o) => o.name.startsWith('Elk')).map((o) => o.id);
    const [first, last] = [...twins].sort();
    // A row written again moves in the table: each of the two in turn.
    for (const id of [first, last]) {
      await prisma.creatureTemplate.update({ where: { id }, data: { challengeRating: '1/4' } });
      expect(await listed()).toEqual([last]);
    }
  });

  it('keeps the library\'s beast where the campaign\'s own of the name cannot be taken', async () => {
    const library = await beast(`Ox ${runId}`, '1/4', 15, '30 ft.', null);
    const own = await beast(`Ox ${runId}`, '5', 60, '30 ft.', null);
    made.push(library.id, own.id);
    await prisma.creatureTemplate.update({ where: { id: own.id }, data: { campaignId, source: 'homebrew' } });
    const oxen = async () => (await options(gm)).options?.filter((o) => o.name.startsWith('Ox')).map((o) => o.id);
    expect(await oxen()).toEqual([library.id]);
    // One that can be taken stands for the name.
    await prisma.creatureTemplate.update({ where: { id: own.id }, data: { challengeRating: '1/4' } });
    expect(await oxen()).toEqual([own.id]);
  });

  it('answers a character without such a feature with why', async () => {
    expect(await call(other, 'character.form.options', { characterId: wizard })).toEqual({ ok: false, error: 'The character has no feature that transforms' });
  });
});

describe('who is told', () => {
  it('a polymorphed NPC: its form, its source and its hit points reach the GM, never a player its sheet is kept from', async () => {
    const npc = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Hidden', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Hidden', level: 5, hp: { current: 30, maximum: 30, temporary: 0 } }) } })).id;
    try {
      const heard: string[] = [];
      const sheets: unknown[] = [];
      const listen = (event: string, payload: { characterId?: string; character?: { id?: string; data?: unknown } }) => {
        // The sheet itself goes to every member, without its hit points for one who may not read them (services/sheetHp.ts).
        if (event === 'character.updated' && (payload?.characterId === npc || payload?.character?.id === npc)) sheets.push(payload.character?.data);
        else if (payload?.characterId === npc) heard.push(event);
      };
      other.onAny(listen);
      const started = waitForEvent(gm, 'character.form.started');
      expect((await call(gm, 'character.form.start', { characterId: npc, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph' } })).ok).toBe(true);
      await started;
      const hurt = waitForEvent(gm, 'character.form.ended');
      gm.emit('character.hp.update', { characterId: npc, delta: -15 });
      await hurt;
      await new Promise((r) => setTimeout(r, 300));
      other.offAny(listen);
      expect(heard).toEqual([]);
      for (const data of sheets) expect(data).not.toHaveProperty('hp');
    } finally {
      await prisma.activeEffect.deleteMany({ where: { targetCharacterId: npc } });
      await prisma.character.delete({ where: { id: npc } });
    }
  });

  it('a polymorphed NPC whose hit points a player is shown on its token: they hear only that it changed, never the form or its source', async () => {
    const npc = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Shown', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Shown', level: 5, hp: { current: 30, maximum: 30, temporary: 0 } }) } })).id;
    try {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...startTokens, { ...startTokens[0], id: 'shown', name: 'Shade', characterId: npc, controlledBy: null, type: 'npc', showHpBar: true, hp: { current: 30, max: 30, temp: 0 } }]) } });
      const toOther = waitForEvent<Record<string, unknown>>(other, 'character.form.started');
      const toGm = waitForEvent<Record<string, unknown>>(gm, 'character.form.started');
      expect((await call(gm, 'character.form.start', { characterId: npc, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph' } })).ok).toBe(true);
      expect(await toOther).toEqual({ characterId: npc });
      expect(await toGm).toMatchObject({ characterId: npc, name: expect.any(String), source: { kind: 'spell' } });
      const endedOther = waitForEvent<Record<string, unknown>>(other, 'character.form.ended');
      expect((await call(gm, 'character.form.revert', { characterId: npc })).ok).toBe(true);
      expect(await endedOther).toEqual({ characterId: npc });
    } finally {
      await prisma.activeEffect.deleteMany({ where: { targetCharacterId: npc } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(startTokens) } });
      await prisma.character.delete({ where: { id: npc } });
    }
  });

  it('a player\'s character: every member is told, as they read its hit points', async () => {
    await reset();
    const toOther = waitForEvent<{ characterId: string }>(other, 'character.form.started');
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    expect((await toOther).characterId).toBe(druid);
  });
});

/**
 * What the token bars, the name plates and the party overview read (`character.hp.updated`, utils/characterHp.ts): while a
 * form lasts its hit points beside the character's own, from its start, through temporary hit points, until it ends.
 */
describe('the hit points the bars read', () => {
  beforeEach(() => reset());
  type HpSent = { characterId: string; hp: Record<string, unknown> };
  const nextHp = (socket: ClientSocket) => waitForEvent<HpSent>(socket, 'character.hp.updated');

  it('are sent with the form\'s as it starts, to every member who reads them', async () => {
    const toOwner = nextHp(owner);
    const toOther = nextHp(other);
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    for (const sent of [await toOwner, await toOther]) {
      expect(sent).toEqual({ characterId: druid, hp: { current: 20, max: 27, temp: 0, form: { current: 11, max: 11 } } });
    }
  });

  it('keep the form\'s when temporary hit points are taken in it', async () => {
    // The start's own send first, so the next one is the grant's.
    const started = nextHp(gm);
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    await started;
    const granted = nextHp(gm);
    owner.emit('character.hp.temporary', { characterId: druid, temporary: 5 });
    expect((await granted).hp).toEqual({ current: 20, max: 27, temp: 5, form: { current: 11, max: 11 } });
  });

  it('are the own ones again once it ends', async () => {
    const started = nextHp(other);
    expect((await call(owner, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    await started;
    const back = nextHp(other);
    expect(await call(owner, 'character.form.revert', { characterId: druid })).toEqual({ ok: true });
    expect((await back).hp).toEqual({ current: 20, max: 27, temp: 0 });
  });
});

/**
 * Death saves in a form whose own hit points below it are at 0 (the DM set them; no spell takes hold at 0): while the form
 * has hit points, those are the ones in play, so no death save is made; a death save applied in it (a proposal from
 * before) sends the hit points with the form's beside them, so the bars keep showing the form.
 */
describe('death saves in a form', () => {
  const atZero = async () => {
    await reset();
    const sheet = (await sheetOf(druid)) as unknown as Record<string, unknown>;
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, hp: { current: 0, maximum: 27, temporary: 0 }, deathSaves: { successes: 0, failures: 0 } }) } });
  };
  const own = async (current: number) => {
    const sheet = (await sheetOf(druid)) as unknown as { hp: object };
    await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, hp: { ...sheet.hp, current } }) } });
  };
  const polymorph = async () => {
    await own(1);
    const started = waitForEvent(gm, 'character.form.started');
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph' } })).ok).toBe(true);
    await started;
    await own(0);
  };
  afterEach(() => prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }));

  it('are not made while the form has hit points', async () => {
    await atZero();
    await polymorph();
    const refused = waitForEvent<{ message: string }>(owner, 'error');
    owner.emit('deathSave.roll', { characterId: druid });
    expect((await refused).message).toBe('No death save: the character has hit points');
  });

  it('applied in the form, send the form\'s hit points beside the own', async () => {
    await atZero();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'suggest' } } });
    const proposed = waitForEvent<{ proposals: Array<{ id: string }> }>(gm, 'deathSave.proposals');
    gm.emit('character.hp.update', { characterId: druid, delta: -1 });
    const [proposal] = (await proposed).proposals;
    await polymorph();
    const applied = waitForEvent<{ hp: Record<string, unknown> }>(gm, 'character.hp.updated');
    gm.emit('deathSave.accept', { characterId: druid, proposalId: proposal.id });
    expect((await applied).hp).toEqual({ current: 0, max: 27, temp: 0, form: { current: 11, max: 11 } });
  });
});

/** A character deleted in a form: the form ends first, as every other way does, so its bound tokens look as they did. */
describe('a character deleted in a form', () => {
  it('ends the form first: its token\'s picture and size come back, its row ends', async () => {
    const owner2 = await createTestUser({ email: `form-deleter-${runId}@test.mistwarden.local`, displayName: 'Form deleter' });
    const gone = (await prisma.character.create({ data: { userId: owner2.id, campaignId, name: 'Moss', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Moss', level: 5, hp: { current: 30, maximum: 30, temporary: 0 } }) } })).id;
    await prisma.campaignMembership.create({ data: { userId: owner2.id, campaignId, role: 'PLAYER', characterIds: [gone] } });
    const look = { imageUrl: '/api/assets/tokens/moss', size: { width: 1, height: 1 } };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...startTokens, { ...startTokens[0], id: 'moss', name: 'Moss', characterId: gone, ...look }]) } });
    try {
      expect((await call(gm, 'character.form.start', { characterId: gone, creatureId: bear, source: { kind: 'spell', name: 'Polymorph' } })).ok).toBe(true);
      expect((await tokens()).find((t) => t.id === 'moss')).toMatchObject({ imageUrl: '/api/assets/tokens/bear', size: { width: 2, height: 2 } });
      const agent = request.agent(createTestApp());
      expect((await agent.post('/api/auth/login').send({ email: `form-deleter-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
      expect((await agent.delete(`/api/characters/${gone}`)).status).toBe(200);
      expect((await tokens()).find((t) => t.id === 'moss')).toMatchObject(look);
      expect(await prisma.activeEffect.count({ where: { campaignId, targetCharacterId: gone } })).toBe(0);
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId, targetCharacterId: gone } });
      await prisma.campaignMembership.deleteMany({ where: { userId: owner2.id, campaignId } });
      await prisma.character.deleteMany({ where: { id: gone } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(startTokens) } });
      await prisma.user.delete({ where: { id: owner2.id } });
    }
  });
});

describe('a character that leaves its campaign in a form', () => {
  const password = { password: TEST_PASSWORD };
  const mossLook = { imageUrl: '/api/assets/tokens/moss', size: { width: 1, height: 1 } };
  let leaver: string;
  let moss: string;
  let table: string;
  let glade: string;
  let leaverAgent: ReturnType<typeof request.agent>;
  let dmAgent: ReturnType<typeof request.agent>;
  let users: string[];

  beforeEach(async () => {
    const app = createTestApp();
    const key = randomUUID().slice(0, 8);
    const [dm, player] = [await createTestUser({ email: `form-dm-${key}@test.mistwarden.local` }), await createTestUser({ email: `form-leaver-${key}@test.mistwarden.local` })];
    users = [dm.id, player.id];
    leaver = player.id;
    table = (await prisma.campaign.create({ data: { name: `Leaving ${key}`, ownerId: dm.id, vibeSettings: {} } })).id;
    moss = (await prisma.character.create({ data: { userId: leaver, campaignId: table, name: 'Moss', gameSystem: 'FIFTH_EDITION', data: druidSheet(4) } })).id;
    await prisma.campaignMembership.createMany({ data: [{ userId: dm.id, campaignId: table, role: 'GM', characterIds: [] }, { userId: leaver, campaignId: table, role: 'PLAYER', characterIds: [moss] }] });
    glade = (await prisma.map.create({ data: {
      campaignId: table, name: 'Glade', fogEnabled: false, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson([{ ...startTokens[0], id: 'moss', name: 'Moss', characterId: moss, ...mossLook }]),
    } })).id;
    [dmAgent, leaverAgent] = [request.agent(app), request.agent(app)];
    expect((await dmAgent.post('/api/auth/login').send({ email: dm.email, ...password })).status).toBe(200);
    expect((await leaverAgent.post('/api/auth/login').send({ email: player.email, ...password })).status).toBe(200);
  });

  afterEach(async () => {
    await prisma.character.deleteMany({ where: { userId: { in: users } } });
    await prisma.campaign.deleteMany({ where: { id: table } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  const shape = async (name: string) => {
    const source = name === 'Polymorph' ? { kind: 'spell' as const, name } : { kind: 'feature' as const };
    expect((await startForm(getSocketInstance(), { campaignId: table, userId: users[0], role: 'GM' }, { characterId: moss, creatureId: wolf, source })).ok).toBe(true);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: glade } })).tokens)[0]).toMatchObject({ imageUrl: '/api/assets/tokens/wolf' });
  };
  const outOfForm = async () => {
    const row = await prisma.character.findUniqueOrThrow({ where: { id: moss } });
    expect(row.campaignId).toBeNull();
    expect((row.data as { hp: unknown }).hp).toEqual({ current: 20, maximum: 27, temporary: 0 });
  };
  const tableAsBefore = async () => {
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: glade } })).tokens)[0]).toMatchObject(mossLook);
    expect(await prisma.activeEffect.count({ where: { campaignId: table } })).toBe(0);
  };

  it.each(['Wild Shape', 'Polymorph'])('%s ends when the player leaves', async (name) => {
    await shape(name);
    expect((await leaverAgent.post(`/api/campaigns/${table}/leave`)).status).toBe(200);
    await outOfForm();
    await tableAsBefore();
  });

  it.each(['Wild Shape', 'Polymorph'])('%s ends when the DM removes the player', async (name) => {
    await shape(name);
    expect((await dmAgent.delete(`/api/campaigns/${table}/members/${leaver}`)).status).toBe(200);
    await outOfForm();
    await tableAsBefore();
  });

  it.each(['Wild Shape', 'Polymorph'])('%s ends when the campaign is deleted', async (name) => {
    await shape(name);
    expect((await dmAgent.delete(`/api/campaigns/${table}`)).status).toBe(200);
    await outOfForm();
  });

  it.each(['Wild Shape', 'Polymorph'])('%s ends when the character is taken out, and the answer holds no form', async (name) => {
    await shape(name);
    const answer = await leaverAgent.post(`/api/characters/${moss}/assign`).send({ campaignId: null });
    expect(answer.status).toBe(200);
    expect(answer.body.character.data.hp.form).toBeUndefined();
    await outOfForm();
    await tableAsBefore();
  });

  /** A second campaign of the DM's, with the leaver at it where `member`. */
  const elsewhere = async (member = true) => {
    const id = (await prisma.campaign.create({ data: { name: `Elsewhere ${randomUUID().slice(0, 8)}`, ownerId: users[0], gameSystem: 'FIFTH_EDITION', vibeSettings: {} } })).id;
    await prisma.campaignMembership.createMany({ data: [{ userId: users[0], campaignId: id, role: 'GM', characterIds: [] }, ...(member ? [{ userId: leaver, campaignId: id, role: 'PLAYER' as const, characterIds: [] }] : [])] });
    return id;
  };

  it.each([
    ['the player leaves', () => leaverAgent.post(`/api/campaigns/${table}/leave`)],
    ['the DM removes the player', () => dmAgent.delete(`/api/campaigns/${table}/members/${leaver}`)],
    ['the campaign is deleted', () => dmAgent.delete(`/api/campaigns/${table}`)],
  ])('only the forms of those who go end when %s: one in another campaign stays, and another member\'s at a table that stays', async (how, go) => {
    const away = await elsewhere();
    try {
      const formed = async (userId: string, campaignId: string) => {
        const { id } = await prisma.character.create({ data: { userId, campaignId, name: 'Reed', gameSystem: 'FIFTH_EDITION', data: druidSheet(4) } });
        expect((await startForm(getSocketInstance(), { campaignId, userId: users[0], role: 'GM' }, { characterId: id, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
        return id;
      };
      // A deleted campaign ends every form at it, so there the other member's is one at the other table.
      const kept = [await formed(leaver, away), await formed(users[0], how === 'the campaign is deleted' ? away : table)];
      await shape('Wild Shape');
      expect((await go()).status).toBe(200);
      await outOfForm();
      for (const id of kept) {
        const { form } = (await sheetOf(id)).hp;
        expect(form).toMatchObject({ current: 11 });
        expect(await prisma.activeEffect.count({ where: { id: form!.effectId } })).toBe(1);
      }
    } finally {
      await prisma.campaign.delete({ where: { id: away } });
    }
  });

  it.each(['Wild Shape', 'Polymorph'])('%s ends when the character moves to another campaign', async (name) => {
    const away = await elsewhere();
    try {
      await shape(name);
      const answer = await leaverAgent.post(`/api/characters/${moss}/assign`).send({ campaignId: away });
      expect(answer.status).toBe(200);
      expect(answer.body.character).toMatchObject({ campaignId: away, data: { hp: { current: 20, maximum: 27, temporary: 0 } } });
      expect((await sheetOf(moss)).hp.form).toBeUndefined();
      await tableAsBefore();
    } finally {
      await prisma.campaign.delete({ where: { id: away } });
    }
  });

  it.each(['assigned', 'brought with an invitation'])('a form left on a character without a campaign (older data) ends when it is %s, at the table it was taken too', async (how) => {
    const away = await elsewhere(how === 'assigned');
    try {
      await shape('Wild Shape');
      await prisma.character.update({ where: { id: moss }, data: { campaignId: null } });
      if (how === 'assigned') expect((await leaverAgent.post(`/api/characters/${moss}/assign`).send({ campaignId: away })).status).toBe(200);
      else {
        const { id } = await prisma.campaignInvitation.create({ data: { campaignId: away, userId: leaver } });
        expect((await leaverAgent.post(`/api/invitations/${id}/accept`).send({ characterIds: [moss] })).status).toBe(200);
      }
      expect((await prisma.character.findUniqueOrThrow({ where: { id: moss } })).campaignId).toBe(away);
      expect((await sheetOf(moss)).hp).toEqual({ current: 20, maximum: 27, temporary: 0 });
      await tableAsBefore();
    } finally {
      await prisma.campaign.delete({ where: { id: away } });
    }
  });

  it('a start that waited while the character left is refused and leaves nothing', async () => {
    let started!: ReturnType<typeof startForm>;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${moss} FOR UPDATE`;
      started = startForm(getSocketInstance(), { campaignId: table, userId: users[0], role: 'GM' }, { characterId: moss, creatureId: wolf, source: { kind: 'feature' } });
      // Past its own first look at the campaign, it now waits for the character's row.
      for (let waiting = 0, i = 0; waiting === 0; i++) {
        if (i > 200) throw new Error('the start never waited for the character');
        await new Promise((resolve) => setTimeout(resolve, 20));
        [{ waiting }] = await prisma.$queryRaw<[{ waiting: number }]>`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      }
      await tx.character.update({ where: { id: moss }, data: { campaignId: null } });
    }, { timeout: 15000 });
    expect(await started).toEqual({ ok: false, error: 'Character not found' });
    await outOfForm();
    await tableAsBefore();
  });

  it('Wild Shape: a member kept (the DM cannot be removed) keeps the form', async () => {
    await shape('Wild Shape');
    expect((await dmAgent.delete(`/api/campaigns/${table}/members/${users[0]}`)).status).toBe(400);
    expect((await sheetOf(moss)).hp.form).toBeDefined();
  });

  it('Wild Shape: an account deleted leaves its token as it looked', async () => {
    await shape('Wild Shape');
    expect((await deleteAccount(leaver)).deleted).toBe(true);
    await tableAsBefore();
  });
});

describe('the initiative order', () => {
  afterEach(() => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [] }));

  it('shows the form\'s picture while it lasts and its own again after; the form\'s hit points are the sheet\'s, beside its own', async () => {
    await reset();
    setState(campaignId, { active: true, round: 1, currentTokenId: 'fern', combatants: [
      { tokenId: 'fern', mapId, name: 'Fern', imageUrl: '/api/assets/tokens/fern', initiative: 12, hp: null, type: 'player', disposition: null, characterId: druid },
    ] });
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    expect(getState(campaignId).combatants[0].imageUrl).toBe('/api/assets/tokens/wolf');
    // The combatant names its character; the character's hit points carry both layers.
    expect((await sheetOf(getState(campaignId).combatants[0].characterId!)).hp).toMatchObject({ current: 20, maximum: 27, form: { current: 11, maximum: 11 } });
    await call(gm, 'character.form.revert', { characterId: druid });
    expect(getState(campaignId).combatants[0].imageUrl).toBe('/api/assets/tokens/fern');
  });

  it('is rolled with the form\'s Dexterity and a set bonus, not the total stored for the own shape; after the revert that total counts again', async () => {
    const rolled = async (more: object) => {
      await reset();
      // Own Dexterity 8 (-1), the wolf's 15 (+2).
      const sheet = await sheetOf(druid) as unknown as { stats: Record<string, unknown> };
      await prisma.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, stats: { ...sheet.stats, dexterity: { score: 8, modifier: -1 } }, ...more }) } });
      const expression = async () => {
        const thrown = waitForEvent<{ id: string }>(gm, 'dice.rolled');
        gm.emit('initiative.roll', { tokenId: 'fern', mapId });
        return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: (await thrown).id } })).expression;
      };
      expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
      const inForm = await expression();
      await call(gm, 'character.form.revert', { characterId: druid });
      return [inForm, await expression()];
    };
    expect(await rolled({ initiative: 9 })).toEqual(['1d20+2', '1d20+9']);
    expect(await rolled({ initiative: 9, initiativeBonus: 4 })).toEqual(['1d20+6', '1d20+3']);
  });
});

describe('the sheet', () => {
  it('a whole-sheet save keeps the stored form, whatever it sent', () => {
    const stored = { hp: { current: 5, maximum: 9, temporary: 0, form: { current: 3, maximum: 11 } } };
    expect(withStoredForm(stored, { hp: { current: 5, maximum: 9, temporary: 0 } })).toEqual(stored);
    expect(withStoredForm({ hp: { current: 5, maximum: 9, temporary: 0 } }, { hp: { current: 5, maximum: 9, temporary: 0, form: { current: 99 } } })).toEqual({ hp: { current: 5, maximum: 9, temporary: 0 } });
    // One that names no hit points loses neither the form nor the numbers under it.
    expect(withStoredForm(stored, { level: 3 })).toEqual({ level: 3, ...stored });
    expect(withStoredForm({ hp: { current: 5, maximum: 9 } }, { level: 3 })).toEqual({ level: 3 });
  });

  it.each(['without hit points', 'with hit points'])('a save %s sent without its version keeps the form as it stands under the lock, not as it was read', async (which) => {
    const agent = await gmAgent();
    const { hp: _hp, ...bare } = await sheetOf(druid) as unknown as Record<string, unknown>;
    const form = { creatureId: wolf, name: 'Wolf', current: 7, maximum: 11, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [] };
    const formed = async (tx: { character: typeof prisma.character }, on: boolean, carried = {}) => {
      const { hp, ...sheet } = (await tx.character.findUniqueOrThrow({ where: { id: druid } })).data as unknown as { hp: Record<string, unknown> };
      const { form: _form, ...own } = hp;
      await tx.character.update({ where: { id: druid }, data: { data: toJson({ ...sheet, hp: on ? { ...own, form } : { ...own, ...carried } }) } });
    };
    // `on`: a form starts between the save's read and its lock; else one ends there.
    for (const on of [true, false]) {
      await reset();
      await formed(prisma, !on);
      const { hp } = await sheetOf(druid);
      let save: Promise<{ status: number }> | undefined;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw<[{ pid: number }]>`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT id FROM "Character" WHERE id = ${druid} FOR UPDATE`;
        await formed(tx as unknown as typeof prisma, on, { current: 3 });
        save = agent.put(`/api/characters/${druid}`).send({ data: { ...bare, ...(which === 'with hit points' && { hp }) } }).then((r) => r);
        const until = Date.now() + 10_000;
        while ((await prisma.$queryRaw<unknown[]>`SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`).length === 0) {
          if (Date.now() > until) throw new Error('the save never reached the lock');
          await new Promise((r) => setTimeout(r, 20));
        }
      }, { timeout: 15_000 });
      expect((await save!).status).toBe(200);
      const after = (await sheetOf(druid)).hp;
      if (on) expect(after.form).toMatchObject({ current: 7, maximum: 11 });
      else expect(after?.form).toBeUndefined();
      // Damage carried over as the form ended stays, unless the save says other hit points itself.
      if (!on && which === 'without hit points') expect(after.current).toBe(3);
    }
  });

  it('form.view gives the form\'s page: the printed block, its attacks as rows, the proficiency rule, the rounds left, who may revert', async () => {
    await reset();
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const mine = await call(owner, 'character.form.view', { characterId: druid });
    expect(mine).toMatchObject({
      ok: true, remainingRounds: 1200, canRevert: true,
      view: {
        keepsProficiencies: true, ac: 13,
        printed: { ac: 13, speed: '40 ft.', creatureType: 'Medium beast', size: 'Medium', actions: [{ name: 'Bite' }] },
        attacks: [{ name: 'Bite', attackBonus: 4, damageRoll: '2d4 + 2', damageType: 'piercing', range: 5 }],
      },
    });
    // Another player reads a PC whole but may not act on it: no way to revert.
    expect(await call(other, 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, canRevert: false, view: { attacks: [{ name: 'Bite' }] } });
    expect(await call(gm, 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, canRevert: true });
  });

  it('form.view: Polymorph keeps no proficiency of the character\'s', async () => {
    await reset();
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph', casterCharacterId: wizard } })).ok).toBe(true);
    expect(await call(owner, 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, remainingRounds: 600, view: { keepsProficiencies: false } });
  });

  it('form.view: the Armor Class counts the effects on the character (Shield of Faith), a hidden one only for the GM', async () => {
    await reset();
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const bonus = (name: string, amount: number) => ({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'ac', amount }] });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: druid, appliedById: gmId, effect: toJson(bonus('Shield of Faith', 2)) } });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: druid, appliedById: gmId, hidden: true, effect: toJson(bonus('Veiled Ward', 1)) } });
    const seen = await call(owner, 'character.form.view', { characterId: druid });
    expect(seen.view).toMatchObject({ ac: 15, acTerms: [{ label: 'Stat block', amount: 13 }, { amount: 2 }] });
    expect(JSON.stringify(seen)).not.toContain('Veiled Ward');
    expect((await call(gm, 'character.form.view', { characterId: druid })).view).toMatchObject({ ac: 16 });
  });

  it('form.view gives the creature\'s picture only to a viewer the app serves it to', async () => {
    await reset();
    const picture = await prisma.asset.create({ data: {
      type: 'TOKEN', scope: 'USER', uploadedById: gmId, filename: 'mole.png', originalName: 'mole.png', mimeType: 'image/png', fileSize: 1, filePath: 'tokens/mole.png', name: 'Mole',
    } });
    const mole = await beast(`Mole ${runId}`, '0', 3, '20 ft., burrow 10 ft.', `/api/assets/tokens/${picture.id}`);
    try {
      // The list to choose from shows it by the same rule: to the GM, not to the druid's player.
      const listed = async (socket: ClientSocket) => ((await call(socket, 'character.form.options', { characterId: druid })) as Answer & { options: Array<{ id: string; picture?: string }> }).options.find((o) => o.id === mole.id);
      expect(await listed(gm)).toMatchObject({ picture: `/api/assets/tokens/${picture.id}` });
      expect(await listed(owner)).not.toHaveProperty('picture');
      // Wren has no token: the picture is used nowhere a player is shown it, so only its uploader (the GM) is served it.
      expect((await call(gm, 'character.form.start', { characterId: wizard, creatureId: mole.id, source: { kind: 'spell', name: 'True Polymorph', casterCharacterId: wizard } })).ok).toBe(true);
      expect(await call(gm, 'character.form.view', { characterId: wizard })).toMatchObject({ ok: true, picture: `/api/assets/tokens/${picture.id}` });
      expect(await call(other, 'character.form.view', { characterId: wizard })).toMatchObject({ ok: true, picture: null, canRevert: true });
      expect(await call(owner, 'character.form.view', { characterId: wizard })).toMatchObject({ ok: true, picture: null, canRevert: false });
      // A hidden token bearing it opens it to nobody here: the answer would say the creature is on the map.
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...startTokens, { ...startTokens[0], id: 'lurker', name: 'Lurker', characterId: null, visible: false, imageUrl: `/api/assets/tokens/${picture.id}` }]) } });
      expect(await call(other, 'character.form.view', { characterId: wizard })).toMatchObject({ ok: true, picture: null });
      expect(await call(gm, 'character.form.view', { characterId: wizard })).toMatchObject({ ok: true, picture: `/api/assets/tokens/${picture.id}` });
    } finally {
      await call(gm, 'character.form.revert', { characterId: wizard });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(startTokens) } });
      await prisma.creatureTemplate.delete({ where: { id: mole.id } });
      await prisma.asset.delete({ where: { id: picture.id } });
    }
  });

  it('the list shows a player no picture a token alone would open: a hidden token bearing it changes nothing', async () => {
    await reset();
    const asset = (scope: 'USER' | 'GLOBAL' | 'CAMPAIGN') => prisma.asset.create({ data: {
      type: 'TOKEN', scope, uploadedById: gmId, ...(scope === 'CAMPAIGN' && { campaignId }), filename: 'p.png', originalName: 'p.png', mimeType: 'image/png', fileSize: 1, filePath: `tokens/${randomUUID()}.png`, name: scope,
    } });
    const assets = { USER: await asset('USER'), GLOBAL: await asset('GLOBAL'), CAMPAIGN: await asset('CAMPAIGN') };
    const beasts = await Promise.all(Object.entries(assets).map(([scope, a]) => beast(`Shade ${scope} ${runId}`, '0', 3, '20 ft.', `/api/assets/tokens/${a.id}`)));
    const pictures = async (socket: ClientSocket) => {
      const { options } = (await call(socket, 'character.form.options', { characterId: druid })) as Answer & { options: Array<{ id: string; picture?: string }> };
      return beasts.map((b) => options.find((o) => o.id === b.id)?.picture !== undefined);
    };
    try {
      expect(await pictures(owner)).toEqual([false, true, true]);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...startTokens, { ...startTokens[0], id: 'lurker', name: 'Lurker', characterId: null, visible: false, imageUrl: `/api/assets/tokens/${assets.USER.id}` }]) } });
      expect(await pictures(owner)).toEqual([false, true, true]);
      expect(await pictures(gm)).toEqual([true, true, true]);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(startTokens) } });
      await prisma.creatureTemplate.deleteMany({ where: { id: { in: beasts.map((b) => b.id) } } });
      await prisma.asset.deleteMany({ where: { id: { in: Object.values(assets).map((a) => a.id) } } });
    }
  });

  it('a creature deleted from the library leaves the running form whole: its page, its Armor Class, its end', async () => {
    await reset();
    const fox = await beast(`Fox ${runId}`, '0', 3, '40 ft.', null);
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: fox.id, source: { kind: 'feature' } })).ok).toBe(true);
    await prisma.creatureTemplate.delete({ where: { id: fox.id } });
    expect(await call(owner, 'character.form.view', { characterId: druid })).toMatchObject({
      ok: true, form: { name: `Fox ${runId}`, current: 3 }, view: { ac: 13, printed: { ac: 13 }, attacks: [{ name: 'Bite' }] },
    });
    const ended = waitForEvent<{ reason: string }>(gm, 'character.form.ended');
    expect(await call(owner, 'character.form.revert', { characterId: druid })).toEqual({ ok: true });
    expect(await ended).toMatchObject({ reason: 'revert' });
    expect((await druidToken()).imageUrl).toBe('/api/assets/tokens/fern');
  });

  it('a form that has ended reads as none, and a Revert that comes after it is no error', async () => {
    await reset();
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    const ended = waitForEvent(gm, 'character.form.ended');
    gm.emit('character.hp.update', { characterId: druid, delta: -30 });
    await ended;
    expect(await call(owner, 'character.form.view', { characterId: druid })).toEqual({ ok: true, form: null, view: null, remainingRounds: null, picture: null, canRevert: true });
    expect(await call(owner, 'character.form.revert', { characterId: druid })).toEqual({ ok: true });
    // Still the owner's and the GM's alone.
    expect(await call(other, 'character.form.revert', { characterId: druid })).toMatchObject({ ok: false, error: expect.stringMatching(/your own character/) });
  });

  it('form.view answers whoever reads the sheet whole (sheetReadRule): a PC to every member, an NPC to the GM', async () => {
    await reset();
    expect((await call(gm, 'character.form.start', { characterId: druid, creatureId: wolf, source: { kind: 'feature' } })).ok).toBe(true);
    expect(await call(owner, 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, form: { current: 11 }, remainingRounds: 1200, view: { ac: 13 } });
    expect(await call(other, 'character.form.view', { characterId: druid })).toMatchObject({ ok: true, form: { current: 11 } });
    const npc = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Veiled', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Veiled', level: 5, hp: { current: 30, maximum: 30, temporary: 0 } }) } })).id;
    try {
      expect((await call(gm, 'character.form.start', { characterId: npc, creatureId: wolf, source: { kind: 'spell', name: 'Polymorph' } })).ok).toBe(true);
      expect(await call(gm, 'character.form.view', { characterId: npc })).toMatchObject({ ok: true, form: { name: expect.any(String) } });
      expect(await call(other, 'character.form.view', { characterId: npc })).toMatchObject({ ok: false, error: 'Character not found' });
    } finally {
      await prisma.activeEffect.deleteMany({ where: { targetCharacterId: npc } });
      await prisma.character.delete({ where: { id: npc } });
    }
  });
});

describe('a form that takes two uses', () => {
  const key = { kind: 'subclass', owner: 'circle of test', name: 'test elements' };
  let mephit: string;
  beforeAll(async () => {
    mephit = (await prisma.creatureTemplate.create({ data: {
      name: `Mephit ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1', creatureType: 'Medium elemental',
      statBlock: { ac: 12, hpMax: 21, speed: '30 ft.', abilities: { str: 8, dex: 14, con: 12, int: 9, wis: 10, cha: 12 }, actions: [] },
    } })).id;
    await prisma.featureMapping.create({ data: { ...key, mapping: { transform: { class: 'druid', types: ['elemental'], maxCr: [{ level: 2, cr: 1 }], uses: 2 } } } });
  });
  afterAll(async () => {
    await prisma.featureMapping.deleteMany({ where: key });
    await prisma.creatureTemplate.deleteMany({ where: { id: mephit } });
  });
  const start = (creatureId: string) => call(gm, 'character.form.start', { characterId: druid, creatureId, source: { kind: 'feature' } });

  it('spends both for a creature only its block allows, and one for any other', async () => {
    await reset();
    expect(await start(mephit)).toMatchObject({ ok: true });
    expect((await sheetOf(druid)).featuresAndTraits?.[0].uses?.used).toBe(2);
    await reset();
    expect(await start(wolf)).toMatchObject({ ok: true });
    expect((await sheetOf(druid)).featuresAndTraits?.[0].uses?.used).toBe(1);
  });

  const block = (transform: object) => prisma.featureMapping.update({ where: { kind_owner_name: key }, data: { mapping: { transform: { class: 'druid', types: ['elemental'], uses: 2, ...transform } } } });

  it('keeps the base challenge rating where it names none, and waits for its first one', async () => {
    await reset();
    await block({});
    // The mephit is challenge 1, above the base's 1/2.
    expect(await start(mephit)).toMatchObject({ ok: false });
    await block({ maxCr: [{ level: 10, cr: 5 }] });
    expect(await start(mephit)).toMatchObject({ ok: false });
    expect((await sheetOf(druid)).featuresAndTraits?.[0].uses?.used).toBe(0);
    await block({ maxCr: [{ level: 2, cr: 1 }] });
  });

  it('is refused with one use left, and does not lift the other limits', async () => {
    await reset(4, 1);
    expect(await start(mephit)).toMatchObject({ ok: false, error: 'That form takes 2 uses of Wild Shape, and 1 is left' });
    expect(await rows()).toHaveLength(0);
    await reset();
    expect(await start(bear)).toMatchObject({ ok: false, error: expect.stringMatching(/above the 1\/2/) });
  });
});
