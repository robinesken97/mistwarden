// Added for Mistwarden on 2027-01-01.
/**
 * What measure-library.ts fills its database with: one campaign that holds
 * everything, of the size of a real, well-used server (`owner`), of twice
 * that (`double`), or a fresh install with the SRD alone and one scene
 * (`fresh`). Every name and text is invented, and the rows are the same on
 * every run. The option rows have the shape the SRD import gives them.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { hashPassword } from '../../services/auth';
import { transformClass, transformSubclasses, type Open5eClass } from '../../services/classSeed';
import { transformBackground, transformFeat, transformSpecies, type Open5eBackground, type Open5eFeat, type Open5eRace } from '../../services/characterOptionSeed';
import { SRD_FEATURES } from '../../utils/rules/effects/srdFeatures';
import classFixture from '../../services/__tests__/fixtures/open5eSrdClasses.json';
import optionFixture from '../../services/__tests__/fixtures/open5eSrdCharacterOptions.json';

/** How many of each. Counted on the owner's server on 2027-01-01, but for the saved tokens. */
const OWNER = {
  scenes: 334, creatures: 1090, items: 667, spells: 486, subclasses: 125, species: 73, backgrounds: 45, feats: 80, classes: 25, mappings: 906,
  assets: 2640, notes: 306, gallery: 133, playlists: 6, sources: 18, savedTokens: 50,
};
type Size = typeof OWNER;
export const SIZES: Record<string, Size | undefined> = {
  owner: OWNER,
  double: Object.fromEntries(Object.entries(OWNER).map(([what, count]) => [what, count * 2])) as Size,
  fresh: { scenes: 1, creatures: 320, items: 480, spells: 319, subclasses: 12, species: 9, backgrounds: 1, feats: 1, classes: 12, mappings: 0, assets: 0, notes: 0, gallery: 0, playlists: 0, sources: 1, savedTokens: 0 },
};

/** The books: with the SRD, which the server seeds itself, and the one switched off, the owner's 18 sources. */
export const BOOKS = Array.from({ length: 16 }, (_, n) => `custom:measure-${String.fromCharCode(97 + n)}`);
/** A book the campaign does not list. */
const OFF = 'custom:measure-off';
export const SYSTEM = 'FIFTH_EDITION' as const;

const pad = (n: number) => String(n).padStart(4, '0');
const of = <T>(list: readonly T[], n: number): T => list[n % list.length]!;
const WORDS = 'the creature makes a saving throw and takes damage on a failed one or half as much on a success while it stands within reach of the lantern at the end of its turn'.split(' ');
/** `length` characters of plain text, different for each `n`, in no order that would compress better than a real text. */
const prose = (n: number, length: number): string => {
  let text = '';
  for (let at = n * 7919 + 1; text.length < length;) {
    at = (at * 1103515245 + 12345) % 2147483648;
    text += `${WORDS[Math.floor(at / 65536) % WORDS.length]} `;
  }
  return text.slice(0, length);
};
const json = (value: unknown) => value as Prisma.InputJsonValue;
/** Every sixth row the server's SRD, the rest from the books; one in twenty from the book that is off. */
const sourceOf = (n: number) => (n % 20 === 19 ? OFF : n % 6 === 0 ? 'srd' : of(BOOKS, n));

// ── The rows ──

const NOUNS = ['Longsword', 'Shield', 'Chain Mail', 'Ring of Lanterns', 'Potion of Healing', 'Rope', 'Cloak of Mist', 'Shortsword', 'Wand of Embers', 'Scroll Case'];
const KINDS = ['weapon', 'shield', 'armor', 'ring', 'potion', 'gear', 'wondrous', 'weapon', 'wand', 'gear'];
const items = (count: number) => Array.from({ length: count }, (_, n) => {
  const weapon = of(KINDS, n) === 'weapon';
  return {
    name: `Sample ${of(NOUNS, n)} ${pad(n)}`, source: sourceOf(n), gameSystem: SYSTEM, kind: of(KINDS, n), subtype: weapon ? 'Martial melee weapons' : null,
    rarity: of([null, 'common', 'uncommon', 'rare', 'very rare'], n), requiresAttunement: n % 4 === 0, costCp: 100 * n, weightLb: n % 9, description: prose(n, 700),
    ...(weapon && { damage: '1d8 slashing', damageDice: '1d8', damageType: 'slashing', weaponCategory: 'martial', weaponRange: 'melee', hands: 'versatile', versatileDie: '1d10', properties: ['versatile (1d10)'] }),
  };
});

const SPELL_NOUNS = ['Fire Ward', 'Light', 'Mist Step', 'Healing Song', 'Stone Shape', 'Word of Frost', 'Lantern Bolt'];
const spells = (count: number) => Array.from({ length: count }, (_, n) => ({
  name: `Sample ${of(SPELL_NOUNS, n)} ${pad(n)}`, source: sourceOf(n), gameSystem: SYSTEM, level: n % 10, school: of(['evocation', 'abjuration', 'illusion'], n),
  castingTime: '1 action', castingTimeKind: 'action', range: '60 feet', components: 'V, S, M (a pinch of ash)', duration: 'Instantaneous', description: prose(n, 1100),
  damage: n % 2 ? '8d6 fire' : null, higherLevel: n % 2 ? '1d6' : null, saveAbility: n % 2 ? 'dexterity' : null, classes: ['Wizard', 'Sorcerer'],
}));

const CREATURE_NOUNS = ['Wolf', 'Ogre', 'Guard', 'Skeleton', 'Young Dragon', 'Giant Spider', 'Cultist'];
const TYPES = ['Medium beast', 'Large giant', 'Medium humanoid (any race)', 'Medium undead', 'Large dragon', 'Large beast', 'Medium humanoid (human)'];
const entries = (n: number, count: number, length: number) => Array.from({ length: count }, (_, i) => ({ name: `Sample trait ${i + 1}`, description: prose(n + i, length) }));
/** A row of 2.7 kB on average, the largest (one in fifty) 7 kB. */
const creatures = (count: number, pictures: readonly string[] = []) => Array.from({ length: count }, (_, n) => {
  const share = n % 50 === 0 ? 2.75 : 0.9;
  const long = (length: number) => Math.round(length * share);
  return {
    name: `Sample ${of(CREATURE_NOUNS, n)} ${pad(n)}`, source: sourceOf(n), gameSystem: SYSTEM, challengeRating: of(['1/8', '1/4', '1/2', '1', '2', '5', '11'], n), creatureType: of(TYPES, n), alignment: 'unaligned',
    ...(pictures.length > 0 && { imageUrl: `/api/assets/tokens/${of(pictures, n)}` }),
    statBlock: json({
      creatureType: of(TYPES, n), alignment: 'unaligned', challengeRating: of(['1/8', '1/4', '1/2', '1', '2', '5', '11'], n), ac: 12 + (n % 8), hpMax: 10 + n, hitDice: '4d8 + 4', speed: '40 ft.',
      abilities: { str: 14, dex: 12, con: 13, int: 6, wis: 10, cha: 8 }, senses: 'darkvision 60 ft.', languages: 'Common', description: prose(n, long(250)),
      traits: entries(n, 3, long(220)), actions: entries(n + 3, 3, long(270)), reactions: entries(n + 9, 1, long(150)),
    }),
  };
});

const classRows = (size: Size) => {
  const made = (classFixture.results as unknown as Open5eClass[]).map((c) => ({ whole: transformClass(c), subs: transformSubclasses(c, 3) }));
  const classes = Array.from({ length: size.classes }, (_, n) => ({ ...of(made, n).whole, name: `Sample Class ${pad(n)}`, source: n % 2 ? of(BOOKS, n) : 'srd' }));
  const subclasses = Array.from({ length: size.subclasses }, (_, n) => ({ ...made.flatMap((m) => m.subs)[n % made.flatMap((m) => m.subs).length]!, name: `Sample Path ${pad(n)}`, className: of(classes, n).name, source: sourceOf(n) }));
  return { classes, subclasses };
};
const options = (size: Size) => ({
  species: Array.from({ length: size.species }, (_, n) => ({ ...transformSpecies(of(optionFixture.races as unknown as Open5eRace[], n)), name: `Sample Folk ${pad(n % 60)}`, source: sourceOf(n) })),
  backgrounds: Array.from({ length: size.backgrounds }, (_, n) => ({ ...transformBackground(of(optionFixture.backgrounds as unknown as Open5eBackground[], n)), name: `Sample Calling ${pad(n % 40)}`, source: sourceOf(n), description: prose(n, 900) })),
  feats: Array.from({ length: size.feats }, (_, n) => ({ ...transformFeat(of(optionFixture.feats as unknown as Open5eFeat[], n)), name: `Sample Feat ${pad(n % 70)}`, source: sourceOf(n), description: prose(n, 600) })),
});

/** A played character's sheet: what the reader's own links are read from. */
const sheet = (links: string[]) => json({
  characterName: 'Sample Hero', class: 'Wizard', level: 9, notes: prose(1, 6000), backstory: prose(2, 6000),
  inventory: links.map((id, n) => ({ name: `Row ${n}`, quantity: 1, notes: prose(n, 200), libraryItemId: id })),
  spellcasting: { spells: Array.from({ length: 30 }, (_, n) => ({ name: `Spell ${n}`, level: n % 6, description: prose(n, 500) })) },
  features: entries(5, 25, 400),
});

// ── The campaign ──

/** Maps the n-th of `count` to a size whose median, 95th percentile and largest are these. */
const spread = (n: number, count: number, [median, p95, largest]: readonly [number, number, number]): number => {
  const at = count < 2 ? 1 : n / (count - 1);
  if (at <= 0.5) return Math.round(median * at * 2);
  return Math.round(at <= 0.95 ? median + (p95 - median) * ((at - 0.5) / 0.45) ** 3 : p95 + (largest - p95) * ((at - 0.95) / 0.05) ** 2);
};
/** A scene's walls, lights and tokens; the last one has the most of each. */
const scenes = (count: number, pictures: readonly string[]) => Array.from({ length: count }, (_, n) => {
  const list = <T>(length: number, one: (i: number) => T) => Array.from({ length }, (__, i) => one(i));
  const url = `/api/assets/maps/${pictures.length ? of(pictures, n) : randomUUID()}`;
  return {
    id: randomUUID(), name: `Sample Scene ${pad(n)}`, imageUrl: url, baseLayerUrl: url, width: 40, height: 30, folder: n % 5 ? `Chapter ${n % 12}` : null, sortIndex: n, annotations: [],
    lightingEnabled: n % 2 === 1, globalIllumination: n % 4 !== 1,
    wallSegments: json(list(spread(n, count, [20, 432, 1486]), (i) => ({ id: randomUUID(), x1: (i * 37) % 2000, y1: (i * 53) % 1500, x2: (i * 37) % 2000 + 50, y2: (i * 53) % 1500, type: i % 15 ? 'wall' : 'door-closed' }))),
    lights: json(list(spread(n, count, [4, 55, 137]), (i) => ({ id: randomUUID(), x: (i * 71) % 2000, y: (i * 97) % 1500, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: i % 5 !== 0 }))),
    tokens: json(list(spread(n, count, [3, 15, 48]), (i) => ({
      id: randomUUID(), name: `Sample ${of(CREATURE_NOUNS, i)} ${i}`, imageUrl: '', position: { x: i % 40, y: i % 30 }, size: { width: 1, height: 1 }, type: 'npc', displayMode: 'pog', disposition: 'hostile',
      hp: { current: 20, max: 20, temp: 0 }, showHpBar: false, visible: i % 3 !== 0, controlledBy: null, conditions: [], notes: '', initiative: null, statBlock: creatures(7)[i % 7]!.statBlock,
    }))),
  };
});

// ── Filling and emptying ──

const made = { users: [] as string[], campaigns: [] as string[] };
const stamped = <T extends { name: string; source: string }>(rows: T[]) => rows.map((r) => ({ ...r, id: randomUUID(), campaignId: null }));

export async function empty(): Promise<void> {
  const where = { campaignId: null, name: { startsWith: 'Sample ' } };
  await prisma.campaign.deleteMany({ where: { OR: [{ id: { in: made.campaigns } }, { name: { startsWith: 'Measured campaign' } }] } });
  await prisma.asset.deleteMany({ where: { filePath: { startsWith: 'measure/' } } });
  await prisma.featureMapping.deleteMany({ where: { owner: 'Sample Class' } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@measure.invalid' } } });
  await prisma.creatureTemplate.deleteMany({ where });
  await prisma.itemTemplate.deleteMany({ where });
  await prisma.spellTemplate.deleteMany({ where });
  await prisma.classTemplate.deleteMany({ where });
  await prisma.subclassTemplate.deleteMany({ where });
  await prisma.speciesTemplate.deleteMany({ where });
  await prisma.backgroundTemplate.deleteMany({ where });
  await prisma.featTemplate.deleteMany({ where });
  await prisma.librarySource.deleteMany({ where: { tag: { in: [...BOOKS, OFF] } } });
}

export interface Filled { dm: { id: string; email: string }; player: { id: string; email: string }; campaignId: string; largestMapId: string; shownMapId: string }

export async function fill(password: string, size: Size): Promise<Filled> {
  const passwordHash = await hashPassword(password);
  const user = async (who: string) => {
    const row = await prisma.user.create({ data: { email: `${who}@measure.invalid`, displayName: who, passwordHash, isApproved: true } });
    made.users.push(row.id);
    return row;
  };
  const [dm, player] = [await user('dm'), await user('player')];
  for (const tag of [...BOOKS, OFF].slice(0, size.sources)) await prisma.librarySource.create({ data: { tag, edition: '2014', name: `Book ${tag}` } });
  const campaign = await prisma.campaign.create({ data: { name: 'Measured campaign', ownerId: dm.id, gameSystem: SYSTEM, vibeSettings: {} } });
  made.campaigns.push(campaign.id);
  await prisma.campaignMembership.createMany({ data: [
    { userId: dm.id, campaignId: campaign.id, role: 'GM', characterIds: [] },
    { userId: player.id, campaignId: campaign.id, role: 'PLAYER', characterIds: [] },
  ] });
  if (size.sources > BOOKS.length) await prisma.campaignSource.create({ data: { campaignId: campaign.id, tag: OFF, allowed: false } });

  const assets = Array.from({ length: size.assets }, (_, n) => {
    const type = of(['TOKEN', 'MAP', 'TOKEN', 'MAP', 'TOKEN', 'TOKEN', 'MAP', 'TOKEN', 'TOKEN', 'AUDIO', 'TOKEN', 'MAP', 'TOKEN', 'TOKEN', 'MAP', 'TOKEN', 'TOKEN', 'AUDIO', 'TOKEN', 'DOCUMENT'] as const, n);
    const scope = type === 'TOKEN' ? of(['GLOBAL', 'CAMPAIGN'] as const, Math.floor(n / 20)) : 'CAMPAIGN' as const;
    return {
      id: randomUUID(), type, scope, uploadedById: dm.id, campaignId: scope === 'CAMPAIGN' ? campaign.id : null, filename: `measure-${n}.webp`, originalName: `measure-${n}.webp`, mimeType: 'image/webp', fileSize: 1000 + n,
      filePath: `measure/${n}.webp`, name: `Sample picture ${of(CREATURE_NOUNS, n)} ${pad(n)}`, tags: ['forest', of(['wolf', 'ogre'], n)], ...(type === 'DOCUMENT' && { picturesReadAt: new Date() }),
    };
  });
  await prisma.asset.createMany({ data: assets });
  const idsOf = (type: string) => assets.filter((a) => a.type === type).map((a) => a.id);

  // Some items are the campaign's own version of a server's, half of them hidden.
  const changed = Math.min(40, Math.floor(size.items / 10));
  const itemRows = stamped(items(size.items - changed));
  await prisma.itemTemplate.createMany({ data: itemRows });
  const own = itemRows.slice(0, changed).map(({ id, ...row }, n) => ({ ...row, id: randomUUID(), campaignId: campaign.id, baseItemId: id, hidden: n % 2 === 0 }));
  await prisma.itemTemplate.createMany({ data: own });
  await prisma.spellTemplate.createMany({ data: stamped(spells(size.spells)) });
  const creatureRows = stamped(creatures(size.creatures, idsOf('TOKEN')));
  for (let at = 0; at < creatureRows.length; at += 250) await prisma.creatureTemplate.createMany({ data: creatureRows.slice(at, at + 250) });
  await prisma.creatureFavorite.createMany({ data: creatureRows.slice(0, 15).map((c) => ({ campaignId: campaign.id, userId: dm.id, creatureId: c.id })) });
  const { classes, subclasses } = classRows(size);
  await prisma.classTemplate.createMany({ data: stamped(classes) as unknown as Prisma.ClassTemplateCreateManyInput[] });
  await prisma.subclassTemplate.createMany({ data: stamped(subclasses) as unknown as Prisma.SubclassTemplateCreateManyInput[] });
  const { species, backgrounds, feats } = options(size);
  await prisma.speciesTemplate.createMany({ data: stamped(species) as unknown as Prisma.SpeciesTemplateCreateManyInput[] });
  await prisma.backgroundTemplate.createMany({ data: stamped(backgrounds) as unknown as Prisma.BackgroundTemplateCreateManyInput[] });
  await prisma.featTemplate.createMany({ data: stamped(feats) as unknown as Prisma.FeatTemplateCreateManyInput[] });
  const rules = Object.values(SRD_FEATURES);
  await prisma.featureMapping.createMany({ data: Array.from({ length: size.mappings }, (_, n) => ({ kind: 'class', owner: 'Sample Class', name: `sample feature ${pad(n)}`, mapping: json(of(rules, n)) })) });

  for (let n = 0; n < 3; n++) {
    await prisma.character.create({ data: { name: `Sample Hero ${n}`, userId: player.id, campaignId: campaign.id, gameSystem: SYSTEM, data: sheet(own.slice(n, n + 30).map((i) => i.id)) } });
  }
  // The coordinator gave no number of saved tokens: 50 for each such campaign.
  await prisma.tokenTemplate.createMany({ data: creatures(size.savedTokens).map((c) => ({ name: c.name, type: 'npc', campaignId: campaign.id, statBlock: c.statBlock, notes: prose(3, 200), createdById: dm.id })) });

  const maps = scenes(size.scenes, idsOf('MAP')).map((m) => ({ ...m, campaignId: campaign.id }));
  for (let at = 0; at < maps.length; at += 50) await prisma.map.createMany({ data: maps.slice(at, at + 50) });
  const shownMap = maps[Math.floor(maps.length * 0.8)]!;
  await prisma.campaign.update({ where: { id: campaign.id }, data: { currentMapId: shownMap.id } });
  await prisma.personalNote.createMany({ data: Array.from({ length: size.notes }, (_, n) => ({
    userId: dm.id, campaignId: campaign.id, title: `Sample note ${pad(n)}`, content: prose(n, 3000), folder: n % 4 ? `Chapter ${n % 12}` : null, sortIndex: n, kind: n % 3 ? 'note' : 'lore', shared: n % 15 === 0, ...(n % 15 === 0 && { sharedAt: new Date() }),
  })) });
  await prisma.galleryPicture.createMany({ data: idsOf('MAP').slice(0, size.gallery).map((assetId, n) => ({ campaignId: campaign.id, assetId, name: `Sample view ${pad(n)}`, folder: `Chapter ${n % 8}`, shownToAll: n % 4 === 0 })) });
  const sounds = idsOf('AUDIO');
  for (let n = 0; n < size.playlists; n++) {
    await prisma.atmospherePlaylist.create({ data: { campaignId: campaign.id, name: `Sample list ${n}`, tracks: { create: Array.from({ length: 20 }, (_, position) => ({ position, assetId: of(sounds, n * 20 + position) })) } } });
  }
  await prisma.$executeRawUnsafe('ANALYZE');
  return { dm, player, campaignId: campaign.id, largestMapId: maps.at(-1)!.id, shownMapId: shownMap.id };
}
