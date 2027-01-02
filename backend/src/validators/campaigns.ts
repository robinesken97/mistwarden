// ============================================
// Campaign request-body schemas.
// Replaces hand-rolled typeof checks on the create route with a Zod schema.
// On failure the route returns the same { error, message } 400 shape it
// always has, using the first issue's message.
// ============================================

import { z } from 'zod';
import { CampaignStatus } from '@prisma/client';
import { GameSystemSchema } from './gameSystem';
import { HEX_COLOR_PATTERN, SPIRIT_STYLE_PATTERN, isSafeVibeFilter } from '../utils/styleAllowlists';
import { CAMPAIGN_LIMITS } from './campaignLimits';
import { EditionSchema } from './librarySources';
import { DAY_MAX, MINUTES_PER_DAY } from '../utils/calendar';
import { OPTIONAL_RULES, type OptionalRule } from '../utils/rules/optionalRules';
import { EQUIP_RULE_DEFAULTS } from '../utils/rules/equipCosts';
import { AREA_HITS, CHASE_COMPLICATIONS, CHASE_EXHAUSTION_RESTS, ENCUMBRANCES, LINE_HITS, LEVEL_UP_HPS, LONG_REST_HEALINGS, MATERIAL_COMPONENTS, INITIATIVE_VARIANTS, OPTIONAL_TABLE_RULES, REST_VARIANTS, TABLE_RULE_DEFAULTS, type OptionalTableRule } from '../utils/rules/tableRules';

/**
 * The rule parameters of a campaign's ruleset (Campaign.rules). A parameter
 * left out has its 2014 value (RULE_DEFAULTS). `exhaustion` is read by the
 * roll rules (utils/rules/fifthEdition.ts); the rest are stored and shown only.
 * The five equip* keys are house settings, flat like the others (a PATCH
 * merges the rules one level deep) and no part of an edition: what changing
 * equipment costs in a fight (utils/rules/equipCosts.ts). The six table rules
 * (rests, hit points on level-up, free feat, multiclass minimums, encumbrance)
 * are house settings the same way (utils/rules/tableRules.ts): left out, each
 * has its SRD 5.1 value, so a stored row needs no migration.
 */
const equipCost = (key: string) => z.enum(['none', 'bonus', 'action'], { error: `${key} must be none, bonus or action` });
export const RulesSchema = z.object({
  exhaustion: z.enum(['2014-levels', '2024-stacking'], { error: 'exhaustion must be 2014-levels or 2024-stacking' }).optional(),
  surprise: z.enum(['2014-skip-turn', '2024-disadvantage-initiative'], { error: 'surprise must be 2014-skip-turn or 2024-disadvantage-initiative' }).optional(),
  grapple: z.enum(['2014-contest', '2024-save'], { error: 'grapple must be 2014-contest or 2024-save' }).optional(),
  oneSlotPerTurn: z.boolean({ error: 'oneSlotPerTurn must be true or false' }).optional(),
  heroicInspiration: z.boolean({ error: 'heroicInspiration must be true or false' }).optional(),
  bloodied: z.boolean({ error: 'bloodied must be true or false' }).optional(),
  equipCostWeapon: equipCost('equipCostWeapon').optional(),
  equipCostShield: equipCost('equipCostShield').optional(),
  equipCostWorn: equipCost('equipCostWorn').optional(),
  freeWeaponChanges: z.union([z.literal(0), z.literal(1), z.literal(2)], { error: 'freeWeaponChanges must be 0, 1 or 2' }).optional(),
  armorInCombat: z.boolean({ error: 'armorInCombat must be true or false' }).optional(),
  initiativeVariant: z.enum(INITIATIVE_VARIANTS, { error: 'initiativeVariant must be standard, fixed, side or speedFactor' }).optional(),
  restVariant: z.enum(REST_VARIANTS, { error: 'restVariant must be normal, gritty or epic' }).optional(),
  // `none` is accepted as the earlier name of `slow`.
  longRestHealing: z.enum([...LONG_REST_HEALINGS, 'none'], { error: 'longRestHealing must be full or slow' }).optional(),
  levelUpHp: z.enum(LEVEL_UP_HPS, { error: 'levelUpHp must be choose, average, roll or rerollOnes' }).optional(),
  levelUpTraining: z.boolean({ error: 'levelUpTraining must be true or false' }).optional(),
  freeFeatAtLevel1: z.boolean({ error: 'freeFeatAtLevel1 must be true or false' }).optional(),
  multiclassMinimums: z.boolean({ error: 'multiclassMinimums must be true or false' }).optional(),
  encumbrance: z.enum(ENCUMBRANCES, { error: 'encumbrance must be simple or variant' }).optional(),
  unseenKillFeatures: z.boolean({ error: 'unseenKillFeatures must be true or false' }).optional(),
  playersPushFreely: z.boolean({ error: 'playersPushFreely must be true or false' }).optional(),
  castInForm: z.boolean({ error: 'castInForm must be true or false' }).optional(),
  waterCombat: z.boolean({ error: 'waterCombat must be true or false' }).optional(),
  waterFire: z.boolean({ error: 'waterFire must be true or false' }).optional(),
  longCasting: z.boolean({ error: 'longCasting must be true or false' }).optional(),
  longRestLimit: z.boolean({ error: 'longRestLimit must be true or false' }).optional(),
  healersKitForHitDice: z.boolean({ error: 'healersKitForHitDice must be true or false' }).optional(),
  hitDiceInFight: z.boolean({ error: 'hitDiceInFight must be true or false' }).optional(),
  instantDeath: z.boolean({ error: 'instantDeath must be true or false' }).optional(),
  climbOnto: z.boolean({ error: 'climbOnto must be true or false' }).optional(),
  disarm: z.boolean({ error: 'disarm must be true or false' }).optional(),
  markFoe: z.boolean({ error: 'markFoe must be true or false' }).optional(),
  overrun: z.boolean({ error: 'overrun must be true or false' }).optional(),
  shoveAside: z.boolean({ error: 'shoveAside must be true or false' }).optional(),
  cleave: z.boolean({ error: 'cleave must be true or false' }).optional(),
  materialComponents: z.enum(MATERIAL_COMPONENTS, { error: 'materialComponents must be off, costly or all' }).optional(),
  coinWeight: z.boolean({ error: 'coinWeight must be true or false' }).optional(),
  areaHit: z.enum(AREA_HITS, { error: 'areaHit must be touch or centre' }).optional(),
  lineHit: z.enum(LINE_HITS, { error: 'lineHit must be centre, third, quarter or touch' }).optional(),
  wallsStopAreas: z.boolean({ error: 'wallsStopAreas must be true or false' }).optional(),
  wallsStopPlayers: z.boolean({ error: 'wallsStopPlayers must be true or false' }).optional(),
  autoSuccess: z.boolean({ error: 'autoSuccess must be true or false' }).optional(),
  proficiencyDie: z.boolean({ error: 'proficiencyDie must be true or false' }).optional(),
  skillOtherAbility: z.boolean({ error: 'skillOtherAbility must be true or false' }).optional(),
  containerCapacity: z.boolean({ error: 'containerCapacity must be true or false' }).optional(),
  moralePrompts: z.boolean({ error: 'moralePrompts must be true or false' }).optional(),
  chaseSprintLimit: z.boolean({ error: 'chaseSprintLimit must be true or false' }).optional(),
  chaseSprintSave: z.boolean({ error: 'chaseSprintSave must be true or false' }).optional(),
  chaseComplications: z.enum(CHASE_COMPLICATIONS, { error: 'chaseComplications must be turn, round or off' }).optional(),
  chaseExhaustionRest: z.enum(CHASE_EXHAUSTION_RESTS, { error: 'chaseExhaustionRest must be short or long' }).optional(),
  chaseOpportunityAttacks: z.boolean({ error: 'chaseOpportunityAttacks must be true or false' }).optional(),
  ...(Object.fromEntries(OPTIONAL_TABLE_RULES.map((key) => [key, z.boolean({ error: `${key} must be true or false` }).optional()])) as Record<OptionalTableRule, z.ZodOptional<z.ZodBoolean>>),
}, { error: 'rules must be an object' }).strict();
export type CampaignRules = z.infer<typeof RulesSchema>;

export const RULE_DEFAULTS: Required<CampaignRules> = {
  exhaustion: '2014-levels', surprise: '2014-skip-turn', grapple: '2014-contest', oneSlotPerTurn: false, heroicInspiration: false, bloodied: false,
  ...EQUIP_RULE_DEFAULTS,
  ...TABLE_RULE_DEFAULTS,
};

/** The optional rules a campaign switches (Campaign.optionalRules), each on or off; one left out keeps its value (utils/rules/optionalRules.ts). */
export const OptionalRulesSchema = z.object(
  Object.fromEntries(OPTIONAL_RULES.map((rule) => [rule, z.boolean({ error: `optionalRules.${rule} must be true or false` }).optional()])) as Record<OptionalRule, z.ZodOptional<z.ZodBoolean>>,
  { error: 'optionalRules must be an object' },
).strict();

/** Which books' content a campaign lists (Campaign.contentPolicy); services/librarySources.ts applies it. */
export const CONTENT_POLICIES = ['2014-only', '2024-strict', '2024-legacy-fallback'] as const;
export type ContentPolicy = (typeof CONTENT_POLICIES)[number];
export const ContentPolicySchema = z.enum(CONTENT_POLICIES, { error: 'contentPolicy must be 2014-only, 2024-strict or 2024-legacy-fallback' });
/** What an edition lists when no policy is given with it. A 2024 campaign falls back to 2014 books, so it lists content before any 2024 book exists. */
export const defaultContentPolicy = (edition: string): ContentPolicy => (edition === '2024' ? '2024-legacy-fallback' : '2014-only');

/** POST /api/campaigns */
export const CreateCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(CAMPAIGN_LIMITS.maxNameLength, `Campaign name must be ${CAMPAIGN_LIMITS.maxNameLength} characters or fewer`),
  description: z.string().max(CAMPAIGN_LIMITS.maxDescriptionLength).optional(),
  gameSystem: GameSystemSchema.nullish(),
  // The ruleset picker's choice; left out, a 2014 campaign (2014 values, 2014-only content).
  edition: EditionSchema.optional(),
  rules: RulesSchema.optional(),
  contentPolicy: ContentPolicySchema.optional(),
});

export type CreateCampaignInput = z.infer<typeof CreateCampaignSchema>;

/** PUT /api/campaigns/:campaignId/gm, and /dm as older versions named it */
export const TransferGMSchema = z.object({
  userId: z.string().uuid('A campaign member must be named by their user id'),
});

export type TransferGMInput = z.infer<typeof TransferGMSchema>;

/** The longest a campaign invitation can be set to last. */
export const MAX_INVITE_EXPIRY_DAYS = 365;

/**
 * POST /api/campaigns/:campaignId/invite. `expiresInDays` omitted, null, zero
 * or negative means the invitation never expires; otherwise it is a whole
 * number of days, up to a year. `sendEmail` is read by the route itself, since
 * anything but `true` simply means no email.
 */
export const CampaignInviteSchema = z.object({
  userId: z.string({ error: 'User ID is required' }).min(1, { error: 'User ID is required' }),
  expiresInDays: z
    .number({ error: 'expiresInDays must be a number of days' })
    .int({ error: 'expiresInDays must be a whole number of days' })
    .max(MAX_INVITE_EXPIRY_DAYS, { error: `expiresInDays must be at most ${MAX_INVITE_EXPIRY_DAYS}` })
    .nullable()
    .optional(),
});

/** How many days an invitation link may be valid, and how many people may use one. */
export const INVITE_LINK_DAYS = [1, 7, 30] as const;
export const INVITE_LINK_MAX_USES = 20;

/** POST /api/campaigns/:campaignId/invite-link. */
export const InviteLinkSchema = z.object({
  expiresInDays: z.literal(INVITE_LINK_DAYS, { error: 'expiresInDays must be 1, 7 or 30' }).default(7),
  maxUses: z
    .number({ error: 'maxUses must be a number of people' })
    .int({ error: 'maxUses must be a whole number of people' })
    .min(1, { error: 'maxUses must be at least 1' })
    .max(INVITE_LINK_MAX_USES, { error: `maxUses must be at most ${INVITE_LINK_MAX_USES}` })
    .default(6),
});

/** A period's colour, filter and track, as every writer reads them. */
const vibePeriodLook = {
  hue: z.string().regex(HEX_COLOR_PATTERN, 'A period hue must be a #RRGGBB colour'),
  // `abort` stops the check after it on an over-long value. Without it, Zod
  // runs every check in the chain whether or not an earlier one failed.
  filter: z
    .string()
    .max(200, { abort: true })
    .refine(isSafeVibeFilter, 'A period filter may only use brightness(), saturate(), contrast() and hue-rotate()'),
  // An asset id, or none. A period sent without one has none. Read and
  // checked so older data loads, but never played (services/vibeSave.ts).
  audio: z.string().max(500).nullable().optional().transform((audio) => audio ?? null),
  // Which of a map's pictures the period shows; stored as sent. One without
  // is read by its name (frontend utils/periodPicture.ts).
  picture: z.enum(['day', 'night'], { error: 'A period picture must be "day" or "night"' }).optional(),
  // While the period is in force, Global light is off on every map (utils/lightsDecide.ts). One without is off.
  lightsDecide: z.boolean({ error: 'lightsDecide must be true or false' }).optional(),
};

/** One atmosphere period, as the period editor makes it. */
export const VibePeriodSchema = z.object({
  name: z.string().trim()
    .min(1, 'A period needs a name')
    .max(CAMPAIGN_LIMITS.maxVibePeriodNameLength, `A period's name may be at most ${CAMPAIGN_LIMITS.maxVibePeriodNameLength} characters`),
  ...vibePeriodLook,
}).strip();

/**
 * A campaign's atmosphere settings, as both settings routes save them
 * (`PUT /campaigns/:id/vibe` and `PUT /campaigns/:id`, through saveVibeSettings
 * in services/vibeSave.ts). `periods` is the part with a fixed shape; other
 * keys are stored as sent, which is why they pass through here, except
 * atmosphere audio, which the save keeps as stored.
 */
export const VibeSettingsSchema = z.object({
  enabled: z.boolean({ error: 'enabled must be true or false' }).optional(),
  periods: z.array(VibePeriodSchema)
    .min(1, 'A campaign needs at least one time of day')
    .max(CAMPAIGN_LIMITS.maxVibePeriods, `A campaign may have at most ${CAMPAIGN_LIMITS.maxVibePeriods} times of day`)
    .refine(
      (periods) => new Set(periods.map((p) => p.name.toLowerCase())).size === periods.length,
      'Each time of day needs a different name'
    ),
}).passthrough();

export type VibeSettingsInput = z.output<typeof VibeSettingsSchema>;

/**
 * Vibe settings as a campaign import reads them: the same look for each
 * period, without the editor's rules on names and counts, so an archive from
 * an older version keeps its periods.
 */
export const ImportVibeSettingsSchema = z.object({
  // A picture or flag this version does not know is read as none, so the period still arrives.
  periods: z.array(z.object({
    name: z.string().max(100), ...vibePeriodLook, picture: vibePeriodLook.picture.catch(undefined), lightsDecide: vibePeriodLook.lightsDecide.catch(undefined),
  }).strip()).max(CAMPAIGN_LIMITS.maxVibePeriods),
}).passthrough();

const COOLDOWN_MESSAGE = 'chatCooldownSeconds must be an integer between 1 and 300';

/**
 * The statuses settings may set, between sessions. ACTIVE, PAUSED and
 * INACTIVE say where a session is, so only the session routes set them: one
 * set here put the campaign page out of step with its sessions.
 */
/** What spending inspiration does: advantage (2014 rules), reroll (2024 rules) or both. */
export const INSPIRATION_EFFECTS = ['advantage', 'reroll', 'both'] as const;
export type InspirationEffect = (typeof INSPIRATION_EFFECTS)[number];
/** What inspiration does in a new campaign of this edition (the presets of frontend utils/inspiration.ts); the column's own default is older. */
export const defaultInspirationEffect = (edition: string | undefined): InspirationEffect => (edition === '2024' ? 'reroll' : 'advantage');

/** The rules each automation setting covers (Campaign.automation), and how far the table automates it. slotsOnCast, concentration, deathSaves, conditionsOnRolls, effects, equipSlots and movement are read (schema.prisma says where). `movement` has two states, a stored suggest reads as auto (utils/movementCost.ts movementRule). */
export const AUTOMATION_RULES = ['attackDamage', 'conditionsOnRolls', 'concentration', 'deathSaves', 'slotsOnCast', 'ammoCharges', 'effectClock', 'damageDefenses', 'standardActions', 'opportunityAttacks', 'reactions', 'effects', 'equipSlots', 'movement'] as const;
/** How long a reaction card waits for its holder (automation.reactionTimeout); at the end it counts as Skip. Left out: no limit. */
export const REACTION_TIMEOUTS = ['none', '30s', '60s'] as const;
/**
 * When a player's attack or spell takes effect (automation.playerResults): with the DM's `combat.apply`, or at once where the server
 * decided every outcome itself (services/combatEvents.ts heldOfPlayer). Left out: `wait`.
 */
export const PLAYER_RESULTS = ['wait', 'apply'] as const;
/** Where dice are rolled (automation.dice): in the app, or at the table (a save's d20 face is typed in only then, services/combatEvents.ts answerSave). */
export const AUTOMATION_DICE = ['app', 'table'] as const;
/** Whether the DM is told when a hostile creature and the party come into each other's sight outside a fight (automation.encounters, services/encounters.ts). Read in 5E campaigns alone. Left out: `suggest`. */
export const ENCOUNTER_MODES = ['off', 'suggest'] as const;
/* automation.encountersNear takes the same two: whether the DM is told before that, as hostile creatures are near and nobody sees anybody yet. Left out: as automation.encounters, and off where that is off. */
export const AUTOMATION_MODES = ['auto', 'suggest', 'manual'] as const;
const automationMode = z.enum(AUTOMATION_MODES, { error: 'An automation setting must be auto, suggest or manual' });
export const AutomationSchema = z.object(
  {
    ...(Object.fromEntries(AUTOMATION_RULES.map((rule) => [rule, automationMode.optional()])) as Record<(typeof AUTOMATION_RULES)[number], z.ZodOptional<typeof automationMode>>),
    dice: z.enum(AUTOMATION_DICE, { error: 'automation.dice must be app or table' }).optional(),
    reactionTimeout: z.enum(REACTION_TIMEOUTS, { error: 'automation.reactionTimeout must be none, 30s or 60s' }).optional(),
    playerResults: z.enum(PLAYER_RESULTS, { error: 'automation.playerResults must be wait or apply' }).optional(),
    encounters: z.enum(ENCOUNTER_MODES, { error: 'automation.encounters must be off or suggest' }).optional(),
    encountersNear: z.enum(ENCOUNTER_MODES, { error: 'automation.encountersNear must be off or suggest' }).optional(),
  },
  { error: 'automation must be an object' },
).strict();

/** How a campaign's characters level (Campaign.advancement): at the GM's word, or by experience points. */
export const ADVANCEMENT_MODES = ['milestone', 'xp'] as const;
export const AdvancementSchema = z.enum(ADVANCEMENT_MODES, { error: 'advancement must be milestone or xp' });

/** The ability score methods a campaign's character builder may offer (Campaign.abilityMethods). */
export const ABILITY_METHODS = ['standard', 'pointBuy', 'roll', 'manual'] as const;
const ABILITY_METHODS_MESSAGE = 'abilityMethods must be a non-empty list of standard, pointBuy, roll and manual';
export const AbilityMethodsSchema = z.array(z.enum(ABILITY_METHODS, { error: ABILITY_METHODS_MESSAGE }), { error: ABILITY_METHODS_MESSAGE })
  .min(1, ABILITY_METHODS_MESSAGE)
  .max(ABILITY_METHODS.length, ABILITY_METHODS_MESSAGE)
  .refine((methods) => new Set(methods).size === methods.length, ABILITY_METHODS_MESSAGE);

const SETTABLE_STATUSES = [CampaignStatus.PREPARATION, CampaignStatus.COMPLETED, CampaignStatus.ARCHIVED] as const;

export const GameDateSchema = z.object({
  day: z.number().int().min(0).max(DAY_MAX),
  minute: z.number().int().min(0).max(MINUTES_PER_DAY - 1),
}, { error: 'calendar must be { day, minute } or null' }).strict();

/** PUT /api/campaigns/:campaignId. Every field optional; each is checked when present. */
export const UpdateCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(CAMPAIGN_LIMITS.maxNameLength, `Campaign name must be ${CAMPAIGN_LIMITS.maxNameLength} characters or fewer`).optional(),
  description: z.string().max(CAMPAIGN_LIMITS.maxDescriptionLength, `Description must be ${CAMPAIGN_LIMITS.maxDescriptionLength} characters or fewer`).nullable().optional(),
  status: z.enum(SETTABLE_STATUSES, {
    error: `Invalid status. Must be one of: ${SETTABLE_STATUSES.join(', ')}; starting, pausing and ending a session set the others`,
  }).optional(),
  gameSystem: GameSystemSchema.nullish(),
  vibeSettings: VibeSettingsSchema.optional(),
  spiritLayerEnabled: z.boolean({ error: 'spiritLayerEnabled must be true or false' }).optional(),
  spiritLayerTool: z.boolean({ error: 'spiritLayerTool must be true or false' }).optional(),
  /** The in-game date (utils/calendar.ts); null stops keeping one. */
  calendar: GameDateSchema.nullable().optional(),
  spiritLayerStyle: z.string({ error: 'spiritLayerStyle must be a string' }).max(100, { abort: true })
    .regex(SPIRIT_STYLE_PATTERN, 'spiritLayerStyle must be wispy, ethereal, shadow, dream, or custom:#RRGGBB with an optional :<look>')
    .optional(),
  chatCooldownEnabled: z.boolean({ error: 'chatCooldownEnabled must be true or false' }).optional(),
  chatCooldownSeconds: z.number({ error: COOLDOWN_MESSAGE }).int(COOLDOWN_MESSAGE).min(1, COOLDOWN_MESSAGE).max(300, COOLDOWN_MESSAGE).optional(),
  playersMayDraw: z.boolean({ error: 'playersMayDraw must be true or false' }).optional(),
  endSessionAfterHours: z.literal([0, 12, 24, 48], { error: 'endSessionAfterHours must be 0, 12, 24 or 48.' }).optional(),
  useCreatureSize: z.boolean({ error: 'useCreatureSize must be true or false' }).optional(),
  trackEncumbrance: z.boolean({ error: 'trackEncumbrance must be true or false' }).optional(),
  playersReadImportedTexts: z.boolean({ error: 'playersReadImportedTexts must be true or false' }).optional(),
  playersMayUseAi: z.boolean({ error: 'playersMayUseAi must be true or false' }).optional(),
  aiDraftsPerDay: z.number({ error: 'aiDraftsPerDay must be a whole number from 1 to 100' }).int('aiDraftsPerDay must be a whole number from 1 to 100').min(1, 'aiDraftsPerDay must be a whole number from 1 to 100').max(100, 'aiDraftsPerDay must be a whole number from 1 to 100').optional(),
  playersSeeDefenses: z.boolean({ error: 'playersSeeDefenses must be true or false' }).optional(),
  showOlderMessages: z.boolean({ error: 'showOlderMessages must be true or false' }).optional(),
  playersSeeTargetNumbers: z.boolean({ error: 'playersSeeTargetNumbers must be true or false' }).optional(),
  requireLevelUpApproval: z.boolean({ error: 'requireLevelUpApproval must be true or false' }).optional(),
  inspirationAsPoints: z.boolean({ error: 'inspirationAsPoints must be true or false' }).optional(),
  inspirationEffect: z.enum(INSPIRATION_EFFECTS, { error: 'inspirationEffect must be advantage, reroll or both' }).optional(),
  edition: EditionSchema.optional(),
  /** Replaces the stored map; a rule left out has no setting. */
  automation: AutomationSchema.optional(),
  abilityMethods: AbilityMethodsSchema.optional(),
  advancement: AdvancementSchema.optional(),
  /** Merged into the stored map: the parameters sent change, the rest stay. */
  rules: RulesSchema.optional(),
  /** Left out with an `edition`, the edition's default (defaultContentPolicy). */
  contentPolicy: ContentPolicySchema.optional(),
  /** Merged into the stored map, as `rules` is. */
  optionalRules: OptionalRulesSchema.optional(),
});

export type UpdateCampaignInput = z.infer<typeof UpdateCampaignSchema>;
