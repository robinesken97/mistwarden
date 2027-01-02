/**
 * The practice campaign: one per user, made through the checks every other
 * way in goes through, reset only when it is one, by its GM alone, keeping
 * its members and their characters. Campaign.isPractice is the server's
 * alone: no create, update or import sets it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-practice-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { writeZip } from '../../__tests__/helpers/zipFixtures';
import { validateTokenShapes } from '../../validators/tokens';
import { WallSegmentsArraySchema, LightSourcesArraySchema } from '../../validators/walls';
import { ImportFogSchema, CampaignSettingsSchema } from '../../validators/campaignImport';
import { validateCharacterData } from '../../validators/game-systems';
import { deriveAttacks } from '../../utils/rules/effects/attacks';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { EffectApplySchema } from '../../validators/effects';
import { applyEffect } from '../../services/effects';
import { offerReaction, openFor } from '../../services/reactions';
import * as sheetHp from '../../services/sheetHp';
import * as unansweredCards from '../../services/unansweredCards';
import { Server } from 'socket.io';
import { getState, setState } from '../../websocket/initiativeState';
import * as sockets from '../../websocket/utils';
import { PRACTICE_CHARACTER_NAME, PRACTICE_NOTE_TITLE, PRACTICE_COURTYARD_NAME, PRACTICE_SCOUT_NAME, PRACTICE_ZONE_LABEL, PRACTICE_CONCENTRATION, PRACTICE_YARD_NAME, practiceTokenId } from '../../services/practiceCampaign';
import { PRACTICE_YARD_SHEETS } from '../../services/practiceSheets';
import type { Token } from '../../websocket/shared';
import { sheetModifiers } from '../../utils/rules/effects/evaluate';

jest.setTimeout(60000);

const app = createTestApp();
const userIds: string[] = [];
// A socket server with no one connected, for the reset's live half.
const io = new Server();
sockets.setSocketInstance(io);

async function signIn(displayName: string) {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: { in: userIds } } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: userIds } } });
  await cleanupUsers(userIds);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

const contentOf = (campaignId: string) =>
  prisma.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    include: { maps: { include: { areas: true } }, galleryPictures: true, personalNotes: true, characters: true, memberships: true, assets: true },
  });

/** The courtyard, the practice campaign's first scene, among its maps. */
const courtyardOf = (campaign: Awaited<ReturnType<typeof contentOf>>) => campaign.maps.find((m) => m.name === PRACTICE_COURTYARD_NAME)!;

/**
 * Listens until asked: each time the pages are told that the campaign's attacks are gone (`combat.cleared`), with how many it
 * had then. Told later, it would take the attacks of the new fight off the pages too.
 */
function attacksGone(campaignId: string) {
  const real = sockets.broadcastToCampaign;
  const heard: Array<Promise<{ attacks: number }>> = [];
  const spy = jest.spyOn(sockets, 'broadcastToCampaign').mockImplementation((id, event, data) => {
    if (id === campaignId && event === 'combat.cleared') heard.push(prisma.combatEvent.count({ where: { campaignId } }).then((attacks) => ({ attacks })));
    real(id, event, data);
  });
  return async () => { spy.mockRestore(); return Promise.all(heard); };
}

describe('POST /api/campaigns/practice', () => {
  it('makes one practice campaign per user and opens it again after', async () => {
    const gm = await signIn('Practice Once');
    const first = await gm.agent.post('/api/campaigns/practice');
    expect(first.status).toBe(201);
    expect(first.body.campaign).toMatchObject({ isPractice: true, ownerId: gm.id, gameSystem: 'FIFTH_EDITION' });

    const again = await gm.agent.post('/api/campaigns/practice');
    expect(again.status).toBe(200);
    expect(again.body.campaign.id).toBe(first.body.campaign.id);
    expect(await prisma.campaign.count({ where: { ownerId: gm.id, isPractice: true } })).toBe(1);
  });

  it('makes only one when two requests arrive at once', async () => {
    const gm = await signIn('Practice Twice');
    const [a, b] = await Promise.all([gm.agent.post('/api/campaigns/practice'), gm.agent.post('/api/campaigns/practice')]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.campaign.id).toBe(b.body.campaign.id);
    expect(await prisma.campaign.count({ where: { ownerId: gm.id, isPractice: true } })).toBe(1);
    // The loser's pictures were removed again: only the winner's are on disk.
    expect(await prisma.asset.count({ where: { uploadedById: gm.id } })).toBe(6);
    const assets = await prisma.asset.findMany({ where: { uploadedById: gm.id, type: 'MAP' } });
    expect(assets).toHaveLength(4);
    const folder = path.dirname(path.resolve(assets[0].filePath));
    expect(fs.readdirSync(folder).sort()).toEqual(assets.flatMap((x) => [x.filename, `thumb_${x.filename}`]).sort());
  });

  it('refuses a caller who is not signed in', async () => {
    expect((await request(app).post('/api/campaigns/practice')).status).toBe(401);
  });

  it('gives inspiration as advantage, as any new 2014 campaign', async () => {
    const campaign = await prisma.campaign.findFirstOrThrow({ where: { isPractice: true }, orderBy: { createdAt: 'desc' } });
    expect(campaign).toMatchObject({ edition: '2014', inspirationEffect: 'advantage' });
  });

  it('stores content that passes every check the routes apply', async () => {
    const gm = await signIn('Practice Content');
    const res = await gm.agent.post('/api/campaigns/practice');
    const campaign = await contentOf(res.body.campaign.id);

    // The courtyard, the wilds and a scene template; the courtyard is current.
    expect(campaign.maps).toHaveLength(4);
    const map = courtyardOf(campaign);
    expect(campaign.currentMapId).toBe(map.id);
    // The wilds have a spirit, so the DM tools show its tab.
    expect(campaign.spiritLayerTool).toBe(true);
    expect(map).toMatchObject({ width: 24, height: 18, gridSize: 70, fogEnabled: true, lightingEnabled: true });
    // The grid as every map from before its look was the map's: black, 0.4, 2 px.
    expect(map).toMatchObject({ gridColor: '#000000', gridOpacity: 0.4, gridLineWidth: 2, isTemplate: false });
    expect(map.imageUrl).toMatch(/^\/api\/assets\/maps\//);

    const tokens = map.tokens as Array<Record<string, unknown>>;
    for (const token of tokens) expect(validateTokenShapes(token)).toMatchObject({ ok: true });
    const by = (disposition: string) => tokens.filter((t) => t.disposition === disposition);
    expect(by('friendly')).toHaveLength(2);
    expect(by('friendly').every((t) => t.controlledBy === null)).toBe(true);
    expect(by('hostile').map((t) => t.icon).sort()).toEqual(['beast', 'beast', 'undead']);
    expect(by('neutral')).toHaveLength(1);
    // In the cellar, row 13 from the top: a stored position counts rows from the bottom.
    expect(tokens.find((t) => t.name === 'Skeleton')?.position).toEqual({ x: 20, y: 4 });

    const walls = WallSegmentsArraySchema.parse(map.wallSegments);
    expect(walls.filter((w) => w.type.startsWith('door')).map((w) => w.type).sort()).toEqual(['door-closed', 'door-locked', 'door-open']);
    expect(LightSourcesArraySchema.parse(map.lights)).toHaveLength(1);
    const fog = ImportFogSchema.parse(map.fogData);
    expect(fog).toMatchObject({ fogCols: 24, fogRows: 18, cellPx: 70 });
    // The courtyard is revealed, the cellar (lower right) is not.
    expect(fog.revealed[10 * 24 + 5]).toBe(true);
    expect(fog.revealed[13 * 24 + 20]).toBe(false);
    // One spell area of each element, named after it, for everyone, the GM's.
    const elements = map.areas.filter((a) => a.label !== PRACTICE_ZONE_LABEL);
    expect(elements.map((a) => a.element).sort()).toEqual(['acid', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'poison', 'psychic', 'radiant', 'thunder', 'water']);
    expect(elements.every((a) => a.audience === 'ALL' && a.authorId === gm.id && a.animated && a.label?.toLowerCase() === a.element)).toBe(true);

    // The four pictures and the document are stored files of the campaign: two maps' pictures, two in the gallery.
    expect(campaign.assets).toHaveLength(6);
    for (const asset of campaign.assets) expect(fs.existsSync(path.resolve(asset.filePath))).toBe(true);
    expect(map.imageUrl).toBe(`/api/assets/maps/${campaign.assets.find((a) => a.originalName === 'courtyard.png')!.id}`);
    // Without a player, nothing is shown to anyone.
    expect(campaign.galleryPictures.map((g) => ({ name: g.name, folder: g.folder, shownToAll: g.shownToAll, shownTo: g.shownTo })).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'Practice notice', folder: 'Handouts', shownToAll: false, shownTo: [] },
      { name: 'Sketch of the wilds', folder: 'Maps', shownToAll: false, shownTo: [] },
    ]);
    expect(campaign.personalNotes).toEqual([expect.objectContaining({ userId: gm.id, title: PRACTICE_NOTE_TITLE })]);

    expect(campaign.characters).toHaveLength(5);
    // The yard: each practice sheet stands there as the GM's, and Spike Growth and Moonbeam lie on it.
    const yard = campaign.maps.find((m) => m.name === PRACTICE_YARD_NAME)!;
    const onYard = yard.tokens as unknown as Token[];
    const yardSheets = PRACTICE_YARD_SHEETS.map(({ name }) => campaign.characters.find((c) => c.name === name)!);
    expect(onYard.filter((t) => t.characterId).map((t) => t.characterId)).toEqual(yardSheets.map((c) => c.id));
    expect(onYard.find((t) => t.name === 'Ogre')!.size).toEqual({ width: 2, height: 2 });
    expect(yard.areas.map((a) => [a.label, a.remainingRounds]).sort()).toEqual([['Moonbeam', 10], ['Spike Growth', 100]]);
    // A hand-written feature the sheet checks would drop silently is a feature nobody can try.
    for (const [i, { sheet }] of PRACTICE_YARD_SHEETS.entries()) {
      const stored = (yardSheets[i].data as { featuresAndTraits: unknown[] }).featuresAndTraits;
      expect(stored).toEqual(sheet.featuresAndTraits.map((f) => expect.objectContaining(f)));
    }
    const spellsOf = (i: number) => (yardSheets[i].data as { spellcasting: { spells: Array<{ name: string; concentration: boolean }> } }).spellcasting.spells.map((s) => [s.name, s.concentration]);
    expect([spellsOf(1), spellsOf(2)]).toEqual([[['Eldritch Blast', false], ['Hypnotic Pattern', true]], [['Hunter\'s Mark', true]]]);
    // The SRD features carry no effects of their own: the rules find them by name and origin.
    const readOf = (name: string) => sheetModifiers(campaign.characters.find((c) => c.name === name)!.data).map(({ modifier }) => modifier);
    expect(readOf('Practice Adept')).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'knack', does: 'nimble' }), expect.objectContaining({ kind: 'spell', spell: 'Slow' })]));
    expect(readOf('Practice Hunter')).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'extraAttack', after: 'nearTarget' })]));
    const hero = campaign.characters.find((c) => c.name === PRACTICE_CHARACTER_NAME)!;
    const scout = campaign.characters.find((c) => c.name === PRACTICE_SCOUT_NAME)!;
    expect(hero).toMatchObject({ name: PRACTICE_CHARACTER_NAME, userId: gm.id, gameSystem: 'FIFTH_EDITION' });
    expect(validateCharacterData('FIFTH_EDITION', hero.data)).toMatchObject({ success: true });
    expect(hero.data).toMatchObject({ darkvisionFeet: 60 });
    expect(campaign.memberships).toEqual([expect.objectContaining({ userId: gm.id, role: 'GM', characterIds: [hero.id, ...yardSheets.map((c) => c.id), scout.id] })]);

    // And the routes read it back as any campaign.
    expect((await gm.agent.get(`/api/campaigns/${campaign.id}`)).body.campaign.isPractice).toBe(true);
    expect((await gm.agent.get(`/api/campaigns/${campaign.id}/maps/${map.id}`)).status).toBe(200);
    expect((await gm.agent.get(map.imageUrl)).status).toBe(200);
  });
});

describe('POST /api/campaigns/:campaignId/practice/reset', () => {
  it('gives Wolf and Skeleton the stat block of the instance creature of the same name, the SRD one first', async () => {
    const statBlock = { ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, challengeRating: '1/4' };
    const imported = await prisma.creatureTemplate.create({ data: { name: 'Wolf', source: 'custom:test', statBlock: { ...statBlock, ac: 99 } } });
    const wolf = await prisma.creatureTemplate.create({ data: { name: 'Wolf', source: 'srd', statBlock } });
    try {
      const gm = await signIn('Practice Creatures');
      const res = await gm.agent.post('/api/campaigns/practice');
      const tokens = courtyardOf(await contentOf(res.body.campaign.id)).tokens as Array<Record<string, unknown>>;
      const named = (name: string) => tokens.find((t) => t.name === name)!;
      expect(named('Wolf')).toMatchObject({ creatureTemplateId: wolf.id, statBlock: expect.objectContaining({ ac: 13, challengeRating: '1/4' }) });
      expect(validateTokenShapes(named('Wolf'))).toMatchObject({ ok: true });
      // No Skeleton here: it carries the seed's own block, linked to no creature.
      expect(named('Skeleton').statBlock).toMatchObject({ ac: 13, hpMax: 13 });
      expect(named('Skeleton').creatureTemplateId).toBeUndefined();
    } finally {
      await prisma.creatureTemplate.deleteMany({ where: { id: { in: [wolf.id, imported.id] } } });
    }
  });

  it('uses its own stat block when an SRD creature has one the token checks refuse', async () => {
    const skeleton = await prisma.creatureTemplate.create({ data: { name: 'Skeleton', source: 'srd', statBlock: { ac: 'not a number' } } });
    try {
      const gm = await signIn('Practice Bad Creature');
      const res = await gm.agent.post('/api/campaigns/practice');
      expect(res.status).toBe(201);
      const tokens = courtyardOf(await contentOf(res.body.campaign.id)).tokens as Array<Record<string, unknown>>;
      expect(tokens.find((t) => t.name === 'Skeleton')!.statBlock).toMatchObject({ ac: 13, hpMax: 13 });
      expect(tokens.find((t) => t.name === 'Skeleton')!.creatureTemplateId).toBeUndefined();
    } finally {
      await prisma.creatureTemplate.delete({ where: { id: skeleton.id } });
    }
  });

  it('puts the content back, keeping members and their characters', async () => {
    const gm = await signIn('Practice Reset DM');
    const player = await signIn('Practice Reset Player');
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    const before = await contentOf(campaignId);
    const heroId = before.characters.find((c) => c.name === PRACTICE_CHARACTER_NAME)!.id;
    const scoutId = before.characters.find((c) => c.name === PRACTICE_SCOUT_NAME)!.id;
    const yardIds = PRACTICE_YARD_SHEETS.map(({ name }) => before.characters.find((c) => c.name === name)!.id);

    // A player with a character of their own, a spell area, a note of theirs, a second map, an initiative order.
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    // Named as the sample character, which the reset must leave alone: it is the player's.
    const own = await prisma.character.create({ data: { userId: player.id, campaignId, name: PRACTICE_CHARACTER_NAME, data: { mine: true }, gameSystem: 'FIFTH_EDITION' } });
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: player.id, campaignId } }, data: { characterIds: [own.id] } });
    await prisma.mapArea.create({ data: { mapId: courtyardOf(before).id, shape: 'circle', anchorX: 100, anchorY: 100, sizeFt: 20 } });
    await prisma.map.update({ where: { id: courtyardOf(before).id }, data: { gridColor: '#ffffff', gridOpacity: 1, gridLineWidth: 3 } });
    await prisma.personalNote.create({ data: { userId: player.id, campaignId, title: 'Mine', content: '' } });
    await prisma.map.create({ data: { campaignId, name: 'Extra', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [] } });
    await prisma.character.update({ where: { id: heroId }, data: { data: { characterName: 'Changed' } } });
    setState(campaignId, { active: true, round: 3, currentTokenId: 'gone', combatants: [] });
    // An attack nobody applied yet: its cards are closed on every page before it goes.
    await prisma.combatEvent.create({ data: { campaignId, data: {} } });
    const waiting = jest.spyOn(unansweredCards, 'closeUnanswered').mockImplementation(async () => {
      expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(1);
    });

    const gone = attacksGone(campaignId);

    const res = await gm.agent.post(`/api/campaigns/${campaignId}/practice/reset`);
    expect(res.status).toBe(200);
    expect(await gone()).toEqual([{ attacks: 0 }]);
    expect(waiting.mock.calls).toEqual([[expect.any(Date), campaignId, true]]);
    waiting.mockRestore();

    const after = await contentOf(campaignId);
    expect(after.maps).toHaveLength(4);
    expect(courtyardOf(after).id).toBe(res.body.mapId);
    // The picture shown to the player is dated, as one a DM shows.
    const sketch = await prisma.galleryPicture.findFirstOrThrow({ where: { campaignId, shownTo: { has: player.id } }, omit: { shownAt: false } });
    expect(sketch.shownAt).toEqual({ [player.id]: expect.any(String) });
    expect(after.currentMapId).toBe(res.body.mapId);
    // The area added is gone; the practice areas are made again.
    expect(courtyardOf(after).areas.map((a) => a.shape).sort()).toEqual(['cube', ...Array(11).fill('sphere')]);
    expect(courtyardOf(after)).toMatchObject({ gridColor: '#000000', gridOpacity: 0.4, gridLineWidth: 2 });
    expect(after.personalNotes.map((n) => n.title)).toEqual([PRACTICE_NOTE_TITLE]);
    expect(after.galleryPictures).toHaveLength(2);
    // The order is the practice fight again, on the new courtyard, in round 1.
    const order = getState(campaignId);
    expect(order).toMatchObject({ active: true, round: 1 });
    expect(order.combatants.map((c) => c.name)).toEqual(['Wolf', 'Scout', 'Cellar Rat', 'Warden', 'Skeleton']);
    expect(order.combatants.every((c) => c.mapId === res.body.mapId)).toBe(true);
    expect(order.currentTokenId).toBe(order.combatants[0].tokenId);
    expect(after.rollHistoryClearedAt).not.toBeNull();
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(0);

    // Members and their characters stay; the sample character is put back, not made twice.
    expect(after.memberships.map((m) => m.userId).sort()).toEqual([gm.id, player.id].sort());
    expect(after.characters.map((c) => c.id).sort()).toEqual([heroId, scoutId, own.id, ...yardIds].sort());
    expect(after.characters.find((c) => c.id === own.id)!.data).toEqual({ mine: true });
    expect(after.characters.find((c) => c.id === heroId)!.data).toMatchObject({ darkvisionFeet: 60 });
    // The pictures are used again, not stored anew.
    expect(after.assets.map((a) => a.id).sort()).toEqual(before.assets.map((a) => a.id).sort());
  });

  describe('effects a reset ends', () => {
    type Held = { conditions?: string[]; concentration?: unknown };
    const dataOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Held;
    /** A practice campaign, its DM, and two characters of a member's own, who keep their sheets through a reset. */
    const table = async (name: string) => {
      const gm = await signIn(`${name} DM`);
      const player = await signIn(`${name} Player`);
      const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
      await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
      const own = (label: string, data: object = {}) =>
        prisma.character.create({ data: { userId: player.id, campaignId, name: label, data, gameSystem: 'FIFTH_EDITION' } });
      const reset = async () => expect((await gm.agent.post(`/api/campaigns/${campaignId}/practice/reset`)).status).toBe(200);
      return { member: { campaignId, userId: gm.id, role: 'GM' }, campaignId, own, reset };
    };

    it('takes a condition off a member’s own character, and ends the concentration that held it', async () => {
      const { member, campaignId, own, reset } = await table('Practice Held');
      const caster = await own('Own Caster', { concentration: { spell: 'Hold Person', startedAt: new Date().toISOString() } });
      const held = await own('Own Held');
      const applied = await applyEffect(io, member, EffectApplySchema.parse({
        targets: [{ characterId: held.id }], effect: srdSpellEffect('Hold Person'), sourceCharacterId: caster.id, concentration: true,
      }));
      expect(applied).toMatchObject({ ok: true });
      expect((await dataOf(held.id)).conditions).toEqual(['paralyzed']);

      await reset();

      expect((await dataOf(held.id)).conditions ?? []).toEqual([]);
      expect((await dataOf(caster.id)).concentration ?? null).toBeNull();
      expect(await prisma.activeEffect.count({ where: { campaignId, OR: [{ targetCharacterId: held.id }, { concentrationOf: caster.id }] } })).toBe(0);
    });

    it('ends a spell a member’s own character holds with no effect to it, and runs the practice one again', async () => {
      const { campaignId, own, reset } = await table('Practice Held Alone');
      const caster = await own('Own Caster', { concentration: { spell: 'Fog Cloud', startedAt: new Date().toISOString() } });

      await reset();

      expect((await dataOf(caster.id)).concentration ?? null).toBeNull();
      const scout = await prisma.character.findFirstOrThrow({ where: { campaignId, name: PRACTICE_SCOUT_NAME } });
      expect((scout.data as Held).concentration).toMatchObject({ spell: PRACTICE_CONCENTRATION });
      expect(await prisma.activeEffect.findMany({ where: { campaignId } })).toEqual([expect.objectContaining({ concentrationOf: scout.id })]);
    });
  });

  it('refuses a campaign that is not a practice campaign and changes nothing', async () => {
    const gm = await signIn('Normal DM');
    const campaign = await createTestCampaign(gm.id);
    await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId: campaign.id, role: 'GM', characterIds: [] } });
    await prisma.map.create({ data: { campaignId: campaign.id, name: 'Kept', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [] } });
    await prisma.personalNote.create({ data: { userId: gm.id, campaignId: campaign.id, title: 'Kept', content: '' } });
    const before = await contentOf(campaign.id);

    const res = await gm.agent.post(`/api/campaigns/${campaign.id}/practice/reset`);
    expect(res.status).toBe(409);
    expect(await contentOf(campaign.id)).toEqual(before);
  });

  it('refuses a player of the practice campaign', async () => {
    const gm = await signIn('Practice Guard DM');
    const player = await signIn('Practice Guard Player');
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    const before = await contentOf(campaignId);

    expect((await player.agent.post(`/api/campaigns/${campaignId}/practice/reset`)).status).toBe(403);
    expect(await contentOf(campaignId)).toEqual(before);
  });
});

describe('POST /api/campaigns/:campaignId/practice/fight', () => {
  const tokensOf = async (mapId: string) => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Token[];

  it('puts the fight back, and nothing else', async () => {
    const gm = await signIn('Practice Fight DM');
    const player = await signIn('Practice Fight Player');
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    expect((await gm.agent.post(`/api/campaigns/${campaignId}/practice/fight`)).status).toBe(200);
    const start = await contentOf(campaignId);
    const mapId = courtyardOf(start).id;
    const startTokens = await tokensOf(mapId);
    const scout = startTokens.find((t) => t.name === 'Scout')!;
    expect(scout).toMatchObject({ controlledBy: player.id, hp: { current: 14, max: 14 } });

    // A fight fought: the Scout hurt and prone, moved; the Wolf deleted; a token added; another scene shown; an effect, an attack, a roll.
    const extra = { ...startTokens.find((t) => t.name === 'Skeleton')!, id: 'added-by-the-gm', name: 'Added' };
    await prisma.map.update({ where: { id: mapId }, data: { tokens: [
      ...startTokens.filter((t) => t.name !== 'Wolf').map((t) => (t.name === 'Scout' ? { ...t, position: { x: 7, y: 7 }, conditions: ['prone'], hp: { current: 3, max: 14, temp: 0 } } : t)),
      extra,
    ] as never } });
    await prisma.character.update({ where: { id: scout.characterId! }, data: { data: { characterName: 'Hurt' } } });
    const member = { campaignId, userId: gm.id, role: 'GM' };
    const own = await prisma.character.create({ data: { userId: player.id, campaignId, name: 'Own', data: {}, gameSystem: 'FIFTH_EDITION' } });
    for (const target of [{ tokenId: startTokens.find((t) => t.name === 'Skeleton')!.id }, { characterId: own.id }]) {
      expect(await applyEffect(io, member, EffectApplySchema.parse({ targets: [target], effect: { name: 'Practice mark', source: { kind: 'item', name: 'Practice mark' }, modifiers: [{ kind: 'condition', condition: 'prone' }] } }))).toMatchObject({ ok: true });
    }
    const other = await prisma.map.create({ data: { campaignId, name: 'Other', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [] } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: other.id, automation: { effects: 'manual' } } });
    await prisma.combatEvent.create({ data: { campaignId, data: {} } });
    setState(campaignId, { active: true, round: 4, currentTokenId: 'gone', combatants: [] });
    const reactor = startTokens.find((t) => t.name === 'Skeleton')!;
    await offerReaction(io, campaignId, reactor, { kind: 'opportunityAttack', reactorTokenId: reactor.id, mapId, reactorName: 'Skeleton', triggerTokenId: scout.id, triggerName: 'Scout', text: 'leaves', mode: 'suggest' }, null);
    expect(openFor(campaignId, 'GM', gm.id).offers).toHaveLength(1);
    const messages = await prisma.message.count({ where: { campaignId } });

    const told = jest.spyOn(sheetHp, 'emitHitPoints');
    const gone = attacksGone(campaignId);
    const res = await gm.agent.post(`/api/campaigns/${campaignId}/practice/fight`);
    expect(res.status).toBe(200);
    expect(await gone()).toEqual([{ attacks: 0 }]);
    expect(told).toHaveBeenCalledWith(io, campaignId, scout.characterId);
    told.mockRestore();
    expect(res.body.mapId).toBe(mapId);

    const after = await contentOf(campaignId);
    const tokens = await tokensOf(mapId);
    // Every token as it was, by its own id, but the deleted Wolf, which is made anew; the one added stays.
    const without = (list: Token[]) => list.filter((t) => t.name !== 'Wolf' && t.name !== 'Added');
    expect(without(tokens)).toEqual(without(startTokens));
    expect(tokens.find((t) => t.name === 'Wolf')).toMatchObject({ position: startTokens.find((t) => t.name === 'Wolf')!.position, hp: { current: 11 } });
    expect(tokens.find((t) => t.id === extra.id)).toBeDefined();
    expect(after.characters.find((c) => c.id === scout.characterId)!.data).toMatchObject({ level: 2, hp: { current: 14, maximum: 14 } });
    expect(after.currentMapId).toBe(mapId);
    const order = getState(campaignId);
    expect(order).toMatchObject({ active: true, round: 1, currentTokenId: tokens.find((t) => t.name === 'Wolf')!.id });
    expect(order.combatants.map((c) => c.name)).toEqual(['Wolf', 'Scout', 'Cellar Rat', 'Warden', 'Skeleton']);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(0);
    expect(openFor(campaignId, 'GM', gm.id).offers).toEqual([]);
    // The Scout's concentration on the Warden runs again; the effect outside the fight was left.
    const effects = await prisma.activeEffect.findMany({ where: { campaignId } });
    expect(effects.map((e) => e.targetCharacterId ?? tokens.find((t) => t.id === e.targetTokenId)?.name).sort()).toEqual([own.id, 'Warden'].sort());

    // Nothing else: scenes, areas, pictures, notes, chat and settings as they were.
    expect(after.maps.map((m) => m.id).sort()).toEqual([...start.maps.map((m) => m.id), other.id].sort());
    expect(courtyardOf(after).areas).toEqual(courtyardOf(start).areas);
    expect(after.galleryPictures).toEqual(start.galleryPictures);
    expect(after.personalNotes).toEqual(start.personalNotes);
    expect(after.automation).toEqual({ effects: 'manual' });
    expect(await prisma.message.count({ where: { campaignId } })).toBe(messages);
  });

  /** A practice campaign with one player at its table. */
  const table = async (name: string) => {
    const gm = await signIn(`${name} DM`);
    const player = await signIn(`${name} Player`);
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    const fight = (moment?: string) => gm.agent.post(`/api/campaigns/${campaignId}/practice/fight`).send(moment ? { moment } : {});
    const mapId = ((await fight()).body as { mapId: string }).mapId;
    const named = async (wanted: string) => (await tokensOf(mapId)).find((t) => t.id === practiceTokenId(campaignId, wanted))!;
    return { gm, player, campaignId, mapId, fight, named };
  };

  it('keeps what the DM made of a token, and leaves one placed by hand and a member\'s own character alone', async () => {
    const { gm, player, campaignId, mapId, fight, named } = await table('Practice Fight Kept');
    const warden = await named('Warden');
    const own = await prisma.character.create({ data: { userId: player.id, campaignId, name: 'Own', data: {}, gameSystem: 'FIFTH_EDITION' } });
    const byHand = [
      { ...(await named('Wolf')), id: 'wolf-by-hand', position: { x: 9, y: 9 }, hp: { current: 2, max: 11, temp: 0 } },
      { ...(await named('Scout')), id: 'scout-by-hand', characterId: own.id, position: { x: 8, y: 9 }, conditions: ['prone'] },
    ];
    const edited = { controlledBy: player.id, name: 'Old Warden', notes: 'Knows the gate.', imageUrl: '/uploads/mine.png', visible: false };
    const stored = await tokensOf(mapId);
    // Placed first in the list: found by name they would be taken for the fight's own.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: [...byHand, ...stored.map((t) => (t.id === warden.id
      ? { ...t, ...edited, position: { x: 1, y: 1 }, hp: { current: 1, max: t.hp!.max, temp: 0 }, conditions: ['prone'] } : t))] as never } });
    const mark = { name: 'Practice mark', source: { kind: 'item', name: 'Practice mark' }, modifiers: [{ kind: 'condition', condition: 'prone' }] };
    const member = { campaignId, userId: gm.id, role: 'GM' };
    for (const target of [{ tokenId: 'wolf-by-hand' }, { characterId: own.id }]) {
      expect(await applyEffect(io, member, EffectApplySchema.parse({ targets: [target], sourceTokenId: (await named('Wolf')).id, effect: mark }))).toMatchObject({ ok: true });
    }

    const ofHand = async () => (await tokensOf(mapId)).filter((t) => t.id.endsWith('-by-hand'));
    const before = await ofHand();

    expect((await fight()).status).toBe(200);
    expect(await named('Warden')).toMatchObject({ ...edited, position: warden.position, hp: warden.hp, conditions: warden.conditions ?? [] });
    expect(await ofHand()).toEqual(before);
    const marks = await prisma.activeEffect.findMany({ where: { campaignId, effect: { path: ['name'], equals: 'Practice mark' } } });
    expect(marks.map((e) => e.targetCharacterId ?? e.targetTokenId).sort()).toEqual([own.id, 'wolf-by-hand'].sort());
  });

  it('takes over a courtyard from before its tokens had ids of their own', async () => {
    const { campaignId, mapId, fight, named } = await table('Practice Fight Old');
    const stored = await tokensOf(mapId);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: stored.map((t, i) => ({ ...t, id: `old-${i}` })) as never } });
    expect((await fight()).status).toBe(200);
    expect((await tokensOf(mapId)).map((t) => t.id).sort()).toEqual(stored.map((t) => t.id).sort());
    expect(getState(campaignId).currentTokenId).toBe((await named('Wolf')).id);
  });

  it('closes the trigger cards that wait on the courtyard, and runs one restart at a time', async () => {
    const { campaignId, mapId, fight, named } = await table('Practice Fight Twice');
    const area = await prisma.mapArea.findFirstOrThrow({ where: { mapId } });
    await prisma.triggerCard.create({ data: { id: 'practice-trigger-card', campaignId, mapId, card: { id: 'practice-trigger-card', areaId: area.id }, area: area as never, token: (await named('Wolf')) as never } });
    expect((await Promise.all([fight(), fight(), fight('damage')])).map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await prisma.triggerCard.count({ where: { campaignId } })).toBe(0);
    expect(getState(campaignId).combatants).toHaveLength(5);
    expect(await prisma.character.count({ where: { campaignId, name: PRACTICE_SCOUT_NAME } })).toBe(1);
  });

  describe.each([
    ['digital', { dice: 'app', attackDamage: 'auto', damageDefenses: 'auto', opportunityAttacks: 'auto', reactions: 'auto', concentration: 'auto', effects: 'auto', movement: 'auto' }],
    ['hybrid', { dice: 'table', attackDamage: 'suggest', damageDefenses: 'suggest', opportunityAttacks: 'suggest', reactions: 'suggest', concentration: 'suggest', effects: 'suggest', movement: 'auto' }],
    ['table', { dice: 'table', attackDamage: 'manual', damageDefenses: 'manual', opportunityAttacks: 'manual', reactions: 'manual', concentration: 'manual', effects: 'manual', movement: 'manual' }],
  ])('brings the fight to what a step needs, %s', (way, automation) => {
    it('after every step skipped, and leaves it alone once it stands there', async () => {
      const { campaignId, fight, named } = await table(`Practice Moments ${way}`);
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation } });
      const scoutHp = async () => (((await prisma.character.findFirstOrThrow({ where: { campaignId, name: PRACTICE_SCOUT_NAME } })).data) as { hp: { current: number } }).hp.current;
      const pending = async () => (((await prisma.character.findFirstOrThrow({ where: { campaignId, name: PRACTICE_SCOUT_NAME } })).data) as { concentration?: { pendingSaves?: unknown[] } }).concentration?.pendingSaves ?? [];
      const bites = async () => (await prisma.combatEvent.findMany({ where: { campaignId } })).map((e) => e.data as { stage?: string; targets?: Array<{ outcome?: string }> });

      expect((await fight('damage')).status).toBe(200);
      if (way === 'hybrid') {
        expect(await bites()).toMatchObject([{ stage: 'resolved', targets: [{ outcome: 'hit' }] }]);
        expect(await scoutHp()).toBe(14);
      } else {
        expect(await scoutHp()).toBe(way === 'digital' ? 8 : 14);
      }
      expect((await fight('damage')).body.message).toBe('Practice fight ready');

      expect((await fight('save')).status).toBe(200);
      expect(await scoutHp()).toBe(8);
      expect(await pending()).toHaveLength(1);

      // The save, skipped, is not left over the next step.
      expect((await fight('turn')).body.message).toBe('Practice fight put back');
      expect(await pending()).toHaveLength(0);
      expect((await fight('turn')).body.message).toBe('Practice fight ready');
      expect(getState(campaignId).currentTokenId).toBe((await named('Wolf')).id);

      expect((await fight('reaction')).body.message).toBe('Practice fight ready');
      expect(getState(campaignId).currentTokenId).toBe((await named('Scout')).id);
      expect((await fight('turn')).body.message).toBe('Practice fight put back');
      expect(getState(campaignId)).toMatchObject({ round: 1, currentTokenId: (await named('Wolf')).id });

      // Away from the courtyard, the order ended: every moment is made again.
      for (const moment of ['fight', 'damage', 'turn', 'reaction']) {
        setState(campaignId, { active: false, round: 1, currentTokenId: null, combatants: [] });
        expect((await fight(moment)).body.message).toBe('Practice fight put back');
        expect(getState(campaignId)).toMatchObject({ active: true, currentTokenId: (await named(moment === 'reaction' ? 'Scout' : 'Wolf')).id });
      }
      expect((await fight('dinner')).status).toBe(400);
    });
  });

  it('refuses a campaign that is not one, a deleted courtyard, a player and a stranger', async () => {
    const gm = await signIn('Practice Fight Refused DM');
    const player = await signIn('Practice Fight Refused Player');
    const own = await createTestCampaign(gm.id);
    await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId: own.id, role: 'GM', characterIds: [] } });
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    const fight = (agent: typeof gm.agent, id: string) => agent.post(`/api/campaigns/${id}/practice/fight`);

    expect((await fight(gm.agent, own.id)).status).toBe(409);
    expect((await fight(player.agent, campaignId)).status).toBe(403);
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    expect((await fight(player.agent, campaignId)).status).toBe(403);
    expect((await request(app).post(`/api/campaigns/${campaignId}/practice/fight`)).status).toBe(401);

    await prisma.map.deleteMany({ where: { campaignId, name: PRACTICE_COURTYARD_NAME } });
    expect(await fight(gm.agent, campaignId)).toMatchObject({ status: 409, body: { message: expect.stringContaining('Reset the practice campaign') } });
  });
});

describe('what the tour has a task for', () => {
  type Sheet = { spellcasting?: { spells?: Array<{ name: string; librarySpellId?: string }> }; concentration?: { spell: string } };
  const scoutOf = async (campaignId: string) => {
    const character = await prisma.character.findFirstOrThrow({ where: { campaignId, name: PRACTICE_SCOUT_NAME } });
    return { character, sheet: character.data as Sheet };
  };
  const attacksOf = (data: unknown) => deriveAttacks(data, []).map((a) => a.name);

  it('gives the practice player a character with a weapon, an attack spell and a spell with an area, and keeps one of each across resets', async () => {
    const gm = await signIn('Practice Tasks DM');
    const player = await signIn('Practice Tasks Player');
    const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
    // Before a player joins it is the DM's, so the DM's tasks can be done alone.
    const first = await scoutOf(campaignId);
    expect(first.character).toMatchObject({ userId: gm.id, npc: true });

    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
    for (let i = 0; i < 2; i++) expect((await gm.agent.post(`/api/campaigns/${campaignId}/practice/reset`)).status).toBe(200);

    const { character, sheet } = await scoutOf(campaignId);
    expect(character).toMatchObject({ id: first.character.id, userId: player.id, npc: false, gameSystem: 'FIFTH_EDITION' });
    expect(await prisma.character.count({ where: { campaignId, name: PRACTICE_SCOUT_NAME } })).toBe(1);
    const members = await prisma.campaignMembership.findMany({ where: { campaignId } });
    expect(members.find((m) => m.userId === player.id)!.characterIds).toEqual([character.id]);
    expect(members.find((m) => m.userId === gm.id)!.characterIds).not.toContain(character.id);
    expect(validateCharacterData('FIFTH_EDITION', character.data)).toMatchObject({ success: true });
    expect(attacksOf(character.data)).toContain('Shortbow');

    const linked = await prisma.spellTemplate.findMany({ where: { id: { in: sheet.spellcasting!.spells!.flatMap((s) => s.librarySpellId ?? []) } } });
    expect(linked.find((s) => s.name === 'Fire Bolt')).toMatchObject({ level: 0, attackType: 'ranged', damage: '1d10 fire' });
    expect(linked.find((s) => s.name === 'Burning Hands')).toMatchObject({ level: 1, saveAbility: 'dexterity', damage: '3d6 fire', area: { shape: 'cone', sizeFt: 15 } });

    const campaign = await contentOf(campaignId);
    const courtyard = courtyardOf(campaign);
    const tokens = courtyard.tokens as unknown as Array<Record<string, unknown>>;
    const named = (name: string) => tokens.find((t) => t.name === name)!;
    expect(named('Scout')).toMatchObject({ characterId: character.id, controlledBy: player.id, hp: { current: 14, max: 14, temp: 0 } });
    expect(named('Wolf').statBlock).toMatchObject({ actions: [expect.objectContaining({ name: 'Bite' })] });
    expect(named('Skeleton').statBlock).toMatchObject({ ac: 13 });

    // One zone, and one running effect that Practice Scout concentrates on.
    expect(courtyard.areas.filter((a) => a.label === PRACTICE_ZONE_LABEL)).toEqual([
      expect.objectContaining({ difficultTerrain: true, condition: 'prone', saveAbility: 'dex', remainingRounds: 10, concentrationOf: null }),
    ]);
    expect(sheet.concentration).toMatchObject({ spell: PRACTICE_CONCENTRATION });
    expect(await prisma.activeEffect.findMany({ where: { campaignId } })).toEqual([
      expect.objectContaining({ targetTokenId: named('Warden').id, sourceCharacterId: character.id, concentrationOf: character.id, pending: false }),
    ]);

    const hero = campaign.characters.find((c) => c.name === PRACTICE_CHARACTER_NAME)!;
    expect(attacksOf(hero.data)).toContain('Battleaxe');
  });

  it('links the SRD spells of the instance where it has them, rather than making its own', async () => {
    const srd = await prisma.spellTemplate.create({ data: { name: 'Fire Bolt', source: 'srd', gameSystem: 'FIFTH_EDITION', level: 0, school: 'Evocation', description: 'A mote of fire.' } });
    try {
      const gm = await signIn('Practice SRD Spells');
      const campaignId = (await gm.agent.post('/api/campaigns/practice')).body.campaign.id as string;
      const { sheet } = await scoutOf(campaignId);
      expect(sheet.spellcasting!.spells!.find((s) => s.name === 'Fire Bolt')!.librarySpellId).toBe(srd.id);
      expect((await prisma.spellTemplate.findMany({ where: { campaignId } })).map((s) => s.name)).not.toContain('Fire Bolt');
    } finally {
      await prisma.spellTemplate.delete({ where: { id: srd.id } });
    }
  });
});

describe('Campaign.isPractice is set by the server alone', () => {
  it('is not taken from a campaign create or update', async () => {
    const gm = await signIn('Practice Flag');
    const created = await gm.agent.post('/api/campaigns').send({ name: 'Not practice', isPractice: true });
    expect(created.status).toBe(201);
    expect(created.body.campaign.isPractice).toBe(false);
    const updated = await gm.agent.put(`/api/campaigns/${created.body.campaign.id}`).send({ name: 'Still not', isPractice: true });
    expect(updated.status).toBe(200);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: created.body.campaign.id } })).isPractice).toBe(false);
  });

  it('is left out of an imported campaign, whatever the archive says', async () => {
    expect(CampaignSettingsSchema.parse({ name: 'Archived', isPractice: true })).not.toHaveProperty('isPractice');

    const gm = await signIn('Practice Import');
    const file = path.join(SCRATCH, 'practice-flag.cozyvtt');
    await writeZip(file, [
      {
        name: 'manifest.json',
        data: JSON.stringify({
          formatVersion: 1, exportedAt: '2026-11-28T00:00:00.000Z', exportedFrom: 'Mistwarden test', campaignName: 'Archived',
          gameSystem: 'FIFTH_EDITION', mapCount: 0, tokenCount: 0, creatureCount: 0, tokenTemplateCount: 0, assetCount: 0,
          includesAudio: false, totalSizeBytes: 0,
        }),
      },
      { name: 'campaign.json', data: JSON.stringify({ name: 'Archived', isPractice: true }) },
    ]);
    const res = await gm.agent.post('/api/campaigns/import').attach('file', file);
    expect(res.status).toBe(201);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: res.body.campaignId } })).isPractice).toBe(false);
    // Nor does it count as the user's practice campaign.
    expect((await gm.agent.post('/api/campaigns/practice')).status).toBe(201);
  });
});
