/**
 * The shapes a map token stores.
 *
 * These were declared inside `validators/tokenTemplates.ts` and used only there,
 * so a token *template* was validated while a token placed on a map was not:
 * `POST /maps/:id/tokens` did `hp: tokenData.hp || null` and wrote whatever
 * arrived straight into the JSON column. Anything at all could be stored, and
 * the sheet then rendered it — HP written in the character-sheet shape came out
 * as "8/undefined" on every reader.
 *
 * Validation is the real boundary, since types are erased at runtime. One
 * declaration here, imported by both.
 */

import { z } from 'zod';
import { NpcStatBlockSchema } from './statBlock';
import { TOKEN_LIMITS } from './tokenLimits';
import { CarriedLightSchema } from './walls';
import { MAX_TEMPORARY_HIT_POINTS } from '../utils/rules/hitPoints';
import { TOKEN_ICONS } from '../utils/tokenIcons';
import { AREA_LIMITS } from './areaLimits';
import { DAMAGE_TYPES } from '../utils/rules/effects/model';
import { ABILITY_KEYS } from '../utils/rules/fifthEdition';
import { SIEGE_KINDS, SIEGE_STEPS, type TokenSiege } from '../utils/rules/siegeWeapons';
import { OBJECT_ARMOR_CLASS, OBJECT_STURDINESS, type ObjectSubstance, type TokenObject } from '../utils/rules/worldRules';

/**
 * The kinds, dispositions and display modes a token may have. The token
 * routes check against these and the campaign importer falls back to a
 * default outside them; both read them from here.
 */
export const TOKEN_TYPES = ['player', 'npc', 'object'] as const;
export const TOKEN_DISPOSITIONS = ['friendly', 'neutral', 'hostile'] as const;
/** How an NPC takes to the party, for a conversation's DCs; the DM's alone (never in a player's list of token fields). */
export const TOKEN_ATTITUDES = ['friendly', 'indifferent', 'hostile'] as const;
export const TOKEN_DISPLAY_MODES = ['pog', 'top-down', 'full-art'] as const;

/**
 * What every route that takes a token's picture answers for one that is not
 * an asset uploaded as a token picture: a token's, a token template's, a
 * creature's, a character's or a character template's.
 */
export const TOKEN_IMAGE_NOT_A_TOKEN_PICTURE_MESSAGE = 'The token image must be a token picture from the asset library.';

/**
 * How many squares a token occupies, per side: from a quarter square to ten,
 * in steps of a quarter (a Tiny creature is half a square, 2.5 ft at 5 ft per
 * square). A whole-square size stored before this is still valid.
 */
const TokenSideSchema = z.number().min(0.25).max(10).multipleOf(0.25);
export const TokenSizeSchema = z.object({
  width: TokenSideSchema,
  height: TokenSideSchema,
});

/**
 * A token's hit points.
 *
 * `{current, max, temp}` — deliberately not the character sheet's
 * `{current, maximum, temporary}`. They describe different things and every
 * token reader uses these names; the mismatch is exactly what went unnoticed.
 */
export const TokenHpSchema = z.object({
  current: z.number().int().min(0).max(99999),
  max: z.number().int().min(1).max(99999),
  temp: z.number().int().min(0).max(MAX_TEMPORARY_HIT_POINTS),
});

/**
 * A change to a token's hit points, made by the server to the hit points
 * stored at the moment of the write (F13), for a creature without a sheet.
 * Exactly one of:
 * - `delta`: damage (negative, temporary hit points first) or healing
 *   (positive, never past the maximum);
 * - `temp`: the temporary hit points, which do not add up: the number takes
 *   the place of any the creature has;
 * - `current`: the GM's "set hit points to", the maximum and the temporary
 *   ones kept as stored.
 * `hp` on the same request stays the GM's whole replacement (the maximum, or
 * tracking turned on); the two are never sent together.
 */
export const TokenHpChangeSchema = z.union([
  z.strictObject({ delta: z.number().int().min(-99999).max(99999) }),
  z.strictObject({ temp: z.number().int().min(0).max(MAX_TEMPORARY_HIT_POINTS) }),
  z.strictObject({ current: z.number().int().min(0).max(99999) }),
], { message: 'hpChange must be exactly one of { delta }, { temp } or { current }, each a whole number' });
export type TokenHpChange = z.infer<typeof TokenHpChangeSchema>;

/**
 * Conditions on a token.
 *
 * Free text rather than an enum: a GM may track something the rules do not name,
 * and homebrew is not worth blocking. Bounded so the column cannot be used as
 * storage, and blanks dropped so an empty chip cannot appear on the map.
 */
export const TokenConditionsSchema = z
  .array(z.string().trim().min(1).max(TOKEN_LIMITS.maxConditionLength))
  .max(TOKEN_LIMITS.maxConditions)
  .transform((conditions) => conditions.filter((c) => c.length > 0));

/**
 * Darkvision, in grid squares: how far a token makes things out with no light.
 * 0 means none. It never limits how far a lit thing can be noticed. The cap
 * matches the token templates, which share this schema.
 */
/** How high a token flies, in feet: 0 is on the ground. */
export const TokenElevationSchema = z.number().int().min(0).max(100000);

export const TokenSightRadiusSchema = z.number().min(0).max(200);

/** Arbitrary per-token data. Bounded, since nothing reads it structurally. */
export const TokenMetadataSchema = z.record(z.string(), z.unknown()).refine(
  (value) => JSON.stringify(value).length <= 8000,
  { message: 'Token metadata is too large (8KB maximum)' }
);

/**
 * Where a token stands, in grid squares: finite numbers. Whether it may lie
 * between squares is the route's check, since only it has the map and the
 * mover's role (utils/mapTokens.ts mayPlaceFreely), as is whether the square
 * is on the map; it also keeps the footprint on the map with
 * clampTokenPosition and rounds to hundredths. Rebuilt from x and y, so
 * nothing that arrives beside them is stored: a player may move their own
 * token, and the stored position goes to every member on each map fetch.
 */
export const TokenPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

/** The refusal for a position between squares where the mover may not place one. */
export const WHOLE_SQUARES_MESSAGE = 'Invalid token position: must be a whole number of squares';

/** Which way a token faces, in degrees. */
export const TokenRotationSchema = z.number().min(0).max(360);

/**
 * Mistwarden, 2026-12-25: the spell a token was summoned with (services/summons.ts).
 * What the GM sends: who cast it, with which spell and slot (null for none, a
 * ritual), whether it needs concentration, and in how many rounds it ends
 * (null for no clock: the GM ends it).
 *
 * `effectId`, `castAt` and `released` are the server's own. They are read, not
 * refused, because a copy of a token is sent with every field it holds; what
 * they say is never taken over (services/summons.ts planSummon).
 */
export const SummonSchema = z.strictObject({
  casterCharacterId: z.uuid(),
  casterTokenId: z.string().min(1).max(100).nullable().optional(),
  spell: z.string().trim().min(1).max(100),
  slotLevel: z.number().int().min(1).max(9).nullable().optional(),
  concentration: z.boolean(),
  rounds: z.number().int().min(1).max(14400).nullable().optional(),
  effectId: z.uuid().nullable().optional(),
  castAt: z.string().max(40).nullable().optional(),
  released: z.boolean().optional(),
});
export type SummonInput = z.infer<typeof SummonSchema>;

/** The most creatures one cast brings: eight of the lowest challenge rating, four times as many with the highest slot (SRD 5.1, Conjure Animals). */
const SUMMONS_MAX = 32;

/**
 * A summoning or raising spell cast, and the tokens of its creatures (POST .../maps/:id/summons). `option` is the place of the
 * choice in the spell's list for the slot (utils/rules/effects/summons.ts), 0 the first; a token is a body as POST .../tokens takes it.
 */
export const SummonCastSchema = z.strictObject({
  casterCharacterId: z.uuid({ error: 'casterCharacterId must name a character' }),
  casterTokenId: z.string().min(1).max(100).nullable().optional(),
  spell: z.string({ error: 'spell is required' }).trim().min(1, 'spell is required').max(100),
  slotLevel: z.number({ error: 'slotLevel must be 1 to 9' }).int('slotLevel must be 1 to 9').min(1, 'slotLevel must be 1 to 9').max(9, 'slotLevel must be 1 to 9'),
  option: z.number({ error: 'option must be the place of a choice in the list' }).int('option must be the place of a choice in the list').min(0, 'option must be the place of a choice in the list').max(9).default(0),
  tokens: z.array(z.record(z.string(), z.unknown()), { error: 'tokens must be a list' }).min(1, 'Name at least one creature to place').max(SUMMONS_MAX, `A cast brings at most ${SUMMONS_MAX} creatures`),
});
export type SummonCast = z.infer<typeof SummonCastSchema>;

/** `summon` as a token stores it. */
export interface TokenSummon {
  casterCharacterId: string;
  casterTokenId: string | null;
  spell: string;
  slotLevel: number | null;
  concentration: boolean;
  /** The effect row that counts its rounds, on this token; null for no clock. */
  effectId: string | null;
  /** When the concentration that holds it began, as the caster's sheet says; null where it says nothing or none is needed. */
  castAt: string | null;
  /** The caster has lost it: no concentration holds it and nobody's end of one ends it. */
  released?: true;
}

/** Mistwarden, 2026-12-25: what an object token is made of (utils/rules/worldRules.ts TokenObject). Only on a token of type `object`, which the routes check. */
export const TokenObjectSchema: z.ZodType<TokenObject> = z.strictObject({
  substance: z.enum(Object.keys(OBJECT_ARMOR_CLASS) as [ObjectSubstance, ...ObjectSubstance[]]),
  sturdiness: z.enum(OBJECT_STURDINESS),
  ac: z.number().int().min(1).max(50).optional(),
  damageThreshold: z.number().int().min(0).max(100).optional(),
  breakDc: z.number().int().min(1).max(30).optional(),
  takesAreas: z.boolean().optional(),
});

const SIEGE_TEXT = z.string().trim().min(1).max(60);
const siegeFeet = (min: number) => z.number().int().min(min).max(10_000);
const SiegeShotSchema = z.strictObject({
  bonus: z.number().int().min(-10).max(30).optional(),
  save: z.strictObject({ ability: z.enum(ABILITY_KEYS), dc: z.number().int().min(1).max(40), half: z.literal(true).optional() }).optional(),
  damage: z.string().regex(/^\d{1,2}d\d{1,3}([+-]\d{1,3})?$|^\d{1,3}$/, { error: 'Damage is dice such as 4d8 or 4d8+2, or a number' }),
  type: z.enum(DAMAGE_TYPES),
  rangeFt: siegeFeet(5),
  longFt: siegeFeet(5).optional(),
  minFt: siegeFeet(0).optional(),
  area: z.strictObject({ shape: z.enum(['sphere', 'cube']), sizeFt: z.number().int().min(AREA_LIMITS.minSizeFt).max(200) }).optional(),
  arc: z.literal(true).optional(),
  only: z.literal('structures').optional(),
}).refine((s) => (s.bonus === undefined) !== (s.save === undefined), { error: 'A siege weapon has an attack bonus or a save, one of the two' })
  .refine((s) => !s.area || s.save, { error: 'An area goes with a save' })
  .refine((s) => !s.only || !s.save, { error: 'What strikes structures alone makes an attack roll' })
  .refine((s) => s.longFt === undefined || !s.save, { error: 'A long range goes with an attack roll' })
  .refine((s) => s.longFt === undefined || s.longFt >= s.rangeFt, { error: 'The long range is not below the range' });

/** Mistwarden, 2027-01-02: the siege weapon an object token is (utils/rules/siegeWeapons.ts TokenSiege). Only on a token of type `object`. */
export const TokenSiegeSchema: z.ZodType<TokenSiege> = z.strictObject({
  kind: z.enum(SIEGE_KINDS),
  steps: z.array(z.strictObject({ do: z.enum(SIEGE_STEPS), label: SIEGE_TEXT })).max(6),
  done: z.number().int().min(0).max(5),
  shot: SiegeShotSchema.optional(),
  cover: z.enum(['half', 'threeQuarters']).optional(),
  solo: z.literal(true).optional(),
}).refine((s) => s.steps.every((step, i) => (step.do === 'fire') === (i === s.steps.length - 1)), { error: 'Firing is the last step, and only the last' })
  .refine((s) => (s.steps.length > 0) === !!s.shot, { error: 'A weapon with steps has a shot, and one without has none' })
  .refine((s) => s.done < Math.max(1, s.steps.length), { error: 'That many steps cannot be done' });
/** What the token routes answer for `siege` on a token of another type. */
export const SIEGE_ON_A_CREATURE_MESSAGE = 'Only a token of type "object" can be a siege weapon';

/** What the token routes answer for `object` on a token of another type. */
export const OBJECT_ON_A_CREATURE_MESSAGE = 'Only a token of type "object" can have a substance';

// The same caps the token templates apply to the same fields.
const TokenNameSchema = z.string().max(200);
const TokenNotesSchema = z.string().max(5000);
const TokenImageUrlSchema = z.string().max(500);
const IdSchema = z.uuid();
/** The cells round a hidden place of a travel map that stay under the fog. */
export const HiddenGroundSchema = z.number().int().min(1).max(3);

/**
 * Check the fields of a token payload.
 *
 * Each field is optional, so a partial update is checked only on what it
 * actually carries. `null` is accepted where a token records having none:
 * `hp`, `statBlock`, `sightRadius`, `light`, `notes`, `imageUrl`, `initiative`,
 * `mountedOn`, `mountActs`, `icon`, `summon`, `boons`, `object`, `siege`, and the three ids.
 *
 * Returns the parsed values rather than the raw ones, so callers store what the
 * schema produced — a trimmed condition list, a position that is only its
 * square — instead of what arrived. The routes used to type-check a few
 * fields by hand and store the rest as sent: a player could keep any extra
 * keys beside a position's x and y and any value at all as a rotation, and a
 * GM's `visible: 'false'` was a truthy string that showed everyone a token
 * they believed hidden.
 */
export type TokenShapes = {
  hp?: z.infer<typeof TokenHpSchema> | null;
  size?: z.infer<typeof TokenSizeSchema>;
  conditions?: string[];
  metadata?: Record<string, unknown>;
  statBlock?: unknown;
  sightRadius?: number | null;
  light?: z.infer<typeof CarriedLightSchema> | null;
  obscured?: boolean;
  position?: z.infer<typeof TokenPositionSchema>;
  rotation?: number;
  visible?: boolean;
  showHpBar?: boolean;
  initiative?: number | null;
  controlledBy?: string | null;
  characterId?: string | null;
  creatureTemplateId?: string | null;
  mountedOn?: string | null;
  mountActs?: 'withRider' | 'alone' | null;
  name?: string;
  notes?: string | null;
  imageUrl?: string | null;
  // Mistwarden, 2026-11-27: the symbol drawn without a picture, and a name kept from players.
  icon?: (typeof TOKEN_ICONS)[number] | null;
  nameHidden?: boolean;
  // Mistwarden, 2026-12-05: sight on or off, and the players an obscured token is revealed to.
  visionEnabled?: boolean;
  revealedTo?: string[];
  // Mistwarden, 2026-12-13: conditions only the GM sees, and how high the token flies.
  hiddenConditions?: string[];
  elevation?: number;
  // Mistwarden, 2026-12-14: the senses beyond darkvision (squares like `sightRadius`, 0 or null for none).
  blindsightRadius?: number | null;
  truesightRadius?: number | null;
  seesInvisible?: boolean;
  ignoresMagicalDarkness?: boolean;
  // Mistwarden, 2026-12-25: the spell that summoned it.
  summon?: SummonInput | null;
  // Mistwarden, 2027-01-01: whether its summoner's features count on it.
  boons?: 'on' | 'off' | null;
  object?: TokenObject | null;
  siege?: TokenSiege | null;
  attitude?: (typeof TOKEN_ATTITUDES)[number] | null;
  // Mistwarden, 2027-01-01: the party's marker on a travel map, a place's scene and its ground kept under the fog.
  party?: boolean;
  sceneId?: string | null;
  hiddenGround?: number;
};

export function validateTokenShapes(
  body: unknown
): { ok: true; value: TokenShapes } | { ok: false; message: string } {
  const payload = (body ?? {}) as Record<string, unknown>;
  const value: TokenShapes = {};

  const check = <T>(field: string, schema: z.ZodType<T>, nullable = false):
    | { failed: string }
    | { parsed: T | null | undefined } => {
    const raw = payload[field];
    if (raw === undefined) return { parsed: undefined };
    if (raw === null) {
      if (nullable) return { parsed: null };
      return { failed: `Token ${field} must not be null` };
    }
    const result = schema.safeParse(raw);
    if (!result.success) {
      const issue = result.error.issues[0];
      const path = issue?.path.length ? ` (${issue.path.join('.')})` : '';
      return { failed: `Invalid token ${field}${path}: ${issue?.message ?? 'invalid'}` };
    }
    return { parsed: result.data };
  };

  const hp = check('hp', TokenHpSchema, true);
  if ('failed' in hp) return { ok: false, message: hp.failed };
  value.hp = hp.parsed;

  const size = check('size', TokenSizeSchema);
  if ('failed' in size) return { ok: false, message: size.failed };
  if (size.parsed) value.size = size.parsed;

  const conditions = check('conditions', TokenConditionsSchema);
  if ('failed' in conditions) return { ok: false, message: conditions.failed };
  if (conditions.parsed) value.conditions = conditions.parsed;

  const metadata = check('metadata', TokenMetadataSchema);
  if ('failed' in metadata) return { ok: false, message: metadata.failed };
  if (metadata.parsed) value.metadata = metadata.parsed;

  const statBlock = check('statBlock', NpcStatBlockSchema, true);
  if ('failed' in statBlock) return { ok: false, message: statBlock.failed };
  value.statBlock = statBlock.parsed;

  const sightRadius = check('sightRadius', TokenSightRadiusSchema, true);
  if ('failed' in sightRadius) return { ok: false, message: sightRadius.failed };
  value.sightRadius = sightRadius.parsed;

  const light = check('light', CarriedLightSchema, true);
  if ('failed' in light) return { ok: false, message: light.failed };
  value.light = light.parsed;

  const obscured = check('obscured', z.boolean());
  if ('failed' in obscured) return { ok: false, message: obscured.failed };
  if (obscured.parsed !== undefined) value.obscured = obscured.parsed ?? undefined;

  const position = check('position', TokenPositionSchema);
  if ('failed' in position) return { ok: false, message: position.failed };
  if (position.parsed) value.position = position.parsed;

  const rotation = check('rotation', TokenRotationSchema);
  if ('failed' in rotation) return { ok: false, message: rotation.failed };
  if (rotation.parsed !== undefined) value.rotation = rotation.parsed ?? undefined;

  const visible = check('visible', z.boolean());
  if ('failed' in visible) return { ok: false, message: visible.failed };
  if (visible.parsed !== undefined) value.visible = visible.parsed ?? undefined;

  const showHpBar = check('showHpBar', z.boolean());
  if ('failed' in showHpBar) return { ok: false, message: showHpBar.failed };
  if (showHpBar.parsed !== undefined) value.showHpBar = showHpBar.parsed ?? undefined;

  const initiative = check('initiative', z.number(), true);
  if ('failed' in initiative) return { ok: false, message: initiative.failed };
  if (initiative.parsed !== undefined) value.initiative = initiative.parsed;

  for (const field of ['controlledBy', 'characterId', 'creatureTemplateId'] as const) {
    const id = check(field, IdSchema, true);
    if ('failed' in id) return { ok: false, message: id.failed };
    if (id.parsed !== undefined) value[field] = id.parsed;
  }

  // A token id as the map stores it, which on older maps is not a UUID (see
  // MoveTokensSchema); whether it names a mount is decided on the map.
  const mountedOn = check('mountedOn', z.string().min(1).max(100), true);
  if ('failed' in mountedOn) return { ok: false, message: mountedOn.failed };
  if (mountedOn.parsed !== undefined) value.mountedOn = mountedOn.parsed;
  const mountActs = check('mountActs', z.enum(['withRider', 'alone'], { error: 'mountActs is withRider or alone' }), true);
  if ('failed' in mountActs) return { ok: false, message: mountActs.failed };
  if (mountActs.parsed !== undefined) value.mountActs = mountActs.parsed;

  const name = check('name', TokenNameSchema);
  if ('failed' in name) return { ok: false, message: name.failed };
  if (name.parsed !== undefined) value.name = name.parsed ?? undefined;

  const attitude = check('attitude', z.enum(TOKEN_ATTITUDES), true);
  if ('failed' in attitude) return { ok: false, message: attitude.failed };
  if (attitude.parsed !== undefined) value.attitude = attitude.parsed;

  const notes = check('notes', TokenNotesSchema, true);
  if ('failed' in notes) return { ok: false, message: notes.failed };
  if (notes.parsed !== undefined) value.notes = notes.parsed;

  const imageUrl = check('imageUrl', TokenImageUrlSchema, true);
  if ('failed' in imageUrl) return { ok: false, message: imageUrl.failed };
  if (imageUrl.parsed !== undefined) value.imageUrl = imageUrl.parsed;

  const icon = check('icon', z.enum(TOKEN_ICONS), true);
  if ('failed' in icon) return { ok: false, message: icon.failed };
  if (icon.parsed !== undefined) value.icon = icon.parsed;

  const nameHidden = check('nameHidden', z.boolean());
  if ('failed' in nameHidden) return { ok: false, message: nameHidden.failed };
  if (nameHidden.parsed !== undefined) value.nameHidden = nameHidden.parsed ?? undefined;

  const visionEnabled = check('visionEnabled', z.boolean());
  if ('failed' in visionEnabled) return { ok: false, message: visionEnabled.failed };
  if (visionEnabled.parsed !== undefined) value.visionEnabled = visionEnabled.parsed ?? undefined;

  // Whether each id is a player of the campaign is decided by the route (playersAmong).
  const revealedTo = check('revealedTo', z.array(IdSchema).max(100));
  if ('failed' in revealedTo) return { ok: false, message: revealedTo.failed };
  if (revealedTo.parsed !== undefined) value.revealedTo = revealedTo.parsed ?? undefined;

  const hiddenConditions = check('hiddenConditions', TokenConditionsSchema);
  if ('failed' in hiddenConditions) return { ok: false, message: hiddenConditions.failed };
  if (hiddenConditions.parsed) value.hiddenConditions = hiddenConditions.parsed;

  const elevation = check('elevation', TokenElevationSchema);
  if ('failed' in elevation) return { ok: false, message: elevation.failed };
  if (elevation.parsed !== undefined) value.elevation = elevation.parsed ?? undefined;

  for (const field of ['blindsightRadius', 'truesightRadius'] as const) {
    const radius = check(field, TokenSightRadiusSchema, true);
    if ('failed' in radius) return { ok: false, message: radius.failed };
    if (radius.parsed !== undefined) value[field] = radius.parsed;
  }
  for (const field of ['seesInvisible', 'ignoresMagicalDarkness'] as const) {
    const flag = check(field, z.boolean());
    if ('failed' in flag) return { ok: false, message: flag.failed };
    if (flag.parsed !== undefined) value[field] = flag.parsed ?? undefined;
  }

  const boons = check('boons', z.enum(['on', 'off']), true);
  if ('failed' in boons) return { ok: false, message: boons.failed };
  if (boons.parsed !== undefined) value.boons = boons.parsed;
  const summon = check('summon', SummonSchema, true);
  if ('failed' in summon) return { ok: false, message: summon.failed };
  if (summon.parsed !== undefined) value.summon = summon.parsed;

  const object = check('object', TokenObjectSchema, true);
  if ('failed' in object) return { ok: false, message: object.failed };
  if (object.parsed !== undefined) value.object = object.parsed;

  const siege = check('siege', TokenSiegeSchema, true);
  if ('failed' in siege) return { ok: false, message: siege.failed };
  if (siege.parsed !== undefined) value.siege = siege.parsed;

  const party = check('party', z.boolean());
  if ('failed' in party) return { ok: false, message: party.failed };
  if (party.parsed !== undefined) value.party = party.parsed ?? undefined;

  // Whether it is a scene of the campaign is decided by the route.
  const sceneId = check('sceneId', IdSchema, true);
  if ('failed' in sceneId) return { ok: false, message: sceneId.failed };
  if (sceneId.parsed !== undefined) value.sceneId = sceneId.parsed;

  const hiddenGround = check('hiddenGround', HiddenGroundSchema);
  if ('failed' in hiddenGround) return { ok: false, message: hiddenGround.failed };
  if (hiddenGround.parsed !== undefined) value.hiddenGround = hiddenGround.parsed ?? undefined;

  return { ok: true, value };
}

/**
 * The DM-only conditions a token keeps: those of `hidden` it carries in
 * `conditions` (matched trimmed, in any case), none on a token bound to a
 * character: which of its conditions only the DM sees is its sheet's to say
 * (utils/sheetConditions.ts hiddenSheetConditions).
 */
export function keptHiddenConditions(hidden: readonly string[] | undefined, conditions: readonly string[], characterId: string | null | undefined): string[] {
  if (characterId || !hidden?.length) return [];
  const carried = new Set(conditions.map((c) => c.trim().toLowerCase()));
  return hidden.filter((c) => carried.has(c.trim().toLowerCase()));
}

/**
 * The conditions a player's list leaves out because they were never sent
 * them (DM only), put back, so a player's save of a token's conditions
 * cannot take off what the GM keeps hidden.
 */
export function withHiddenConditions(sent: readonly string[], current: { conditions?: string[]; hiddenConditions?: string[] }): string[] {
  const key = (c: string) => c.trim().toLowerCase();
  const hidden = new Set((current.hiddenConditions ?? []).map(key));
  const has = new Set(sent.map(key));
  return [...sent, ...(current.conditions ?? []).filter((c) => hidden.has(key(c)) && !has.has(key(c)))];
}

/**
 * Moving tokens to another map of the campaign, all in one step. Token ids
 * are whatever the map stores (older maps hold ids that are not UUIDs).
 */
export const MoveTokensSchema = z.object({
  tokenIds: z.array(z.string().min(1).max(100)).min(1).max(500),
  targetMapId: z.uuid(),
});
