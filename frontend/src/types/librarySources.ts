// Added for Mistwarden on 2026-12-11.
/** The library's sources and editions, as the server sends them (backend services/librarySources.ts). */

export type LibraryEdition = '2014' | '2024';

/** Rows of the instance's library a source holds, per kind. */
export interface LibrarySourceCounts {
  creatures: number;
  spells: number;
  items: number;
  classes: number;
  subclasses: number;
  species: number;
  backgrounds: number;
  feats: number;
}

/** "srd" or "custom:<tag>": an imported book or the SRD. */
export interface LibrarySource {
  tag: string;
  /** A display title an administrator gave; null until then. */
  name: string | null;
  edition: LibraryEdition;
  builtIn: boolean;
  importedAt: string;
  /** Kept from players, what is imported into it later too; told an administrator and the campaign's DM alone. */
  dmOnly?: boolean;
  /** `tables`: the random tables an administrator stored; absent from an older server, which has none. */
  counts: LibrarySourceCounts & { tables?: number };
}

/** A source as a campaign lists it: whether it is allowed there, and whether that is the default for the editions. */
export interface CampaignLibrarySource extends LibrarySource {
  allowed: boolean;
  isDefault: boolean;
}

export interface CampaignLibrarySources {
  edition: LibraryEdition;
  contentPolicy?: ContentPolicy;
  sources: CampaignLibrarySource[];
}

/** A name two or more sources of one kind share, and the sources a list shows. */
export interface LibraryDuplicate {
  kind: keyof LibrarySourceCounts;
  name: string;
  className?: string;
  sources: string[];
  shown: string[];
  /** The sources whose row of the name is DM only: `shown` and `versions` leave them out. */
  dmOnly?: string[];
  /** Per edition, where the books differ: those with a version of their own, the fullest of them, and the book picked for every list (null: the fullest, "players": the players choose). */
  versions?: { edition: LibraryEdition; fullest: string; sources: string[]; shown: string | null }[];
}

/** PUT /api/admin/library/versions: the book shown for a name, "players" for the players' choice, null for the fullest again. */
export interface ShownVersionBody {
  kind: LibraryDuplicate['kind'];
  name: string;
  className?: string;
  edition: LibraryEdition;
  source: string | null;
}

/** What every Markdown import of a book sends: the file, the tag without "custom:", the edition, optionally the title. */
export interface BookImportBody {
  /** Keeps the book from players from its first row on; left out, its mark stays. */
  dmOnly?: boolean;
  markdown: string;
  sourceTag: string;
  edition: LibraryEdition;
  name?: string;
  dryRun?: boolean;
  /** Overwrite entries already stored under the tag; without it they are reported kept and left as stored (Mistwarden, 2026-12-18). */
  replaceExisting?: boolean;
}

/** One row of an import's report, as the Import book dialog lists its warnings. Added for Mistwarden on 2026-12-18. */
export interface BookImportRow {
  line?: number;
  name: string;
  status: string;
  warnings?: string[];
  /** Why a refused row was refused. */
  errors?: string[];
  /** Creatures only, what the file holds for one: the entries of its lair actions and regional effects, and its description's characters. */
  lairActionItems?: number; regionalEffectItems?: number; descriptionLength?: number;
}

/** The part of an import's report the Import book dialog reads; creatures report no `unchanged`. */
export interface BookImportReport {
  dryRun: boolean;
  /** `descriptions`: creatures only, for how many the file holds a description. */
  counts: { imported: number; updated: number; unchanged?: number; kept?: number; skipped: number; errors: number; descriptions?: number };
  rows?: BookImportRow[];
  /** Feats only: the file marks each feat with a line of its own, so none of them is another kind's heading. */
  marked?: boolean;
}

export interface AdminLibrary {
  sources: LibrarySource[];
  duplicates: LibraryDuplicate[];
}

export type AutomationRule = 'attackDamage' | 'conditionsOnRolls' | 'concentration' | 'deathSaves' | 'slotsOnCast' | 'ammoCharges'
  | 'effectClock' | 'damageDefenses' | 'standardActions' | 'opportunityAttacks' | 'reactions' | 'effects' | 'equipSlots' | 'movement';
export type AutomationMode = 'auto' | 'suggest' | 'manual';
/** Where dice are rolled: in the app, or at the table (players type the result). */
export type AutomationDice = 'app' | 'table';
/** How long a reaction card waits (automation.reactionTimeout); at the end it counts as Skip. Left out: no limit. */
export type ReactionTimeout = 'none' | '30s' | '60s';
/** When a player's attack or spell takes effect (automation.playerResults): with the DM's Apply, or at once where the server decided every outcome. Left out: `wait`. */
export type PlayerResults = 'wait' | 'apply';
/** Whether the DM is told when a hostile creature and the party come into each other's sight (automation.encounters, types/encounters.ts). 5E campaigns alone. Left out: `suggest`. */
export type EncounterMode = 'off' | 'suggest';
/** How a campaign's characters level (Campaign.advancement). */
export type Advancement = 'milestone' | 'xp';
/** Campaign.automation: a rule left out has no setting. Spell slots on cast is read by the sheet. */
export type CampaignAutomation = Partial<Record<AutomationRule, AutomationMode>> & { dice?: AutomationDice; reactionTimeout?: ReactionTimeout; playerResults?: PlayerResults; encounters?: EncounterMode; /** Whether the DM is told that hostile creatures are near before that (`encounter.near`). Off where `encounters` is. */ encountersNear?: EncounterMode };

/** Which books' content a campaign lists (Campaign.contentPolicy); newest print wins where two sources define one name. */
export type ContentPolicy = '2014-only' | '2024-strict' | '2024-legacy-fallback';

/** The rule parameters of a campaign's ruleset (Campaign.rules); a parameter left out has its 2014 value. Stored and shown only so far. */
export interface RuleParams {
  exhaustion: '2014-levels' | '2024-stacking';
  surprise: '2014-skip-turn' | '2024-disadvantage-initiative';
  grapple: '2014-contest' | '2024-save';
  oneSlotPerTurn: boolean;
  heroicInspiration: boolean;
  bloodied: boolean;
  // House settings, no part of an edition: a preset leaves them as they are (constants/ruleset.ts). Left out, utils/rules/equipCosts.ts has their defaults.
  equipCostWeapon?: 'none' | 'bonus' | 'action';
  equipCostShield?: 'none' | 'bonus' | 'action';
  equipCostWorn?: 'none' | 'bonus' | 'action';
  freeWeaponChanges?: 0 | 1 | 2;
  armorInCombat?: boolean;
  // Table rules, house settings as well; left out, utils/rules/tableRules.ts has the SRD value.
  restVariant?: 'normal' | 'gritty' | 'epic';
  initiativeVariant?: 'standard' | 'fixed' | 'side' | 'speedFactor';
  longRestHealing?: 'full' | 'slow' | 'none';
  levelUpHp?: 'choose' | 'average' | 'roll' | 'rerollOnes';
  levelUpTraining?: boolean;
  freeFeatAtLevel1?: boolean;
  multiclassMinimums?: boolean;
  encumbrance?: 'simple' | 'variant';
  unseenKillFeatures?: boolean;
  playersPushFreely?: boolean;
  castInForm?: boolean;
  waterCombat?: boolean;
  waterFire?: boolean;
  longCasting?: boolean;
  longRestLimit?: boolean;
  healersKitForHitDice?: boolean;
  hitDiceInFight?: boolean;
  instantDeath?: boolean;
  climbOnto?: boolean;
  disarm?: boolean;
  markFoe?: boolean;
  overrun?: boolean;
  shoveAside?: boolean;
  cleave?: boolean;
  materialComponents?: 'off' | 'costly' | 'all';
  coinWeight?: boolean;
  areaHit?: 'touch' | 'centre';
  lineHit?: 'centre' | 'third' | 'quarter' | 'touch';
  wallsStopAreas?: boolean;
  wallsStopPlayers?: boolean;
  autoSuccess?: boolean;
  proficiencyDie?: boolean;
  skillOtherAbility?: boolean;
  containerCapacity?: boolean;
  moralePrompts?: boolean;
  chaseSprintLimit?: boolean;
  chaseSprintSave?: boolean;
  chaseComplications?: 'turn' | 'round' | 'off';
  chaseExhaustionRest?: 'short' | 'long';
  chaseOpportunityAttacks?: boolean;
  /** The house rules that are off by default (utils/rules/tableRules.ts OPTIONAL_TABLE_RULES). */
  lastingInjuries?: boolean;
  potionMixing?: boolean;
  scrollMishaps?: boolean;
  shockPrompts?: boolean;
  fortuneDice?: boolean;
  crowdAttacks?: boolean;
  firearms?: boolean;
  rearAdvantage?: boolean;
}
