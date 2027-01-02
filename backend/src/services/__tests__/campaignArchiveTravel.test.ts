// Added for Mistwarden on 2027-01-01.
/**
 * A travel map in a campaign archive: the journey and the places come back with the ids of the new campaign, what only the old server could
 * use stays behind, and a map left out of the import is no scene any place opens.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-archive-travel-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { ImportReport, prepareMap } from '../campaignImportContent';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { asked, countQueries } from '../../__tests__/helpers/askedQueries';
import { writeZip } from '../../__tests__/helpers/zipFixtures';
import { openArchiveFile, readArchiveEntry, UnpackedTotal } from '../../utils/archive';
import type { MapTravel } from '../../utils/travelMap';

jest.setTimeout(60000);

let userId: string;
beforeAll(async () => { userId = (await createTestUser({ displayName: 'Archive Travel' })).id; });
afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

const token = (id: string, more: object) => ({ id, name: id, imageUrl: '', position: { x: 3, y: 2 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, type: 'object', ...more });
const base = { imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, annotations: [] };

it('takes the journey and its places along, each id the new campaign\'s', async () => {
  const campaign = await createTestCampaign(userId);
  const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
  await prisma.campaignMembership.create({ data: { userId, campaignId: campaign.id, role: 'GM', characterIds: [] } });
  const pond = await prisma.map.create({ data: { ...base, campaignId: campaign.id, name: 'Pond', tokens: [], createdAt: at(3) } });
  const travel: MapTravel = {
    trail: [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 }], nights: [{ x: 2, y: 2, day: 2 }, { x: 1, y: 2 }], route: [{ x: 3, y: 2 }, { x: 4, y: 2, hard: true }], stop: { placeTokenId: 'castle', at: { day: 3, minute: 540 } },
    today: { hours: 1, miles: 0.5, began: { day: 3, minute: 480 }, fed: ['someone'] }, canTakeBack: true, lastSceneId: pond.id, setups: [{ sceneId: pond.id, creatures: true }],
  };
  const valley = await prisma.map.create({ data: {
    ...base, campaignId: campaign.id, name: 'Valley', feetPerSquare: 1320, createdAt: at(1), travel: toJson(travel),
    tokens: toJson([token('party', { party: true, type: 'player' }), token('castle', { visible: false, sceneId: pond.id, hiddenGround: 3 }), token('old', { sceneId: '11111111-1111-4111-8111-111111111111' })]),
  } });
  await prisma.map.update({ where: { id: pond.id }, data: { travelFrom: { mapId: valley.id, name: 'Valley' } } });
  await prisma.travelWalk.create({ data: { campaignId: campaign.id, dayId: 'd', mapId: valley.id, day: {}, undo: { before: { secret: 'kept here' }, after: {} } } });

  const file = path.join(SCRATCH, 'valley.mistwarden');
  await (await prepareCampaignExport(campaign.id, { userId, isAdmin: false })).writeTo(fs.createWriteStream(file));
  const directory = await openArchiveFile(file, 100);
  for (const entry of directory.files.filter((f) => f.path.startsWith('maps/'))) {
    const text = (await readArchiveEntry(file, entry, { maxEntryBytes: 1e7, total: new UnpackedTotal(1e7) })).toString('utf8');
    for (const own of [pond.id, valley.id, 'someone', 'setups', 'kept here']) expect(text).not.toContain(own);
  }

  const { campaignId } = await importCampaign(file, userId);
  const maps = await prisma.map.findMany({ where: { campaignId } });
  const [newValley, newPond] = ['Valley', 'Pond'].map((name) => maps.find((m) => m.name === name)!);
  const [party, castle, old] = readTokens(newValley!.tokens);
  expect([party!.party, castle!.party, castle!.sceneId, castle!.hiddenGround, old!.sceneId ?? null]).toEqual([true, undefined, newPond!.id, 3, null]);
  expect(newValley!.travel).toEqual({
    trail: travel.trail, nights: travel.nights, route: travel.route, stop: { placeTokenId: castle!.id, at: { day: 3, minute: 540 } }, today: { hours: 1, miles: 0.5, began: { day: 3, minute: 480 } }, canTakeBack: false, lastSceneId: newPond!.id,
  });
  expect(newPond!.travelFrom).toEqual({ mapId: newValley!.id, name: 'Valley' });
  expect([newPond!.travel, newValley!.travelFrom]).toEqual([null, null]);
  expect(await prisma.travelWalk.count({ where: { campaignId } })).toBe(0);
});

describe('an archive from elsewhere', () => {
  it('that names maps it does not hold, or that cannot be read, loses them in one step, and no place opens one', async () => {
    countQueries();
    const scene = (sceneId: string) => JSON.stringify({ ...base, name: 'Road', feetPerSquare: 1320, tokens: [token('a', { sceneId })], travel: { trail: [{ x: 3, y: 2 }], lastSceneId: sceneId }, travelFrom: { mapId: sceneId, name: 'x' } });
    const imported = async (mapCount: number) => {
      const file = path.join(SCRATCH, `named-${mapCount}.mistwarden`);
      await writeZip(file, [
        { name: 'manifest.json', data: JSON.stringify({ formatVersion: 1, exportedAt: '2027-01-01T00:00:00.000Z', exportedFrom: 'test', campaignName: 'Named', gameSystem: 'FIFTH_EDITION', mapCount, tokenCount: 0, creatureCount: 0, tokenTemplateCount: 0, assetCount: 0, includesAudio: false, totalSizeBytes: 0 }) },
        { name: 'campaign.json', data: JSON.stringify({ name: 'Named', gameSystem: 'FIFTH_EDITION' }) },
        { name: 'maps/map-0.json', data: scene('map-1') }, { name: 'maps/map-1.json', data: '{}' }, { name: 'maps/map-2.json', data: scene('map-3') },
      ]);
      Object.assign(asked, { on: true, queries: 0 });
      const { campaignId } = await importCampaign(file, userId).finally(() => { asked.on = false; });
      const maps = await prisma.map.findMany({ where: { campaignId } });
      expect(maps.map((m) => [readTokens(m.tokens)[0]!.sceneId ?? null, (m.travel as unknown as MapTravel).lastSceneId, m.travelFrom])).toEqual([[null, undefined, null], [null, undefined, null]]);
      return asked.queries;
    };
    expect(await imported(300)).toBe(await imported(4));
  });
  const ctx = (importTokens = true) => ({ index: 0, importTokens, remapAsset: () => null, isMapPicture: () => false, isTokenPicture: () => false, sceneOf: (file?: string | null) => (file === 'map-1' ? 'new-1' : null), report: new ImportReport() });
  const map = (more: object) => ({ name: 'V', width: 20, height: 20, gridSize: 50, feetPerSquare: 1320, tokens: [token('a', { party: true }), token('b', { party: true, hiddenGround: 'x', sceneId: 'map-1' }), token('c', { sceneId: 'map-7' })], ...more });

  it('without a journey has none', () => {
    const data = prepareMap(map({ tokens: [] }), ctx())!.data;
    expect([data.travel, data.travelFrom]).toEqual([undefined, undefined]);
  });
  it('keeps one party, the scenes it holds, and ground it cannot read covered', () => {
    const tokens = prepareMap(map({}), ctx())!.data.tokens as unknown as Array<Record<string, unknown>>;
    expect(tokens.map((t) => [t.party, t.sceneId, t.hiddenGround])).toEqual([[true, undefined, undefined], [undefined, 'new-1', 3], [undefined, null, undefined]]);
  });
  it('loses what cannot be walked or read, and keeps the trail', () => {
    const journey = { trail: [{ x: 3, y: 2 }, { x: 900, y: 2 }], nights: [{ x: 3, y: 2, day: 'x' }, { x: 900, y: 2 }], route: [{ x: 3, y: 2 }, { x: 9, y: 2 }], stop: { at: { day: 3, minute: 540 }, placeTokenId: 'gone', encounter: { name: 7 } }, today: 'x', lastSceneId: 'map-9', setups: [{}], canTakeBack: true };
    expect(prepareMap(map({ travel: journey }), ctx())!.data.travel).toEqual({ trail: [{ x: 3, y: 2 }], nights: [{ x: 3, y: 2 }], stop: null, canTakeBack: false });
    const night = (why: string) => prepareMap(map({ tokens: [token('a', { party: true })], travel: { trail: [{ x: 3, y: 2 }], stop: { night: true, why } } }), ctx())!.data.travel;
    expect([night('forced'), night('tired')]).toMatchObject([{ stop: { night: true, why: 'forced' } }, { stop: { night: true } }]);
    expect(JSON.stringify(night('tired'))).not.toContain('why');
    expect(prepareMap(map({ travel: { trail: 'x' } }), ctx())!.data.travel).toBeUndefined();
    expect(prepareMap(map({ travel: { trail: [{ x: 3, y: 2 }], route: [{ x: 3, y: 2 }, { x: 4, y: 2 }], stop: { night: true } } }), ctx(false))!.data.travel).toEqual({ trail: [{ x: 3, y: 2 }], stop: null, canTakeBack: false });
  });
});
