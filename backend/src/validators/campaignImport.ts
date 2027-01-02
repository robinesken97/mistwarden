/**
 * Campaign Import Zod Validation Schemas
 * Strict schemas for every JSON file inside a .mistwarden (or older .cozyvtt) archive.
 * All unknown/extra fields are stripped (.strip() mode).
 */

import { z } from 'zod';
import { CreateSpellSchema } from './spells';
import { CreateItemSchema } from './items';
import { CreateClassSchema, CreateSubclassSchema } from './classes';
import { CreateBackgroundSchema, CreateFeatSchema, CreateSpeciesSchema } from './characterOptions';
import { GameSystemSchema } from './gameSystem';
import { normaliseGameSystem } from '../legacy/gameSystemAliases';
import { ImportVibeSettingsSchema, INSPIRATION_EFFECTS, ADVANCEMENT_MODES, RulesSchema, ContentPolicySchema, OptionalRulesSchema, AutomationSchema, AbilityMethodsSchema, UpdateCampaignSchema } from './campaigns';
import { EditionSchema } from './librarySources';
import { ShelteredAreasSchema, WeatherSchema } from '../utils/weather';
import { DifficultCellsSchema } from './movement';
import { SPIRIT_STYLE_PATTERN } from '../utils/styleAllowlists';
import { NpcStatBlockSchema } from './statBlock';
import { TokenElevationSchema, TokenHpSchema, TokenObjectSchema, TokenSiegeSchema, HiddenGroundSchema, TokenSightRadiusSchema, TokenSizeSchema, TOKEN_TYPES, TOKEN_DISPOSITIONS, TOKEN_DISPLAY_MODES, TOKEN_ATTITUDES } from './tokens';
import { MapSideSchema, GridSizeSchema, GridTypeSchema, GridOffsetSchema, PictureSideSchema, FeetPerSquareSchema, DrawnBackgroundSchema, GridColorSchema, GridOpacitySchema, GridLineWidthSchema, MAP_LIMITS, MAX_FOG_CELLS, SceneConditionsSchema } from './maps';
import { TOKEN_LIMITS } from './tokenLimits';
import { CarriedLightSchema } from './walls';
import { TOKEN_ICONS } from '../utils/tokenIcons';
import { CAMPAIGN_LIMITS } from './campaignLimits';
import { MAX_MOODS, MoodSchema } from './moods';
import { TableSchema } from './randomTables';
import { CreatePersonalNoteSchema, MAX_NOTE_CONTENT_LENGTH, NoteKindSchema } from './personalNotes';
import { ASSET_LIMITS } from './assetLimits';
import { FolderOrderSchema, FolderPathSchema, FolderPositionSchema } from './folders';
import { GalleryFolderOrderSchema } from './gallery';
import { tidyTags, isDrawnMapTag } from './assets';
import { AssetFramingSchema, CardFramingSchema } from './assetFraming';

// ── Limits ──────────────────────────────────────────────────────────────────

// Tokens on a map, walls, lights and drawings are held to the app's own
// limits (MAP_LIMITS, validators/walls.ts, validators/drawingLimits.ts), so
// anything the app stores imports.
// How many maps, pictures and sound files an archive holds is bounded by
// MAX_FILE_COUNT, since each is a file in it. Creatures and token templates
// have counts of their own: bounded only by their 10 MB list, a list of
// 65,000 minimal creatures stopped the server, and 2,000 import in about
// 20 MB. The export checks the same bounds, so a campaign that exports
// imports again. (Counts of 50 maps, 200 creatures, 500 templates and 500
// files used to refuse or cut archives a campaign could export.)
export const IMPORT_LIMITS = {
  MAX_JSON_SIZE_BYTES: 10 * 1024 * 1024, // 10 MB per JSON file
  MAX_FILE_COUNT: 1000,
  MAX_CREATURES: 2000,
  MAX_TOKEN_TEMPLATES: 2000,
  // A campaign holds as many spells of its own (services/spellLibrary.ts).
  MAX_SPELLS: 2000,
  // And as many items (services/itemLibrary.ts).
  MAX_ITEMS: 2000,
  // And as many classes, and subclasses, of its own (Mistwarden, 2026-12-06).
  MAX_CLASSES: 500,
  // How deeply a data file may nest objects and lists. An export reaches
  // six, at a map token's stat block's proficiencies; this is five times that.
  MAX_JSON_DEPTH: 32,
  // How many values and members one map file may hold, counted on its text
  // before it is parsed. A map with a 500 by 500 fog, 5,000 walls and 1,000
  // tokens carrying the longest SRD stat block holds about 350,000, in
  // 8.3 MB; one with the fog, the walls and all the drawing its markup
  // layer holds (two shares of 1,000 drawings and 100,000 points), about
  // 700,000, in 5.1 MB,
  // and with 800 such tokens beside them about 760,000, in 10.2 MB; more
  // tokens than that make a file the export refuses. 10 MB of tiny walls or
  // empty objects holds over a million and cost several times as much to
  // parse.
  MAX_MAP_VALUES: 1_000_000,
  // The longest list of tags an asset's entry may give. Tidying one tag costs
  // little, but a 10 MB entry holds millions; an export writes at most 50,
  // and 1.5.1 and earlier stored lists longer than that.
  MAX_ASSET_TAG_ENTRIES: 1000,
  FORMAT_VERSION: 1,
} as const;

// ── Helper sub-schemas ──────────────────────────────────────────────────────

const PositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
}).strip();

// Tokens and templates in an archive are stored as they arrive, so they are
// held to what the live routes accept: the same size and hit-point limits and
// the same allowlists. A value outside them falls back to the default instead
// of refusing the whole map, as the creature templates below already do; a
// stored value the routes refuse would otherwise vanish for players (the role
// filter matches layers exactly) or fail the next time the GM edited it.
const TokenLayerSchema = z.enum(['token', 'spirit']).default('token').catch('token');
const TokenTypeSchema = z.enum(TOKEN_TYPES);
const TokenDispositionSchema = z.enum(TOKEN_DISPOSITIONS).nullable().default(null).catch(null);
const TokenDisplayModeSchema = z.enum(TOKEN_DISPLAY_MODES);
const ImportHpSchema = TokenHpSchema.nullable().optional().catch(null);

// Conditions are kept one at a time, so an over-long entry costs itself and
// not the list.
const ImportConditionsSchema = z
  .array(z.string().trim().max(TOKEN_LIMITS.maxConditionLength).catch(''))
  .max(TOKEN_LIMITS.maxConditions)
  .catch([])
  .transform((conditions) => conditions.filter((c) => c.length > 0));

// Stat blocks arriving in an archive are held to what the creature editor
// and the token routes accept, so an imported creature can be placed and
// saved. The importer cuts text and lists over those limits down to them.
const StatBlockSchema = NpcStatBlockSchema;

/**
 * A game system Mistwarden supports. The importer checks it on its own and
 * imports the campaign or creature with none when it is not one, so an
 * unknown name costs nothing else.
 */
export const ImportGameSystemSchema = GameSystemSchema.nullable().optional();

// ── Manifest ────────────────────────────────────────────────────────────────

export const ManifestSchema = z.object({
  formatVersion: z.literal(IMPORT_LIMITS.FORMAT_VERSION),
  exportedAt: z.string().max(50),
  exportedFrom: z.string().max(100),
  campaignName: z.string().min(1).max(CAMPAIGN_LIMITS.maxNameLength),
  // Any text, as the preview shows it: a system's value from an older
  // version is given as its new one, and anything else as written.
  gameSystem: z
    .string()
    .max(50)
    .transform((named) => normaliseGameSystem(named) ?? named),
  mapCount: z.number().int().min(0).max(IMPORT_LIMITS.MAX_FILE_COUNT),
  tokenCount: z.number().int().min(0),
  creatureCount: z.number().int().min(0),
  tokenTemplateCount: z.number().int().min(0),
  assetCount: z.number().int().min(0).max(IMPORT_LIMITS.MAX_FILE_COUNT),
  includesAudio: z.boolean(),
  totalSizeBytes: z.number().int().min(0),
}).strip();

// ── Campaign settings ───────────────────────────────────────────────────────

/** The table rules read key by key: one from a newer version that this one does not know, or a value it does not, drops only itself. */
const ImportRulesSchema = z.record(z.string(), z.unknown())
  .transform((stored) => RulesSchema.parse(Object.fromEntries(Object.entries(stored).filter(([key, value]) => RulesSchema.safeParse({ [key]: value }).success))));

/** The optional rules read key by key, as the table rules are: one this version does not know, or a value it does not, drops only itself. */
const ImportOptionalRulesSchema = z.record(z.string(), z.unknown())
  .transform((stored) => OptionalRulesSchema.parse(Object.fromEntries(Object.entries(stored).filter(([key, value]) => OptionalRulesSchema.safeParse({ [key]: value }).success))));

/** The automation settings read key by key, as the table rules are: one this version does not know, or a value it does not, drops only itself. */
const ImportAutomationSchema = z.record(z.string(), z.unknown())
  .transform((stored) => AutomationSchema.parse(Object.fromEntries(Object.entries(stored).filter(([key, value]) => AutomationSchema.safeParse({ [key]: value }).success))));

export const CampaignSettingsSchema = z.object({
  name: z.string().min(1).max(CAMPAIGN_LIMITS.maxNameLength),
  description: z.string().max(CAMPAIGN_LIMITS.maxDescriptionLength).nullable().optional(),
  gameSystem: z.unknown().optional(),
  // Both fall back to the default when an archive carries a value outside the
  // allowlist, so one bad field does not refuse the whole campaign.
  vibeSettings: ImportVibeSettingsSchema.optional().catch(undefined),
  currentVibe: z.string().max(100).nullable().optional(),
  spiritLayerEnabled: z.boolean().optional(),
  spiritLayerTool: z.boolean().optional().catch(undefined),
  calendar: z.unknown().optional(),
  spiritLayerStyle: z.string().max(100, { abort: true }).regex(SPIRIT_STYLE_PATTERN).optional().catch(undefined),
  // Absent from archives made before the setting; such a campaign imports
  // with players allowed to draw, as every campaign had at the upgrade.
  playersMayDraw: z.boolean().optional().catch(undefined),
  endSessionAfterHours: z.literal([0, 12, 24, 48]).optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  useCreatureSize: z.boolean().optional().catch(undefined),
  trackEncumbrance: z.boolean().optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  playersReadImportedTexts: z.boolean().optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  playersSeeDefenses: z.boolean().optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  showOlderMessages: z.boolean().optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  playersSeeTargetNumbers: z.boolean().optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  requireLevelUpApproval: z.boolean().optional().catch(undefined),
  // Absent before the setting existed: off, the default.
  inspirationAsPoints: z.boolean().optional().catch(undefined),
  // Absent before the setting existed, or unknown: reroll, the default.
  inspirationEffect: z.enum(INSPIRATION_EFFECTS).optional().catch(undefined),
  // Absent before the setting existed, or unknown: milestone, the default.
  advancement: z.enum(ADVANCEMENT_MODES).optional().catch(undefined),
  // Absent before the ruleset (Mistwarden, 2026-12-11), or unknown: a 2014 campaign with the 2014 rules.
  edition: EditionSchema.optional().catch(undefined),
  rules: ImportRulesSchema.optional().catch(undefined),
  // Absent before the optional rules (Mistwarden, 2026-12-14), or unknown: every rule at its default.
  optionalRules: ImportOptionalRulesSchema.optional().catch(undefined),
  contentPolicy: ContentPolicySchema.optional().catch(undefined),
  // Absent from archives made before 2027-01-01, or unreadable: each at its default, as a new campaign has it.
  automation: ImportAutomationSchema.optional().catch(undefined),
  abilityMethods: AbilityMethodsSchema.optional().catch(undefined),
  chatCooldownEnabled: UpdateCampaignSchema.shape.chatCooldownEnabled.catch(undefined),
  chatCooldownSeconds: UpdateCampaignSchema.shape.chatCooldownSeconds.catch(undefined),
  playersMayUseAi: UpdateCampaignSchema.shape.playersMayUseAi.catch(undefined),
  aiDraftsPerDay: UpdateCampaignSchema.shape.aiDraftsPerDay.catch(undefined),
  // Absent before scene folders, or not a list of folder paths: none, every folder in natural order.
  sceneFolderOrder: FolderOrderSchema.shape.folders.optional().catch(undefined),
  // The order of the exporter's own note folders, whose notes are in notes/.
  noteFolderOrder: FolderOrderSchema.shape.folders.optional().catch(undefined),
  // Absent before the event prompts, or no list: none. Each entry is read by itself (services/eventPrompts.ts importedEventPrompts).
  eventPrompts: z.array(z.unknown()).max(100).optional().catch(undefined),
  // Absent from archives made before 2027-01-02, or unreadable: each book at its default. Each entry is read by itself (services/librarySources.ts importLibraryChoices).
  library: z.object({ sources: z.array(z.unknown()).max(1000).optional().catch(undefined), shownEntries: z.array(z.unknown()).max(20_000).optional().catch(undefined) }).strip().optional().catch(undefined),
  // Absent before the gallery's folder order (Mistwarden, 2026-12-14), or not a list of folder names: none.
  galleryFolderOrder: GalleryFolderOrderSchema.shape.folders.optional().catch(undefined),
  // Absent before playlists (Mistwarden, 2026-12-05), or unreadable: none.
  playlists: z.array(z.object({
    // Absent before moods: then no mood can name it.
    id: z.string().max(100).optional().catch(undefined),
    name: z.string().trim().min(1).max(80),
    shuffle: z.boolean().optional().catch(undefined),
    tracks: z.array(z.object({
      assetId: z.string().max(100),
      name: z.string().max(500).optional().catch(undefined),
      durationSeconds: z.number().positive().max(24 * 60 * 60).nullable().optional().catch(undefined),
    }).strip()).max(200),
  }).strip()).max(100).optional().catch(undefined),
  // Absent before moods (Mistwarden, 2026-12-05): the campaign gets the starter
  // moods when first opened. One mood the app cannot store is left out alone.
  moods: z.array(z.unknown()).max(MAX_MOODS).optional().catch(undefined),
}).strip();

/** One mood of an archive; playlistId names a playlist of the same archive. */
export const ImportMoodSchema = MoodSchema.extend({ playlistId: z.string().max(100).nullable().optional().catch(undefined) });

/** One of the exporter's own notes, of notes/notes-<n>.json. A folder, a place or a time that cannot be read costs only itself. */
export const ImportNoteSchema = z.object({
  title: CreatePersonalNoteSchema.shape.title,
  content: z.string().max(MAX_NOTE_CONTENT_LENGTH),
  kind: NoteKindSchema.catch('note'),
  shared: z.boolean().catch(false),
  folder: FolderPathSchema.catch(null),
  sortIndex: FolderPositionSchema.nullable().catch(null),
  createdAt: z.iso.datetime().optional().catch(undefined),
  updatedAt: z.iso.datetime().optional().catch(undefined),
}).strip();

/** One random table of tables/tables.json; its id is what other tables' rows name it by. */
export const ImportTableSchema = TableSchema.extend({ id: z.string().max(100).optional().catch(undefined) });

// ── Token (within a map) ────────────────────────────────────────────────────

// Each token is checked on its own (services/campaignImportContent.ts), so
// one the app cannot store costs only itself. Text over its limit is cut to
// it by the importer and the import says so; that is why name and notes
// have a limit here and no fallback. The importer gives every token a new
// id, rounds its position to whole squares (to hundredths on a map whose
// tokens do not snap) and keeps it on the map.
export const ImportTokenSchema = z.object({
  // The token routes refuse a blank name; Duplicate and Edit Token send
  // an imported token through them.
  name: z.string().trim().max(200).transform((name) => name || 'Unnamed token'),
  imageUrl: z.string().max(500).optional().default('').catch(''),
  position: PositionSchema,
  size: TokenSizeSchema.catch({ width: 1, height: 1 }),
  layer: TokenLayerSchema,
  // A flag that is not one hides the token: the GM can show it again, and a
  // token they meant to keep hidden is not shown to the table.
  visible: z.boolean().optional().default(true).catch(false),
  rotation: z.number().min(0).max(360).optional().catch(undefined),
  conditions: ImportConditionsSchema.optional(),
  type: TokenTypeSchema.default('npc').catch('npc'),
  disposition: TokenDispositionSchema,
  hp: ImportHpSchema,
  showHpBar: z.boolean().optional().catch(undefined),
  notes: z.string().max(5000).nullable().optional(),
  // Mistwarden, 2027-01-01. The DM's; one that is none of the three is left off.
  attitude: z.enum(TOKEN_ATTITUDES).nullable().optional().catch(undefined),
  initiative: z.number().nullable().optional().catch(null),
  sightRadius: TokenSightRadiusSchema.nullable().optional().catch(null),
  // A carried light that is not one is left off; the token is kept.
  light: CarriedLightSchema.nullable().optional().catch(null),
  displayMode: TokenDisplayModeSchema.default('pog').catch('pog'),
  statBlock: StatBlockSchema.nullable().optional(),
  // A UUID, as the token routes require; anything else links to nothing.
  creatureTemplateId: z.uuid().nullable().optional().catch(null),
  obscured: z.boolean().optional().default(false).catch(false),
  // Mistwarden, 2026-11-27. A symbol not on the list is worked out again; a
  // hidden name stays hidden when the flag is not one.
  icon: z.enum(TOKEN_ICONS).nullable().optional().catch(null),
  nameHidden: z.boolean().optional().default(false).catch(true),
  // Mistwarden, 2026-12-05. A flag that is not one leaves the token seeing,
  // as tokens did before it. `revealedTo` names users of the exporting
  // server, so it is stripped.
  visionEnabled: z.boolean().optional().default(true).catch(true),
  // Mistwarden, 2026-12-13. The conditions only the GM sees stay theirs (an
  // imported token is bound to no character); a height that is not one is
  // left off.
  hiddenConditions: ImportConditionsSchema.optional(),
  elevation: TokenElevationSchema.optional().catch(undefined),
  // Mistwarden, 2026-12-14. The senses beyond darkvision: a value that is not
  // one leaves the token without that sense.
  blindsightRadius: TokenSightRadiusSchema.nullable().optional().catch(undefined),
  truesightRadius: TokenSightRadiusSchema.nullable().optional().catch(undefined),
  seesInvisible: z.boolean().optional().catch(undefined),
  ignoresMagicalDarkness: z.boolean().optional().catch(undefined),
  // Mistwarden, 2026-12-25. What an object is made of; one that is not well formed is left off.
  object: TokenObjectSchema.nullable().optional().catch(undefined),
  // Mistwarden, 2027-01-02. The siege weapon it is, with its steps taken.
  siege: TokenSiegeSchema.nullable().optional().catch(undefined),
  // Mistwarden, 2027-01-01. The party's marker, a place's scene by its file in the archive, and its ground kept under the fog.
  // Ground that is not a number of cells keeps the most.
  party: z.boolean().optional().catch(undefined),
  sceneId: z.string().max(100).nullable().optional().catch(undefined),
  hiddenGround: HiddenGroundSchema.optional().catch(3),
}).strip();

// ── Fog ─────────────────────────────────────────────────────────────────────

/**
 * A map's fog as the server keeps it (types/walls.ts FogState): one flag a
 * grid square. Fog whose grid is not the map's is rebuilt fully hidden the
 * first time it is used, so the importer keeps only fog that matches.
 */
export const ImportFogSchema = z
  .object({
    fogCols: z.number().int().min(1).max(MAP_LIMITS.maxSide),
    fogRows: z.number().int().min(1).max(MAP_LIMITS.maxSide),
    cellPx: z.number().finite().min(MAP_LIMITS.minGridSize).max(MAP_LIMITS.maxGridSize),
    revealed: z.array(z.boolean()).max(MAX_FOG_CELLS),
  })
  .strip()
  .refine((fog) => fog.revealed.length === fog.fogCols * fog.fogRows, { message: 'Fog has a flag for each square' });

// ── Map data ────────────────────────────────────────────────────────────────

/**
 * A map's own fields. Only its size can refuse it: a map the app could not
 * hold, such as one wider than 500 squares, is left out with that reason.
 * Its name, tokens, walls, lights, fog and drawings are each checked on
 * their own by the importer, which cuts or leaves out what does not fit and says so.
 *
 * imageAssetRef is null when the export left the picture out (deleted, or one
 * the person exporting could not open): the map imports without a picture,
 * its walls, tokens and fog intact, and the GM gives it one in Edit Map.
 */
// A field checked by the importer on its own is z.unknown().optional() here:
// zod treats a missing z.unknown() key as an error since 4.4, and an archive
// may leave any of these out.
export const ImportMapSchema = z.object({
  name: z.unknown().optional(),
  imageAssetRef: z.string().max(200).nullable().optional().catch(null),
  spiritLayerAssetRef: z.string().max(200).nullable().optional().catch(null),
  nightPictureAssetRef: z.string().max(200).nullable().optional().catch(null),
  // The limits every other path that stores a map applies (validators/maps.ts)
  width: MapSideSchema('Map width'),
  height: MapSideSchema('Map height'),
  gridSize: GridSizeSchema,
  // Absent in archives from before the hex grid: squares at the corner.
  gridType: GridTypeSchema.optional().catch(undefined),
  gridOffsetX: GridOffsetSchema.optional().catch(undefined),
  gridOffsetY: GridOffsetSchema.optional().catch(undefined),
  // Absent before a grid could be calibrated on the picture: stretched across the frame. Used only as a pair.
  pictureWidth: PictureSideSchema.nullable().optional().catch(undefined),
  pictureHeight: PictureSideSchema.nullable().optional().catch(undefined),
  feetPerSquare: FeetPerSquareSchema,
  diagonalRule: z.enum(['flat', 'alternating']).optional().catch(undefined),
  // Absent in archives from before snapping could be turned off: snapped.
  snapTokens: z.boolean().optional().catch(undefined),
  // Absent in archives from before 1.6.0, and from a map made from a picture.
  drawnBackground: DrawnBackgroundSchema.nullable().optional().catch(null),
  // Absent in archives from before the grid's look was the map's, and one
  // that cannot be used: the column default, the look those maps had.
  gridColor: GridColorSchema.optional().catch(undefined),
  gridOpacity: GridOpacitySchema.optional().catch(undefined),
  gridLineWidth: GridLineWidthSchema.optional().catch(undefined),
  // Absent before a map could hide its grid: shown.
  gridLinesHidden: z.boolean().optional().catch(undefined),
  // Absent before scene templates, or not a boolean: an ordinary scene.
  isTemplate: z.boolean().optional().catch(undefined),
  // Absent before scene folders, or unusable: the top level, in natural order.
  folder: FolderPathSchema.optional().catch(undefined),
  sortIndex: FolderPositionSchema.nullable().optional().catch(undefined),
  // Absent before pinned scenes, or not a time: not pinned.
  pinnedAt: z.coerce.date().nullable().optional().catch(undefined),
  tokens: z.unknown().optional(),
  // The map's drawings, each checked as drawing:add checks one. An export
  // writes them under `drawings` and `annotations` empty (campaignExporter.ts).
  drawings: z.unknown().optional(),
  annotations: z.unknown().optional(),
  // Its spell areas, each checked as area:add checks one (campaignImportContent.ts).
  areas: z.unknown().optional(),
  wallSegments: z.unknown().optional(),
  fogData: z.unknown().optional(),
  lightingEnabled: z.boolean().optional().catch(undefined),
  fogEnabled: z.boolean().optional().catch(undefined),
  globalIllumination: z.boolean().optional().catch(undefined),
  explorationEnabled: z.boolean().optional().catch(undefined),
  // Absent before difficult terrain, or unusable: none.
  difficultCells: DifficultCellsSchema.optional().catch(undefined),
  // Absent before scene conditions, or unusable: none.
  sceneConditions: SceneConditionsSchema.optional().catch(undefined),
  // Absent before the weather belonged to the scene (campaignImporter.ts takes the campaign's then), or unusable: none.
  weather: WeatherSchema.nullable().optional().catch(null),
  shelteredAreas: ShelteredAreasSchema.optional().catch(undefined),
  lights: z.unknown().optional(),
  // The journey on a travel map, each part read on its own (services/travelArchive.ts).
  travel: z.unknown().optional(),
  travelFrom: z.unknown().optional(),
}).strip();

// ── Creature template ───────────────────────────────────────────────────────

export const CreatureTemplateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  gameSystem: z.unknown().optional(),
  challengeRating: z.string().max(10).nullable().optional(),
  creatureType: z.string().max(200).nullable().optional(),
  alignment: z.string().max(100).nullable().optional(),
  imageAssetRef: z.string().max(200).nullable().optional(),
  statBlock: StatBlockSchema,
  size: TokenSizeSchema.optional().catch(undefined),
  // Allowlisted like the live create and update paths; a value outside it
  // falls back to the importer's default instead of being stored as a fourth
  // disposition the app cannot draw
  disposition: z.enum(TOKEN_DISPOSITIONS).optional().catch(undefined),
  displayMode: TokenDisplayModeSchema.optional().catch(undefined),
}).strip();

// ── Token template ──────────────────────────────────────────────────────────

export const TokenTemplateImportSchema = z.object({
  name: z.string().trim().min(1).max(200),
  imageAssetRef: z.string().max(200).nullable().optional(),
  // The importer applies the template defaults (object, pog, one square) to
  // whatever is dropped here.
  type: TokenTypeSchema.catch('object'),
  disposition: TokenDispositionSchema,
  displayMode: TokenDisplayModeSchema.optional().catch(undefined),
  size: TokenSizeSchema.optional().catch(undefined),
  notes: z.string().max(5000).nullable().optional(),
  hp: ImportHpSchema,
  showHpBar: z.boolean().optional(),
  statBlock: StatBlockSchema.nullable().optional(),
  sightRadius: TokenSightRadiusSchema.nullable().optional(),
  object: TokenObjectSchema.nullable().optional().catch(undefined),
  siege: TokenSiegeSchema.nullable().optional().catch(undefined),
}).strip();

// ── Asset manifest ──────────────────────────────────────────────────────────

/**
 * The asset types an export writes, and so the only ones an import takes. A
 * campaign's documents, and anyone's avatar, are not part of a campaign
 * archive.
 */
export const IMPORTABLE_ASSET_TYPES = ['MAP', 'TOKEN', 'AUDIO'] as const;

// An asset's own name or description, as an upload sets one
// (validators/assets.ts): trimmed, and none when empty. One that is not text
// is taken as none, so an asset whose entry has neither, as in archives made
// before they were carried, is named after its file and has no description.
// The importer cuts one over the upload's limit to it and says so.
const ImportAssetTextSchema = z
  .string()
  .trim()
  .optional()
  .catch(undefined)
  .transform((text) => text || undefined);

// An asset's tags, held to what an upload may set (validators/assets.ts) and
// tidied as an upload's are. A tag that is not text or is too long is left
// out on its own, as a token's condition is; one that held U+0000 arrives
// without it, as all of an archive's text does (services/campaignImporter.ts).
// A picture tagged on 1.5.1 or earlier may have more tags than an upload now
// may, and keeps the first ones, in order. A list too long to be one an
// export wrote, or one that is not a list, imports as none, and its entries
// are not checked. Archives made before tags were carried have no list, and
// their assets none. The tag kept for the pictures Paint makes is left out,
// in any case: a save in Paint writes over a picture on its word, and an
// archive may come from anyone.
const ImportAssetTagsSchema = z
  .unknown()
  .transform((tags) => (Array.isArray(tags) && tags.length <= IMPORT_LIMITS.MAX_ASSET_TAG_ENTRIES ? tags : []))
  .pipe(z.array(z.string().catch('')))
  .transform((tags) => tidyTags(tags)
    .filter((tag) => tag.length <= ASSET_LIMITS.maxTagLength && !isDrawnMapTag(tag))
    .slice(0, ASSET_LIMITS.maxTags));

// The declared MIME type is kept for the log only: the stored type and file
// extension come from the file's own bytes, as on upload.
export const AssetEntrySchema = z.object({
  originalName: z.string().max(500),
  mimeType: z.string().max(100),
  type: z.enum(IMPORTABLE_ASSET_TYPES),
  fileSize: z.number().int().min(0),
  name: ImportAssetTextSchema,
  description: ImportAssetTextSchema,
  tags: ImportAssetTagsSchema.optional(),
  // A token picture's framing (validators/assetFraming.ts). An archive made
  // before it was carried, or one out of range, gives the whole picture.
  focusX: AssetFramingSchema.shape.focusX.optional().catch(undefined),
  focusY: AssetFramingSchema.shape.focusY.optional().catch(undefined),
  zoom: AssetFramingSchema.shape.zoom.optional().catch(undefined),
  cardFraming: CardFramingSchema.optional().catch(undefined),
}).strip();

// Each entry is checked on its own by the importer: one that is not an
// asset an archive carries (another asset type, say) is left out of the
// import and listed, as an asset whose content does not match is.
export const AssetManifestSchema = z.record(z.string().max(200), z.unknown())
  .refine(
    (obj) => Object.keys(obj).length <= IMPORT_LIMITS.MAX_FILE_COUNT,
    { message: `Asset manifest exceeds maximum of ${IMPORT_LIMITS.MAX_FILE_COUNT} assets` }
  );

// ── Types ───────────────────────────────────────────────────────────────────

export type ManifestData = z.infer<typeof ManifestSchema>;
export type CampaignSettingsData = z.infer<typeof CampaignSettingsSchema>;
export type ImportMapData = z.infer<typeof ImportMapSchema>;
export type ImportToken = z.infer<typeof ImportTokenSchema>;
export type AssetEntryData = z.infer<typeof AssetEntrySchema>;
export type CreatureTemplateData = z.infer<typeof CreatureTemplateSchema>;

// ── Spell ───────────────────────────────────────────────────────────────────

/** A campaign's own spell, as the Spell Library takes one; its game system is read as a creature's is. */
export const SpellTemplateImportSchema = CreateSpellSchema.extend({ gameSystem: z.unknown().optional() }).strip();
/** A campaign's own item as an archive carries it: its source kept, and the instance item it overrides by source and name. */
export const ItemTemplateImportSchema = CreateItemSchema.extend({
  gameSystem: z.unknown().optional(),
  source: z.string().regex(/^custom(:[a-z0-9][a-z0-9-]{0,31})?$/).catch('custom').default('custom'),
  base: z.object({ source: z.string().max(40), name: z.string().max(200) }).nullable().optional().catch(null),
}).strip();
/** The source a campaign's own class or subclass keeps: "custom", or "custom:<tag>" for an imported book's, whose texts the player-text rule (services/libraryText.ts) then still holds back. Added for Mistwarden on 2026-12-06. */
// A malformed imported tag stays imported, never becoming "custom", whose texts players read.
const classSource = z.string().regex(/^custom(:[a-z0-9][a-z0-9-]{0,31})?$/)
  .catch((ctx) => (typeof ctx.input === 'string' && ctx.input.startsWith('custom:') ? 'custom:imported' : 'custom'))
  .default('custom');
export const ClassTemplateImportSchema = CreateClassSchema.extend({ gameSystem: z.unknown().optional(), source: classSource }).strip();
export const SubclassTemplateImportSchema = CreateSubclassSchema.extend({ gameSystem: z.unknown().optional(), source: classSource }).strip();
/** A campaign's own species, background or feat, its source kept as a class's is (Mistwarden, 2026-12-06). */
export const CHARACTER_OPTION_IMPORT_SCHEMAS = {
  species: CreateSpeciesSchema.extend({ gameSystem: z.unknown().optional(), source: classSource }).strip(),
  background: CreateBackgroundSchema.extend({ gameSystem: z.unknown().optional(), source: classSource }).strip(),
  feat: CreateFeatSchema.extend({ gameSystem: z.unknown().optional(), source: classSource }).strip(),
};
export type TokenTemplateImportData = z.infer<typeof TokenTemplateImportSchema>;
export type AssetManifestData = z.infer<typeof AssetManifestSchema>;
