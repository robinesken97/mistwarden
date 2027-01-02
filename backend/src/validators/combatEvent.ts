// Added for Mistwarden on 2026-12-18.
/**
 * The combat event's two checks (rules/effects/combatEvent.ts):
 * - `CombatRequestSchema`, what a client may ask for. Strict: a field it does
 *   not know is refused, so a client cannot slip in an Armor Class, a DC it
 *   may not set or an outcome. Whether the asker may act with the actor and
 *   name the targets, and whether a player's `dc` or `onSuccess` counts, is
 *   the server's check, not this one (phase 2).
 * - `CombatEventSchema`, a stored event read back (a JSON column, so nothing
 *   in it is taken for granted). A consequence of a kind this server does not
 *   know is dropped on reading, never sent on unfiltered.
 * The compile-time checks at the end keep both in step with the types.
 */

import { THROWN_FLASKS } from '../utils/rules/gearRules';
import { z } from 'zod';
import { ABILITY_KEYS } from '../utils/rules/fifthEdition';
import { readRollTerms } from '../utils/rules/effects/rollTerms';
import { LASTING_DICE, LASTING_ENDS } from '../utils/rules/effects/lasting';
import { D20_PICKS } from '../utils/rules/effects/reactions';
import { DAMAGE_TYPES, EFFECT_CONDITIONS, REACTION_ATTACKS } from '../utils/rules/effects/model';
import { METAMAGIC, OVERCHANNEL } from '../utils/rules/effects/castingOptions';
import {
  ANNOUNCED_MOMENTS,
  COMBAT_CONSEQUENCE_KINDS,
  COMBAT_EVENT_KINDS,
  COMBAT_EVENT_STAGES,
  COMBAT_OUTCOMES,
  FOLLOW_UP_RESULTS,
  SAVE_LEFT_OUT,
  type CombatConsequence,
  type CombatDamageAnswer,
  type CombatEvent,
  type CombatRequest,
  type CombatSaveAnswer,
  type CombatSpare,
} from '../utils/rules/effects/combatEvent';
import { AREA_LIMITS, AREA_SHAPES } from './areaLimits';
import { MAX_ROLL_CHARACTER_NAME_LENGTH } from './diceLimits';
import { DAMAGE_AMOUNT_MAX, EFFECT_JSON_MAX, EFFECT_TARGETS_MAX } from './effects';
import { BONUS_ATTACKS } from '../services/turnCosts';
import { typedFaces, typedRollFields } from './typedRoll';
import { FOLLOW_UP_NOTES_MAX, FOLLOW_UP_TEXT_MAX, FOLLOW_UPS_MAX } from '../utils/hitFollowUps';

/** How many darts one creature is sent: far above any spell's. */
const DARTS_MAX = 50;
const id = z.string().min(1).max(100);
const name = z.string().min(1).max(MAX_ROLL_CHARACTER_NAME_LENGTH);
/** The dice parser's limit (utils/dice-parser.ts); the parser checks the rest. */
const expression = z.string().min(1).max(200);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const ability = z.enum(ABILITY_KEYS);
/** A save's choice of abilities: two to six, each once. */
const abilities = z.array(ability).min(2).max(ABILITY_KEYS.length).refine((list) => new Set(list).size === list.length, { error: 'Each ability once' });
const damageType = z.enum(DAMAGE_TYPES);
/** A stored part's type: JSON drops an undefined one, so an absent type reads as null (unknown). */
const storedType = damageType.nullable().optional().transform((t) => t ?? null);
/** At most rules/effects/damageParts.ts MAX_PARTS; the dice service drops parts that do not fit the expression. */
const damageParts = z.array(z.object({ expression, type: damageType.nullable() }).strict()).min(1).max(8);
/** What a roll's flat bonus is made of, for its log row (rules/effects/rollTerms.ts); left out, never refused, where it is no such list. */
const rollTerms = z.unknown().transform((raw) => readRollTerms(raw) ?? undefined);
const spell = z.object({ id: id.optional(), name, slotLevel: whole(1, 9).optional() }).strict();
/** The weapon an attack is made with, by name (the log's "attacks with Longsword"). */
// Trimmed, and refused where nothing is left: the name labels the rolls (the sheet trims it too, combatRequests.ts).
const weapon = z.object({ name: z.string().trim().min(1).max(MAX_ROLL_CHARACTER_NAME_LENGTH) }).strict();
const traits = z.object({ magical: z.boolean().optional(), silvered: z.boolean().optional(), adamantine: z.boolean().optional(), attack: z.boolean().optional(), spell: z.boolean().optional(), trap: z.boolean().optional() }).strict();
const tokenIds = z.array(id).max(EFFECT_TARGETS_MAX).refine((ids) => new Set(ids).size === ids.length, { error: 'Each target once' });
/** A cast's options (CombatCasting); whether the sheet has them and how many it may name is the server's check. */
const casting = z.object({
  metamagic: z.array(z.enum(METAMAGIC)).max(METAMAGIC.length).optional(),
  careful: tokenIds.optional(),
  sculpt: tokenIds.optional(),
  heightened: id.optional(),
  overchannel: z.boolean().optional(),
}).strict();
const BREAKDOWN_MAX_PARTS = 16;
const BREAKDOWN_MAX_CHARS = 8000;
/** Display only: a list of parts, bounded in count and size; its shape is #328's and is not read to decide anything. */
const breakdown = z
  .array(z.unknown())
  .max(BREAKDOWN_MAX_PARTS)
  .refine((parts) => JSON.stringify(parts).length <= BREAKDOWN_MAX_CHARS, { error: `breakdown must be ${BREAKDOWN_MAX_CHARS} characters of JSON or fewer` });

/** What an attack's damage roll is made of, as the request sends it and as a hit keeps it (CombatHit). */
const attackDamage = z.object({ expression, parts: damageParts.optional(), weapon: z.boolean().optional(), terms: rollTerms.optional() }).strict();
const weaponAttack = z.object({ range: whole(0, 10_000).nullable().optional(), properties: z.array(z.string().min(1).max(40)).max(20).optional(), ability: ability.optional(), twoHanded: z.boolean().optional(), thrown: z.boolean().optional() }).strict();

/** What a cast is made from besides the sheet's prepared spells: none of these asks for a prepared one. */
export const CAST_FROM = ['ritual', 'item', 'scroll', 'feature'] as const;
export type CastFrom = (typeof CAST_FROM)[number];
/**
 * What any request says of the turn it takes (services/combatCosts.ts), beside what it asks to roll (CombatRequest).
 * `requestId`: the client's own id of this request; sent again with it, the first answer stands and nothing counts twice.
 * `spend` false keeps the slot in suggest mode, as for `economy.use`. `castFrom`: checked for a ritual, else the client's word.
 * `goesOn`: no new cast but a spell that runs on the caster gone on with (checked); `slot` is what that takes, for a spell
 * services/runningSpells.ts does not know. `anyway`: cast though a material component is missing (services/castComponents.ts).
 * `beyondRange`: cast though a target is past the spell's range (services/castRange.ts), a question of its own.
 */
const turnFields = { requestId: id.optional(), spend: z.boolean().optional(), castFrom: z.enum(CAST_FROM).optional(), anyway: z.literal(true).optional(), beyondRange: z.literal(true).optional(), goesOn: z.object({ slot: z.enum(['action', 'bonus']).optional() }).strict().optional() };
/** An attack's besides: `bonus`, the bonus attack it is (without it an off-hand row is known by its name); `feature`, with `bonus` 'unlocked', the feature that opened it (economy.open) where several did; `haste`, Haste's extra action pays for it before the action is used up. */
const attackTurnFields = { ...turnFields, bonus: z.enum(BONUS_ATTACKS).optional(), haste: z.literal(true).optional(), feature: name.optional() };
export interface TurnFields { requestId?: string; spend?: boolean; castFrom?: CastFrom; anyway?: true; beyondRange?: true; goesOn?: { slot?: 'action' | 'bonus' }; bonus?: (typeof BONUS_ATTACKS)[number]; haste?: true; feature?: string | { index: number; name: string } }

/** An attack's fields; services/structures.ts takes them for one on a door or a wall piece. */
export const combatAttackFields = z.object({
  kind: z.literal('attack'),
  ...attackTurnFields,
  mapId: id,
  actorTokenId: id,
  targetTokenId: id,
  roll: z.object({ expression, terms: rollTerms.optional(), settled: z.literal(true).optional(), own: z.object({ adv: z.literal(true).optional(), dis: z.literal(true).optional() }).strict().optional() }).strict(),
  damage: attackDamage.optional(),
  traits: traits.optional(),
  cover: z.enum(['half', 'threeQuarters']).optional(),
  autoCrit: z.boolean().optional(),
  knockOut: z.boolean().optional(),
  weaponAttack: weaponAttack.optional(),
  weapon: weapon.optional(),
  reaction: z.literal(true).optional(),
  stopAfterHit: z.literal(true).optional(),
  typed: typedFaces.optional(),
  sweep: name.optional(),
  forgo: name.optional(),
  spell: spell.optional(),
  casting: casting.optional(),
  groupId: id.optional(),
  breakdown: breakdown.optional(),
  secret: z.boolean().optional(),
}).strict();
const CombatAttackRequestSchema = combatAttackFields
  .refine((r) => !r.typed || /^\s*\d*d20(?!\d)/i.test(r.roll.expression), { error: 'A typed d20 is for a roll that starts with a d20' });

const coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
/** As a placed area's fields are checked (validators/areas.ts NewAreaSchema). */
const placedArea = z.object({
  shape: z.enum(AREA_SHAPES),
  anchorX: coordinate,
  anchorY: coordinate,
  angle: z.number().finite().min(-2 * Math.PI).max(2 * Math.PI).optional(),
  sizeFt: whole(AREA_LIMITS.minSizeFt, AREA_LIMITS.maxSizeFt),
  widthFt: whole(AREA_LIMITS.minWidthFt, AREA_LIMITS.maxWidthFt).optional(),
  exact: z.boolean().optional(),
}).strict();
const area = placedArea.refine((a) => a.shape === 'line' || a.widthFt === undefined, { error: 'Only a line has a width' });

/** What a request with a `feature` may not carry (CombatSaveRequest). */
const FROM_THE_SHEET = ['area', 'ability', 'abilities', 'dc', 'damage', 'onSuccess', 'action', 'spell', 'casting', 'castFrom', 'goesOn'] as const;

const CombatSaveRequestSchema = z.object({
  kind: z.literal('save'),
  ...turnFields,
  mapId: id,
  actorTokenId: id.nullable(),
  targetTokenIds: tokenIds,
  area: area.optional(),
  ability: ability.optional(),
  feature: z.object({ index: whole(0, 10_000), name: z.string().min(1).max(200) }).strict().optional(),
  place: z.object({ anchorX: coordinate, anchorY: coordinate, angle: z.number().finite().min(-2 * Math.PI).max(2 * Math.PI).optional() }).strict().optional(),
  abilities: abilities.optional(),
  dc: whole(1, 40).optional(),
  damage: z.object({ expression, parts: damageParts.optional(), terms: rollTerms.optional() }).strict().optional(),
  onSuccess: z.enum(['half', 'none', 'full']).optional(),
  action: weapon.optional(),
  spell: spell.extend({ castAbility: ability.optional() }).optional(),
  casting: casting.optional(),
  secret: z.boolean().optional(),
}).strict()
  .refine((r) => !r.feature || FROM_THE_SHEET.every((key) => r[key] === undefined), { error: 'What a feature does is read from the sheet: name the feature alone' })
  .refine((r) => !r.feature || (r.actorTokenId !== null && r.requestId !== undefined), { error: 'A feature needs the creature that uses it and a requestId' })
  .refine((r) => r.feature !== undefined || r.place === undefined, { error: 'Only a feature is placed so' })
  .refine((r) => r.feature !== undefined || r.ability !== undefined, { error: 'A save names its ability' })
  .refine((r) => r.targetTokenIds.length > 0 || r.area !== undefined || r.feature !== undefined, { error: 'A save needs a target or an area' })
  .refine((r) => !r.abilities || (r.ability !== undefined && r.abilities.includes(r.ability)), { error: 'The ability must be one of the abilities' });

/** What the dice of each part showed; what they can show is checked against the dice (services/typedRolls.ts typedDamage). */
const typedTotals = z.array(whole(-DAMAGE_AMOUNT_MAX, DAMAGE_AMOUNT_MAX)).min(1).max(8);
const plainRequest = { ...turnFields, mapId: id, actorTokenId: id, casting: casting.optional(), secret: z.boolean().optional() };
const someTokenIds = tokenIds.refine((ids) => ids.length > 0, { error: 'Pick a target first' });
const CombatHealRequestSchema = z.object({ kind: z.literal('heal'), ...plainRequest, targetTokenIds: someTokenIds, heal: z.object({ expression, terms: rollTerms.optional() }).strict(), spell: spell.optional() }).strict();
const CombatEffectRequestSchema = z.object({ kind: z.literal('effect'), ...plainRequest, targetTokenIds: someTokenIds, spell }).strict();
const said = z.object({ from: name.optional(), options: z.array(z.enum([...METAMAGIC, OVERCHANNEL])).max(METAMAGIC.length + 1).optional() }).strict();
const CombatCastRequestSchema = z.object({ kind: z.literal('cast'), ...plainRequest, targetTokenIds: tokenIds, spell, said: said.optional() }).strict();

const CombatDartsRequestSchema = z.object({
  kind: z.literal('darts'), ...plainRequest, targetTokenIds: someTokenIds, darts: z.array(whole(1, DARTS_MAX)).min(1).max(EFFECT_TARGETS_MAX),
  damage: z.object({ expression, parts: damageParts.optional(), terms: rollTerms.optional() }).strict(), spell, typed: typedTotals.optional(),
}).strict().refine((r) => r.darts.length === r.targetTokenIds.length, { error: 'Say how many darts strike each creature' });

/** `combat.request`: an attack on one target, saves of several, darts that hit by themselves, or a cast with none of these (healing, an effect, a cast only told). */
export const CombatRequestSchema = z.discriminatedUnion('kind', [CombatAttackRequestSchema, CombatSaveRequestSchema, CombatHealRequestSchema, CombatEffectRequestSchema, CombatCastRequestSchema, CombatDartsRequestSchema]);

const at = whole(0, FOLLOW_UPS_MAX - 1).optional();
/** `combat.save`: a pending save answered (CombatSaveAnswer). */
export const CombatSaveAnswerSchema = z.discriminatedUnion('choice', [
  z.object({ eventId: id, tokenId: id, choice: z.literal('roll'), ability: ability.optional(), at }).strict(),
  z.object({ eventId: id, tokenId: id, choice: z.literal('face'), face: whole(1, 20), ability: ability.optional(), at }).strict(),
  z.object({ eventId: id, tokenId: id, choice: z.literal('typed'), ...typedRollFields, ability: ability.optional(), at }).strict(),
  z.object({ eventId: id, tokenId: id, choice: z.literal('fail'), at }).strict(),
  z.object({ eventId: id, tokenId: id, choice: z.literal('pass'), at }).strict(),
]);

const versus = z.object({ types: z.array(z.string().min(1).max(40)).min(1).max(20), answer: z.boolean() }).strict();
/** `combat.damage`: a hit's damage asked for, with what is added to it (CombatDamageAnswer). The attack's own part is one of the eight. */
export const CombatDamageAnswerSchema = z.object({
  eventId: id,
  additions: z.array(z.object({
    name,
    // The server puts the plus between the parts itself.
    expression: expression.regex(/^\s*[^\s+-]/, { error: 'An addition starts with its dice or a number' }),
    type: damageType.nullable(),
    versus: versus.optional(),
    spend: whole(1, 9).optional(),
  }).strict()).max(7),
  ask: z.literal(true).optional(),
  typed: typedTotals.optional(),
}).strict();

/** `combat.resolve` (the GM resolves an event at once, rolling the saves still pending) and `combat.apply` (the GM accepts a resolved event). */
export const CombatEventIdSchema = z.object({ eventId: id }).strict();

/** `combat.spare`: the GM corrects whom Sculpt Spells spares (CombatSpare). */
export const CombatSpareSchema = z.object({ eventId: id, tokenId: id, on: z.boolean() }).strict();

/**
 * `combat.undo`: take back what an applied event did, or put it on `again`; to one target (`targetTokenId`) or to all. `changedToo`: also
 * what somebody else changed since, which a first undo leaves (CombatTarget `leftAsIs`).
 */
export const CombatUndoSchema = z.object({ eventId: id, targetTokenId: id.optional(), again: z.literal(true).optional(), changedToo: z.literal(true).optional() }).strict()
  .refine((d) => !(d.again && d.changedToo), 'Either take it back or put it on again');
export type CombatUndo = z.infer<typeof CombatUndoSchema>;

// ---- A stored event read back ----

const creature = z.object({ tokenId: id, mapId: id, characterId: id.optional(), name, realName: name.optional() }).strict();
/** How many effects' dice one attack roll takes; more are left out. */
export const EFFECT_DICE_MAX = 20;
const rollDice = z.object({ name: name.optional(), dice: z.string().regex(/^-?\d{1,3}(d\d{1,4})?$/), total: whole(-100_000, 100_000), from: z.enum(['table', 'sheet', 'dm']).optional() }).strict();
const roll = z.object({ rollId: id.nullable(), total: whole(-1000, 100_000), face: whole(1, 100).nullable(), mode: z.enum(['advantage', 'disadvantage']).optional(), secret: z.literal(true).optional(), dice: z.array(rollDice).min(1).max(EFFECT_DICE_MAX).optional() }).strict();
const amount = whole(0, DAMAGE_AMOUNT_MAX);
const defenseLevel = z.enum(['immunity', 'resistance', 'vulnerability']);
const defense = z.union([defenseLevel, z.literal('both')]);
const partDefense = z.object({
  amount,
  level: defense.nullable(),
  sources: z.array(z.string().max(200)).max(20),
  nonmagical: z.object({ except: z.enum(['silvered', 'adamantine']).optional() }).strict().optional(),
  bypassed: z.object({ by: z.enum(['magical', 'silvered', 'adamantine']), sources: z.array(z.string().max(200)).max(20) }).strict().optional(),
  type: storedType,
  from: amount,
}).strict();

const consequenceTail = { status: z.enum(['applied', 'proposed']), effectId: id.optional(), hidden: z.literal(true).optional(), followUp: whole(0, FOLLOW_UPS_MAX - 1).optional() };
const knownConsequence = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('condition'), condition: z.enum(EFFECT_CONDITIONS), ...consequenceTail }).strict(),
  z.object({ kind: z.literal('effect'), name, ...consequenceTail }).strict(),
  z.object({ kind: z.literal('moved'), feet: whole(0, 10_000), ...consequenceTail }).strict(),
  z.object({ kind: z.literal('transformed'), into: name, ...consequenceTail }).strict(),
  z.object({ kind: z.literal('banished'), ...consequenceTail }).strict(),
  z.object({ kind: z.literal('down'), ...consequenceTail }).strict(),
  z.object({ kind: z.literal('killed'), ...consequenceTail }).strict(),
  z.object({ kind: z.literal('concentrationBroken'), spell: name, ...consequenceTail }).strict(),
]);
/** A known consequence as it is; anything else (a kind added later, a broken row) dropped. */
const consequences = z
  .array(z.unknown())
  .max(COMBAT_CONSEQUENCE_KINDS.length * 4)
  .transform((rows) => rows.flatMap((row) => {
    const parsed = knownConsequence.safeParse(row);
    return parsed.success ? [parsed.data as CombatConsequence] : [];
  }));

const reactions = z.array(z.object({
  name,
  by: creature,
  ac: whole(0, 100).optional(),
  damage: z.enum(['half', 'less', 'none']).optional(),
  reduced: amount.optional(),
  types: z.array(z.enum(DAMAGE_TYPES)).max(DAMAGE_TYPES.length).optional(),
  instead: z.object({ parts: z.array(z.object({ amount, type: z.enum(DAMAGE_TYPES).nullable() })).max(20), whole: z.literal(true).optional() }).optional(),
  back: z.object({ type: z.enum(DAMAGE_TYPES), with: name }).optional(),
  d20: z.enum(D20_PICKS).optional(),
  disadvantage: z.literal(true).optional(),
  cancels: z.literal(true).optional(),
  normal: z.literal(true).optional(),
  failed: z.literal(true).optional(),
  rollId: id.optional(),
  hidden: z.literal(true).optional(),
}).strict()).max(8);

const storedEffect = z.unknown().refine((e) => e === undefined || JSON.stringify(e).length <= EFFECT_JSON_MAX, { error: 'Effect too large' }).optional();
const followUpText = z.string().max(FOLLOW_UP_TEXT_MAX);
const ends = z.enum(LASTING_ENDS);
const lasting = z.discriminatedUnion('kind', [
  z.object({ ends, kind: z.literal('hpMax'), damage: damageType.optional() }).strict(),
  z.object({ ends, kind: z.literal('score'), ability, reduceBy: whole(1, 100), diesAtZero: z.literal(true).optional() }).strict(),
  z.object({ ends, kind: z.literal('curse'), name, daily: z.string().regex(LASTING_DICE).optional() }).strict(),
]);
const followUp = z.object({
  name,
  from: z.enum(['action', 'feature']),
  result: z.enum(FOLLOW_UP_RESULTS),
  does: followUpText,
  notes: z.array(followUpText).max(FOLLOW_UP_NOTES_MAX).optional(),
  save: z.object({ ability, dc: whole(1, 40), roll: roll.optional() }).strict().optional(),
  damage: z.object({ rollId: id.nullable(), parts: z.array(z.object({ amount, type: storedType }).strict()).max(8) }).strict().optional(),
  // Read back through readEffects where it is put on.
  effect: storedEffect,
  clock: z.enum(['source', 'target']).optional(),
  mark: z.literal(true).optional(),
  hidden: z.literal(true).optional(),
  push: whole(5, 1000).optional(),
  pull: z.literal(true).optional(),
  lasting: lasting.optional(),
  gains: z.object({ amount, temp: z.literal(true).optional(), dealt: z.enum(['all', 'half']).optional(), type: damageType.optional() }).strict().optional(),
  gained: z.literal(true).optional(),
  second: whole(5, 60).optional(),
  spread: z.literal(true).optional(),
}).strict();

const target = z.object({
  creature,
  ac: whole(0, 100).nullable().optional(),
  cover: z.object({ label: z.string().max(200), amount: whole(0, 10) }).strict().optional(),
  roll: roll.optional(),
  ability: ability.optional(),
  outcome: z.enum(COMBAT_OUTCOMES).nullable().optional(),
  critical: z.literal(true).optional(),
  damage: z.object({
    amount,
    told: amount.optional(),
    warded: amount.optional(),
    applied: z.boolean(),
    struck: z.object({ darts: whole(1, DARTS_MAX), amount, told: amount, warded: amount }).strict().optional(),
    half: z.literal(true).optional(),
    defenses: z.array(defense).max(4),
    parts: z.array(partDefense).max(DAMAGE_TYPES.length + 1).optional(),
    unread: z.array(z.string().max(500)).max(20).optional(),
    secret: z.literal(true).optional(),
  }).strict().optional(),
  heal: z.object({ amount, applied: z.boolean(), told: amount.optional(), withheld: z.enum(['undead', 'construct']).optional() }).strict().optional(),
  consequences: consequences.optional(),
  reactions: reactions.optional(),
  knockOut: z.literal(true).optional(),
  darts: whole(1, DARTS_MAX).optional(),
  pending: z.literal(true).optional(),
  counter: name.optional(),
  added: z.literal(true).optional(),
  passedBy: name.optional(),
  disadvantage: name.optional(),
  automatic: z.array(z.object({ result: z.enum(['fail', 'critical']), reason: name, hidden: z.literal(true).optional() }).strict()).max(20).optional(),
  oil: id.optional(),
  marks: z.array(id).max(20).optional(),
  byTraits: z.array(name).max(20).optional(),
  traitsNotRolled: z.array(name).max(20).optional(),
  followUps: z.array(followUp).max(FOLLOW_UPS_MAX).optional(),
  leftOut: z.enum(SAVE_LEFT_OUT).optional(),
  takenBack: z.literal(true).optional(),
  leftAsIs: z.array(z.object({ what: z.string().max(300), now: z.string().max(300), back: z.string().max(300) }).strict()).max(50).optional(),
  ranOn: z.array(z.string().max(500)).max(50).optional(),
}).strict();

const combatHit = z.object({
  by: id.optional(),
  damage: attackDamage,
  traits,
  weaponAttack: weaponAttack.optional(),
  knockOut: z.literal(true).optional(),
  empowered: whole(0, 100).optional(),
  overchannel: z.literal(true).optional(),
  critDice: whole(0, 100).optional(),
  typed: z.literal(true).optional(),
  thrown: typedTotals.optional(),
  goesOn: z.literal(true).optional(),
  turnId: id.optional(),
  turnsBegun: whole(0, 1_000_000),
  begun: z.record(z.string(), whole(0, 1_000_000)).optional(),
}).strict();

/** An attack or a cast that waits before its roll (CombatAnnounced); its request is checked again where it goes on. */
const announced = z.object({
  at: z.enum(ANNOUNCED_MOMENTS),
  request: z.unknown(),
  by: z.object({ userId: id, role: z.enum(['GM', 'PLAYER']) }).strict(),
  empowered: whole(0, 100).optional(),
  overchannel: z.literal(true).optional(),
  frenzy: z.literal(true).optional(),
  newCast: z.literal(true).optional(),
  piece: z.object({ characterId: id, row: z.looseObject({ name: z.string() }), ammo: z.literal(true).optional(), weapon: whole(0, 10_000).optional(), countOnly: z.literal(true).optional() }).strict().optional(),
  empty: z.literal(true).optional(),
  behind: id.optional(),
  stood: z.object({ tokenId: id, x: z.number(), y: z.number(), elevation: z.number().optional() }).strict().optional(),
  castEffect: z.object({ rows: z.array(id), replaced: z.array(z.looseObject({ id })), temporary: whole(0, 1_000_000), grant: z.object({ effectId: id, amount: whole(0, 1_000_000) }).strict().optional() }).strict().optional(),
  turnId: id.optional(),
  turnsBegun: whole(0, 1_000_000),
  begun: z.record(z.string(), whole(0, 1_000_000)).optional(),
}).strict();

export const CombatEventSchema = z.object({
  id,
  kind: z.enum(COMBAT_EVENT_KINDS),
  stage: z.enum(COMBAT_EVENT_STAGES),
  groupId: id.nullable(),
  actor: creature.nullable(),
  targets: z.array(target).max(EFFECT_TARGETS_MAX),
  against: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('ac') }).strict(),
    z.object({ kind: z.literal('dc'), dc: whole(1, 40), ability, abilities: abilities.optional() }).strict(),
  ]).nullable(),
  roll: roll.optional(),
  damage: z.object({
    rollId: id.nullable(),
    parts: z.array(z.object({ amount, type: storedType }).strict()).min(1).max(8),
    total: amount,
    traits: traits.optional(),
  }).strict().optional(),
  awaitsDamage: z.literal(true).optional(),
  awaitsForm: z.array(id).max(100).optional(),
  hit: combatHit.optional(),
  missed: combatHit.optional(),
  missedDown: z.literal(true).optional(),
  denied: z.literal(true).optional(),
  targetAsked: z.literal(true).optional(),
  additions: z.array(z.object({ name, versus: versus.optional(), known: z.string().min(1).max(100).optional(), differs: z.literal(true).optional() }).strict()).max(7).optional(),
  undoable: z.literal(true).optional(),
  record: z.literal(true).optional(),
  heal: z.object({ rollId: id.nullable(), total: amount }).strict().optional(),
  spell: z.object({ id: id.nullable(), name, slotLevel: whole(1, 9).nullable(), from: name.optional(), ritual: z.literal(true).optional() }).strict().optional(),
  weapon: weapon.optional(),
  action: weapon.optional(),
  feature: z.object({ name, effect: storedEffect, immunity: storedEffect, passed: storedEffect, hinders: z.array(z.string().max(40)).max(14).optional(), toZero: z.literal(true).optional(), move: whole(5, 100).optional(), unseat: z.literal(true).optional() }).strict().optional(),
  redirect: z.object({ request: z.unknown(), by: z.object({ userId: id, role: z.enum(['GM', 'PLAYER']) }).strict() }).strict().optional(),
  redirected: z.literal(true).optional(),
  flask: z.enum(THROWN_FLASKS).optional(),
  siege: z.literal(true).optional(),
  melee: z.literal(true).optional(),
  attackKind: z.enum(REACTION_ATTACKS).optional(),
  opportunity: z.literal(true).optional(),
  ranFt: whole(0, 10_000).optional(),
  bonusAttack: z.enum(BONUS_ATTACKS).optional(),
  area: placedArea.extend({ mapId: id, damageType: damageType.optional() }).optional(),
  announced: announced.optional(),
  dmWindow: z.literal(true).optional(),
  askedSaves: z.array(z.object({
    tokenId: id, name, ability, dc: whole(1, 40), tags: z.array(z.string().max(60)).max(40).optional(),
    answer: z.object({ choice: z.enum(['roll', 'face', 'typed', 'fail', 'pass']), face: whole(1, 20).optional(), total: typedRollFields.total.optional(), natural: typedRollFields.natural, by: z.object({ userId: id, role: z.enum(['GM', 'PLAYER']) }).strict() }).strict().optional(),
  }).strict()).max(FOLLOW_UPS_MAX).optional(),
  offered: z.array(z.object({ name, spent: z.boolean(), option: name.optional() }).strict()).max(FOLLOW_UPS_MAX).optional(),
  onSuccess: z.object({ damage: z.enum(['half', 'none', 'full']), from: z.enum(['spell', 'area', 'gm', 'feature', 'default']) }).strict().optional(),
  options: z.array(name).max(METAMAGIC.length + 2).optional(),
  spares: whole(1, 20).optional(),
  reactions: reactions.optional(),
  round: whole(0, 100_000).nullable(),
  turn: creature.nullable(),
  actorTurnsBegun: whole(0, 1_000_000).optional(),
  damageFor: z.array(id).optional(),
  breakdown: breakdown.optional(),
  secret: z.boolean(),
  open: z.array(id).max(EFFECT_TARGETS_MAX).optional(),
  byPlayer: z.literal(true).optional(),
  createdAt: z.iso.datetime(),
}).strict().superRefine((event, ctx) => {
  // One attack roll is against one creature; a DC may be against many (validators: EFFECT_TARGETS_MAX).
  if (event.kind === 'attack' && event.against?.kind !== 'ac') ctx.addIssue({ code: 'custom', path: ['against'], message: 'An attack is against an Armor Class' });
  if (event.against?.kind === 'ac' && event.targets.length !== 1) ctx.addIssue({ code: 'custom', path: ['targets'], message: 'An attack has exactly one target' });
  if (event.against?.kind === 'dc' && event.targets.length === 0) ctx.addIssue({ code: 'custom', path: ['targets'], message: 'A save has at least one target' });
});

// ---- Kept in step with rules/effects/combatEvent.ts at compile time ----

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** The request without what it says of the turn. */
/** On a save `feature` is the request's own: the feature that asks for it. On an attack it names what opened it. */
type Rolled<T> = T extends { kind: 'save' } ? Omit<T, Exclude<keyof TurnFields, 'feature'>> : T extends unknown ? Omit<T, keyof TurnFields> : never;
/** The request schema takes exactly what the client's type sends, and what a request says of its turn. */
export const requestInStep: Same<Rolled<z.infer<typeof CombatRequestSchema>>, CombatRequest> = true;
export const turnFieldsInStep: z.infer<typeof CombatRequestSchema> extends TurnFields ? true : false = true;
export const answerInStep: Same<z.infer<typeof CombatSaveAnswerSchema>, CombatSaveAnswer> = true;
export const damageAnswerInStep: Same<z.infer<typeof CombatDamageAnswerSchema>, CombatDamageAnswer> = true;
export const spareInStep: Same<z.infer<typeof CombatSpareSchema>, CombatSpare> = true;
/** What a stored event reads back as is a CombatEvent. */
export const eventInStep: z.output<typeof CombatEventSchema> extends CombatEvent ? true : false = true;
/** Every field at every depth. The line above does not notice an optional one the strict schema lacks, and an event stored with it is unreadable. */
type Fields<T> = T extends readonly (infer U)[] ? Fields<U> : T extends object ? { [K in keyof T]-?: Fields<NonNullable<T[K]>> } : true;
export const eventFieldsInStep: Same<Fields<z.output<typeof CombatEventSchema>>, Fields<CombatEvent>> = true;
