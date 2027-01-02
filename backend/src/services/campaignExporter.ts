// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
// Modified for Mistwarden on 2026-11-24: archives name Mistwarden and its version.
/**
 * Campaign Export Service
 * Builds a .mistwarden ZIP archive containing all campaign data:
 * maps, tokens, creatures (custom only), token templates, and asset files.
 *
 * The archive is written to the response as it is made, never held whole:
 * a campaign's pictures can be hundreds of megabytes, in a backend that has
 * a few hundred for every table. Before anything is sent, the files it
 * would hold are added up and an archive over the import limit is refused,
 * since no server on the defaults could take it back.
 *
 * Security: strips all user IDs, server-specific paths, and internal references.
 */

import type { Writable } from 'stream';
import type { Asset, AssetType } from '@prisma/client';
import path from 'path';
import fs from 'fs';
import { mapRef, travelForArchive, travelFromForArchive } from './travelArchive';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { writeZipTo, type ZipEntrySource } from '../utils/zipWriter';
import { storedFilePath } from '../utils/storedPath';
import { getCampaignArchiveSizeLimit, megabytes } from '../utils/campaignArchiveSize';
import { readTokens, readJsonObject } from '../utils/prisma-json';
import { cardFramingOf, type CardFraming } from '../validators/assetFraming';
import { extractAssetId } from '../utils/asset-urls';
import { vibePeriodAudioAssetId } from '../utils/vibeAudio';
import { canReadAsset } from './permissions';
import { assetIdsNamedIn } from './sharedDocumentPictures';
import { IMPORT_LIMITS } from '../validators/campaignImport';
import { MAX_EXTENSION_LENGTH, MAX_ORIGINAL_NAME_LENGTH, shortenFileName } from '../validators/assets';
import { DRAWING_ORDER, campaignGmId, drawingForArchive } from './mapDrawings';
import { areaForArchive } from './mapAreas';
import { lightsOfEffects } from './stateLights';
import { libraryChoicesForArchive } from './librarySources';
import { MAX_TABLES } from '../validators/randomTables';
import { withoutSizes } from './effectSize';
import { withoutAway } from './planes';
import { backFromCreature } from './creatureCombat';

// ── Exported types ──────────────────────────────────────────────────────────

export interface ExportOptions {
  includeAudio?: boolean;
  includeTokens?: boolean;
  /** The exporter's own notes. */
  includeNotes?: boolean;
}

/** Who is exporting: only assets they may read go into the archive. */
export interface ExportViewer {
  userId: string;
  isAdmin: boolean;
}

/** An export checked and ready to write. */
export interface PreparedExport {
  filename: string;
  /** Write the archive to `out`, resolving once all of it has been written. */
  writeTo(out: Writable): Promise<void>;
}

/** The export would make an archive larger than this server takes. */
/** A count as the app writes it (frontend utils/format.ts, formatCount). */
const counted = (n: number): string => (n < 10_000 ? String(n) : n.toLocaleString('de-DE'));

/** What a data file of the archive holds, in words. */
function dataFileLabel(name: string): string {
  if (name.startsWith('maps/')) return 'map data';
  if (name.startsWith('creatures/')) return 'creatures';
  if (name.startsWith('token-templates/')) return 'saved tokens';
  if (name.startsWith('spells/')) return 'spells';
  if (name.startsWith('items/')) return 'items';
  if (name.startsWith('classes/')) return 'classes';
  if (name.startsWith('character-options/')) return 'character options';
  if (name.startsWith('notes/')) return 'notes';
  if (name.startsWith('assets/')) return 'picture and sound list';
  return 'settings';
}

export class ExportTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExportTooLargeError';
  }
}

/** What one file of notes holds at most before the next is begun: well inside what an import reads, as one full-length note is. */
const NOTES_FILE_CHARS = 2_000_000;

/**
 * Bytes a ZIP spends on each entry besides its content: two headers and a
 * data descriptor, with the name in both headers. Generous for any name this
 * exporter writes.
 */
const ZIP_BYTES_PER_ENTRY = 256;

// ── Asset reference extractor ───────────────────────────────────────────────

/** What the Asset Library shows of an asset: its own name, description and tags, and a token picture's framing. */
interface AssetDetails {
  name: string;
  description: string | null;
  tags: string[];
  focusX: number;
  focusY: number;
  zoom: number;
  cardFraming?: CardFraming;
}

/**
 * An asset going into the archive: its file, and what the asset manifest says
 * of it. Only the campaign's own assets, and the exporter's own personal
 * ones, carry their details: a picture of another member's own library that
 * the campaign uses goes as its file alone, since an archive is shared off
 * the server, and what its uploader wrote about it is theirs.
 */
interface ArchivedAsset {
  filePath: string;
  mimeType: string;
  originalName: string;
  type: AssetType;
  fileSize: number;
  details: AssetDetails | null;
}

/**
 * The files of these assets, by id: those the exporting user may read, still
 * on disk. An archive is a way of reading every file in it, so what goes in
 * follows the same read rule as the asset routes: a campaign could otherwise
 * name another user's private file and export it. Read in one go, since a
 * campaign names thousands. `runsIt`: the viewer is this campaign's GM, who
 * may read all its own assets (canReadAsset's rule, asked once).
 */
async function assetFiles(ids: string[], viewer: ExportViewer, campaignId: string, runsIt: boolean): Promise<Map<string, ArchivedAsset>> {
  const readable: Asset[] = [];
  for (const asset of await prisma.asset.findMany({ where: { id: { in: ids } } })) {
    if ((runsIt && asset.scope === 'CAMPAIGN' && asset.campaignId === campaignId) || (await canReadAsset(asset, viewer.userId, viewer.isAdmin))) readable.push(asset);
  }
  const files = await Promise.all(readable.map(async (asset): Promise<[string, ArchivedAsset] | null> => {
    // asset.filePath is stored as a relative path from the project root (e.g. "uploads/maps/...")
    const fullPath = storedFilePath(asset.filePath);
    if (!(await fs.promises.access(fullPath).then(() => true, () => false))) {
      logger.warn('Asset file not found on disk', { assetId: asset.id, filePath: asset.filePath, resolvedPath: fullPath });
      return null;
    }
    return [asset.id, {
      filePath: fullPath,
      mimeType: asset.mimeType,
      originalName: asset.originalName,
      type: asset.type,
      fileSize: asset.fileSize,
      details: (asset.scope === 'CAMPAIGN' && asset.campaignId === campaignId) || (asset.scope === 'USER' && asset.uploadedById === viewer.userId)
        ? { name: asset.name, description: asset.description, tags: asset.tags, focusX: asset.focusX, focusY: asset.focusY, zoom: asset.zoom, cardFraming: cardFramingOf(asset.cardFraming) ?? undefined }
        : null,
    }];
  }));
  return new Map(files.filter((f) => f !== null));
}

// ── Export service ───────────────────────────────────────────────────────────

export async function prepareCampaignExport(
  campaignId: string,
  viewer: ExportViewer,
  options: ExportOptions = {}
): Promise<PreparedExport> {
  const { includeAudio = false, includeTokens = true, includeNotes = true } = options;

  // 1. Fetch campaign with all related data
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    // Every read leaves the folder orders and the event prompts out (config/prismaClient.ts); the archive carries them.
    omit: { sceneFolderOrder: false, galleryFolderOrder: false, eventPrompts: false },
    include: {
      // Oldest first, so an import makes them in the order they were made
      // and its Map Library lists them as this one does.
      maps: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { drawings: { orderBy: [...DRAWING_ORDER] }, areas: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
      },
      creatureTemplates: { where: { source: 'custom' } },
      tokenTemplates: true,
      // The campaign's own; the SRD's and the instance's have no campaign.
      spellTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
      // Likewise its own classes and subclasses (Mistwarden, 2026-12-06).
      classTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
      subclassTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
      // And its own species, backgrounds and feats (Mistwarden, 2026-12-06, stage 3).
      speciesTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
      backgroundTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
      featTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }] },
      // The campaign's own items, hidden ones and overrides included; the instance's have no campaign.
      itemTemplates: { orderBy: [{ name: 'asc' }, { id: 'asc' }], include: { baseItem: { select: { source: true, name: true } } } },
      // The atmosphere's playlists, oldest first, each track with its name so an import without the files can say which.
      playlists: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: { tracks: { orderBy: [{ position: 'asc' }, { id: 'asc' }], include: { asset: { select: { name: true } } } } },
      },
      moods: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] },
      tables: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    },
  });

  if (!campaign) throw new Error('Campaign not found');
  // The campaign's GM, by whom each drawing's share of its map's markup
  // layer is written (drawingShare).
  const gmId = await campaignGmId(prisma, campaignId);

  // 2. The exporter's own notes (Mistwarden, 2027-01-01), with the pictures and sounds their text shows. Nobody else's: a
  // note is its author's alone, and lore another member shared is theirs.
  // shortcut: every text in memory at once; write them a file at a time if a campaign's notes ever come near their limit.
  const author = { campaignId, userId: viewer.userId };
  const notes = !includeNotes ? [] : await prisma.personalNote.findMany({
    where: author,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { title: true, content: true, kind: true, shared: true, folder: true, sortIndex: true, createdAt: true, updatedAt: true },
  });

  // Every scene's tokens. As themselves: effects are not exported, so neither is a form, a size or another plane they gave.
  const stored = includeTokens ? campaign.maps.map((map) => withoutAway(readTokens(map.tokens))) : [];
  const unsized = await withoutSizes(prisma, campaignId, stored.flat());
  const tokensOf = stored.map((list, i) => list.reduce((own, t) => backFromCreature(own, t.id, campaign.maps[i]), unsized.splice(0, list.length)));
  const trackIds = includeAudio ? [...atmosphereTrackIds(campaign.vibeSettings), ...campaign.playlists.flatMap((p) => p.tracks.map((t) => t.assetId))] : [];

  // 2a. Collect all asset IDs we need to include
  const files = await assetFiles([...new Set([
    ...trackIds,
    ...campaign.maps.flatMap((m) => [m.imageUrl, m.baseLayerUrl, m.spiritLayerUrl, m.nightImageUrl]),
    ...[...tokensOf.flat(), ...campaign.creatureTemplates, ...campaign.tokenTemplates].map((t) => t.imageUrl),
    ...notes.flatMap((n) => [...assetIdsNamedIn(n.content)]),
  ].flatMap((url) => extractAssetId(url) ?? []))], viewer, campaignId, gmId === viewer.userId);
  const assetIds = new Set<string>();
  const assetMap: Map<string, ArchivedAsset> = new Map();

  /**
   * Register an asset for inclusion. Returns the UUID reference key. With
   * `onlyTypes`, an asset of any other type is left out.
   */
  function registerAsset(url: string | null | undefined, ...onlyTypes: AssetType[]): string | null {
    const id = extractAssetId(url);
    if (!id) return null;
    if (!assetMap.has(id)) {
      const resolved = files.get(id);
      if (resolved && (onlyTypes.length === 0 || onlyTypes.includes(resolved.type))) {
        // Skip audio files unless explicitly included
        if (resolved.type === 'AUDIO' && !includeAudio) return null;
        assetIds.add(id);
        assetMap.set(id, resolved);
      }
    }
    return assetIds.has(id) ? id : null;
  }

  // 2b. Sound is used only by the atmosphere: each period's track and the
  // ambient one. Their ids stay in the campaign settings as they are, and
  // the importer points them at its copies of the files.
  for (const id of trackIds) registerAsset(id, 'AUDIO');

  // 3. Build map data and register map assets
  const mapDataArray: Array<Record<string, unknown>> = [];
  const effectLights = await lightsOfEffects(prisma, campaignId);
  let totalTokenCount = 0;

  // A scene another map names goes by its file in the archive, as ids mean nothing where it is imported.
  const fileOf = new Map(campaign.maps.map((map, i) => [map.id, mapRef(i)]));
  for (const [i, map] of campaign.maps.entries()) {
    const imageRef = registerAsset(map.imageUrl);
    const baseLayerRef = registerAsset(map.baseLayerUrl);
    const spiritLayerRef = map.spiritLayerUrl ? registerAsset(map.spiritLayerUrl) : null;
    const nightPictureRef = map.nightImageUrl ? registerAsset(map.nightImageUrl) : null;

    // Register token image assets
    const tokens = tokensOf[i] ?? [];
    for (const token of tokens) {
      if (token.imageUrl) {
        const tokenAssetRef = registerAsset(token.imageUrl);
        if (tokenAssetRef) token.imageUrl = tokenAssetRef;
      }
      // Strip server-specific fields
      delete token.characterId;
      delete token.controlledBy;
      // User ids, like the controller: a campaign imported anywhere has none of these players.
      delete token.revealedTo;
      // The importer gives every token a new id, so a rider would name nothing.
      delete token.mountedOn;
      delete token.mountActs;
      if (token.sceneId) token.sceneId = fileOf.get(token.sceneId) ?? null;
    }
    totalTokenCount += tokens.length;

    mapDataArray.push({
      name: map.name,
      imageAssetRef: imageRef || baseLayerRef,
      spiritLayerAssetRef: spiritLayerRef,
      nightPictureAssetRef: nightPictureRef,
      width: map.width,
      height: map.height,
      gridSize: map.gridSize,
      gridType: map.gridType,
      gridOffsetX: map.gridOffsetX,
      gridOffsetY: map.gridOffsetY,
      pictureWidth: map.pictureWidth,
      pictureHeight: map.pictureHeight,
      feetPerSquare: map.feetPerSquare,
      diagonalRule: map.diagonalRule,
      snapTokens: map.snapTokens,
      drawnBackground: map.drawnBackground,
      gridColor: map.gridColor,
      gridOpacity: map.gridOpacity,
      gridLineWidth: map.gridLineWidth,
      gridLinesHidden: map.gridLinesHidden,
      isTemplate: map.isTemplate,
      folder: map.folder,
      sortIndex: map.sortIndex,
      pinnedAt: map.pinnedAt?.toISOString() ?? null,
      tokens,
      // Empty: releases up to 1.5.4 store an archive's annotations and send
      // them to every member of the campaign, so a drawing for the GM alone
      // must not be here. They drop a key they do not know, such as
      // `drawings`. Map.annotations, which nothing reads, is not written.
      annotations: [],
      // The map's drawings, in drawing order and without their authors, each
      // with the share of the markup layer it counts to.
      drawings: map.drawings.map((row) => drawingForArchive(row, gmId)),
      // Its spell areas, oldest first, without their authors, each with its share; not the lights of effects, which stay behind.
      areas: map.areas.filter((row) => !effectLights.has(row.id)).map((row) => areaForArchive(row, gmId)),
      wallSegments: map.wallSegments || [],
      fogData: map.fogData || null,
      lightingEnabled: map.lightingEnabled,
      fogEnabled: map.fogEnabled,
      globalIllumination: map.globalIllumination,
      explorationEnabled: map.explorationEnabled,
      difficultCells: map.difficultCells || [],
      sceneConditions: map.sceneConditions || [],
      weather: map.weather,
      shelteredAreas: map.shelteredAreas,
      travel: travelForArchive(map.travel, fileOf),
      travelFrom: travelFromForArchive(map.travelFrom, fileOf),
      lights: map.lights || [],
    });
  }

  // 4. Build creatures data (custom only, SRD excluded)
  const creaturesData: Array<Record<string, unknown>> = [];
  for (const creature of campaign.creatureTemplates) {
    const imageRef = creature.imageUrl ? registerAsset(creature.imageUrl) : null;
    creaturesData.push({
      name: creature.name,
      gameSystem: creature.gameSystem,
      challengeRating: creature.challengeRating,
      creatureType: creature.creatureType,
      alignment: creature.alignment,
      imageAssetRef: imageRef,
      statBlock: creature.statBlock,
      size: creature.size,
      disposition: creature.disposition,
      displayMode: creature.displayMode,
    });
  }

  // 5. Build token templates data
  const tokenTemplatesData: Array<Record<string, unknown>> = [];
  for (const template of campaign.tokenTemplates) {
    const imageRef = template.imageUrl ? registerAsset(template.imageUrl) : null;
    tokenTemplatesData.push({
      name: template.name,
      imageAssetRef: imageRef,
      type: template.type,
      disposition: template.disposition,
      displayMode: template.displayMode,
      size: template.size,
      notes: template.notes,
      hp: template.hp,
      showHpBar: template.showHpBar,
      statBlock: template.statBlock,
      sightRadius: template.sightRadius,
      object: template.object,
      siege: template.siege,
    });
  }

  // 5b. The campaign's own spells, as the Spell Library takes them
  const spellsData = campaign.spellTemplates.map((spell) => ({
    name: spell.name,
    gameSystem: spell.gameSystem,
    level: spell.level,
    school: spell.school,
    castingTime: spell.castingTime,
    range: spell.range,
    components: spell.components,
    duration: spell.duration,
    concentration: spell.concentration,
    ritual: spell.ritual,
    description: spell.description,
    area: spell.area,
    element: spell.element,
    damage: spell.damage,
    saveAbility: spell.saveAbility,
    attackType: spell.attackType,
    higherLevel: spell.higherLevel,
    healing: spell.healing,
    projectiles: spell.projectiles,
    projectilesPerSlot: spell.projectilesPerSlot,
    delayedDamage: spell.delayedDamage,
    missEffect: spell.missEffect,
    hpPool: spell.hpPool,
    noCastDamage: spell.noCastDamage,
    damageAddsUp: spell.damageAddsUp,
    scaledDamage: spell.scaledDamage,
    saveEffect: spell.saveEffect,
    classes: spell.classes,
  }));

  // 5b'. The campaign's own classes and subclasses, as the class library takes
  // them, each with its source, so an imported book's texts stay the GM's.
  const classesData = campaign.classTemplates.map((c) => ({
    name: c.name, source: c.source, gameSystem: c.gameSystem, description: c.description, progression: c.progression, featureTexts: c.featureTexts, shorts: c.shorts,
  }));
  const subclassesData = campaign.subclassTemplates.map((c) => ({
    name: c.name, className: c.className, source: c.source, gameSystem: c.gameSystem, description: c.description, progression: c.progression, featureTexts: c.featureTexts, shorts: c.shorts,
  }));

  // 5b''. Its own species, backgrounds and feats, likewise with their sources.
  const optionRows = (rows: Array<{ name: string; source: string; gameSystem: unknown; description: string; data: unknown; featureTexts: unknown; shorts: unknown }>) =>
    rows.map((o) => ({ name: o.name, source: o.source, gameSystem: o.gameSystem, description: o.description, data: o.data, featureTexts: o.featureTexts, shorts: o.shorts }));
  const optionFiles = [
    ['character-options/species.json', optionRows(campaign.speciesTemplates), 'species'],
    ['character-options/backgrounds.json', optionRows(campaign.backgroundTemplates), 'backgrounds'],
    ['character-options/feats.json', optionRows(campaign.featTemplates), 'feats'],
  ] as const;

  // The DM's random tables (Mistwarden, 2026-12-25). The id is only for rows
  // to name each other by; an import makes new ones.
  const tablesData = campaign.tables.map((t) => ({ id: t.id, name: t.name, die: t.die, rows: t.rows }));

  // 5c. The campaign's own items, as the Item Library takes them. An override
  // names its instance item by source and name, which an import on another
  // server looks for; ids would mean nothing there.
  const itemsData = campaign.itemTemplates.map((item) => ({
    name: item.name,
    source: item.source,
    gameSystem: item.gameSystem,
    kind: item.kind,
    subtype: item.subtype,
    rarity: item.rarity,
    requiresAttunement: item.requiresAttunement,
    attunementNote: item.attunementNote,
    costCp: item.costCp,
    weightLb: item.weightLb,
    damage: item.damage,
    properties: item.properties,
    armorClass: item.armorClass,
    strengthReq: item.strengthReq,
    bonus: item.bonus,
    stealthDisadvantage: item.stealthDisadvantage,
    ...(item.effects !== null && { effects: item.effects }),
    material: item.material,
    weaponCategory: item.weaponCategory,
    weaponRange: item.weaponRange,
    rangeNormal: item.rangeNormal,
    rangeLong: item.rangeLong,
    damageDice: item.damageDice,
    damageType: item.damageType,
    hands: item.hands,
    versatileDie: item.versatileDie,
    armorCategory: item.armorCategory,
    baseAc: item.baseAc,
    shieldAc: item.shieldAc,
    description: item.description,
    hidden: item.hidden,
    base: item.baseItem,
  }));

  // 5d. The notes, a file at a time.
  const noteFolderOrder = notes.length === 0 ? undefined : (await prisma.campaignMembership.findUnique({
    where: { userId_campaignId: { userId: viewer.userId, campaignId } }, select: { noteFolderOrder: true },
  }))?.noteFolderOrder;
  const noteFiles: string[][] = [];
  let inFile = Infinity;
  for (const note of notes) {
    for (const id of assetIdsNamedIn(note.content)) registerAsset(id, 'MAP', 'TOKEN', 'AUDIO');
    const text = JSON.stringify(note);
    if (inFile + text.length > NOTES_FILE_CHARS) { noteFiles.push([]); inFile = 0; }
    noteFiles[noteFiles.length - 1].push(text);
    inFile += text.length;
  }

  // 6. Build asset manifest
  const assetManifest: Record<string, Omit<ArchivedAsset, 'filePath' | 'details'> & Partial<AssetDetails>> = {};
  for (const [id, info] of assetMap.entries()) {
    assetManifest[id] = {
      // Cut to what an upload keeps: versions before 1.5.2 stored an upload's
      // name at any length, and an import cannot read an entry whose name is
      // over 500 characters.
      originalName: shortenFileName(info.originalName, MAX_ORIGINAL_NAME_LENGTH),
      mimeType: info.mimeType,
      type: info.type,
      fileSize: info.fileSize,
      ...info.details,
    };
  }

  // 7. Calculate total size
  let totalSizeBytes = 0;
  for (const info of assetMap.values()) {
    totalSizeBytes += info.fileSize;
  }

  // 8. Build manifest
  const manifest = {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    exportedFrom: `Mistwarden v${process.env.npm_package_version || '2.0.0'}`,
    campaignName: campaign.name,
    gameSystem: campaign.gameSystem || 'NONE',
    mapCount: mapDataArray.length,
    tokenCount: totalTokenCount,
    creatureCount: creaturesData.length,
    tokenTemplateCount: tokenTemplatesData.length,
    assetCount: assetMap.size,
    // Whether the archive holds any sound, which an import window shows.
    includesAudio: [...assetMap.values()].some((a) => a.type === 'AUDIO'),
    totalSizeBytes,
  };

  // 9. Build campaign settings (strip IDs and user references)
  const campaignSettings = {
    name: campaign.name,
    description: campaign.description,
    gameSystem: campaign.gameSystem,
    vibeSettings: vibeSettingsForArchive(campaign.vibeSettings),
    currentVibe: campaign.currentVibe,
    spiritLayerEnabled: campaign.spiritLayerEnabled,
    spiritLayerTool: campaign.spiritLayerTool,
    calendar: campaign.calendar,
    spiritLayerStyle: campaign.spiritLayerStyle,
    playersMayDraw: campaign.playersMayDraw,
    endSessionAfterHours: campaign.endSessionAfterHours,
    useCreatureSize: campaign.useCreatureSize,
    trackEncumbrance: campaign.trackEncumbrance,
    playersReadImportedTexts: campaign.playersReadImportedTexts,
    playersSeeDefenses: campaign.playersSeeDefenses,
    showOlderMessages: campaign.showOlderMessages,
    playersSeeTargetNumbers: campaign.playersSeeTargetNumbers,
    requireLevelUpApproval: campaign.requireLevelUpApproval,
    inspirationAsPoints: campaign.inspirationAsPoints,
    inspirationEffect: campaign.inspirationEffect,
    advancement: campaign.advancement,
    edition: campaign.edition,
    rules: campaign.rules,
    contentPolicy: campaign.contentPolicy,
    optionalRules: campaign.optionalRules,
    automation: campaign.automation,
    abilityMethods: campaign.abilityMethods,
    chatCooldownEnabled: campaign.chatCooldownEnabled,
    chatCooldownSeconds: campaign.chatCooldownSeconds,
    playersMayUseAi: campaign.playersMayUseAi,
    aiDraftsPerDay: campaign.aiDraftsPerDay,
    sceneFolderOrder: campaign.sceneFolderOrder,
    galleryFolderOrder: campaign.galleryFolderOrder,
    noteFolderOrder,
    // A table is named by its id in tables/tables.json.
    eventPrompts: campaign.eventPrompts,
    // A chase stays at the table it runs at.
    chase: null,
    // Which books of the server's library it uses, and the DM only entries its players are shown, by name.
    library: await libraryChoicesForArchive(campaignId),
    // Tracks name their asset by id, as the periods do; the importer points them at its copies.
    // The id is only for the moods to name their playlist; an import makes new ones.
    playlists: campaign.playlists.map((p) => ({
      id: p.id,
      name: p.name,
      shuffle: p.shuffle,
      tracks: p.tracks.map((t) => ({ assetId: t.assetId, name: t.asset.name, durationSeconds: t.durationSeconds })),
    })),
    // In their order; a mood names its playlist by the id above. Left out until
    // the campaign has had its starters, so an import gets them as it would;
    // after that always written, so starters the GM deleted stay deleted. A
    // GM's own playlist is theirs, not the campaign's: the archive leaves it
    // out, and a mood naming one names none.
    moods: campaign.moodsSeeded
      ? campaign.moods.map((m) => ({
        name: m.name, hue: m.hue, effect: m.effect,
        playlistId: m.playlistId && campaign.playlists.some((p) => p.id === m.playlistId) ? m.playlistId : null,
      }))
      : undefined,
  };

  // 10. The archive's data files, written before the pictures.
  const dataFiles: Array<{ name: string; content: string }> = [
    { name: 'manifest.json', content: JSON.stringify(manifest, null, 2) },
    { name: 'campaign.json', content: JSON.stringify(campaignSettings, null, 2) },
    // Without indentation, which made a map file several times its size: a
    // map holding all the drawing, fog and walls it may fits in the 10 MB
    // a data file may hold, and an import reads it whole.
    ...mapDataArray.map((map, i) => ({ name: `maps/map-${i}.json`, content: JSON.stringify(map) })),
  ];
  if (creaturesData.length > 0) {
    dataFiles.push({ name: 'creatures/creatures.json', content: JSON.stringify(creaturesData, null, 2) });
  }
  if (tokenTemplatesData.length > 0) {
    dataFiles.push({ name: 'token-templates/templates.json', content: JSON.stringify(tokenTemplatesData, null, 2) });
  }
  if (spellsData.length > 0) {
    dataFiles.push({ name: 'spells/spells.json', content: JSON.stringify(spellsData, null, 2) });
  }
  // Without indentation, as the maps: the most tables a campaign holds fit the data file limit.
  if (tablesData.length > 0) {
    dataFiles.push({ name: 'tables/tables.json', content: JSON.stringify(tablesData) });
  }
  noteFiles.forEach((texts, i) => dataFiles.push({ name: `notes/notes-${i}.json`, content: `[${texts.join(',')}]` }));
  if (classesData.length > 0) {
    dataFiles.push({ name: 'classes/classes.json', content: JSON.stringify(classesData, null, 2) });
  }
  if (subclassesData.length > 0) {
    dataFiles.push({ name: 'classes/subclasses.json', content: JSON.stringify(subclassesData, null, 2) });
  }
  for (const [name, rows] of optionFiles) {
    if (rows.length > 0) dataFiles.push({ name, content: JSON.stringify(rows, null, 2) });
  }
  if (itemsData.length > 0) {
    dataFiles.push({ name: 'items/items.json', content: JSON.stringify(itemsData, null, 2) });
  }
  const assetManifestFile = { name: 'assets/asset-manifest.json', content: JSON.stringify(assetManifest, null, 2) };

  // 11. Refuse an archive an import would refuse or cut, before sending any
  // of it: more creatures or token templates than an import takes, more
  // files than it reads, a data file larger than it reads, or more bytes
  // than it takes.
  for (const [count, max, many] of [
    [creaturesData.length, IMPORT_LIMITS.MAX_CREATURES, 'custom creatures'],
    [tokenTemplatesData.length, IMPORT_LIMITS.MAX_TOKEN_TEMPLATES, 'saved tokens'],
    [spellsData.length, IMPORT_LIMITS.MAX_SPELLS, 'spells'],
    [tablesData.length, MAX_TABLES, 'random tables'],
    [itemsData.length, IMPORT_LIMITS.MAX_ITEMS, 'items'],
    [classesData.length, IMPORT_LIMITS.MAX_CLASSES, 'classes'],
    [subclassesData.length, IMPORT_LIMITS.MAX_CLASSES, 'subclasses'],
    ...optionFiles.map(([, rows, what]) => [rows.length, IMPORT_LIMITS.MAX_CLASSES, what] as const),
  ] as const) {
    if (count > max) {
      throw new ExportTooLargeError(
        `This campaign has ${counted(count)} ${many}, more than the ${counted(max)} a campaign archive can carry. Delete some it no longer uses, then export again.`
      );
    }
  }
  const entryCount = dataFiles.length + 1 + assetMap.size;
  if (entryCount > IMPORT_LIMITS.MAX_FILE_COUNT) {
    throw new ExportTooLargeError(
      `This campaign would make an archive of ${counted(entryCount)} files (one for each map and each picture or sound file), more than the ${counted(IMPORT_LIMITS.MAX_FILE_COUNT)} a campaign archive can hold. Remove maps or pictures the campaign no longer uses, then export again.`
    );
  }
  const oversized = [...dataFiles, assetManifestFile].find((f) => Buffer.byteLength(f.content) > IMPORT_LIMITS.MAX_JSON_SIZE_BYTES);
  if (oversized) {
    throw new ExportTooLargeError(
      `The ${dataFileLabel(oversized.name)} in this campaign’s archive would be ${megabytes(Buffer.byteLength(oversized.content))}, more than the ${megabytes(IMPORT_LIMITS.MAX_JSON_SIZE_BYTES)} one part of a campaign archive can hold. Remove some, then export again.`
    );
  }
  const dataBytes = [...dataFiles, assetManifestFile].reduce((sum, f) => sum + Buffer.byteLength(f.content), 0);
  const archiveBytes = totalSizeBytes + dataBytes + entryCount * ZIP_BYTES_PER_ENTRY;
  const limit = await getCampaignArchiveSizeLimit();
  if (archiveBytes > limit) {
    const audioBytes = [...assetMap.values()].filter((a) => a.type === 'AUDIO').reduce((sum, a) => sum + a.fileSize, 0);
    const withoutAudio = archiveBytes - audioBytes;
    const advice =
      audioBytes > 0 && withoutAudio <= limit
        ? 'Turn off Include audio to export.'
        : 'Remove maps or pictures the campaign no longer uses, then export again.';
    throw new ExportTooLargeError(
      `This campaign’s files add up to ${megabytes(archiveBytes)}, more than the ${megabytes(limit)} a campaign archive can hold on this server. ${advice}`
    );
  }

  const safeName = campaign.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
  const filename = `${safeName}-export.mistwarden`;

  return {
    filename,
    async writeTo(out: Writable): Promise<void> {
      const entries: ZipEntrySource[] = [
        ...dataFiles,
        // Pictures and sound are compressed already; packing them again costs
        // the server time and saves nothing, and stored they take exactly the
        // space the size check above counted. One deleted since it was
        // listed is left out, and an import says its file is missing.
        ...[...assetMap.entries()].map(([id, info]) => ({
          name: assetEntryName(id, info.originalName, info.mimeType),
          file: info.filePath,
          store: true,
          skipIfGone: true,
        })),
        assetManifestFile,
      ];
      // The caller hanging up, or a file that cannot be read, stops it.
      const archiveSize = await writeZipTo(out, entries);

      logger.info('Campaign exported', {
        campaignId,
        mapCount: mapDataArray.length,
        creatureCount: creaturesData.length,
        tokenTemplateCount: tokenTemplatesData.length,
        assetCount: assetMap.size,
        archiveSize,
      });
    },
  };
}

/**
 * The campaign's atmosphere settings as an archive carries them: without the
 * live music queue, what it interrupted and who added what (Mistwarden). The
 * GM's switches for players, adding to the queue and seeing titles, stay.
 */
export function vibeSettingsForArchive(vibeSettings: Parameters<typeof readJsonObject>[0]): Parameters<typeof readJsonObject>[0] {
  const settings = readJsonObject(vibeSettings);
  const audio = readJsonObject((settings?.atmosphereAudio ?? null) as Parameters<typeof readJsonObject>[0]);
  if (!settings || !audio) return vibeSettings;
  const kept = { ...audio };
  delete kept.queue;
  delete kept.fromQueue;
  delete kept.byPlayer;
  delete kept.resume;
  return { ...settings, atmosphereAudio: kept } as Parameters<typeof readJsonObject>[0];
}

/** The audio assets a campaign's atmosphere names: its periods' tracks, then its ambient track. */
function atmosphereTrackIds(vibeSettings: Parameters<typeof readJsonObject>[0]): string[] {
  const settings = readJsonObject(vibeSettings);
  if (!settings) return [];
  const ids: string[] = [];
  if (Array.isArray(settings.periods)) {
    for (const period of settings.periods) {
      const id = period && typeof period === 'object' ? vibePeriodAudioAssetId((period as Record<string, unknown>).audio) : null;
      if (id) ids.push(id);
    }
  }
  const ambient = settings.atmosphereAudio;
  const ambientId = ambient && typeof ambient === 'object' ? vibePeriodAudioAssetId((ambient as Record<string, unknown>).assetId) : null;
  if (ambientId) ids.push(ambientId);
  return ids;
}

/**
 * The name an asset's file has in the archive: its id, by which an import
 * finds it, and the extension of its original name, or of its format when
 * that name has none or one too long to be one. Older versions stored an
 * upload's own name at any length, so its last dot could start an entry name
 * longer than an import takes (MAX_ARCHIVE_NAME_BYTES).
 */
export function assetEntryName(id: string, originalName: string, mimeType: string): string {
  const ext = path.extname(originalName);
  return `assets/${id}${ext.length > 0 && ext.length <= MAX_EXTENSION_LENGTH ? ext : mimeToExt(mimeType)}`;
}

/** Map MIME type to file extension. */
function mimeToExt(mime: string): string {
  const map: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'audio/mpeg': '.mp3',
    'audio/ogg': '.ogg',
    'audio/wav': '.wav',
    'application/pdf': '.pdf',
  };
  return map[mime] || '';
}
