// Added for Mistwarden on 2026-12-12.
/**
 * What ends the table's effects with the thing they hang on
 * (services/effects.ts): a sheet that stops concentrating, a deleted token,
 * a deleted map, a character taken out of or moved between campaigns; the
 * caster's concentration with the last effect it held; and the map areas a
 * concentration holds, when a spell is cast again from the sheet. A
 * character copied, or a campaign exported and imported, carries no row: they
 * are live table state, like the initiative order.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-effects-life-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';
import { toJson } from '../../utils/prisma-json';
import { spellEffectFor } from '../../utils/rules/effects/srdSpells';
import * as areaZones from '../../services/areaZones';
import { emitCharacterUpdated } from '../../websocket/utils';

jest.setTimeout(60000);

const app = createTestApp();
let gmId: string;
let playerId: string;
let campaignId: string;
let otherCampaignId: string;
let mapId: string;
let spareMapId: string;
let caster: string;
let ally: string;
let player: ReturnType<typeof request.agent>;
let gm: ReturnType<typeof request.agent>;
let server: WsTestServer;
const imported: string[] = [];
/** A library spell id (a concentration's `librarySpellId` is a uuid). */
const LIB = randomUUID();

const blank = () => getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
const tok = (id: string) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc',
});
const effect = { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] };
const row = (extra: Record<string, unknown>) => prisma.activeEffect.create({ data: { campaignId, effect: toJson(effect), ...extra } });
const count = (where: Record<string, unknown> = {}) => prisma.activeEffect.count({ where: { campaignId, ...where } });

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const g = await createTestUser({ email: `fx-life-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  const p = await createTestUser({ email: `fx-life-pl-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  [gmId, playerId] = [g.id, p.id];
  campaignId = (await createTestCampaign(gmId, { name: `Effects life ${stamp}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  otherCampaignId = (await createTestCampaign(gmId, { name: `Effects other ${stamp}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    { userId: gmId, campaignId: otherCampaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId: otherCampaignId, role: 'PLAYER', characterIds: [] },
  ] });
  caster = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Caster', gameSystem: 'FIFTH_EDITION', data: toJson({ ...blank(), concentration: { spell: 'Bless' } }) } })).id;
  ally = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Ally', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } })).id;
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([tok('gob'), tok('ogre')]) } })).id;
  spareMapId = (await prisma.map.create({ data: { campaignId, name: 'Spare', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([tok('troll')]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  gm = request.agent(app);
  player = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: g.email, password: TEST_PASSWORD })).status).toBe(200);
  expect((await player.post('/api/auth/login').send({ email: p.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId: { in: [campaignId, ...imported] } } });
  await prisma.character.deleteMany({ where: { userId: { in: [gmId, playerId] } } });
  await cleanupCampaigns([campaignId, otherCampaignId, ...imported]);
  await cleanupUsers([gmId, playerId]);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

describe('a sheet that stops concentrating', () => {
  const put = (data: object) => player.put(`/api/characters/${caster}`).send({ data });

  it('ends every effect its concentration held, and no other', async () => {
    const held = [await row({ targetCharacterId: ally, concentrationOf: caster }), await row({ targetTokenId: 'gob', concentrationOf: caster })];
    const keep = [await row({ targetTokenId: 'gob', sourceCharacterId: caster }), await row({ targetTokenId: 'ogre', concentrationOf: 'someone-else' })];
    const res = await put({ ...blank(), concentration: null });
    expect(res.status).toBe(200);
    expect(await count({ id: { in: held.map((r) => r.id) } })).toBe(0);
    expect(await count({ id: { in: keep.map((r) => r.id) } })).toBe(2);
  });

  it('a save that starts a rage ends the concentration and what it held where the rule is on Auto, and only there', async () => {
    const holding = { ...blank(), concentration: { spell: 'Bless' }, activeEffects: [{ id: 'c', name: 'Bless', until: 'concentration' }] };
    const raging = { ...holding, activeEffects: [...holding.activeEffects, { id: 'r', name: 'Rage' }] };
    const after = async (automation: object, before: object = holding) => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(automation) } });
      await prisma.character.update({ where: { id: caster }, data: { data: toJson(before) } });
      const held = await row({ targetTokenId: 'gob', concentrationOf: caster });
      expect((await put(raging)).status).toBe(200);
      const { concentration, activeEffects } = (await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data as { concentration?: { spell: string } | null; activeEffects: Array<{ name: string }> };
      return { spell: concentration?.spell ?? null, sheet: activeEffects.map((e) => e.name), rows: await count({ id: held.id }) };
    };
    const kept = { spell: 'Bless', sheet: ['Bless', 'Rage'], rows: 1 };
    expect(await after({ concentration: 'suggest' })).toEqual(kept);
    expect(await after({ concentration: 'manual' })).toEqual(kept);
    // Raging already: whoever set the concentration again meant it.
    expect(await after({ concentration: 'auto' }, raging)).toEqual(kept);
    expect(await after({ concentration: 'auto' })).toEqual({ spell: null, sheet: ['Rage'], rows: 0 });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({}) } });
    await prisma.character.update({ where: { id: caster }, data: { data: toJson({ ...blank(), concentration: { spell: 'Bless' } }) } });
  });

  it('leaves them while the sheet still concentrates, and when it never did', async () => {
    const held = await row({ targetTokenId: 'gob', concentrationOf: caster });
    expect((await put({ ...blank(), concentration: { spell: 'Bless' }, characterName: 'Caster again' })).status).toBe(200);
    expect(await count({ id: held.id })).toBe(1);
    await prisma.character.update({ where: { id: caster }, data: { data: toJson(blank()) } });
    expect((await put({ ...blank(), characterName: 'Caster once more' })).status).toBe(200);
    expect(await count({ id: held.id })).toBe(1);
  });
});

describe('a spell cast again from the sheet', () => {
  const put = (data: object) => player.put(`/api/characters/${caster}`).send({ data });
  const concentrating = (spell: string, startedAt: string) => ({ ...blank(), concentration: { spell, startedAt } });
  const wall = () => prisma.mapArea.create({ data: {
    mapId, authorId: gmId, shape: 'line', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true, label: 'Wall of Fire', concentrationOf: caster,
  } });
  const areaCount = () => prisma.mapArea.count({ where: { mapId } });
  /** The ending after another spell runs after the save, from the sheet's change: wait until it has. */
  const until = async (read: () => Promise<number>, want: number) => {
    for (let i = 0; i < 100 && (await read()) !== want; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    return read();
  };
  const sheetIs = (spell: string, startedAt: string) => prisma.character.update({ where: { id: caster }, data: { data: toJson(concentrating(spell, startedAt)) } });

  it('the same spell again, started afresh: the areas of the cast before end, and the concentration stays', async () => {
    await sheetIs('Wall of Fire', '2026-12-18T10:00:00.000Z');
    await wall();
    expect((await put(concentrating('Wall of Fire', '2026-12-18T10:05:00.000Z'))).status).toBe(200);
    expect(await areaCount()).toBe(0);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data).toMatchObject({ concentration: { spell: 'Wall of Fire', startedAt: '2026-12-18T10:05:00.000Z' } });
  });

  it('a save that leaves the concentration as it was keeps the areas', async () => {
    await sheetIs('Wall of Fire', '2026-12-18T10:00:00.000Z');
    await wall();
    expect((await put({ ...concentrating('Wall of Fire', '2026-12-18T10:00:00.000Z'), characterName: 'Caster again' })).status).toBe(200);
    expect(await areaCount()).toBe(1);
  });

  it('only the areas of the old spell end, and another caster\'s stay', async () => {
    await sheetIs('Wall of Fire', '2026-12-18T10:00:00.000Z');
    const mine = await wall();
    const other = await prisma.mapArea.create({ data: { ...{ mapId, authorId: gmId, shape: 'line', anchorX: 300, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true }, label: 'Wall of Fire', concentrationOf: 'someone-else' } });
    // Of a spell the sheet does not concentrate on: not the recast's to end.
    await prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'line', anchorX: 500, anchorY: 100, angle: 0, sizeFt: 50, widthFt: 5, exact: true, label: 'Darkness', concentrationOf: caster } });
    const ended = jest.spyOn(areaZones, 'endAreas');
    expect((await put(concentrating('Wall of Fire', '2026-12-18T10:05:00.000Z'))).status).toBe(200);
    const byRecast = ended.mock.calls.flatMap(([, , rows]) => rows.map((r) => r.id));
    ended.mockRestore();
    expect(byRecast).toEqual([mine.id]);
    // The saved sheet then lets go, in the background, of the area whose spell it does not name (the Darkness).
    expect(await until(areaCount, 1)).toBe(1);
    expect((await prisma.mapArea.findMany({ where: { mapId }, select: { id: true } })).map((a) => a.id)).toEqual([other.id]);
  });

  it('a sheet sent late, older than the stored one, ends no area placed since', async () => {
    await sheetIs('Darkness', '2026-12-18T10:05:00.000Z');
    const area = (label: string) => prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'circle', anchorX: 100, anchorY: 100, angle: 0, sizeFt: 15, label, concentrationOf: caster } });
    const darkness = await area('Darkness');
    // Held by neither sheet: its end shows the background step has run.
    await area('Fog Cloud');
    const stored = await prisma.character.findUniqueOrThrow({ where: { id: caster } });
    await emitCharacterUpdated(campaignId, { ...stored, data: toJson(concentrating('Wall of Fire', '2026-12-18T10:00:00.000Z')) as typeof stored.data }, { characterId: caster, tokensChanged: false });
    expect(await until(areaCount, 1)).toBe(1);
    expect((await prisma.mapArea.findMany({ where: { mapId }, select: { id: true } })).map((a) => a.id)).toEqual([darkness.id]);
  });

  it('an older startedAt is a stale save: the areas stay', async () => {
    await sheetIs('Wall of Fire', '2026-12-18T10:05:00.000Z');
    await wall();
    expect((await put(concentrating('Wall of Fire', '2026-12-18T10:00:00.000Z'))).status).toBe(200);
    expect(await areaCount()).toBe(1);
  });

  it('the same library spell under another name is the same spell', async () => {
    await prisma.character.update({ where: { id: caster }, data: { data: toJson({ ...blank(), concentration: { spell: 'Wall of Fire', librarySpellId: LIB, startedAt: '2026-12-18T10:00:00.000Z' } }) } });
    await wall();
    expect((await put({ ...blank(), concentration: { spell: 'Wall of Fire (mine)', librarySpellId: LIB, startedAt: '2026-12-18T10:05:00.000Z' } })).status).toBe(200);
    expect(await areaCount()).toBe(0);
  });

  it('another spell: the areas of the one before end', async () => {
    await sheetIs('Wall of Fire', '2026-12-18T10:00:00.000Z');
    await wall();
    expect((await put(concentrating('Bless', '2026-12-18T10:05:00.000Z'))).status).toBe(200);
    expect(await until(areaCount, 0)).toBe(0);
  });
});

describe('the effects of a concentration the sheet replaces', () => {
  const put = (data: object) => player.put(`/api/characters/${caster}`).send({ data });
  const concentrating = (spell: string, startedAt: string) => ({ ...blank(), concentration: { spell, startedAt } });
  const held = () => row({ targetTokenId: 'gob', concentrationOf: caster });
  beforeEach(() => prisma.character.update({ where: { id: caster }, data: { data: toJson(concentrating('Bless', '2026-12-18T10:00:00.000Z')) } }));

  it('another spell ends the effects of the old one', async () => {
    const old = await held();
    expect((await put(concentrating('Haste', '2026-12-18T10:05:00.000Z'))).status).toBe(200);
    expect(await count({ id: old.id })).toBe(0);
  });

  it('the same spell cast again ends the effects of the cast before', async () => {
    const old = await held();
    expect((await put(concentrating('Bless', '2026-12-18T10:05:00.000Z'))).status).toBe(200);
    expect(await count({ id: old.id })).toBe(0);
  });

  it('only the effects of the old spell end, and another caster\'s stay', async () => {
    const old = await held();
    const lagging = await row({ targetTokenId: 'gob', concentrationOf: caster, effect: toJson({ ...effect, name: 'Haste', source: { kind: 'spell', name: 'Haste' } }) });
    const other = await row({ targetTokenId: 'ogre', concentrationOf: 'someone-else' });
    expect((await put(concentrating('Bless', '2026-12-18T10:05:00.000Z'))).status).toBe(200);
    expect(await count({ id: old.id })).toBe(0);
    expect(await count({ id: { in: [lagging.id, other.id] } })).toBe(2);
  });

  it('an older startedAt is a stale save: the effects stay', async () => {
    const old = await held();
    expect((await put(concentrating('Bless', '2026-12-18T09:00:00.000Z'))).status).toBe(200);
    expect(await count({ id: old.id })).toBe(1);
  });

  it('the same library spell under another name is a re-cast: its effects end', async () => {
    await prisma.character.update({ where: { id: caster }, data: { data: toJson({ ...blank(), concentration: { spell: 'Bless', librarySpellId: LIB, startedAt: '2026-12-18T10:00:00.000Z' } }) } });
    const old = await held();
    expect((await put({ ...blank(), concentration: { spell: 'Blessing', librarySpellId: LIB, startedAt: '2026-12-18T10:05:00.000Z' } })).status).toBe(200);
    expect(await count({ id: old.id })).toBe(0);
  });

  it('an unchanged concentration keeps them', async () => {
    const old = await held();
    expect((await put({ ...concentrating('Bless', '2026-12-18T10:00:00.000Z'), characterName: 'Caster again' })).status).toBe(200);
    expect(await count({ id: old.id })).toBe(1);
  });
});

// What the sheet's Cast does for a spell that is only ever the caster's own (frontend useSheetActions putInForce): the sheet is saved, then
// the player's `effect.apply` puts the effect on the caster, held by its concentration where the spell needs one.
describe('a spell on the caster, cast from the sheet: the save, then the effect', () => {
  let socket: ClientSocket;
  let minute = 0;
  const later = () => `2026-12-18T11:${String(minute += 1).padStart(2, '0')}:00.000Z`;
  const cast = async (name: string, level: number) => {
    const spell = spellEffectFor(name, [], level)!;
    const sheet = ((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data) as Record<string, unknown>;
    expect((await player.put(`/api/characters/${caster}`).send({ data: { ...sheet, ...(spell.concentration && { concentration: { spell: name, startedAt: later() } }) } })).status).toBe(200);
    const answer = await new Promise<{ ok: boolean; applied: string[] }>((resolve) => { socket.emit('effect.apply', { targets: [{ characterId: caster }], sourceCharacterId: caster, effect: spell }, resolve); });
    expect(answer.ok).toBe(true);
    return answer.applied[0];
  };
  const onCaster = async () => (await prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: caster } })).map((r) => r.id);

  beforeAll(async () => { socket = await server.connectAndAuth(await server.loginAs(playerId), campaignId); });
  afterAll(() => { socket?.disconnect(); });
  beforeEach(() => prisma.character.update({ where: { id: caster }, data: { data: toJson(blank()) } }));

  it('the same concentration spell again leaves the new row alone, held by the concentration', async () => {
    await cast('Divine Favor', 1);
    const second = await cast('Divine Favor', 1);
    expect(await onCaster()).toEqual([second]);
    expect(await count({ id: second, concentrationOf: caster })).toBe(1);
  });

  it('another concentration spell ends the first one, a spell without concentration ends nothing', async () => {
    await cast('Divine Favor', 1);
    const mark = await cast("Hunter's Mark", 1);
    expect(await onCaster()).toEqual([mark]);
    const weapon = await cast('Spiritual Weapon', 2);
    expect((await onCaster()).sort()).toEqual([mark, weapon].sort());
  });

  it('a spell without concentration cast again leaves one row, at once and later', async () => {
    const first = await cast('Spiritual Weapon', 2);
    expect(await cast('Spiritual Weapon', 2)).toBe(first);
    await prisma.activeEffect.update({ where: { id: first }, data: { createdAt: new Date(Date.now() - 60_000) } });
    const second = await cast('Spiritual Weapon', 4);
    expect(second).not.toBe(first);
    expect(await onCaster()).toEqual([second]);
  });

  it('a failed concentration save ends it', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'auto' } } });
    await cast('Blur', 2);
    const sheet = ((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data) as { concentration: object };
    await prisma.character.update({ where: { id: caster }, data: { data: toJson({ ...sheet, concentration: { ...sheet.concentration, pendingSaves: [{ dc: 99, damage: 198 }] } }) } });
    const result = waitForEvent<{ passed: boolean; ended: boolean }>(socket, 'concentration.result');
    socket.emit('concentration.roll', { characterId: caster });
    expect(await result).toMatchObject({ passed: false, ended: true });
    expect(await onCaster()).toEqual([]);
  });
});

describe('tokens and maps', () => {
  it('a deleted token takes the effects on it, and those its concentration held', async () => {
    await row({ targetTokenId: 'gob' });
    await row({ targetCharacterId: ally, concentrationOf: 'gob' });
    const keep = await row({ targetTokenId: 'ogre' });
    expect((await gm.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/gob`)).status).toBe(200);
    expect(await count()).toBe(1);
    expect(await count({ id: keep.id })).toBe(1);
  });

  it('a deleted grappler lets go of whom it held, and of nothing else it is the source of', async () => {
    const grapple = toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] });
    const map = (await prisma.map.create({ data: { campaignId, name: 'Pit', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([tok('hob'), { ...tok('pc'), characterId: caster }]) } })).id;
    const held = [await row({ targetCharacterId: ally, sourceTokenId: 'hob', effect: grapple }), await row({ targetTokenId: 'ogre', sourceCharacterId: caster, effect: grapple })];
    const keep = [await row({ targetCharacterId: ally, sourceTokenId: 'hob' }), await row({ targetTokenId: 'ogre', sourceCharacterId: caster })];
    for (const id of ['hob', 'pc']) expect((await gm.delete(`/api/campaigns/${campaignId}/maps/${map}/tokens/${id}`)).status).toBe(200);
    expect(await count({ id: { in: held.map((r) => r.id) } })).toBe(0);
    expect(await count({ id: { in: keep.map((r) => r.id) } })).toBe(2);
  });

  it('a deleted map takes the effects on its tokens', async () => {
    await row({ targetTokenId: 'troll' });
    const keep = await row({ targetTokenId: 'ogre' });
    expect((await gm.delete(`/api/campaigns/${campaignId}/maps/${spareMapId}`)).status).toBe(200);
    expect(await count()).toBe(1);
    expect(await count({ id: keep.id })).toBe(1);
  });
});

describe('a character that leaves the campaign', () => {
  const body = (id: string | null) => ({ campaignId: id });

  it('takes what was on it, what it cast and what its concentration held, when it is unassigned', async () => {
    const mine = await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Leaver', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } });
    await row({ targetCharacterId: mine.id });
    await row({ targetTokenId: 'ogre', sourceCharacterId: mine.id });
    await row({ targetTokenId: 'ogre', concentrationOf: mine.id });
    const keep = await row({ targetCharacterId: ally });
    expect((await player.post(`/api/characters/${mine.id}/assign`).send(body(null))).status).toBe(200);
    expect(await count()).toBe(1);
    expect(await count({ id: keep.id })).toBe(1);
  });

  it('takes them when it moves to another campaign, and stays put when assigned to the one it is in', async () => {
    const mine = await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mover', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } });
    await row({ targetCharacterId: mine.id });
    expect((await player.post(`/api/characters/${mine.id}/assign`).send(body(campaignId))).status).toBe(200);
    expect(await count()).toBe(1);
    expect((await player.post(`/api/characters/${mine.id}/assign`).send(body(otherCampaignId))).status).toBe(200);
    expect(await count()).toBe(0);
  });
});

describe('the last creature a concentration held is gone', () => {
  const holds = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: caster } })).data as { concentration?: unknown }).concentration ?? null;
  const target = async () => (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Target', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } })).id;
  const mapWith = async (id: string) => (await prisma.map.create({ data: { campaignId, name: 'Gone', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([tok(id)]) } })).id;

  beforeEach(() => prisma.character.update({ where: { id: caster }, data: { data: toJson({ ...blank(), concentration: { spell: 'Bless' } }) } }));

  it.each([
    ['its token deleted', async () => { const map = await mapWith('imp'); await row({ targetTokenId: 'imp', concentrationOf: caster }); return gm.delete(`/api/campaigns/${campaignId}/maps/${map}/tokens/imp`); }],
    ['its map deleted', async () => { const map = await mapWith('rat'); await row({ targetTokenId: 'rat', concentrationOf: caster }); return gm.delete(`/api/campaigns/${campaignId}/maps/${map}`); }],
    ['the character deleted', async () => { const id = await target(); await row({ targetCharacterId: id, concentrationOf: caster }); return player.delete(`/api/characters/${id}`); }],
    ['the character out of the campaign', async () => { const id = await target(); await row({ targetCharacterId: id, concentrationOf: caster }); return player.post(`/api/characters/${id}/assign`).send({ campaignId: null }); }],
  ])('%s: the caster\'s concentration ends', async (_how, act) => {
    expect((await act()).status).toBe(200);
    expect(await count()).toBe(0);
    expect(await holds()).toBeNull();
  });

  it('a caster who leaves the campaign keeps the concentration of its own sheet', async () => {
    const id = await target();
    await prisma.character.update({ where: { id }, data: { data: toJson({ ...blank(), concentration: { spell: 'Bless' } }) } });
    await row({ targetCharacterId: ally, concentrationOf: id });
    expect((await player.post(`/api/characters/${id}/assign`).send({ campaignId: null })).status).toBe(200);
    expect(await count()).toBe(0);
    expect((await prisma.character.findUniqueOrThrow({ where: { id } })).data).toMatchObject({ concentration: { spell: 'Bless' } });
  });

  it('the same spell cast again from the sheet ends the old effects, never the new concentration', async () => {
    const at = (iso: string) => ({ ...blank(), concentration: { spell: 'Bless', startedAt: iso } });
    await prisma.character.update({ where: { id: caster }, data: { data: toJson(at('2026-12-18T10:00:00.000Z')) } });
    await row({ targetTokenId: 'ogre', concentrationOf: caster });
    expect((await player.put(`/api/characters/${caster}`).send({ data: at('2026-12-18T10:05:00.000Z') })).status).toBe(200);
    expect(await count()).toBe(0);
    expect(await holds()).toMatchObject({ startedAt: '2026-12-18T10:05:00.000Z' });
  });
});

describe('copies and archives', () => {
  it('a copied character carries no row', async () => {
    await row({ targetCharacterId: caster });
    const res = await player.post(`/api/characters/${caster}/copy`).send({});
    expect([200, 201]).toContain(res.status);
    const copyId = (res.body.character?.id ?? res.body.id) as string;
    expect(await prisma.activeEffect.count({ where: { OR: [{ targetCharacterId: copyId }, { sourceCharacterId: copyId }] } })).toBe(0);
  });

  it('an exported and imported campaign carries none', async () => {
    await row({ targetTokenId: 'gob', clockTokenId: 'ogre', remainingRounds: 4 });
    await row({ targetCharacterId: ally, concentrationOf: caster });
    const file = path.join(SCRATCH, 'effects.cozyvtt');
    const prepared = await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false });
    await prepared.writeTo(fs.createWriteStream(file));
    const { campaignId: copy } = await importCampaign(file, gmId);
    imported.push(copy);
    expect(await prisma.activeEffect.count({ where: { campaignId: copy } })).toBe(0);
    expect(await count()).toBe(2);
  });
});
