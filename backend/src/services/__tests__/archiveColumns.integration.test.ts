// Added for Mistwarden on 2027-01-02.
/**
 * Every column of what a campaign archive and the copy of a scene carry arrives as it was. Each column of each table below is
 * given a value here that is not its default, or stands in STAYS with why it is left behind: a new column that is in neither
 * fails, and so does one the export, the import or the copy forgets.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { siegeTokenBody } from '../../utils/rules/siegeWeapons';
import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import request from 'supertest';
import sharp from 'sharp';
import { Prisma } from '@prisma/client';

import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prepareCampaignExport } from '../campaignExporter';
import { importCampaign } from '../campaignImporter';

jest.setTimeout(60_000);

type Row = Record<string, unknown>;

/** Left behind by both, or made anew. */
const OWN = { id: 'its own', campaignId: 'the new campaign', mapId: 'the new scene', createdAt: 'its own time', updatedAt: 'its own time', createdById: 'the importer' };
const PICTURE = 'points at the new copy of the file';
const SERVERS = { dmOnly: 'an administrator\'s mark, on the server\'s own rows' };
const STAYS: Record<string, Record<string, string>> = {
  Campaign: {
    ownerId: 'the importer', status: 'an imported campaign is in preparation', currentMapId: 'the first scene, by its new id', lastPlayedAt: 'never played here', rollHistoryClearedAt: 'no rolls come along',
    combatState: 'a fight stays with its table', combatChangedAt: 'with combatState', isPractice: 'set by the server alone', moodsSeeded: 'by whether the archive has moods',
    eventPrompts: 'names its table by a new id (services/eventPrompts.ts has its own test)',
    chase: 'a chase stays with its table, as a fight does',
    beforeFight: 'names characters of the other campaign; what happened at the table stays there',
  },
  Map: { imageUrl: PICTURE, baseLayerUrl: PICTURE, spiritLayerUrl: PICTURE, nightImageUrl: PICTURE, tokens: 'new ids (campaignImportFidelity.test.ts)', wallSegments: 'new ids (campaignImportGeometry.test.ts)', lights: 'new ids (campaignImportGeometry.test.ts)', annotations: 'read by nothing', travelFrom: 'names a scene by a new id (campaignArchiveTravel.test.ts)' },
  MapDrawing: { authorId: 'the importing DM, or nobody', pattern: 'not accepted yet', stamp: 'not accepted yet', layer: 'one value so far' },
  MapArea: { authorId: 'the importing DM, or nobody', followTokenId: 'tokens have new ids', concentrationOf: 'a character of the other campaign', casterCharacterId: 'a character of the other campaign', triggerDoorId: 'walls have new ids' },
  CreatureTemplate: { ...SERVERS, source: 'custom alone is exported', imageUrl: PICTURE },
  TokenTemplate: { imageUrl: PICTURE },
  SpellTemplate: { ...SERVERS, source: 'the campaign\'s own', castingTimeKind: 'read from castingTime' },
  ItemTemplate: { ...SERVERS, baseItemId: 'looked up by source and name', source: 'the campaign\'s own' },
  ClassTemplate: { ...SERVERS, icon: 'an administrator\'s, on the server\'s own rows' },
  SubclassTemplate: { ...SERVERS },
  SpeciesTemplate: { ...SERVERS, icon: 'an administrator\'s, on the server\'s own rows' },
  BackgroundTemplate: { ...SERVERS },
  FeatTemplate: { ...SERVERS, icon: 'an administrator\'s, on the server\'s own rows' },
  CampaignTable: {},
  AtmosphereMood: { ownerUserId: 'a user\'s own, not the campaign\'s', playlistId: 'the new playlist' },
  AtmospherePlaylist: { ownerUserId: 'a user\'s own, not the campaign\'s' },
};
/** What the copy of a scene does otherwise than an import: in place of STAYS.Map and STAYS.MapArea. */
const COPY_STAYS: Record<string, Record<string, string>> = {
  Map: { name: 'says it is a copy', sortIndex: 'after its source', pinnedAt: 'not pinned', tokens: 'new ids', annotations: 'read by nothing', travel: 'a journey stays with its map, but for its battleFeet (below)', travelFrom: 'leads back to none' },
  MapArea: { followTokenId: 'tokens have new ids' },
  MapDrawing: {},
};

const area = { anchorX: 120, anchorY: 130, angle: 0.5, animated: false };
const option = { source: 'custom:house', gameSystem: 'FIFTH_EDITION', description: 'Text', featureTexts: { Gift: 'A gift.' }, shorts: { Gift: 'short' } };

/** One row or more of each table, which together set every column that travels. */
const VALUES: Record<string, Row[]> = {
  Campaign: [{
    name: 'Columns', description: 'All of them', gameSystem: 'FIFTH_EDITION', vibeSettings: { enabled: false, periods: [{ name: 'dusk', hue: '#112233', audio: null, filter: 'brightness(0.9)' }] }, currentVibe: 'dusk',
    spiritLayerEnabled: true, spiritLayerStyle: 'shadow', spiritLayerTool: true, chatCooldownEnabled: true, chatCooldownSeconds: 9, showOlderMessages: true, endSessionAfterHours: 12, calendar: { day: 40, minute: 600 }, playersMayDraw: false, useCreatureSize: false,
    trackEncumbrance: true, playersMayUseAi: true, aiDraftsPerDay: 3, playersReadImportedTexts: true, playersSeeDefenses: true, playersSeeTargetNumbers: true, requireLevelUpApproval: true, inspirationAsPoints: true, inspirationEffect: 'both',
    edition: '2024', automation: { effects: 'manual' }, abilityMethods: ['roll'], advancement: 'xp', rules: { freeWeaponChanges: 2 }, optionalRules: { flanking: true }, contentPolicy: '2024-strict',
    sceneFolderOrder: ['Under town'], galleryFolderOrder: ['Clues'],
  }],
  Map: [{
    name: 'Cellar', width: 20, height: 16, gridSize: 50, gridOffsetX: 4, gridOffsetY: 6, pictureWidth: 990, pictureHeight: 790, feetPerSquare: 10, diagonalRule: 'alternating', snapTokens: false, drawnBackground: '#ddccaa',
    gridColor: '#223344', gridOpacity: 0.8, gridLineWidth: 3, gridLinesHidden: true, folder: 'Under town', sortIndex: 3, pinnedAt: new Date('2026-12-01T10:00:00Z'), fogData: { fogCols: 20, fogRows: 16, cellPx: 50, revealed: Array.from({ length: 320 }, (_, i) => i % 3 === 0) },
    lightingEnabled: true, fogEnabled: true, globalIllumination: true, explorationEnabled: true, difficultCells: [{ x: 2, y: 2 }], sceneConditions: [{ id: 'damp', label: 'Damp', shown: true, effects: ['rangedDisadvantage'] }],
    weather: { kind: 'storm', wind: 0.9, direction: 45, density: 0.8 }, shelteredAreas: [{ id: 'roof', x: 10, y: 10, width: 100, height: 60 }],
  // A hex grid always snaps, and a template is never pinned.
  }, { name: 'Wilds', width: 10, height: 10, gridSize: 50, gridType: 'hexFlat', isTemplate: true },
  { name: 'Roads', width: 10, height: 10, gridSize: 50, feetPerSquare: 31680, travel: { trail: [{ x: 1, y: 1 }], stop: null, canTakeBack: false, battleFeet: 10 } }],
  MapDrawing: [
    { kind: 'rect', audience: 'GM', color: '#aa0000', fillColor: '#00aa00', width: 7, rotation: 30, sortKey: 2, points: [[10, 10], [90, 90]] },
    { kind: 'text', audience: 'ALL', color: '#aa0000', width: 7, sortKey: 3, points: [[40, 40]], text: 'Here' },
  ],
  MapArea: [
    { ...area, label: 'wall', audience: 'GM', shape: 'line', sizeFt: 60, widthFt: 5, exact: true, element: 'fire', spellId: 'a-spell', remainingRounds: 9, effect: 'damage', damage: '2d6', damageType: 'fire', damageWhen: 'turnEnd', saveAbility: 'dex', saveDc: 14, condition: 'restrained', conditionLasts: 'save', conditionRounds: 3, conditionSave: 'str', blocksSight: true, blocksMovement: true, difficultTerrain: true, movementCost: 4 },
    { ...area, label: 'trap', shape: 'cube', sizeFt: 5, kind: 'trigger', triggerFiresOn: 'kind', triggerCreatureType: 'undead', onceOnly: false, hiddenFromPlayers: true, triggerOn: 'manual', damage: '1d6', damageType: 'piercing', damageOnSave: 'half', extraDamage: '1d4', extraDamageType: 'poison', extraDamageOnSave: 'none', detectDc: 15, disableDc: 13, magical: true, dispelDc: 14, disabled: true, attack: { bonus: 5, count: 1, targets: 'trigger' }, conditionAlways: 'prone', escapeDc: 12, escapeAbility: 'dex', turnOrder: { initiative: 12, actions: 2 } },
    { ...area, label: 'pit', shape: 'cube', sizeFt: 10, kind: 'trigger', fallFt: 20 },
    { ...area, label: 'glyph', shape: 'sphere', sizeFt: 5, kind: 'trigger', burstFt: 20, storedSpellId: 'stored', storedSpellName: 'Bane', storedSpellLevel: 5, glyphSlotLevel: 5 },
  ],
  CreatureTemplate: [{ name: 'Bell Ghoul', gameSystem: 'FIFTH_EDITION', challengeRating: '1', creatureType: 'Medium undead', alignment: 'chaotic evil', statBlock: { ac: 12, hp: { current: 22, max: 22 }, speed: '30 ft.', abilities: { str: 12, dex: 14, con: 12, int: 4, wis: 10, cha: 6 } }, size: { width: 2, height: 2 }, disposition: 'neutral', displayMode: 'top-down' }],
  TokenTemplate: [{ name: 'Guard', type: 'object', disposition: 'neutral', displayMode: 'top-down', size: { width: 2, height: 1 }, notes: 'Sleeps', hp: { current: 9, max: 11, temp: 1 }, showHpBar: true, statBlock: { ac: 12, hp: { current: 22, max: 22 }, speed: '30 ft.', abilities: { str: 12, dex: 14, con: 12, int: 4, wis: 10, cha: 6 } }, sightRadius: 60, object: { substance: 'wood', sturdiness: 'resilient', ac: 14 }, siege: { ...siegeTokenBody('ballista').siege, done: 1 } }],
  SpellTemplate: [{
    name: 'Bell Toll', gameSystem: 'FIFTH_EDITION', level: 2, school: 'Necromancy', castingTime: '1 bonus action', range: '60 feet', components: 'V', duration: '1 minute', concentration: true, ritual: true, description: 'It tolls.', area: { shape: 'sphere', sizeFt: 20 }, element: 'necrotic',
    damage: '2d8', saveAbility: 'wisdom', attackType: 'ranged', higherLevel: 'More.', healing: '1d4', projectiles: 3, projectilesPerSlot: 1, delayedDamage: '1d6', missEffect: 'half', hpPool: '5d8', noCastDamage: true, damageAddsUp: true, scaledDamage: 'all', saveEffect: 'none', classes: ['Cleric'],
  }],
  ItemTemplate: [{
    name: 'Bell Clapper', gameSystem: 'FIFTH_EDITION', kind: 'weapon', subtype: 'Martial', rarity: 'rare', requiresAttunement: true, attunementNote: 'by a cleric', costCp: 1500, weightLb: 4, damage: '1d8 bludgeoning', properties: ['Versatile (1d10)'], armorClass: '14', strengthReq: 13, bonus: 1, stealthDisadvantage: true,
    effects: [{ name: 'Toll', source: { kind: 'item', name: 'Bell Clapper' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }], material: 'mithral', weaponCategory: 'martial', weaponRange: 'melee', rangeNormal: 20, rangeLong: 60, damageDice: '1d8', damageType: 'bludgeoning', hands: 'versatile', versatileDie: '1d10', armorCategory: 'medium', baseAc: 14, shieldAc: 2, description: 'Heavy.', hidden: true,
  }],
  ClassTemplate: [{ ...option, name: 'Bellringer', progression: { hitDie: 8, savingThrows: ['wisdom'], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })) } }],
  SubclassTemplate: [{ ...option, name: 'Order of the Rope', className: 'Bellringer', progression: { features: [] } }],
  SpeciesTemplate: [{ ...option, name: 'Bellfolk', data: { size: 'Medium', speed: 30, skills: [], traits: [], languages: [], subspecies: [], proficiencies: [], abilityBonuses: [] } }],
  BackgroundTemplate: [{ ...option, name: 'Sexton', data: { skills: ['History'], tools: [], languages: [], equipment: [] } }],
  FeatTemplate: [{ ...option, name: 'Loud', data: { prerequisite: 'None' } }],
  CampaignTable: [{ name: 'Rumours', die: '1d4', rows: [{ from: 1, to: 4, text: 'A bell' }] }],
  AtmosphereMood: [{ name: 'Gale', hue: '#335577', effect: 'rain', position: 0 }],
  AtmospherePlaylist: [{ name: 'Rainy', shuffle: true }],
};

const TABLES = Object.keys(VALUES);
/** Tables of a campaign that an archive does not carry, or that have a test of their own. */
const PEOPLE = 'the players and what is theirs stay with their server';
const PLAY = 'what happened at the table stays there';
const LEFT_TABLES: Record<string, string> = {
  CampaignMembership: PEOPLE, CampaignInvitation: PEOPLE, CampaignInviteLink: PEOPLE, CampaignRemoval: PEOPLE, Character: PEOPLE, CharacterStandIn: PEOPLE, DiceMacro: PEOPLE, CreatureFavorite: PEOPLE, AiDraft: PEOPLE, ItemSecret: 'with the characters',
  Session: PLAY, Message: PLAY, DiceRoll: PLAY, CombatEvent: PLAY, AppliedChange: PLAY, TriggerCard: PLAY, DeathSaveProposal: PLAY, ActiveEffect: PLAY, TimeClock: PLAY, TravelWalk: PLAY, SystemLog: 'the server\'s own log',
  PersonalNote: 'the exporter\'s own alone (campaignArchiveNotes.test.ts)', CampaignDocument: 'no document goes along (campaignArchiveDocuments.test.ts)', GalleryPicture: 'what was shown to whom stays with the players', Asset: 'the files the archive uses, with their details (campaignImportFidelity.test.ts)',
  CampaignSource: 'by its tag (campaignArchiveSources.test.ts)', CampaignShownEntry: 'by the entry\'s name (campaignArchiveSources.test.ts)',
};
const table = (name: string) => (prisma as unknown as Record<string, { create(a: object): Promise<Row>; findMany(a: object): Promise<Row[]> }>)[name.charAt(0).toLowerCase() + name.slice(1)];
const columnsOf = (name: string): string[] => Prisma.dmmf.datamodel.models.find((m) => m.name === name)!.fields.filter((f) => f.kind !== 'object').map((f) => f.name);
const stored = async (name: string, where: object): Promise<Row[]> => table(name).findMany({ where, omit: Object.fromEntries(columnsOf(name).map((c) => [c, false])) });
const label = (row: Row) => `${String(row.name ?? '')}|${String(row.label ?? '')}|${String(row.kind ?? '')}`;

/** The columns of `after` that are not what `before` holds, row by row, but for those in `stays`. */
function lost(name: string, before: Row[], after: Row[], stays: Record<string, string>): string[] {
  const found: string[] = [];
  for (const row of before) {
    const twin = after.length === 1 && before.length === 1 ? after[0] : after.find((r) => label(r) === label(row));
    if (!twin) { found.push(`${name} ${label(row)}: the row is gone`); continue; }
    for (const column of columnsOf(name)) {
      if (column in stays || column in OWN) continue;
      if (!isDeepStrictEqual(row[column], twin[column])) found.push(`${name}.${column}: ${JSON.stringify(row[column])} -> ${JSON.stringify(twin[column])}`);
    }
  }
  return found;
}

const files = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-columns-'));
let userId: string, campaignId: string, mapId: string, agent: ReturnType<typeof request.agent>;
const before: Record<string, Row[]> = {};
const campaigns: string[] = [];

beforeAll(async () => {
  const user = await createTestUser();
  userId = user.id;
  agent = request.agent(createTestApp());
  await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD });
  campaignId = (await table('Campaign').create({ data: { ...VALUES.Campaign[0], ownerId: userId, moodsSeeded: true } })).id as string;
  campaigns.push(campaignId);
  await prisma.campaignMembership.create({ data: { userId, campaignId, role: 'GM', characterIds: [] } });
  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#553344' } }).png().toBuffer();
  const uploaded = await agent.post('/api/assets/upload').field('type', 'MAP').field('scope', 'CAMPAIGN').field('campaignId', campaignId).attach('file', png, { filename: 'cellar.png' });
  expect(uploaded.status).toBe(201);
  const imageUrl = `/api/assets/maps/${uploaded.body.asset.id}`;
  mapId = (await table('Map').create({ data: { ...VALUES.Map[0], campaignId, imageUrl, baseLayerUrl: imageUrl, spiritLayerUrl: imageUrl, nightImageUrl: imageUrl, tokens: [], annotations: [] } })).id as string;
  for (const row of VALUES.Map.slice(1)) await table('Map').create({ data: { ...row, campaignId, imageUrl, baseLayerUrl: imageUrl, tokens: [], annotations: [] } });
  for (const name of TABLES.filter((t) => t !== 'Campaign' && t !== 'Map')) {
    const owner = name.startsWith('Map') ? { mapId, authorId: null } : { campaignId };
    for (const row of VALUES[name]) await table(name).create({ data: { ...row, ...owner } });
  }
  for (const name of TABLES) before[name] = await stored(name, name === 'Campaign' ? { id: campaignId } : name.startsWith('Map') && name !== 'Map' ? { mapId } : { campaignId });
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: userId } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers([userId]);
  fs.rmSync(files, { recursive: true, force: true });
});

it.each(TABLES)('%s: each column has a value here, or a reason to stay behind', (name) => {
  const set = new Set(VALUES[name].flatMap((row) => Object.keys(row)));
  expect(columnsOf(name).filter((c) => !set.has(c) && !(c in OWN) && !(c in STAYS[name]))).toEqual([]);
  expect(Object.keys(STAYS[name]).filter((c) => !columnsOf(name).includes(c))).toEqual([]);
});

it('every table a campaign owns is carried, or left behind for a reason', () => {
  const owned = Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'campaignId')).map((m) => m.name);
  expect(owned.filter((name) => !TABLES.includes(name) && !(name in LEFT_TABLES))).toEqual([]);
});

it('a campaign archive carries every column there and back', async () => {
  const file = path.join(files, `${randomUUID()}.mistwarden`);
  await (await prepareCampaignExport(campaignId, { userId, isAdmin: false }, { includeAudio: true })).writeTo(fs.createWriteStream(file));
  const result = await importCampaign(file, userId);
  campaigns.push(result.campaignId);
  expect({ warnings: result.warnings, skipped: result.skipped }).toEqual({ warnings: [], skipped: [] });
  const [map] = await stored('Map', { campaignId: result.campaignId, name: 'Cellar' });
  const found: string[] = [];
  for (const name of TABLES) {
    const after = await stored(name, name === 'Campaign' ? { id: result.campaignId } : name.startsWith('Map') && name !== 'Map' ? { mapId: map.id } : { campaignId: result.campaignId });
    found.push(...lost(name, before[name], after, STAYS[name]));
  }
  expect(found).toEqual([]);
  for (const picture of ['imageUrl', 'baseLayerUrl', 'spiritLayerUrl', 'nightImageUrl']) expect(map[picture]).toMatch(/^\/api\/assets\/maps\//);
});

it('the copy of a scene has every column of it', async () => {
  const made = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
  expect(made.status).toBe(201);
  const copy = made.body.map.id as string;
  const found: string[] = [];
  for (const name of Object.keys(COPY_STAYS)) found.push(...lost(name, name === 'Map' ? before.Map.filter((m) => m.id === mapId) : before[name], await stored(name, name === 'Map' ? { id: copy } : { mapId: copy }), COPY_STAYS[name]));
  expect(found).toEqual([]);
});

it('the copy of a travel map begins no journey, and still knows the feet its tokens\' sizes count in', async () => {
  const roads = before.Map.find((m) => m.name === 'Roads')!;
  const made = await agent.post(`/api/campaigns/${campaignId}/maps/${String(roads.id)}/duplicate`).send({});
  expect(made.status).toBe(201);
  expect((await stored('Map', { id: made.body.map.id }))[0].travel).toEqual({ trail: [], battleFeet: 10 });
});

describe('a battle map of 10 feet a square that became a travel map', () => {
  const token = {
    id: 'ogre', name: 'Ogre', imageUrl: '', position: { x: 4, y: 4 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, type: 'npc', disposition: 'hostile',
    sightRadius: 6, light: { brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true },
  };
  /** What counts in squares, in the order size, sight, light. */
  const inSquares = async (id: string) => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id }, select: { tokens: true } });
    const ogre = (tokens as unknown as Array<typeof token>).find((t) => t.name === 'Ogre')!;
    return [ogre.size.width, ogre.size.height, ogre.sightRadius, ogre.light.brightRadius, ogre.light.dimRadius];
  };
  const makeIt = async (campaign: string, id: string, feetPerSquare: number) => expect((await agent.put(`/api/campaigns/${campaign}/maps/${id}`).send({ feetPerSquare })).status).toBe(200);

  it('and a battle map of 5 feet again has its sizes, senses and lights right: itself, its copy and its import', async () => {
    const { imageUrl } = before.Map.find((m) => m.id === mapId)!;
    const made = await prisma.map.create({ data: { name: 'Pass', campaignId, width: 20, height: 20, gridSize: 50, feetPerSquare: 10, imageUrl: imageUrl as string, baseLayerUrl: imageUrl as string, tokens: [token], annotations: [] } });
    await makeIt(campaignId, made.id, 31680);
    const copied = await agent.post(`/api/campaigns/${campaignId}/maps/${made.id}/duplicate`).send({});
    expect(copied.status).toBe(201);
    const file = path.join(files, 'pass.mistwarden');
    await (await prepareCampaignExport(campaignId, { userId, isAdmin: false })).writeTo(fs.createWriteStream(file));
    const imported = (await importCampaign(file, userId)).campaignId;
    campaigns.push(imported);
    const arrived = await prisma.map.findFirstOrThrow({ where: { campaignId: imported, name: 'Pass' } });
    for (const [where, id] of [[campaignId, made.id], [campaignId, copied.body.map.id as string], [imported, arrived.id]] as const) {
      await makeIt(where, id, 5);
      expect(await inSquares(id)).toEqual([2, 2, 12, 4, 8]);
    }
  });
});
