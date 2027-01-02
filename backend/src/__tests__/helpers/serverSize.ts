// Added for Mistwarden on 2027-01-01.
/**
 * A campaign the size of a server in long use, for measuring: one campaign that holds everything, made up, with the counts and
 * the sizes below. `times` 2 makes twice as much of all of it. Only for a throwaway database (testDatabaseGuard.ts): the library's
 * rows belong to the whole instance. removeServerSize takes all of it away again.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { castleMap, seeded } from './castleMap';

/** How many of each. */
export const SERVER_SIZE = {
  scenes: 334, creatures: 1090, items: 667, spells: 486, classes: 25, subclasses: 125, species: 73, backgrounds: 45, feats: 80,
  featureMappings: 906, assets: 2640, notes: 306, gallery: 133, playlists: 6, sources: 18,
} as const;

/** How many walls, lights and tokens a scene has: the smallest, the median, the 95th percentile and the largest. The medians of lights and tokens are ours. */
const PER_SCENE = { walls: [0, 20, 432, 1486], lights: [0, 4, 55, 137], tokens: [0, 3, 15, 48] } as const;
/** What the largest scene holds. */
export const LARGEST_SCENE = { walls: 1486, lights: 137, tokens: 48 } as const;

/** The value at `q` (0 to 1) of a spread given by its smallest, median, 95th percentile and largest. */
function atQuantile(q: number, [low, median, p95, high]: readonly [number, number, number, number]): number {
  const between = (a: number, b: number, t: number) => Math.round(a + (b - a) * t * t);
  if (q <= 0.5) return between(low, median, q / 0.5);
  if (q <= 0.95) return between(median, p95, (q - 0.5) / 0.45);
  return between(p95, high, (q - 0.95) / 0.05);
}

const SYLLABLES = ['bar', 'dun', 'el', 'fen', 'gor', 'hal', 'ith', 'kel', 'lor', 'mar', 'nim', 'or', 'pel', 'quor', 'ras', 'sil', 'tor', 'ul', 'vek', 'wyn', 'yor', 'zan'];

/** Everything of SERVER_SIZE, `times` over, in this campaign. `run` marks the rows, for removeServerSize. */
export async function seedServerSize(campaignId: string, ownerId: string, run: string, times = 1): Promise<void> {
  const random = seeded(7);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const word = () => Array.from({ length: 2 + Math.floor(random() * 2) }, () => pick(SYLLABLES)).join('');
  const name = () => `${word()} ${word()}`.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  /** Made-up words, `length` characters of them. */
  const text = (length: number) => { let out = ''; while (out.length < length) out += `${word()} `; return out.slice(0, length); };
  const many = <T>(kind: keyof typeof SERVER_SIZE, make: (i: number) => T): T[] => Array.from({ length: SERVER_SIZE[kind] * times }, (_, i) => make(i));
  const source = (i: number) => `custom:${run}-${i % (SERVER_SIZE.sources * times)}`;
  const library = (i: number) => ({ name: name(), gameSystem: 'FIFTH_EDITION' as const, source: source(i) });
  const inParts = async <T>(rows: T[], write: (part: T[]) => Promise<unknown>, size = 250) => { for (let i = 0; i < rows.length; i += size) await write(rows.slice(i, i + size)); };

  await prisma.librarySource.createMany({ data: many('sources', (i) => ({ tag: source(i), name: name() })) });

  const assets = many('assets', (i): Prisma.AssetCreateManyInput => {
    const type = i % 10 < 5 ? 'TOKEN' : i % 10 < 8 ? 'MAP' : i % 10 === 8 ? 'AUDIO' : 'DOCUMENT';
    return {
      id: randomUUID(), type, scope: 'CAMPAIGN', uploadedById: ownerId, campaignId, filename: `${run}-${i}`, originalName: `${word()}.png`,
      mimeType: type === 'AUDIO' ? 'audio/mpeg' : type === 'DOCUMENT' ? 'application/pdf' : 'image/png', fileSize: 100_000 + Math.floor(random() * 4e6), filePath: `/nowhere/${run}/${i}`, name: name(), tags: [word(), word()],
    };
  });
  await inParts(assets, (data) => prisma.asset.createMany({ data }));
  const of = (type: string) => assets.filter((a) => a.type === type);
  const [pictures, maps, sounds] = [of('TOKEN'), of('MAP'), of('AUDIO')];
  const address = (kind: string, asset: { id?: string }) => `/api/assets/${kind}/${asset.id}`;

  await inParts(many('creatures', (i): Prisma.CreatureTemplateCreateManyInput => {
    // 2.7 kB on average, the largest 7.
    const size = 1200 + Math.floor(5600 * random() ** 3);
    return {
      ...library(i), challengeRating: String(Math.floor(random() * 20)), creatureType: 'beast', imageUrl: address('tokens', pick(pictures)),
      statBlock: toJson({ creatureType: 'Medium beast', armorClass: 13, hitPoints: '22 (4d8 + 4)', speed: '30 ft.', abilities: { str: 14, dex: 12, con: 12, int: 6, wis: 10, cha: 8 }, actions: [{ name: name(), description: text(size) }] }),
    };
  }), (data) => prisma.creatureTemplate.createMany({ data }));
  await inParts(many('items', (i): Prisma.ItemTemplateCreateManyInput => ({ ...library(i), kind: 'gear', rarity: 'common', description: text(200 + random() * 800) })), (data) => prisma.itemTemplate.createMany({ data }));
  await inParts(many('spells', (i): Prisma.SpellTemplateCreateManyInput => ({ ...library(i), level: i % 10, school: 'Evocation', castingTime: '1 action', range: '60 feet', duration: '1 minute', description: text(400 + random() * 1200), classes: ['Wizard'] })), (data) => prisma.spellTemplate.createMany({ data }));
  const texts = (count: number) => toJson(Object.fromEntries(Array.from({ length: count }, () => [name(), text(400)])));
  await prisma.classTemplate.createMany({ data: many('classes', (i) => ({ ...library(i), progression: toJson({ hitDie: 8, levels: [] }), description: text(1500), featureTexts: texts(20) })) });
  await prisma.subclassTemplate.createMany({ data: many('subclasses', (i) => ({ ...library(i), className: 'Fighter', progression: toJson({ levels: [] }), description: text(600), featureTexts: texts(5) })) });
  await prisma.speciesTemplate.createMany({ data: many('species', (i) => ({ ...library(i), data: toJson({}), description: text(800), featureTexts: texts(4) })) });
  await prisma.backgroundTemplate.createMany({ data: many('backgrounds', (i) => ({ ...library(i), data: toJson({}), description: text(800), featureTexts: texts(1) })) });
  await prisma.featTemplate.createMany({ data: many('feats', (i) => ({ ...library(i), data: toJson({}), description: text(600) })) });
  await inParts(many('featureMappings', (i): Prisma.FeatureMappingCreateManyInput => ({ kind: 'feat', owner: `${run}-${i}`, name: name(), source: source(i), mapping: toJson({ effects: Array.from({ length: 1 + (i % 3) }, () => ({ name: name(), source: { kind: 'feature', name: name() }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] })) }) })), (data) => prisma.featureMapping.createMany({ data }));

  await inParts(many('notes', (i) => ({ userId: ownerId, campaignId, title: name(), content: text(500 + 6000 * random() ** 2), folder: i % 3 ? word() : null, shared: i % 4 === 0 })), (data) => prisma.personalNote.createMany({ data }));
  await prisma.galleryPicture.createMany({ data: many('gallery', (i) => ({ campaignId, assetId: pictures[i].id!, name: name(), folder: pick(['', word()]), shownToAll: i % 5 === 0 })) });
  for (const playlist of many('playlists', () => ({ id: randomUUID(), campaignId, name: name() }))) {
    await prisma.atmospherePlaylist.create({ data: playlist });
    await prisma.atmospherePlaylistTrack.createMany({ data: Array.from({ length: 20 }, (_, position) => ({ playlistId: playlist.id, assetId: pick(sounds).id!, position })) });
  }

  const scenes = many('scenes', (i): Prisma.MapCreateManyInput => {
    // Every quantile once, so the spread is the one asked for whatever the count.
    const at = (spread: readonly [number, number, number, number], turn: number) => atQuantile((((i + turn) % SERVER_SIZE.scenes) + 1) / SERVER_SIZE.scenes, spread);
    const castle = castleMap(Math.max(1, at(PER_SCENE.walls, 0)), at(PER_SCENE.lights, 0), i + 1);
    const picture = address('maps', maps[i % maps.length]);
    return {
      campaignId, name: name(), folder: i % 4 ? word() : null, imageUrl: picture, baseLayerUrl: picture, width: castle.squares, height: castle.squares, gridSize: 50, annotations: [],
      wallSegments: toJson(castle.walls), lights: toJson(castle.lights), lightingEnabled: i % 2 === 0, fogEnabled: false,
      tokens: toJson(Array.from({ length: at(PER_SCENE.tokens, 0) }, (_, t) => ({
        id: randomUUID(), name: name(), imageUrl: address('tokens', pick(pictures)), position: { x: t % castle.squares, y: 1 + (t % 7) }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {},
        visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', statBlock: { speed: '30 ft.', actions: [{ name: name(), description: text(1500) }] },
      }))),
    };
  });
  await inParts(scenes, (data) => prisma.map.createMany({ data }), 50);
  await prisma.$executeRawUnsafe('ANALYZE');
}

/** Take away what seedServerSize made, but the campaign and its owner. */
export async function removeServerSize(campaignId: string, run: string): Promise<void> {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.atmospherePlaylist.deleteMany({ where: { campaignId } });
  await prisma.galleryPicture.deleteMany({ where: { campaignId } });
  await prisma.personalNote.deleteMany({ where: { campaignId } });
  const ofRun = { where: { source: { startsWith: `custom:${run}-` } } };
  for (const table of [prisma.creatureTemplate, prisma.itemTemplate, prisma.spellTemplate, prisma.classTemplate, prisma.subclassTemplate, prisma.speciesTemplate, prisma.backgroundTemplate, prisma.featTemplate, prisma.featureMapping]) {
    await (table as unknown as { deleteMany(args: typeof ofRun): Promise<unknown> }).deleteMany(ofRun);
  }
  await prisma.asset.deleteMany({ where: { campaignId } });
  await prisma.librarySource.deleteMany({ where: { tag: { startsWith: `custom:${run}-` } } });
}
