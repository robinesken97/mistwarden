// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.
// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.

import type { DmOnlyMark } from '@/types/dmOnly';
import type { FormSight } from '@/utils/visibilityRule';
import type { CharacterHpInfo } from '@/utils/characterHp';
import type { TokenIcon } from '@/utils/tokenIcons';
import type { GridType } from '@/utils/tokenCentre';
import type { ShelteredArea, Weather, WeatherKind } from '@/utils/weather';
// ============================================
// Mistwarden Frontend Type Definitions
// Mirrors backend API models (Prisma schema)
// ============================================

// ============================================
// Enums
// ============================================

import { GameSystem } from './gameSystem';
import type { Advancement, CampaignAutomation, ContentPolicy, LibraryEdition, RuleParams } from './librarySources';
import type { DeathSaveChange, DeathSaves } from '@/utils/rules/hitPoints';
import type { OptionalRules } from '@/utils/rules/optionalRules';
import type { DamageRollPart } from '@/utils/rules/effects/damageParts';
import type { RollTerm } from '@/utils/rules/effects/rollTerms';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { TurnEconomy } from './economy';
import type { FactSent, SharedFact, StatAction } from '@/utils/tokenMask';

/** An ability score method of the character builder (components/character/builder/abilitySkillSteps.tsx). */
export type AbilityMethod = 'standard' | 'pointBuy' | 'roll' | 'manual';

export { GameSystem };

export enum PlatformRole {
  ADMIN = 'ADMIN',
  USER = 'USER',
}

export enum CampaignRole {
  GM = 'GM',
  PLAYER = 'PLAYER',
  SPECTATOR = 'SPECTATOR',
}

/**
 * The roles the GM may give a member (PUT .../members/:userId/role). The
 * route refuses to make anyone the GM while the campaign has one, which it
 * always has when its GM asks; the seat moves only by hand-over (transferGM).
 */
export type AssignableCampaignRole = Exclude<CampaignRole, CampaignRole.GM>;

export enum CampaignStatus {
  PREPARATION = 'PREPARATION',
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  INACTIVE = 'INACTIVE',
  COMPLETED = 'COMPLETED',
  ARCHIVED = 'ARCHIVED',
}

export enum InvitationStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
}

export enum AssetType {
  MAP = 'MAP',
  TOKEN = 'TOKEN',
  AUDIO = 'AUDIO',
  AVATAR = 'AVATAR',
  DOCUMENT = 'DOCUMENT',
  OTHER = 'OTHER',
}

export enum AssetScope {
  GLOBAL = 'GLOBAL',
  USER = 'USER',
  CAMPAIGN = 'CAMPAIGN',
}

export enum MessageType {
  PLAYER = 'PLAYER',
  GM = 'GM',
  SYSTEM = 'SYSTEM',
  DICE_ROLL = 'DICE_ROLL',
  CHARACTER_ACTION = 'CHARACTER_ACTION',
  WHISPER = 'WHISPER',
}

export enum TokenLayer {
  TOKEN = 'token',
  SPIRIT = 'spirit',
}

export enum TokenType {
  PLAYER = 'player',
  NPC    = 'npc',
  OBJECT = 'object',
}

export enum TokenDisposition {
  FRIENDLY = 'friendly',
  NEUTRAL  = 'neutral',
  HOSTILE  = 'hostile',
}

export type TokenDisplayMode = 'pog' | 'top-down' | 'full-art';

/** NPC stat block — game-system-agnostic container for combat stats. */
/**
 * How proficient a creature is in a save or skill.
 * 'custom' marks a bonus set explicitly rather than derived — used for homebrew
 * and for published creatures whose printed value does not decompose into
 * ability modifier plus a whole number of proficiency bonuses.
 */
export type ProficiencyLevel = 'none' | 'proficient' | 'expertise' | 'custom';

/** Proficiency metadata backing a creature's derived save and skill bonuses. */
export interface NpcProficiencies {
  /**
   * Overrides the proficiency bonus derived from challenge rating, for the rare
   * published monster whose printed values do not match the CR table.
   */
  bonusOverride?: number;
  saves?: Record<string, ProficiencyLevel>;
  skills?: Record<string, ProficiencyLevel>;
}

export interface NpcStatBlock {
  /** Armor Class / Defense rating. None where an imported creature's is a sentence, which stands among its traits. */
  ac?: number;
  /** What the Armor Class is from, as a stat block prints it: "natural armor". */
  armorDescription?: string;
  /**
   * Maximum hit points. Optional: stat blocks saved before HP was tracked have
   * none, and callers fall back to a default (see CreatureLibrary placement).
   */
  hpMax?: number;
  /** Hit dice expression, e.g. "7d8+14" (informational) */
  hitDice?: string;
  /** Speed (e.g. "30 ft." or "30 ft., fly 60 ft.") */
  speed: string;
  /** Ability scores */
  abilities: {
    str: number;
    dex: number;
    con: number;
    int: number;
    wis: number;
    cha: number;
  };
  /**
   * Saving throw bonuses as totals, e.g. { "dex": 5, "wis": 3 }.
   * These stay the value that is displayed and rolled. Where `proficiencies`
   * has a matching entry the total is derived and rewritten on save; where it
   * does not, the stored value is preserved verbatim (which is how every stat
   * block created before proficiency tracking keeps working unchanged).
   */
  savingThrows?: Record<string, number>;
  /** Skill bonuses as totals, e.g. { "perception": 5, "stealth": 7 }. See savingThrows. */
  skills?: Record<string, number>;
  /**
   * How each bonus above is arrived at. Optional throughout — absent means
   * "legacy data, take the totals as given".
   */
  proficiencies?: NpcProficiencies;
  /** Damage vulnerabilities */
  damageVulnerabilities?: string;
  /** Damage resistances */
  damageResistances?: string;
  /** Damage immunities */
  damageImmunities?: string;
  /** Condition immunities */
  conditionImmunities?: string;
  /** Senses, e.g. "darkvision 60 ft., passive Perception 15" */
  senses?: string;
  /** Languages */
  languages?: string;
  /**
   * Attribute modifiers, used by systems that print modifiers rather than
   * scores. Fantasy d20 stat blocks give "Str +4" directly and have no
   * underlying score, so deriving one from `abilities` would be an invention.
   * Absent for 5E, where `abilities` holds scores and the modifier is
   * derived.
   */
  attributeModifiers?: {
    str: number;
    dex: number;
    con: number;
    int: number;
    wis: number;
    cha: number;
  };
  /** Challenge rating, e.g. "1/4", "5" */
  challengeRating?: string;
  /**
   * Creature level, for systems that rate creatures by level rather than
   * challenge rating (Fantasy d20). Kept separate from challengeRating so
   * neither system has to pretend to use the other's scale.
   */
  level?: number;
  /** XP value */
  xp?: number;
  /** Mistwarden, 2026-12-26: numbers that grow with the owner's level (utils/growthDrafts.ts) */
  growth?: import('@/utils/growthDrafts').CompanionGrowth;
  /** Special traits/abilities (name + description pairs) */
  traits?: Array<{ name: string; description: string }>;
  /** Actions (name + description pairs) */
  actions?: Array<{ name: string; description: string }>;
  /** Bonus actions */
  bonusActions?: Array<{ name: string; description: string }>;
  /** Reactions */
  reactions?: Array<{ name: string; description: string }>;
  /** Legendary actions */
  legendaryActions?: Array<{ name: string; description: string }>;
  /** Mistwarden, 2026-12-18: the words before the legendary actions, which say how many it can take */
  legendaryDescription?: string;
  /** The creature's lair, as an import keeps it */
  lairActions?: Array<{ name: string; description: string }>;
  regionalEffects?: Array<{ name: string; description: string }>;
  /** Creature type, e.g. "Medium humanoid (goblinoid)" */
  creatureType?: string;
  /** Alignment, e.g. "neutral evil" */
  alignment?: string;
  /** Game system this stat block is designed for */
  gameSystem?: string;
  /** Any extra freeform notes */
  notes?: string;
  /** What the creature is, in Markdown: the prose beside its stat block. The GM's alone. */
  description?: string;
}

/** Creature template from the library (DB model). */
export interface CreatureTemplate extends DmOnlyMark {
  id: string;
  name: string;
  gameSystem: GameSystem | null;
  source: string;
  challengeRating: string | null;
  creatureType: string | null;
  alignment: string | null;
  imageUrl: string | null;
  statBlock: NpcStatBlock;
  size: { width: number; height: number };
  disposition: TokenDisposition;
  displayMode: TokenDisplayMode;
  createdById: string | null;
  campaignId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What importing a Markdown file of stat blocks did, or would do in a dry run (POST /api/creatures/import-markdown). */
export interface CreatureImportReport {
  sourceTag: string;
  dryRun: boolean;
  /** The bold Armor Class lines read: each is one row that was imported, updated or refused, or one not read. */
  armorClassLines: number;
  counts: { imported: number; updated: number; kept?: number; skipped: number; errors: number; descriptions?: number };
  rows: Array<
    | {
      line: number; name: string; status: 'imported' | 'updated' | 'kept'; warnings: string[];
      /** What the file holds for it: the lines starting "- " in its lair actions and regional effects, and its description's characters. */
      lairActionItems?: number; regionalEffectItems?: number; descriptionLength?: number;
    }
    | { line: number; name: string; status: 'skipped'; reason: string }
    | { line: number; name: string; status: 'error'; errors: string[]; warnings: string[] }
  >;
}

/** Imported creatures given the shared token picture of their name. */
export interface CreaturePictureMatches {
  matched: Array<{ creature: string; sourceTag: string; picture: string; otherPicturesOfTheName: number }>;
  withoutPicture: number;
}

export interface TokenHp {
  current: number;
  max:     number;
  temp:    number;
}

/** A change to a creature token's hit points, made by the server (UpdateTokenRequest.hpChange). */
export type TokenHpChange = { delta: number } | { temp: number } | { current: number };

/** Reusable token template — saved configuration for placing tokens across maps. */
export interface TokenTemplate {
  id: string;
  name: string;
  imageUrl: string | null;
  type: TokenType;
  disposition: TokenDisposition | null;
  displayMode: TokenDisplayMode;
  size: { width: number; height: number };
  notes: string | null;
  hp: TokenHp | null;
  showHpBar: boolean;
  statBlock: NpcStatBlock | null;
  sightRadius: number | null;
  /** What an object is made of, and the siege weapon it is (Mistwarden, 2027-01-02). */
  object?: import('@/utils/rules/worldRules').TokenObject | null;
  siege?: import('@/utils/rules/siegeWeapons').TokenSiege | null;
  campaignId: string;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================
// User & Authentication
// ============================================

export interface User {
  id: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole;
  globalAssetManager: boolean;
  /** May edit or delete anyone's character template, not just their own. */
  templateEditor: boolean;
  mfaEnabled: boolean;
  avatarUrl: string | null;
  bio: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  mustChangePassword?: boolean;
  isApproved?: boolean;
  preferences?: UserPreferences | null;
  /**
   * For an administrator without two-factor authentication: when it becomes
   * required, after which the server refuses everything but enrolment. Null
   * or absent for everyone else.
   */
  adminMfaDeadline?: string | null;
  /** Whether the server lets this account create a campaign (Administration, Settings); absent counts as yes. */
  mayCreateCampaigns?: boolean;
  /** How many MFA backup codes are left; null with MFA off. */
  mfaBackupCodesRemaining?: number | null;
}

/** A campaign member's user, as the campaign routes send it. */
export type MemberUser = Pick<User, 'id' | 'displayName' | 'avatarUrl'>;

/** A chat message's author, as the message routes send it. */
export type MessageUser = Pick<User, 'id' | 'displayName'>;

/** One of the newest accounts on the Admin Panel's activity tab (GET /api/admin/activity). */
export type AdminRecentUser = Pick<
  User,
  'id' | 'email' | 'displayName' | 'platformRole' | 'mfaEnabled' | 'createdAt' | 'lastLoginAt'
>;

/**
 * A user as the Admin Panel's user list has them (GET /api/users, admins
 * only): when the account's sign-in lock ends, or null when it is not locked.
 * Absent on a user from any other route.
 */
export interface AdminListedUser extends User {
  signInLockedUntil?: string | null;
}

/** One match from the invite picker's search: never an email address. */
export type InvitableUser = Pick<User, 'id' | 'displayName' | 'avatarUrl'>;

/** GET /api/campaigns/:campaignId/invitable-users: at most 20 matches, and whether there were more. */
export interface InvitableUserSearch {
  users: InvitableUser[];
  hasMore: boolean;
}

/**
 * A shareable starter sheet. Visible to everyone; editable by its author, an
 * admin, or a user with `templateEditor`.
 *
 * Distinct from the hardcoded starter presets served by
 * `/api/characters/templates/:system/:name`, which are compiled into the
 * backend rather than stored as rows.
 */
export interface CharacterTemplate {
  id: string;
  name: string;
  description: string | null;
  gameSystem: GameSystem | null;
  /** Always a GLOBAL asset — a template is readable by everyone, so its image must be too. */
  tokenImageUrl: string | null;
  data: unknown;
  createdById: string | null;
  createdBy: { id: string; displayName: string } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A template as the list sends it: everything but the sheet, which
 * GET /api/character-templates/:id serves.
 */
export type CharacterTemplateSummary = Omit<CharacterTemplate, 'data'> & Pick<CharacterSummary, 'classes' | 'level'>;

// ============================================
// Admin Types
// ============================================

export interface AssetTypeStat {
  type: string;
  count: number;
  sizeBytes: number;
}

/** GET /api/admin/health: whether each part of the server is working. */
export interface AdminHealth {
  status: 'healthy' | 'degraded';
  services: { api: 'ok'; database: 'ok' | 'error'; websocket: 'ok' | 'error' };
  /** Live connections open now. */
  connections: number;
}

/** How full the disk holding the uploads folder is (GET /api/admin/stats). */
export interface UploadsDisk {
  totalBytes: number;
  /** What the server can still write. */
  freeBytes: number;
  /** Whole percent used, as `df` counts it. */
  usedPercent: number;
  /** More than 80% full. */
  warning: boolean;
}

export interface SystemStats {
  userCount: number;
  campaignCount: number;
  activeCampaignCount: number;
  totalStorageBytes: number;
  activeSessionCount: number;
  sessionCount: number;
  characterCount: number;
  mapCount: number;
  assetBreakdown: AssetTypeStat[];
  /** Null when the server could not read the disk. */
  uploadsDisk?: UploadsDisk | null;
  /** Accounts that signed up and wait for an administrator; none from a server before this count. */
  pendingApprovals?: number;
}

export interface AdminSystemSettings {
  id: string;
  instanceName: string;
  timezone: string;
  allowRegistration: boolean;
  requireAdminApproval: boolean;
  /** Whether a campaign's invitation link may create an account while registration is closed (Mistwarden). */
  inviteLinksCreateAccounts: boolean;
  /** Whether everyone may create a campaign, and so be a DM; off, administrators only (Mistwarden). */
  usersCreateCampaigns: boolean;
  /** Whether every signed-in user reads imported texts in the instance library outside a campaign (Mistwarden). */
  usersReadImportedTexts: boolean;
  themeId: string;
  customThemeColors: Record<string, string> | null;
  fontId: string;
  customLogoUrl: string | null;
  customFaviconUrl: string | null;
  customMascotUrl: string | null;
}

export interface AppearanceSettings {
  /** The instance's name, which the browser tab shows. */
  instanceName: string;
  themeId: string;
  customThemeColors: Record<string, string> | null;
  fontId: string;
  customLogoUrl: string | null;
  customFaviconUrl: string | null;
  customMascotUrl: string | null;
}

export interface AdminActivitySession {
  id: string;
  sessionNumber: number;
  startedAt: string;
  endedAt: string | null;
  campaign: { id: string; name: string };
}

export interface AdminOnlineUser {
  id: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole;
  lastLoginAt: string | null;
  sessionExpiry: string | null;
}

export interface AdminSystemLog {
  id: string;
  level: string;
  message: string;
  /** The administrator who acted; null for the instance's own lines. */
  userId: string | null;
  /** That administrator's account as it is now; null when there is none, or it has been deleted. */
  actor: { id: string; email: string; displayName: string } | null;
  context: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminActivityData {
  recentUsers: AdminRecentUser[];
  recentSessions: AdminActivitySession[];
  onlineUsers: AdminOnlineUser[];
  recentLogs: AdminSystemLog[];
}

// ============================================
// Public Server Config
// ============================================

/** Upload limits in bytes, keyed by asset type — served by GET /api/config. */
/**
 * The limits a self-hoster can set, one per MAX_<TYPE>_SIZE_MB variable. The
 * same shape comes back from GET /api/config and GET /api/admin/config, so it
 * is declared once here. OTHER is not uploadable and is never reported.
 */
export interface ServerUploadLimits {
  MAP: number;
  TOKEN: number;
  AUDIO: number;
  AVATAR: number;
  DOCUMENT: number;
}

export interface ServerConfig {
  uploadLimits: ServerUploadLimits;
  maxUploadBytes: number;
  /**
   * Whether this instance can send email at all. A bare boolean — the SMTP
   * host, port and credentials stay on the admin-only config endpoint. Used to
   * disable the "also email them" option on a campaign invitation rather than
   * offering something that would silently do nothing.
   */
  smtp?: { configured: boolean };
  /** Mistwarden: whether a GM's writing help is set up on this server. */
  ai?: { enabled: boolean };
  /** Mistwarden: whether a GM may play YouTube videos as table music (YOUTUBE_ENABLED). */
  youtube?: { enabled: boolean };
  /** Mistwarden: whether an admin uploaded a fillable sheet form PDF (GET /api/sheet-form). */
  sheetForm?: { available: boolean };
}

// ============================================
// Admin Types (extended)
// ============================================

export interface AdminServerConfig {
  uploadLimits: ServerUploadLimits;
  sessionTimeoutMs: number;
  rememberMeTimeoutMs: number;
  smtp: {
    configured: boolean;
    host: string | null;
    port: number;
    user: string | null;
    secure: boolean;
  };
}

export interface AdminBackup {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

/** A backup just made (POST /api/admin/backups), with why the restore would refuse it, if it would. */
export interface CreatedBackup extends AdminBackup {
  warning?: string;
}

/** A file in the uploads folder that no asset names (GET /api/admin/orphaned-files). */
export interface OrphanedFile {
  /** Relative to the uploads folder. */
  path: string;
  size: number;
  modifiedAt: string;
}

export interface OrphanedFilesReport {
  /** At most 5,000, sorted by path; `total` counts them all. */
  files: OrphanedFile[];
  total: number;
  totalBytes: number;
  /** Files no asset names that changed too recently to judge, and are not listed. */
  recent: number;
  minimumAgeMinutes: number;
}

export interface OrphanedFilesDeletion {
  deleted: string[];
  /** Named, but not a leftover file by the time of the delete. */
  skipped: string[];
  failed: string[];
}

export interface AuthResponse {
  message: string;
  user: User;
  mustChangePassword?: boolean;
  pendingApproval?: boolean;
}

export interface MFARequiredResponse {
  mfaRequired: true;
  message: string;
}

export interface MFASetupResponse {
  message: string;
  qrCodeUrl: string;
  secret: string;
}

export interface MFAVerifyResponse {
  message: string;
  backupCodes: string[];
}

export interface MFALoginResponse {
  message: string;
  user: User;
  mustChangePassword?: boolean;
  backupCodeUsed?: boolean;
  remainingBackupCodes?: number;
  warning?: string;
}

// ============================================
// Campaign
/** What spending inspiration does: advantage (2014 rules), reroll (2024 rules) or both. */
export type InspirationEffect = 'advantage' | 'reroll' | 'both';
// ============================================

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  gameSystem: GameSystem | null;
  status: CampaignStatus;
  currentMapId: string | null;
  /** The current scene's picture, in the campaign list and for its GM alone. */
  currentMapImageUrl?: string;
  vibeSettings: VibeSettings;
  currentVibe: string | null;
  spiritLayerEnabled: boolean;
  /** The DM tools have the Spirit tab (Campaign Settings). */
  spiritLayerTool?: boolean;
  spiritLayerStyle: string;
  chatCooldownEnabled: boolean;
  chatCooldownSeconds: number;
  /** Members who are not the DM read chat and rolls from before they joined. */
  showOlderMessages?: boolean;
  /** Players may draw on the map and point the laser; the GM always may. */
  playersMayDraw: boolean;
  /** Hours without play after which an open session ends by itself; 0: never. */
  endSessionAfterHours?: number;
  /** A token placed from a creature takes the stat block's size; off, it starts at 1x1. */
  useCreatureSize?: boolean;
  /** The sheets show the weight a character carries and what it does to them; off, they hide it. Absent, on. */
  trackEncumbrance?: boolean;
  /** Players read the text of a spell imported from Markdown; off, only the GM and an administrator do. */
  playersReadImportedTexts?: boolean;
  /** Players may ask the server's AI for a backstory or a session summary. Absent, off. */
  playersMayUseAi?: boolean;
  /** Drafts a player gets per UTC day. */
  aiDraftsPerDay?: number;
  /** Players are told a creature's damage defenses (resistance, "11 becomes 5"); off, only the GM and a character's owner are. */
  playersSeeDefenses?: boolean;
  /** Players are told a creature's Armor Class and a spell's save DC in combat results; off, only the GM is (their own cast and saves always). */
  playersSeeTargetNumbers?: boolean;
  /** When on, players need GM approval per character before applying a level-up. */
  requireLevelUpApproval?: boolean;
  /** Inspiration is a count (0-99) the GM awards; off, at most one, the rules default. */
  inspirationAsPoints?: boolean;
  /** What spending inspiration does; absent, reroll. */
  inspirationEffect?: InspirationEffect;
  /** The rules edition, which decides the library sources the campaign lists. */
  edition?: LibraryEdition;
  /** How far the table automates each rule; stored only so far. */
  automation?: CampaignAutomation;
  /** How characters level: at the GM's word (milestone, the default) or by experience points. */
  advancement?: Advancement;
  /** The in-game date (utils/calendar.ts); null where none is kept. */
  calendar?: { day: number; minute: number } | null;
  /** The rule parameters; a parameter left out has its 2014 value. */
  rules?: Partial<RuleParams>;
  /** The optional rules on or off (utils/rules/optionalRules.ts); a rule left out has its default. */
  optionalRules?: Partial<OptionalRules>;
  /** Which books' content the campaign lists. */
  contentPolicy?: ContentPolicy;
  /** The ability score methods the character builder offers; absent, all four. */
  abilityMethods?: AbilityMethod[];
  /** The user's practice campaign, which its GM can reset; set by the server alone. */
  isPractice?: boolean;
  createdAt: string;
  updatedAt: string;
  lastPlayedAt: string | null;
  memberships?: CampaignMembership[];
  /**
   * The requesting user's role in this campaign.
   *
   * Sent by `GET /campaigns` and `GET /campaigns/:id` (see `userRole: m.role`
   * in backend/src/routes/campaigns.ts), but it was missing from this interface
   * — code that needed it annotated the value as `any` to get at it, which is
   * how the omission survived.
   */
  userRole?: CampaignRole;
  /**
   * NOTE: from `GET /campaigns/:id` these are METADATA ONLY — the
   * `tokens`/`wallSegments`/`fogData`/`lights`/`annotations` map blobs and the
   * character `data` sheet are NOT included. Fetch the active map via
   * `GET /maps/:id` and a full sheet via `GET /characters/:id`. The types stay
   * full because those endpoints return full objects; do not read the omitted
   * fields off these embedded arrays.
   */
  maps?: CampaignMap[];
  characters?: Character[];
  /** Most recent open (non-ended) session, if any — populated by GET /campaigns/:id */
  activeSession?: OpenSession | null;
}

export interface VibeSettings {
  /** The server treats a missing flag as on, for settings saved before it existed. */
  enabled?: boolean;
  periods: VibePeriod[];
  [key: string]: unknown;
}

export interface VibePeriod {
  name: string;
  hue: string;
  filter: string;
  audio?: string | null;
  /** Which of a map's pictures it shows; left out by periods stored before it existed (utils/periodPicture.ts). */
  picture?: 'day' | 'night';
  /** While in force, Global light is off on every map, so lights and darkvision decide (utils/lightsDecide.ts). Left out: off. */
  lightsDecide?: boolean;
}

/**
 * Mistwarden, 2026-11-27: a picture in a campaign's gallery. A player is sent
 * only the pictures shown to them, without folder and who else sees them.
 */
export interface GalleryPicture {
  id: string;
  assetId: string;
  name: string;
  folder?: string;
  shownToAll?: boolean;
  shownTo?: string[];
  url: string;
  thumbnailUrl: string;
  /** The GM's alone. */
  updatedAt?: string;
  /** A player's alone: since when they see it, null when that was not kept yet. */
  shownAt?: string | null;
}

/**
 * Mistwarden, 2026-12-14: GET /gallery. `folders` is the GM's alone: every
 * folder a picture is in, in the GM's order ("" the top level, not listed).
 * A player is never sent it.
 */
export interface GalleryList {
  pictures: GalleryPicture[];
  folders?: string[];
}

/** PATCH /gallery/folders/rename: how many pictures moved, and the folders in order after. */
export interface GalleryFolderRenameResult {
  moved: number;
  folders: string[];
}

export interface CampaignMembership {
  id: string;
  userId: string;
  campaignId: string;
  role: CampaignRole;
  characterIds: string[];
  joinedAt: string;
  /** The member's colour at the table (utils/playerColor.ts). */
  color?: string | null;
  user?: MemberUser;
}

export interface CampaignInvitation {
  id: string;
  campaignId: string;
  userId: string;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string | null;
  campaign?: {
    id: string;
    name: string;
    description: string | null;
    gameSystem: GameSystem | null;
    status: CampaignStatus;
    owner?: {
      displayName: string;
    };
    /** The member who runs the game, which is not the owner once it is handed over. */
    gm?: {
      displayName: string;
    } | null;
  };
}

/** A campaign's invitation link as its GM reads it: never the link itself. */
export interface InviteLinkState {
  createdAt: string;
  expiresAt: string;
  maxUses: number;
  /** The places taken. */
  uses: number;
  /** Those who joined with it, also where they left since. */
  joined: number;
  /** Places kept for accounts made with it and approved, whose people have not come in yet. */
  held: number;
  /** Places taken by somebody who declined, or whose account was deleted, before they came in. */
  gone: number;
}

/** What the Invite player window reads: the link, or null without one, and how many accounts made with one wait for approval. */
export interface InviteLinkOverview {
  link: InviteLinkState | null;
  waiting: number;
  /** Whether somebody without an account can make one with a link. */
  canCreateAccount: boolean;
}

/** A link just made: the only answer that carries its address and QR code (an image as a data URL). */
export interface MadeInviteLink {
  link: InviteLinkState;
  url: string;
  qrCode: string;
}

/** What an invitation link opens. */
export interface OpenedInviteLink {
  campaignName: string;
  gmName: string | null;
  /** The campaign's id for somebody already in it. */
  memberOf: string | null;
  canCreateAccount: boolean;
  /** Whether an account made here waits for an administrator first. */
  needsApproval: boolean;
}

/** An invitation as the campaign's GM lists them. */
export interface CampaignInvitationSummary {
  id: string;
  userId: string;
  createdAt: string;
  expiresAt: string | null;
  user: { displayName: string };
}

// ============================================
// Session
// ============================================

export interface Session {
  id: string;
  campaignId: string;
  sessionNumber: number;
  startedAt: string;
  endedAt: string | null;
  savedState: SessionState | null;
  notes: string | null;
}

/**
 * One of the caller's own notes, as the list returns it.
 *
 * No `content`: a note runs to tens of thousands of characters and the list
 * would otherwise move megabytes every time the panel opened. The body arrives
 * from `getNote`, one note at a time.
 */
/** The Notes panel's tabs. */
export type NoteKind = 'note' | 'lore' | 'session';

export interface PersonalNoteSummary {
  id: string;
  title: string;
  /** Which tab it is on; absent from a left campaign's notes and from older answers, which mean 'note'. */
  kind?: NoteKind;
  /** On lore the GM wrote: whether the campaign's players can read it. */
  shared?: boolean;
  /** The GM's shared lore, in a player's list: read-only. */
  fromGm?: boolean;
  /** The folder it is filed in ("Act I/Arc C"), null at the top level. Absent from a left campaign's notes. */
  folder?: string | null;
  /** Its place in its folder, null until moved. */
  sortIndex?: number | null;
  /** Absent from the GM's shared lore. */
  createdAt?: string;
  /** On the GM's shared lore the same as `shownAt`. */
  updatedAt: string | null;
  /** On the GM's shared lore alone: since when the reader sees it, null when that was not kept yet. */
  shownAt?: string | null;
}

/**
 * A document as it appears in a campaign's shared list.
 *
 * `id` is the asset id, used with the document serving route. A document is
 * private to whoever uploaded it until a GM shares it with a campaign; this is
 * the shape the list of shared documents comes back in.
 */
export interface CampaignDocument {
  id: string;
  name: string;
  description: string | null;
  /** The stored file's name, whose extension the document is served by. */
  filename: string;
  originalName: string;
  /** As declared at upload. Not what the file is served as. */
  mimeType: string;
  fileSize: number;
  /** The GM's alone, as `linkedAt` is. */
  createdAt?: string;
  /** Null once the uploader's account is deleted. */
  uploadedBy: { id: string; displayName: string } | null;
  linkedAt?: string;
  /** A player's alone: since when they see it, null when that was not kept yet. */
  shownAt?: string | null;
  /**
   * Who shared it. For the campaign's own document this is its uploader, so it
   * is null once that account is deleted, as uploadedBy is.
   */
  linkedBy: { id: string; displayName: string } | null;
  /**
   * True when shared into the campaign by link, which the GM can undo. False
   * when it is the campaign's own document, created or uploaded at CAMPAIGN
   * scope, where there is no link to remove.
   */
  shared: boolean;
  /** In the GM's list alone: where the Documents tab files it, a path ("Handouts" until the GM moves it). */
  folder?: string;
  /** Whether the GM keeps it from the players not in `shownTo`. Only the GM's list carries a true. */
  hidden: boolean;
  /**
   * In the GM's list alone: the members a hidden document is shown to all the
   * same, by user id. Everyone is `hidden` false, nobody `hidden` true with an
   * empty list.
   */
  shownTo?: string[];
  /**
   * Whether the server will take an edit of its text from the signed-in
   * user, by the rule for deleting it. Offer Edit on this alone.
   */
  canEdit: boolean;
}

/**
 * A saved dice roll, offered beside the dice keys.
 *
 * Private to whoever saved it and scoped to one campaign, so a table's homebrew
 * rolls do not follow you into an unrelated game. The expression is checked when
 * it is saved against the code that rolls it, so a stored macro can always be
 * rolled.
 */
export interface DiceMacro {
  id: string;
  userId: string;
  campaignId: string;
  name: string;
  expression: string;
  /** Who it is rolled as while the Character box is empty; free text, naming no character. */
  characterName: string | null;
  /** What it is rolled for; without one, its name. */
  purpose: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A note with its Markdown source. */
export interface PersonalNote extends PersonalNoteSummary {
  content: string;
}

/**
 * A campaign the caller is no longer in and still has notes or dice macros
 * in (GET /api/campaigns/left). Notes are titles only, newest edit first.
 */
export interface LeftCampaignSummary {
  id: string;
  name: string;
  notes: PersonalNoteSummary[];
  macros: DiceMacro[];
}

/**
 * One campaign the caller has left (GET /api/campaigns/left/:campaignId):
 * note titles, newest edit first, and macros. A note's text comes from
 * GET /api/campaigns/left/:campaignId/notes/:noteId, one note at a time, or
 * from GET /api/campaigns/left/:campaignId/notes, all of them in one answer.
 */
export interface LeftCampaignDetail {
  campaign: { id: string; name: string };
  notes: PersonalNoteSummary[];
  macros: DiceMacro[];
}

/**
 * A past session as the history list returns it.
 *
 * Deliberately without `savedState`: that is a large blob of token positions
 * kept for resuming a session, and the server does not send it here.
 */
export interface SessionSummary {
  id: string;
  sessionNumber: number;
  startedAt: string;
  endedAt: string | null;
  /** Time between an end and its reopening: no part of the session's length. */
  closedMs?: number;
  notes: string | null;
}

/** A past session with its recap, as the DM's download of the campaign's notes has it. */
export type CampaignRecap = Pick<SessionSummary, 'id' | 'sessionNumber' | 'startedAt' | 'endedAt'> & { notes: string };

/** The session that has started and not ended, running or paused. */
export interface OpenSession {
  id: string;
  sessionNumber: number;
  startedAt: string;
  closedMs?: number;
  /** A reopened session's notes so far. */
  notes?: string | null;
}

export interface SessionState {
  sessionId: string;
  savedAt: string;
  mapId: string;
  tokens: Token[];
  spiritLayerVisible: boolean;
  currentVibe: string;
  annotations: Annotation[];
}

// ============================================
// Character
// ============================================

/** Who plays a character while its owner is away, and until when (backend services/standIn.ts standInView). */
export interface StandInView { userId: string; until: 'session' | 'manual' }

export interface Character {
  id: string;
  userId: string;
  campaignId: string | null;
  gameSystem: GameSystem | null;
  name: string;
  data: CharacterData;
  tokenImageUrl: string | null;
  createdAt: string;
  updatedAt: string;
  /** The member who stands in for the owner: in a campaign's payload alone. */
  standIn?: StandInView | null;
  /** Whether its sheet is an NPC's: in the DM's campaign payload alone. */
  npc?: boolean;
  /**
   * The owner, as GET /api/characters/:id gives it to anyone who may read the
   * character. Absent from every other response, live updates included.
   */
  user?: { id: string; displayName: string; avatarUrl: string | null };
  /** Per-character GM approval flag for Campaign.requireLevelUpApproval. */
  levelUpApproved?: boolean;
  /** The level training covers, under the table rule levelUpTraining. */
  trainedForLevel?: number | null;
  /** Included by GET / PUT /api/characters/:id when assigned to a campaign. */
  campaign?: { id: string; name: string; requireLevelUpApproval?: boolean; trackEncumbrance?: boolean; inspirationAsPoints?: boolean; inspirationEffect?: InspirationEffect; advancement?: Advancement; automation?: CampaignAutomation; rules?: Partial<RuleParams>; optionalRules?: Partial<OptionalRules> } | null;
}

/** A character returned by GET /api/campaigns/:campaignId/characters/overview (GM only). */
export interface GmOverviewCharacter extends Character {
  owner: { id: string; displayName: string; avatarUrl: string | null; role: CampaignRole } | null;
}

/**
 * A character as GET /api/characters lists it: everything but the sheet,
 * which GET /api/characters/:id serves, plus the campaign it is in.
 */
export type CharacterSummary = Omit<Character, 'data'> & {
  campaign?: { id: string; name: string } | null;
  /** A 5E character's classes; absent where its sheet names none, and in other systems. */
  classes?: Array<{ name: string; level: number }>;
  /** The sum of their levels, absent with them. */
  level?: number;
};

/**
 * Character data union type - supports all game systems
 * Import specific types from './game-systems' for type-safe access
 */
export type CharacterData =
  | import('./game-systems').FifthEditionCharacterData
  | import('./game-systems').FantasyD20CharacterData
  | import('./game-systems').HorrorD100Sheet
  // A character with no game system stores a flexible sheet here. The union
  // omitted it, so `Character.data` never admitted a shape it demonstrably
  // holds — invisible while the flexible editor's props were `any`.
  | import('./flexible-character-sheet').FlexibleCharacterData;

// ============================================
// Map & Tokens
// ============================================

export interface CampaignMap {
  id: string;
  campaignId: string;
  name: string;
  imageUrl: string;
  baseLayerUrl: string;
  spiritLayerUrl: string | null;
  /** Drawn instead of imageUrl, the same pixel size, while the time of day shows the night picture; null for none. */
  nightImageUrl?: string | null;
  width: number;
  height: number;
  /** Pixels between neighbouring cell centres, squares and hexes alike; not necessarily whole. */
  gridSize: number;
  /** Squares, or hexes with a point or a flat side at the top (utils/tokenCentre.ts). Absent on older payloads means squares. */
  gridType?: GridType;
  /** Where the grid starts, in map pixels from the frame's top-left corner. Absent means 0. */
  gridOffsetX?: number;
  gridOffsetY?: number;
  /** The picture's size in map pixels, laid from the frame's corner and not stretched; null or absent is stretched across the frame (utils/gridCalibration.ts). */
  pictureWidth?: number | null;
  pictureHeight?: number | null;
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
  /** Tokens stand on whole squares. Off lets anyone stop one between squares; a hex map always snaps. Absent on older payloads means on. */
  snapTokens?: boolean;
  /** The colour a map drawn in the app was made in, as #rrggbb; null for one made from a picture. */
  drawnBackground: string | null;
  /** How the GM has the grid drawn for everyone: its colour as #rrggbb. Absent on older payloads means #000000. */
  gridColor?: string;
  /** How opaque the grid is, 0.1 to 1. Absent on older payloads means 0.4. */
  gridOpacity?: number;
  /** The grid's line width on screen: 1 thin, 2 medium, 3 thick pixels. Absent on older payloads means 2. */
  gridLineWidth?: 1 | 2 | 3;
  /** The picture has a grid of its own: the overlay is hidden for everyone, snapping and measuring go on. Absent on older payloads means shown. */
  gridLinesHidden?: boolean;
  /** A scene template: never the current map, so only the GM is sent one. Absent on older payloads means false. */
  isTemplate?: boolean;
  /** The folder the GM files it in ("Act I/Arc C"), null at the top level. The GM's alone: null or absent for anyone else. */
  folder?: string | null;
  /** Its place in its folder, null until moved. The GM's alone. */
  sortIndex?: number | null;
  /** When the GM pinned it to the top of the Scenes panel (ISO time), null if not pinned. The GM's alone. */
  pinnedAt?: string | null;
  tokens: Token[];
  annotations: Annotation[];
  wallSegments?: import('./walls').WallSegment[];
  fogData?: import('./walls').FogState | null;
  lightingEnabled?: boolean;
  /** Manual fog of war on this map. Absent on older payloads means on. */
  fogEnabled?: boolean;
  /** Everything in line of sight is lit. Absent on older payloads means on. */
  globalIllumination?: boolean;
  /** Explored areas are remembered per player. Absent on older payloads means on. */
  explorationEnabled?: boolean;
  /** Squares of difficult terrain the GM painted (utils/movementCost.ts). Absent on older payloads means none. */
  difficultCells?: import('./movement').GridCell[];
  /** The scene's conditions, such as rain or a hot day, in the DM's words. Players are sent the shown ones, without `shown`. Absent on older payloads means none. */
  sceneConditions?: Array<{ id: string; label: string; shown?: boolean; effects: Array<'rangedDisadvantage' | 'sightPerceptionDisadvantage' | 'hearingPerceptionDisadvantage' | 'hotWeather' | 'strongWind' | 'extremeHeat' | 'extremeCold' | 'highAltitude'>; /** The GM's alone: a save every so many minutes, and the server's count of those since the last. */ save?: { ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'; dc: number; everyMinutes: number }; passedMinutes?: number }>;
  /** The scene's weather; null means none was ever set. The page draws what `weather:state` says (stores/weatherStore.ts). */
  weather?: Weather | null;
  /** Boxes no weather falls inside. The DM's alone: a player is always sent an empty list here. */
  shelteredAreas?: ShelteredArea[];
  lights?: import('./walls').LightSource[];
  /** A travel map's journey (types/travel.ts). Absent on any other map and on older payloads. */
  travel?: import('./travel').MapTravel;
  /** The travel map a fight on the way was opened from: the DM goes back to it in one press. The DM's alone. */
  travelFrom?: { mapId: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export type TokenAttitude = 'friendly' | 'indifferent' | 'hostile';

export interface Token {
  id: string;
  /**
   * Mistwarden, 2026-11-27: the symbol drawn when the token has no picture
   * (utils/tokenIcons.ts). Null or absent works it out; a player is sent it
   * worked out from the stat block they are not sent. GM only on write.
   */
  icon?: TokenIcon | null;
  /** The GM keeps the name from the table: a player is sent it blank, and never this flag. GM only. */
  nameHidden?: boolean;
  /** The whole party's one token on a travel map: everyone sees from it, and its route is drawn from it. GM only on write. */
  party?: boolean;
  /** A place's own scene, opened from the Travel card. The DM's alone. */
  sceneId?: string | null;
  /** How many hexes round a hidden place stay under the fog (1 to 3, 1 without it). The DM's alone. */
  hiddenGround?: number;
  characterId: string | null;
  name: string;
  imageUrl: string;
  position: Position;
  size: Size;
  layer: TokenLayer;
  visible: boolean;
  controlledBy: string | null;
  rotation: number;
  conditions: string[];
  metadata: Record<string, unknown>;
  // Token type system
  type:        TokenType;
  disposition: TokenDisposition | null;
  /** How an NPC takes to the party; the DM's alone. */
  attitude?: TokenAttitude | null;
  hp:          TokenHp | null;
  showHpBar:   boolean;
  /** The GM's notes. Never sent to players (tokenSentTo), so absent for them. */
  notes?:      string | null;
  initiative:  number | null;
  /**
   * Darkvision, in grid squares: how far the token makes things out with no
   * light (0 = none; 12 = 60 ft at 5 ft a square). It never limits how far a lit thing can be
   * noticed. Decides what the server sends, so only the GM may change it.
   */
  sightRadius?: number;
  /**
   * The senses beyond darkvision (Mistwarden, 2026-12-14; utils/visibilityRule.ts).
   * Blindsight and truesight are radii in grid squares like `sightRadius` (0 or
   * absent = none): blindsight sees a creature within it through walls,
   * truesight sees in the dark and in magical darkness and sees invisible
   * creatures, within it and in line of sight. `seesInvisible` sees invisible
   * creatures; `ignoresMagicalDarkness` lets darkvision work in magical
   * darkness. Sent to the controller only, GM only on write.
   */
  blindsightRadius?: number;
  truesightRadius?: number;
  seesInvisible?: boolean;
  ignoresMagicalDarkness?: boolean;
  /** In a form (Wild Shape, Polymorph): its special senses, in place of the four above (utils/visibilityRule.ts formSensed). Server-written. */
  formSight?: FormSight;
  /** Display mode: pog (circular + border), top-down (circular, no border), full-art (rectangular, alpha). Default: pog */
  displayMode?: TokenDisplayMode;
  /** NPC stat block — populated when placing from creature library or entered manually. */
  statBlock?: NpcStatBlock | null;
  /** ID of the creature template this token was created from (if any). */
  creatureTemplateId?: string | null;
  /**
   * The GM has hidden what this token is. Players who do not control it are
   * sent it with its identity masked (utils/tokenMask.ts); only the GM may set it.
   */
  obscured?: boolean;
  /**
   * A torch or lantern the token carries, lit at its centre and moving with
   * it. It lights things for a player only while the token is theirs or in
   * their line of sight (visibilityRule.ts carriedLightCounts). GM only.
   */
  light?: import('./walls').CarriedLight | null;
  /**
   * The token this one rides; the two move as one whichever is moved. Sent
   * to a player only with the mount itself (utils/tokenMask.ts).
   */
  mountedOn?: string | null;
  /** How its mount acts in a fight (backend services/riding.ts): `withRider`, on the rider's turn with Dash, Disengage and Dodge alone, or `alone`, on a turn of its own. Counts only while it rides. */
  mountActs?: 'withRider' | 'alone' | null;
  /** Mistwarden, 2026-12-25: the spell that summoned it (backend services/summons.ts). Whole for the DM, without the caster for its controller, absent for anyone else. */
  summon?: { spell: string; slotLevel: number | null; concentration: boolean; casterCharacterId?: string } | null;
  /** Mistwarden, 2027-01-01: whether the features of its summoner or owner count on it. Sent to the DM alone. */
  boons?: 'on' | 'off' | null;
  /** The GM's alone: the form a stat block creature is in, what it concentrates on and the saves it owes (backend utils/creatureState.ts, the part read here). */
  creatureState?: { /** The scene is its lair (backend services/regionalEffects.ts). */ lair?: true; form?: { name: string; size: { width: number; height: number } }; concentration?: CreatureConcentration } | null;
  /** The GM's alone: a stat block creature a spell turned into another, and what it was (backend websocket/shared.ts TurnedToken, the part read here). */
  turned?: { effectId: string; name: string; source: { kind: 'spell' | 'feature'; name: string }; permanent?: boolean; was: Pick<Token, 'statBlock' | 'hp' | 'size' | 'imageUrl' | 'creatureTemplateId' | 'creatureState'> } | null;
  /**
   * False: the token gives its controller no sight (a familiar, a mount,
   * someone unconscious); it is still drawn. Absent is true. Sent only to the
   * controller; GM only on write.
   */
  visionEnabled?: boolean;
  /**
   * Players who see this obscured token unmasked (as not obscured). The GM's
   * alone: never sent to any player. GM only on write.
   */
  revealedTo?: string[];
  /**
   * At 0 hit points or fewer, sent to a player in place of `hp` they may not
   * see (utils/tokenMask.ts); never stored. Where `hp` is known, it decides.
   */
  down?: boolean;
  /**
   * Mistwarden, 2026-12-14: the stat block's actions, bonus actions and
   * reactions, sent to the token's controller alone in place of the stat
   * block (utils/tokenMask.ts statBlockActions); never stored.
   */
  statActions?: StatAction[];
  /** It acts only for its owner's bonus action: sent to the player who controls it, beside `statActions`. */
  onCommand?: true;
  /** What of its stat block the DM shares, in words: sent to whoever is sent the token whole. */
  facts?: FactSent[];
  /** The DM's alone: those facts as they are kept (`token.fact.share`). */
  sharedFacts?: SharedFact[];
  /**
   * Mistwarden, 2026-12-13: the conditions of `conditions` the GM keeps DM
   * only. Players are sent the token without them and without this list
   * (utils/tokenMask.ts). GM only on write; never on a token bound to a character.
   */
  hiddenConditions?: string[];
  /** Mistwarden, 2026-12-13: how high the token flies, in feet; absent or 0 on the ground. */
  elevation?: number;
  /** Mistwarden, 2026-12-25: what an object token is made of (backend utils/rules/worldRules.ts); GM only, never sent to a player. */
  object?: import('@/utils/rules/worldRules').TokenObject | null;
  /** Mistwarden, 2027-01-02: the siege weapon an object token is (utils/rules/siegeWeapons.ts); a player is sent its steps and `done` alone (`SiegeSent`). */
  siege?: import('@/utils/rules/siegeWeapons').TokenSiege | null;
  /** The steps taken of late, the DM's alone; written by the server only. */
  siegeLog?: import('@/utils/rules/siegeWeapons').SiegeLogEntry[];
}

export interface Position {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Annotation {
  id: string;
  type: 'circle' | 'line' | 'rectangle' | 'polygon';
  position: Position;
  color: string;
  [key: string]: unknown;
}

/**
 * One member of a campaign roster, from `GET /campaigns/:id/characters`.
 *
 * The characters here are deliberately not `Character`: the endpoint strips the
 * `data` sheet and returns a derived `hp` in its place, so that no campaign
 * member can read another player's sheet off the roster.
 */
export interface RosterMember {
  userId: string;
  userName: string;
  userAvatar: string | null;
  role: CampaignRole;
  joinedAt: string;
  characters: {
    id: string;
    name: string;
    tokenImageUrl: string | null;
    /** The member who stands in for the owner, by name. */
    standIn?: { name: string; online: boolean };
    /** Whether its sheet is an NPC's: to the DM alone. */
    npc?: boolean;
    gameSystem: GameSystem | null;
    userId: string;
    hp: CharacterHpInfo | null;
    /** The symbol the sheet's class gives a token with no picture (Mistwarden, 2026-11-27). */
    icon?: TokenIcon | null;
    /** A 5E sheet's classes by name and level, and the levels' sum; absent where it has none. */
    classes?: { name: string; level: number }[];
    level?: number;
    /** The Bardic Inspiration die the sheet holds; a creature holds one at a time. */
    inspirationDie?: { die: number; from: string };
  }[];
}

// ============================================
// Asset
// ============================================

/**
 * A campaign that stops an account being deleted: its owner is its GM. An
 * admin clears it by handing the GM seat to one of `members`, or deleting it.
 */
export interface DeletionBlocker {
  id: string;
  name: string;
  members: { userId: string; displayName: string; role: string }[];
}

/** A ZIP import into the asset library (POST /api/assets/import-zip), as its progress is reported. */
export interface AssetZipImportJob {
  id: string;
  status: 'running' | 'done' | 'failed';
  total: number;
  processed: number;
  imported: { id: string; name: string }[];
  /** At most 500 listed; skippedCount counts them all. */
  skipped: { file: string; reason: string }[];
  skippedCount: number;
  duplicates: string[];
  duplicateCount: number;
  message?: string;
}

export interface Asset {
  id: string;
  type: AssetType;
  scope: AssetScope;
  /**
   * Null once the uploader's account is deleted, on the files that outlive it:
   * campaign and global uploads, and personal files something still uses. The
   * avatar and the personal files nothing uses are deleted with the account.
   */
  uploadedById: string | null;
  campaignId: string | null;
  filename: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  name: string;
  description: string | null;
  tags: string[];
  /** How a token picture sits in its circle (utils/framing.ts): 0.5, 0.5 and 1 until set. */
  focusX?: number;
  focusY?: number;
  zoom?: number;
  createdAt: string;
  /** Populated by backend include — available in list responses */
  uploadedBy?: { id: string; displayName: string } | null;
  campaign?: { id: string; name: string } | null;
  /**
   * In the asset list only: whether the server will let this user delete the
   * asset, move it out of its scope, or rewrite it if it is a text document,
   * by the rule those routes apply.
   */
  canChange?: boolean;
}

/** What kind of record uses an asset. */
export type AssetUseKind =
  | 'map'
  | 'token'
  | 'character'
  | 'characterTemplate'
  | 'creature'
  | 'tokenTemplate'
  | 'campaignSetting'
  | 'vibePeriod'
  | 'document';

/**
 * One place an asset is used, from the server's refusal to delete it. `name`
 * and the campaign are null where the viewer may not see the record, and then
 * `count` is how many of that kind are folded into the entry. For a map's
 * tokens `count` is how many tokens carry the picture.
 */
export interface AssetUse {
  kind: AssetUseKind;
  name: string | null;
  campaignId: string | null;
  campaignName: string | null;
  count: number;
}

export interface AssetListResponse {
  assets: Asset[];
  pagination: Pagination;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// ============================================
// Message & Chat
// ============================================

export interface Message {
  id: string;
  campaignId: string;
  userId: string | null;
  user?: MessageUser;
  /**
   * The one member a whisper is for. Null on a message to everyone, and on a
   * whisper whose recipient's account was deleted. A copy still being sent
   * carries it with the type that was asked for, so Retry sends it to them.
   */
  recipientId?: string | null;
  recipient?: MessageUser | null;
  type: MessageType;
  content: string;
  metadata: MessageMetadata | null;
  createdAt: string;
}

export interface MessageMetadata {
  /**
   * Free-form per-message payload — a dice breakdown, a `user.joined` action,
   * whatever the sender attached. `unknown` rather than `any` so a reader has to
   * check what it found before using it; the shape genuinely varies by message
   * type and is not worth a discriminated union while only a few types set it.
   */
  [key: string]: unknown;
}

// ============================================
// Dice Roll
// ============================================

export interface DiceRoll {
  id: string;
  campaignId: string;
  /** Null once the roller's account is deleted. */
  userId: string | null;
  expression: string;
  result: number;
  breakdown: DiceRollBreakdown;
  characterName: string | null;
  purpose: string | null;
  rolledAt: string;
}

export interface DiceRollBreakdown {
  expression: string;
  rolls: DiceRollDetail[];
  total: number;
  formula: string;
  /** A damage roll's typed parts, where the roll came with them; read with damageByType (rules/effects/damageParts.ts). */
  parts?: DamageRollPart[];
}

export interface DiceRollDetail {
  type: 'dice' | 'modifier';
  notation?: string;
  count?: number;
  sides?: number;
  results?: number[];
  total?: number;
  kept?: number[];
  value?: number;
  /** Dice a feature's reroll rule rolled again: which (in `results`), from what to what, and the feature's name. */
  rerolls?: Array<{ index: number; from: number; to: number; reason: string }>;
}

// ============================================
// Campaign Export/Import
// ============================================

export interface CampaignImportPreview {
  formatVersion: number;
  exportedAt: string;
  exportedFrom: string;
  campaignName: string;
  gameSystem: string;
  mapCount: number;
  tokenCount: number;
  creatureCount: number;
  tokenTemplateCount: number;
  assetCount: number;
  includesAudio: boolean;
  totalSizeBytes: number;
}

/** Something a campaign import left out, and why. */
export interface CampaignImportSkipped {
  kind: 'map' | 'token' | 'creature' | 'tokenTemplate' | 'spell' | 'asset';
  name: string;
  reason: string;
}

export interface CampaignImportResult {
  campaignId: string;
  campaignName: string;
  /** What was created, which may be fewer than the archive held. */
  mapCount: number;
  tokenCount: number;
  creatureCount: number;
  tokenTemplateCount: number;
  /** What was imported in a changed form, in words. */
  warnings: string[];
  /** What was left out, and why. */
  skipped: CampaignImportSkipped[];
}

// ============================================
// API Request/Response Types
// ============================================

export interface ApiError {
  error: string;
  message: string;
}

export interface ApiResponse<T = unknown> {
  message?: string;
  data?: T;
  [key: string]: unknown;
}

// Login
export interface LoginRequest {
  email: string;
  password: string;
  rememberMe?: boolean;
}

// Register
export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
  /** The token of a campaign's invitation link the account is made with. */
  inviteToken?: string;
}

// MFA Verify
export interface MFAVerifyRequest {
  token: string;
}

export interface MFALoginVerifyRequest {
  token?: string;
  backupCode?: string;
}

// Password Reset
export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// Campaign
export interface CreateCampaignRequest {
  name: string;
  gameSystem?: GameSystem;
  description?: string;
  /** The ruleset picker's choice; left out, a 2014 campaign. */
  edition?: LibraryEdition;
  rules?: Partial<RuleParams>;
  contentPolicy?: ContentPolicy;
}

export interface UpdateCampaignRequest {
  name?: string;
  gameSystem?: GameSystem | null;
  /** null clears it. */
  description?: string | null;
  status?: CampaignStatus;
  vibeSettings?: VibeSettings;
  spiritLayerEnabled?: boolean;
  spiritLayerTool?: boolean;
  spiritLayerStyle?: string;
  chatCooldownEnabled?: boolean;
  chatCooldownSeconds?: number;
  showOlderMessages?: boolean;
  playersMayDraw?: boolean;
  endSessionAfterHours?: number;
  /** A token placed from a creature takes the stat block's size. */
  useCreatureSize?: boolean;
  trackEncumbrance?: boolean;
  playersReadImportedTexts?: boolean;
  /** Players may ask the server's AI for a backstory or a session summary. Absent, off. */
  playersMayUseAi?: boolean;
  /** Drafts a player gets per UTC day. */
  aiDraftsPerDay?: number;
  playersSeeDefenses?: boolean;
  playersSeeTargetNumbers?: boolean;
  requireLevelUpApproval?: boolean;
  inspirationAsPoints?: boolean;
  inspirationEffect?: InspirationEffect;
  edition?: LibraryEdition;
  automation?: CampaignAutomation;
  advancement?: Advancement;
  /** The in-game date (utils/calendar.ts); null where none is kept. */
  calendar?: { day: number; minute: number } | null;
  /** Replaces the stored map. */
  rules?: Partial<RuleParams>;
  /** Merged into the stored map: the rules sent change, the rest stay. */
  optionalRules?: Partial<OptionalRules>;
  /** Left out with an `edition`, the server gives the edition's default. */
  contentPolicy?: ContentPolicy;
  /** A non-empty subset of the four methods. */
  abilityMethods?: AbilityMethod[];
}

// Character
export interface CreateCharacterRequest {
  /** The same again creates no second character: it is answered with the first. */
  requestId?: string;
  name: string;
  data?: CharacterData;
  tokenImageUrl?: string;
  gameSystem?: GameSystem | null;
  campaignId?: string;
  /** Picks a level-up or the builder brings, made and checked by the server on `data` (utils/featureChoices). */
  choiceChanges?: import('@/services/api').ChoiceChange[];
}

export interface UpdateCharacterRequest {
  name?: string;
  data?: CharacterData;
  /** Null takes the stored picture off. */
  tokenImageUrl?: string | null;
  /**
   * The character's `updatedAt` as the sheet was loaded. The server refuses the
   * save with 409 if the character has changed since. Required here so no
   * save from this app can be written blind over a newer version (F14); the
   * server still takes a request without one, from an older client.
   */
  updatedAt: string;
  /** This save is a rest: it may leave out the lasting changes that end with it (utils/rules/effects/lasting.ts), which a player's save otherwise keeps. */
  rest?: 'short' | 'long';
  /** The card of the DM's rest this save answers: refused with 410 once it is closed, so that one card is one rest. */
  restOffer?: string;
  /** The combat event the cast of this save is: the DM's Undo of it gives the slot back. */
  castEventId?: string;
  /** With a long rest: the server fills the hit points, a form's too, to its own maximum in this save. */
  healHitPoints?: true;
  /** Picks a level-up or the builder brings, made and checked by the server on `data` (utils/featureChoices). */
  choiceChanges?: import('@/services/api').ChoiceChange[];
}

// Map
export interface CreateMapRequest {
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  gridSize?: number;
  gridType?: GridType;
  gridOffsetX?: number;
  gridOffsetY?: number;
  pictureWidth?: number | null;
  pictureHeight?: number | null;
  feetPerSquare?: number;
  diagonalRule?: 'flat' | 'alternating';
  snapTokens?: boolean;
  /** For a map drawn in the app: the colour it is made in, as #rrggbb. */
  drawnBackground?: string;
  spiritLayerUrl?: string;
  nightImageUrl?: string;
}

export interface UpdateMapRequest {
  name?: string;
  width?: number;
  height?: number;
  gridSize?: number;
  gridType?: GridType;
  gridOffsetX?: number;
  gridOffsetY?: number;
  pictureWidth?: number | null;
  pictureHeight?: number | null;
  feetPerSquare?: number;
  diagonalRule?: 'flat' | 'alternating';
  imageUrl?: string;
  spiritLayerUrl?: string | null;
  nightImageUrl?: string | null;
  lightingEnabled?: boolean;
  fogEnabled?: boolean;
  globalIllumination?: boolean;
  explorationEnabled?: boolean;
  /** The map's difficult squares, the whole list (replaces the stored one). */
  difficultCells?: import('./movement').GridCell[];
  /** Echoed in `map:difficult:updated`, so the sender can tell its own echo. */
  opId?: string;
  snapTokens?: boolean;
  gridColor?: string;
  gridOpacity?: number;
  gridLineWidth?: 1 | 2 | 3;
  gridLinesHidden?: boolean;
  /** Move it to this folder (null or '' the top level)… */
  folder?: string | null;
  /** …or to this place in its folder, 0 first. */
  position?: number;
  /** Pin it to the top of the Scenes panel, or unpin it (at most 6, never a template). */
  pinned?: boolean;
  /** The GM's whole list, at most 5. */
  sceneConditions?: CampaignMap['sceneConditions'];
  /** Only the fields that change; null puts the weather away. */
  weather?: Partial<Weather> | null;
  /** The whole list, at most 100. */
  shelteredAreas?: ShelteredArea[];
  /** The list `shelteredAreas` was made from: only what differs is changed, so that another DM's change stays. */
  shelteredAreasFrom?: ShelteredArea[];
}

/** What POST /maps/:id/duplicate takes; each part is copied unless sent as false. */
export interface DuplicateMapRequest {
  name?: string;
  tokens?: boolean;
  fog?: boolean;
  drawings?: boolean;
}

// Token
export interface CreateTokenRequest {
  characterId?: string | null;
  name: string;
  imageUrl: string;
  position: Position;
  size?: Size;
  layer?: TokenLayer;
  visible?: boolean;
  controlledBy?: string | null;
  rotation?: number;
  conditions?: string[];
  metadata?: Record<string, unknown>;
  // Token type system
  type?: TokenType;
  disposition?: TokenDisposition | null;
  hp?: TokenHp | null;
  showHpBar?: boolean;
  notes?: string | null;
  initiative?: number | null;
  /** Darkvision in grid squares; 0 = none. GM only on update. */
  sightRadius?: number | null;
  /** GM only: blindsight and truesight in grid squares (0 or null = none), and the two sense flags; see Token. */
  blindsightRadius?: number | null;
  truesightRadius?: number | null;
  seesInvisible?: boolean;
  ignoresMagicalDarkness?: boolean;
  /** Display mode: pog, top-down or full-art. Default: pog */
  displayMode?: TokenDisplayMode;
  /** NPC stat block, when placing from the creature library or moving a token that has one. */
  statBlock?: NpcStatBlock | null;
  /** The creature template this token came from, if any. */
  creatureTemplateId?: string | null;
  /** GM only: hide what the token is from players who do not control it. */
  obscured?: boolean;
  icon?: TokenIcon | null;
  nameHidden?: boolean;
  /** GM only: the light the token carries; null for none. */
  light?: import('./walls').CarriedLight | null;
  /** GM only: false gives the controller no sight from this token. */
  visionEnabled?: boolean;
  /** GM only: players who see this obscured token unmasked. */
  revealedTo?: string[];
  /** GM only, on a token of type `object`: what it is made of, and the siege weapon it is (utils/rules/siegeWeapons.ts siegeTokenBody). */
  object?: import('@/utils/rules/worldRules').TokenObject | null;
  siege?: import('@/utils/rules/siegeWeapons').TokenSiege | null;
}

/** Mistwarden, 2026-12-25: a cast's creatures (POST .../maps/:id/summons). `option` is the place of the choice in the spell's list for the slot (utils/summoning.ts summonOptions). */
export interface PlaceSummonsRequest {
  casterCharacterId: string;
  casterTokenId: string | null;
  spell: string;
  slotLevel: number;
  option: number;
  tokens: CreateTokenRequest[];
}

export interface UpdateTokenRequest {
  name?: string;
  imageUrl?: string;
  position?: Position;
  size?: Size;
  layer?: TokenLayer;
  visible?: boolean;
  controlledBy?: string | null;
  rotation?: number;
  conditions?: string[];
  metadata?: Record<string, unknown>;
  /** A place of a travel map: the scene it opens, and the ground that stays under the fog while it is hidden. */
  sceneId?: string | null;
  hiddenGround?: number;
  // Token type system
  type?: TokenType;
  disposition?: TokenDisposition | null;
  boons?: 'on' | 'off' | null;
  attitude?: TokenAttitude | null;
  /** The hit points as a whole: the GM's replacement (the maximum, tracking turned on). A change to them is `hpChange`. */
  hp?: TokenHp | null;
  /**
   * GM only, a creature without a sheet: a change the server makes to the
   * hit points stored when it lands, so two made at once both count (F13).
   * `delta` damages (negative, temporary hit points first) or heals; `temp`
   * sets the temporary hit points; `current` is "set hit points to". Never
   * sent with `hp`.
   */
  hpChange?: TokenHpChange;
  showHpBar?: boolean;
  notes?: string;
  initiative?: number | null;
  /** Darkvision in grid squares; 0 = none. GM only on update. */
  sightRadius?: number | null;
  /** GM only: blindsight and truesight in grid squares (0 or null = none), and the two sense flags; see Token. */
  blindsightRadius?: number | null;
  truesightRadius?: number | null;
  seesInvisible?: boolean;
  ignoresMagicalDarkness?: boolean;
  displayMode?: TokenDisplayMode;
  statBlock?: NpcStatBlock | null;
  creatureTemplateId?: string | null;
  /** GM only: hide what the token is from players who do not control it. */
  obscured?: boolean;
  icon?: TokenIcon | null;
  nameHidden?: boolean;
  /** GM only: the light the token carries; null for none. */
  light?: import('./walls').CarriedLight | null;
  /** GM only: false gives the controller no sight from this token. */
  visionEnabled?: boolean;
  /** GM only: players who see this obscured token unmasked. */
  revealedTo?: string[];
  /** Ride this token (null gets off): the GM any two, a player two they control. */
  mountedOn?: string | null;
  /** How the mount this token rides acts in a fight (Token `mountActs`): the DM, or the rider's player. */
  mountActs?: 'withRider' | 'alone';
  /** Mistwarden, 2026-12-13: the conditions the GM keeps DM only (GM only), and how high the token flies in feet. */
  hiddenConditions?: string[];
  elevation?: number;
  /** Mistwarden, 2026-12-25: what an object token is made of (backend utils/rules/worldRules.ts); GM only, never sent to a player. */
  object?: import('@/utils/rules/worldRules').TokenObject | null;
  /** Mistwarden, 2027-01-02: the siege weapon it is (utils/rules/siegeWeapons.ts); GM only. */
  siege?: import('@/utils/rules/siegeWeapons').TokenSiege | null;
}

// ============================================
// WebSocket Event Types
// ============================================

export interface WebSocketEvent<T = unknown> {
  type: string;
  data: T;
  timestamp: string;
}

// Token Movement Events
export interface TokenMoveStartEvent {
  tokenId: string;
  mapId: string; // Required - server validates map belongs to authenticated campaign
}

export interface TokenMoveEvent {
  tokenId: string;
  mapId: string; // Required - server validates map belongs to authenticated campaign
  x: number;
  y: number;
}

export interface TokenMoveEndEvent {
  tokenId: string;
  mapId: string; // Required - server validates map belongs to authenticated campaign
  x: number;
  y: number;
  /** The other tokens dropped in the same action (several selected): all are moved or, where one is refused, none is. At most 200. */
  with?: Array<{ tokenId: string; x: number; y: number }>;
  /** The DM's, after `token.move.refused`: past the creature's speed, and not counted. */
  placeAnyway?: true;
  /** The creatures this token grapples and takes along (map/grapples.ts): each ends beside it, at half its speed. At most 8. */
  drag?: string[];
}

/** `token.move.refused`: the DM's own drop, past the speed of the creature whose turn it is, put back; sent again with `placeAnyway` it stands. */
export type TokenMoveRefusedEvent = Omit<TokenMoveEndEvent, 'placeAnyway'> & { reason: string };

export interface TokenMovedEvent {
  tokenId: string;
  /** The map the token is on: a page applies only the moves on the map it shows. */
  mapId: string;
  x: number;
  y: number;
  /** Null for anyone but the GM and the mover while the token is obscured. */
  movedBy: string | null;
  /**
   * Set on a frame of a drag still in progress; absent on the drop. A frame is
   * where the token is being carried, not where it stands.
   */
  dragging?: true;
}

// Dice Roll Events
export interface DiceRollEvent {
  expression: string;
  characterName?: string;
  purpose?: string;
  /** What the roll is (attack, save, ...) and what for without that word; a free roll sends neither. */
  kind?: string;
  label?: string;
  /** Omitted: secret when the token rolled for is hidden, else public. */
  secret?: boolean;
  /** The token rolled for, on its map: the server names the roll by it. */
  tokenId?: string;
  mapId?: string;
  /** The sheet the roll is made from, of any game system: the server gives its name only to who may know it (`characterId` below is the reroll rules'). */
  sheetId?: string;
  /** A foretold d20 of this character spent as the roll's d20: the server checks the sheet holds it and takes it out. */
  foretold?: { characterId: string; value: number };
  /** A die one of this character's features rolled ahead of time (the sheet's `aheadDice`), by its id: the server reads what it shows, gives it to the roll and takes it out. */
  ahead?: { characterId: string; id: string };
  /**
   * The 5E character the roll is made for: the server applies the reroll
   * rules of its features (rules/fifthEdition.ts RerollRule) and names them
   * in the purpose. `weapon` marks a damage roll as a weapon's.
   */
  characterId?: string;
  weapon?: boolean;
  /** What the flat bonus is made of (rules/effects/rollTerms.ts); the server drops terms that do not add up to it. */
  terms?: RollTerm[];
  /** A die granted to this character (its sheet's `grantedDice[index]`, as it reads) added to the roll and spent. */
  grantedDie?: { characterId: string; index: number; die: number; from: string; featureName: string; /** Roll the die alone, as a roll of its own, in place of adding it to this roll. */ alone?: true };
  /** One use of feature `featureIndex` (`featureName`) spent to roll an extra d20 with the same modifiers; the roll is that d20. */
  extraD20?: { characterId: string; featureIndex: number; featureName: string };
  /** A feature's dice action (a die added or taken off, or a d20 counted as 20): the server reads the die off the feature, pays for it and rolls it. `kind` is the roll it is for, `picks` how many times it takes its number, `other` that the roll is another creature's. */
  dieAction?: { characterId: string; featureIndex: number; featureName: string; picks?: number; other?: true };
  /** A damage roll's typed parts, in the order of the expression: joined with "+" they are the expression, or the server drops them. */
  damageParts?: DamageRollPart[];
  /** A damage roll's: the attack roll it belongs to (hooks/useTableRoll.ts). The server drops one that is no such roll of the sender's. */
  attackRollId?: string;
  /** The told cast this damage or healing belongs to: the server stores it with that event, so the log shows one row. */
  castEventId?: string;
  /** An attack roll's: the sheet's attack it is made with, whose ammunition it fires (hooks/useTableRoll.ts). */
  shot?: { characterId: string; attack: string };
}

/** A piece of ammunition offered for an attack already rolled (suggest mode; auto where only magic ammunition is left): `item.ammo.spend` with its `characterId` and `attack` takes it. */
export interface AmmoOffer { id: string; characterId: string; characterName: string; ownerId: string; attack: string; ammoName: string; left: number }

/** The server's answer to a `dice.roll` sent with an acknowledgement: the stored roll's id, or why not. */
export type DiceRollAck = { ok: true; id: string; warning?: string; ammo?: AmmoOffer } | { ok: false; error: string };

/** The server's answer to `character.die.grant`: the die added to the recipient's sheet, and a warning where a limit was passed. */
export type GrantDieAck = { ok: true; die: { die: number; from: string; featureName: string; on?: string[] }; warning?: string } | { ok: false; error: string };

/** The server's answer to a request that returns nothing but whether it was done. */
export type DoneAck = { ok: true } | { ok: false; error: string };

export interface DiceRolledEvent {
  /**
   * The stored roll's id. Optional because a roll made while the session is
   * paused is evaluated in the browser and never reaches the server, so it has
   * no database row — see useDiceSend's local roll. Everything else, live
   * or replayed from history, carries one and dedupes on it.
   */
  id?: string;
  /** A name of the browser's own for a roll without an id (hooks/useLogStream.ts), so that a list keeps its entry as others come and go. Never sent. */
  clientKey?: string;
  /** Null for a roll whose roller has since deleted their account. */
  userId: string | null;
  userName: string | null;
  characterName: string | null;
  expression: string;
  result: number;
  breakdown: DiceRollBreakdown;
  purpose: string | null;
  /** Null for free rolls and rolls from before kinds; the log then reads `purpose`. */
  kind?: string | null;
  label?: string | null;
  timestamp: string;
  secret?: boolean;
  /** GM only, of a `secret` roll: some members are sent it too, those who are sent its creature. */
  toMembers?: true;
  /** GM only: the token's own name where `characterName` is the placeholder. */
  realName?: string | null;
  /** What its flat bonus is made of: sent to the roller and the GMs only. */
  terms?: RollTerm[];
  /** The combat event the roll belongs to (`combat.event`, whose rolls name it back by `rollId`); absent for a roll of its own. */
  combatEventId?: string;
  /** A damage roll's: the attack roll it is the damage of. */
  attackRollId?: string;
  /** An attack roll that is a critical hit by its creature's range, as the server read it; a combat event's attack says so in the event. */
  critical?: true;
  /** The lowest d20 that is a critical hit, where a feature says less than 20: to GMs and the roller only. */
  critMin?: number;
  /** The fight the roll was made in, absent outside one: `turn` as the turn order named it then, null where it named nobody; `tokenId` the token that rolled, where this reader is sent it by name. */
  fight?: { round: number; turn: { tokenId: string; name: string; /** GM only. */ realName?: string } | null; tokenId?: string };
}

export interface DiceRolledSecretEvent extends DiceRolledEvent {
  originalRoller: string;
  isAuditView: boolean;
}

// Chat Events
/** The `chat.message` the client sends; its fields and types are ChatMessageSchema's (keepInStep.test.ts). */
export interface ChatMessageEvent {
  content: string;
  /** The type asked for. The server decides the rest: a player's is PLAYER, and a whisper is WHISPER. */
  type: MessageType.PLAYER | MessageType.GM;
  /**
   * The sender's own name for the message, 1 to 64 letters, digits, hyphens
   * or underscores. It comes back on the sender's copy of the broadcast, and
   * a message resent with it is stored and sent once.
   */
  clientId?: string;
  /** Whisper the message to this member alone, by user id. */
  recipientId?: string;
  /** What this sheet did, `content` being the words without its name: the server names it and decides who is sent it. */
  sheet?: ChatSheetContext;
}

/** The sheet a chat line is said for, the token it was opened from, and whether its rolls are secret. */
export interface ChatSheetContext { characterId: string; tokenId?: string; mapId?: string; secret?: boolean }

/** The server's answer to a `chat.message` sent with an acknowledgement. */
export type ChatMessageAck = { ok: true; id: string } | { ok: false; error: string };

/**
 * A system notice. The server sends the row's real id, which is what lets a
 * notice received live be recognised as the same message when history replays
 * it — see mergeMessages.
 */
export interface ChatSystemBroadcast {
  id: string;
  content: string;
  metadata?: MessageMetadata;
  timestamp: string;
}

/** The `chat.message` the server sends; its fields are held to the server's by keepInStep.test.ts. */
export interface ChatMessageBroadcast {
  id: string;
  userId: string;
  userName: string;
  content: string;
  type: MessageType;
  timestamp: string;
  /** On a whisper: the one member it is for, beside its sender, and their name. */
  recipientId?: string;
  recipientName?: string;
  /** On a character sheet's line: the name `content` starts with, as this reader is told it. It heads the line in the log. */
  sheetName?: string;
  /** On a sheet's line no member but its sender is told. */
  secret?: true;
  /** On the sender's own copy only: the `clientId` it was sent with. */
  clientId?: string;
}

// Session Events
export interface SessionStartedBroadcast {
  sessionId: string;
  sessionNumber: number;
  startedAt: string;
}

export interface SessionPausedBroadcast {
  sessionId: string;
  sessionNumber: number;
}

export interface SessionEndedBroadcast {
  sessionId: string;
  sessionNumber: number;
}

export interface SessionResumedBroadcast {
  sessionId: string;
  sessionNumber: number;
  startedAt: string;
}

// Vibe Events
export interface VibeUpdateEvent {
  period: string;
}

export interface VibeUpdatedBroadcast {
  period: string;
  hue: string;
  filter: string;
  audio?: string;
}

/** The GM saved the vibe periods: the periods as saved, and the vibe they leave in force. */
export interface VibeSettingsUpdatedBroadcast {
  campaignId: string;
  vibeSettings: VibeSettings;
  currentVibe: string | null;
  updatedBy: string;
  timestamp: string;
}

/** The GM saved Campaign Settings (`campaign.settings.updated`): the fields every member's page shows. */
export interface CampaignSettingsUpdatedBroadcast {
  campaignId: string;
  name: string;
  description: string | null;
  gameSystem: GameSystem | null;
  chatCooldownEnabled: boolean;
  chatCooldownSeconds: number;
  playersMayDraw: boolean;
  requireLevelUpApproval: boolean;
  trackEncumbrance: boolean;
  inspirationAsPoints: boolean;
  inspirationEffect: InspirationEffect;
  advancement: string;
  automation: unknown;
  rules: unknown;
  optionalRules: unknown;
  playersSeeTargetNumbers: boolean;
  spiritLayerTool: boolean;
}

// Atmosphere Events
export interface AtmosphereAudioSetEvent {
  assetId: string | null;
  volume?: number;
  loop?: boolean;
}

export interface AtmosphereAudioUpdatedBroadcast {
  assetId: string | null;
  audioUrl: string | null;
  volume: number;
  loop: boolean;
  setBy: string;
  timestamp: string;
}

/** What the table is playing, as the server keeps it (backend services/nowPlaying.ts). Mistwarden, 2026-12-05. */
export interface NowPlaying {
  version: number;
  assetId: string | null;
  title: string | null;
  source: 'track' | 'playlist' | 'vibe' | 'youtube' | null;
  /** The YouTube video playing (source 'youtube', Mistwarden); null otherwise. */
  videoId: string | null;
  playlistId: string | null;
  playlistName: string | null;
  trackId: string | null;
  order: string[];
  trackIndex: number;
  shuffle: boolean;
  nextAssetId: string | null;
  /** Server time (ms) the track started, or would have. */
  startedAt: number;
  pausedAt: number | null;
  /** Seconds, when known. */
  duration: number | null;
  volume: number;
  loop: boolean;
  crossfadeSeconds: number;
  setBy: string | null;
  /** The mood in force and the map's tint it brings, or none. */
  mood: { id: string; hue: string } | null;
  /** What plays next, before the playlist (Mistwarden); sent without file ids. */
  queue: AtmosphereQueueItem[];
  /** The item playing came from the queue. */
  fromQueue: boolean;
  /** The playlist the table goes back to once the queue is empty. */
  resume: { playlistId: string; playlistName: string | null } | null;
  /** The GM lets players add to the queue. */
  playersMayQueue: boolean;
  /** The GM shows players the titles. Without it a player is sent `null` for each of the GM's. */
  playersSeeTitles?: boolean;
}

/** One item of the music queue: a track of this server, or a YouTube video (videoId). */
export interface AtmosphereQueueItem {
  id: string;
  videoId: string | null;
  /** `null`: the GM's, its title kept from players. */
  title: string | null;
  addedBy: string | null;
}

/** atmosphere.queue: add (anyone the GM allows), remove (the GM, or a player their own), move and the switches (the GM). */
export type AtmosphereQueueEvent =
  | { action: 'add'; assetId: string; at: 'next' | 'end' }
  | { action: 'add'; videoId: string; title: string; at: 'next' | 'end' }
  | { action: 'remove'; itemId: string }
  | { action: 'move'; itemId: string; toIndex: number }
  | { action: 'players' | 'titles'; value: boolean };

export interface AtmosphereStateBroadcast {
  state: NowPlaying;
  /** The server's clock when it was sent, ms. */
  serverNow: number;
}

export interface AtmosphereListenersBroadcast {
  listening: number;
  notListening: number;
}

export type AtmosphereControlEvent =
  | { action: 'play'; playlistId: string }
  | { action: 'mood'; moodId: string | null }
  | { action: 'youtube'; videoId: string; title: string }
  | { action: 'pause' | 'resume' | 'next' | 'previous' | 'stop' }
  | { action: 'volume' | 'crossfade' | 'seek'; value: number }
  | { action: 'shuffle'; value: boolean };

/** A mood: one tap for the map's tint, the weather and a playlist (GM only). Mistwarden, 2026-12-05. */
export interface AtmosphereMood {
  id: string;
  name: string;
  /** #RRGGBB */
  hue: string;
  effect: WeatherKind | null;
  playlistId: string | null;
}

/** A playlist as the GM's panel lists it. */
export interface AtmospherePlaylist {
  id: string;
  name: string;
  shuffle: boolean;
  tracks: Array<{ id: string; assetId: string; name: string; durationSeconds: number | null }>;
}

// Spirit Layer Events
export interface SpiritLayerToggleEvent {
  visible: boolean;
}

export interface SpiritLayerToggledBroadcast {
  visible: boolean;
  toggledBy: string;
  timestamp: string;
}

export interface SpiritLayerTokenToggledBroadcast {
  mapId: string;
  tokenId: string;
  visible: boolean;
  token?: Token; // Present when visible=true or for DM; minimal data when hidden
  toggledBy: string;
  timestamp: string;
}

// ============================================
// Character HP Events
// ============================================

/** Where a page of chat history stopped, and whether there is more behind it. */
export interface MessagePageInfo {
  limit: number;
  hasMore: boolean;
  /** Send back as `cursor` for the page before this one. Opaque — do not build one. */
  nextCursor: string | null;
}

/** One entry of `GET /campaigns/:id/log`, as this member may see it. A combat event brings its rolls, oldest first; none of them comes as a `roll` of its own. */
export type CampaignLogItem =
  | { kind: 'roll'; roll: DiceRolledEvent }
  | { kind: 'event'; event: CombatEventSent; rolls: DiceRolledEvent[] }
  | { kind: 'message'; message: Message };

/** Newest first. `items` is full wherever `hasMore` is true, but after hundreds of events in a row kept from this member: then it may be short, or empty. */
export interface CampaignLogPage {
  items: CampaignLogItem[];
  pagination: MessagePageInfo;
}

export interface HitDiceSpendEvent {
  /** The server rolls the die and heals (Song of Rest included); without it the event only counts the die down. */
  heal?: boolean;
  /** With `heal`: how the server files its roll, as the sheet would have filed its own (the name shown, the token, secret). */
  roll?: Pick<DiceRollEvent, 'characterName' | 'tokenId' | 'mapId' | 'secret'>;
  characterId: string;
  /** Which pool it comes out of — a multiclass character has several. */
  index: number;
}

/** `character.hp.update`: `delta` changes the hit points (damage takes temporary ones first); `current` sets them. */
/** `critical`: the damage is a critical hit, two death save failures at 0 hit points (5E, `delta` only). */
/** `damageType` (one of the 13) lets the character's resistances act on the damage; `magical` says the hit is not a nonmagical attack, `silvered`/`adamantine` what the weapon is made of (5E, `delta` only). */
/** `itemId`: the weapon from the Item Library; it gives the damage type where none is sent, and its magic, silvering and adamantine. */
/** `parts` in place of `delta`: one hit of up to four typed parts; each type meets the defenses on its own, and the hit points change once, by the sum. */
export type CharacterHpUpdateEvent = { characterId: string; current?: never; critical?: boolean; magical?: boolean; silvered?: boolean; adamantine?: boolean; /** False: no attack deals it (a fall, a trap's save). */ attack?: boolean; /** A spell deals it. */ spell?: boolean; /** A trap deals it. */ trap?: boolean; itemId?: string; attackerCharacterId?: string; shareId?: string } & ({ delta: number; damageType?: string; parts?: never } | { parts: Array<{ amount: number; type?: string }>; delta?: never; damageType?: never }) | { characterId: string; current: number; delta?: never; parts?: never };

/** `character.hp.temporary`: the character takes `temporary`, from 1 to 99,999, in place of any it has. */
export interface CharacterTemporaryHpEvent {
  characterId: string;
  temporary: number;
}

export interface CharacterHpUpdatedBroadcast {
  characterId: string;
  /** Null: this member may no longer read them (the GM turned a token's bar off, backend services/sheetHp.ts); drop the numbers kept. */
  hp: { current: number; max: number; temp: number } | null;
  /** A typed hit met resistance, immunity or vulnerability: `from` is the damage as sent, `to` as the defenses make it; `applied` is false where the campaign's effects are manual (said only). */
  defense?: {
    type: string; level: 'resistance' | 'immunity' | 'vulnerability' | 'both'; applied: boolean; from: number; to: number; sources: string[];
    /** "Resisted: piercing ×½ (10 → 5)". */
    line: string;
    /** The defense held only against nonmagical damage (and not a silvered or adamantine weapon, `except`). */
    nonmagical?: { except?: 'silvered' | 'adamantine' };
  };
  /** A 5E character's death save counters as stored, when the change or a death save touched them. */
  deathSaves?: DeathSaves;
  /** What the change did to them: applied (auto), proposed (suggest: the proposal itself is `deathSave.proposals`) or only said (manual); for `deathSave.roll`, the d20 too. */
  deathSave?: DeathSaveChange & { d20?: number; byHand?: boolean; mode?: 'auto' | 'suggest' | 'manual' };
}

/** `deathSave.result`: a death save was rolled, applied (auto), proposed (suggest: the proposal itself is `deathSave.proposals`) or only reported (manual). */
export interface DeathSaveResultEvent extends DeathSaveChange {
  characterId: string;
  d20: number;
  byHand: boolean;
  mode: 'auto' | 'suggest' | 'manual';
}

/** `deathSave.proposals`: a character's open suggest proposals, oldest first; to its owner and the GM only. */
export interface DeathSaveProposalsEvent {
  characterId: string;
  proposals: Array<{ id: string; characterId: string; d20?: number; change: DeathSaveChange; expiresAt: string }>;
}

/** What a stat block creature concentrates on, as its token has it for the GM. */
export interface CreatureConcentration {
  spell: string;
  /** The spell is only held until it goes off: readied, or its long casting under way. */
  holding?: 'readied' | 'casting';
  /** When it began: what tells a spell cast again from the one before. */
  startedAt?: string;
  /** The round of the fight it began in. */
  round?: number;
  /** Constitution saves owed for damage, oldest first; with `total` failed already and offered, no longer owed. */
  pendingSaves?: Array<{ dc: number; damage: number; disadvantage?: true; total?: number | null }>;
}

/** The same for a stat block creature, to the GM alone. `total` null: its save failed or held without a roll. */
export interface CreatureConcentrationResultEvent extends Omit<ConcentrationResultEvent, 'characterId' | 'total'> {
  characterId?: undefined;
  tokenId: string;
  mapId: string;
  total: number | null;
}

/** `concentration.result`: a concentration save owed was rolled; to the owner and the GM only. `ended`: the campaign's auto mode ended it. No `dc` and `damage` to the owner of a hidden save. */
export interface ConcentrationResultEvent {
  characterId: string;
  spell: string;
  dc?: number;
  damage?: number;
  total: number;
  passed: boolean;
  ended: boolean;
}

/** `deathSave.prompt`: the turn of a 5E character at 0 hit points began; sent to its owner and the GM only. */
export interface DeathSavePromptEvent {
  characterId: string;
  tokenId: string;
  round: number;
}

/** Why a connection lost its campaign, as `campaign.access.revoked` says. */
export type AccessRevokedReason = 'removed' | 'left' | 'campaign-deleted' | 'signed-out' | 'not-member';

/**
 * `campaign.access.revoked`: this connection may no longer use its campaign.
 * Declared on the server too (websocket/utils.ts); keepInStep.test.ts there
 * fails if the two differ.
 */
export interface AccessRevoked {
  /**
   * The campaign the notice is about: the one the connection was in, or the
   * one it asked to join; null when it had not joined one.
   */
  campaignId: string | null;
  reason: AccessRevokedReason;
  /** A sentence for the person, shown as it is. */
  message: string;
}

/** A member's role in a campaign changed (`campaign.role.changed`). */
export interface MemberRoleChangedBroadcast {
  campaignId: string;
  userId: string;
  role: CampaignRole;
}

/**
 * The GM seat moved to another member. Campaign ownership is a separate thing
 * and does not move with it.
 */
export interface GmTransferredBroadcast {
  campaignId: string;
  /** Null only if the campaign somehow had no GM to demote. */
  previousGmId: string | null;
  newGmId: string;
}

// ============================================
// Initiative Tracker Types
// ============================================

export interface CombatantEntry {
  tokenId: string;
  /** The map the token is on; the server always sends it. */
  mapId: string;
  name: string;
  imageUrl: string;
  initiative: number | null;
  /** `form`: the character is in a form (Wild Shape, Polymorph); its hit points are the ones in play, `current` and `max` the character's own, kept (as `character.hp.updated` sends them). */
  hp: { current: number; max: number; temp: number; form?: { current: number; max: number } } | null;
  type: 'player' | 'npc' | 'object';
  disposition: 'friendly' | 'neutral' | 'hostile' | null;
  /** The token's character, as this viewer may know it; null for a creature. */
  characterId: string | null;
  /** The token is down and `hp` is kept from this viewer (Token.down). */
  down?: boolean;
  /** The form it has taken (Wild Shape, Polymorph, a Shapechanger's), where this viewer may know it; a creature's is the DM's alone. */
  form?: string;
  /** What it has spent this turn (types/economy.ts); the server sends it on every combatant. */
  economy?: TurnEconomy;
  /** Surprised: no move or action on its first turn, no reaction until it ends (backend services/surprise.ts). */
  surprised?: true;
  /** The character this companion acts for, right behind which it stands in the order. Sent to the DM alone. */
  follows?: string;
  /** Two turns in the first round (utils/rules/initiative.ts SecondTurnEntry): sent to the GM alone. */
  secondTurn?: { first: number; now?: true; ahead?: string[]; behind?: string[] };
}

export interface CombatState {
  active: boolean;
  round: number;
  currentTokenId: string | null;
  combatants: CombatantEntry[];
  /** The acting combatant's character has made its death save this turn. */
  deathSaveRolled?: boolean;
  /** The characters whose death save is still owed from a turn the GM's Next Round passed over: the GM is sent all, a player their own. */
  deathSavesOwed?: string[];
  /** The turn now, new each time the turn passes; absent outside a fight. End turn and Next name it, so a second tap ends nothing. */
  turnId?: string;
  /** GM only: the creatures marked as in their lair, by token id, with the lair actions marked as used (backend services/lairTurn.ts). */
  lairs?: Record<string, LairMark>;
  /** GM only: the turn is held at initiative count 20 of `round`, and `turnId` is this stop's; the next press passes it. `ofTurn`: the turn's own id. */
  lairStop?: { turnId: string; round: number; ofTurn?: string };
}

/** A creature in its lair: the lair actions marked as used, of the last round and the one before. */
export interface LairMark { used?: Array<{ round: number; action: string }> }

export interface InitiativeAddEvent    { tokenId: string; mapId: string; }
export interface InitiativeRemoveEvent { tokenId: string; }
export interface InitiativeSetEvent    { tokenId: string; mapId: string; value: number | null; }
/**
 * `expression` is only a fallback. The server derives initiative from the
 * token's character sheet or stat block, because it is the only side holding
 * either and because some systems (Horror d100) do not roll for initiative
 * at all. Send one only for a combatant nothing can be derived for.
 */
/** A total rolled with real dice, bonuses included, as the player types it; `natural` where they say the d20 showed it (backend validators/typedRoll.ts). */
export interface TypedRoll { total: number; natural?: 1 | 20 }
/** `typed`: only for a combatant without a value, and only where the campaign rolls its dice at the table. */
export interface InitiativeRollEvent   { tokenId: string; mapId: string; expression?: string; characterName?: string; typed?: TypedRoll; }
export interface InitiativeReorderEvent { orderedTokenIds: string[]; }
/** `surprised`: the combatants surprised at the start (SRD 5.1, Surprise); left out, the marks already set stand. */
export interface InitiativeStartEvent  { surprised?: string[]; }
/** A combatant's own End turn: the acting token and the turn the page saw. */
export interface InitiativeEndTurnEvent { tokenId: string; turnId: string; }

// ============================================
// Map Pings — transient "look here" marks
// ============================================

/** Client → server. Coordinates are map pixels, not grid cells. */
export interface MapPingEvent {
  mapId: string;
  x: number;
  y: number;
}

/**
 * Server → all campaign members. Carries only the sender's id — the display
 * name and identity colour are resolved client-side from the roster.
 */
export interface MapPingedBroadcast {
  mapId: string;
  x: number;
  y: number;
  userId: string;
}

// ============================================
// User Preferences (per-user theme + font)
// ============================================

/** A custom theme's picks (#RRGGBB): only the primary is needed (utils/themeLadder.ts); `scheme` while no background decides light or dark. */
export type CustomThemeColors = {
  primary: string;
  accent?: string;
  background?: string;
  text?: string;
  scheme?: 'light' | 'dark';
};

export interface UserPreferences {
  themeId?: string;
  customThemeColors?: CustomThemeColors | null;
  fontId?: string;
}

// ============================================
// Game System Types
// ============================================

export * from './game-systems';
