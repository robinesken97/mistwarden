/**
 * What a spell area on a map may be, as `area:add` takes it and a campaign
 * archive carries it (validators/areaLimits.ts holds the lists and limits).
 */

import { z } from 'zod';
import { AREA_CONDITION_LASTS, AREA_DAMAGE_WHEN, AREA_EFFECTS, AREA_ELEMENTS, AREA_KINDS, AREA_LIMITS, AREA_SHAPES, DAMAGE_ON_SAVE, TRAP_ATTACK_TARGETS, TRIGGER_FIRES_ON, TRIGGER_ON } from './areaLimits';
import { DAMAGE_TYPES, EFFECT_CONDITIONS } from '../utils/rules/effects/model';
import { ABILITY_KEYS, CREATURE_TYPES } from '../utils/rules/fifthEdition';
import { DRAWING_AUDIENCES } from './drawingLimits';
import { cleanLabel } from './drawings';
import { geometryRegion, type MapExtent } from './maps';

export { DAMAGE_ON_SAVE, TRAP_ATTACK_TARGETS } from './areaLimits';
export { AREA_CONDITION_LASTS, AREA_DAMAGE_WHEN, AREA_EFFECTS, AREA_ELEMENTS, AREA_KINDS, AREA_LIMITS, AREA_SHAPES, TRIGGER_FIRES_ON, TRIGGER_ON } from './areaLimits';

export const AREA_SHAPE_REFUSAL = `An area must be one of: ${AREA_SHAPES.join(', ')}`;
export const AREA_ELEMENT_REFUSAL = `An area's element must be one of: ${AREA_ELEMENTS.join(', ')}`;
export const AREA_SIZE_REFUSAL = `An area's size is a whole number of feet from ${AREA_LIMITS.minSizeFt} to ${AREA_LIMITS.maxSizeFt}`;
export const AREA_WIDTH_REFUSAL = `A line's width is a whole number of feet from ${AREA_LIMITS.minWidthFt} to ${AREA_LIMITS.maxWidthFt}`;
export const AREA_WIDTH_ON_SHAPE_REFUSAL = 'Only a line has a width';
export const AREA_ANCHOR_REFUSAL = "An area's anchor is a point in map pixels";
export const AREA_ANGLE_REFUSAL = "An area's angle is radians from -2π to 2π";
export const AREA_LABEL_REFUSAL = `An area's label is at most ${AREA_LIMITS.maxLabelLength} characters`;
export const AREA_SPELL_REFUSAL = `An area's spell is at most ${AREA_LIMITS.maxSpellIdLength} characters`;
export const AREA_FOLLOW_REFUSAL = 'An area follows a token by its id';
export const AREA_ROUNDS_REFUSAL = `An area lasts a whole number of rounds from 1 to ${AREA_LIMITS.maxRounds}`;
export const AREA_EFFECT_REFUSAL = `An area's effect must be one of: ${AREA_EFFECTS.join(', ')}`;
export const AREA_DAMAGE_REFUSAL = 'An area\'s damage is dice such as 3d8 or 2d10+2';
export const AREA_DAMAGE_TYPE_REFUSAL = `An area's damage type must be one of: ${DAMAGE_TYPES.join(', ')}`;
export const AREA_SAVE_REFUSAL = `An area's saving throw is one of: ${ABILITY_KEYS.join(', ')}`;
export const AREA_DC_REFUSAL = `An area's save DC is a whole number from ${AREA_LIMITS.minSaveDc} to ${AREA_LIMITS.maxSaveDc}`;
export const AREA_DC_WITHOUT_SAVE_REFUSAL = 'A save DC needs the saving throw it is for';
export const AREA_CONDITION_REFUSAL = `An area's condition is one of: ${EFFECT_CONDITIONS.join(', ')}`;
export const AREA_CONDITION_LASTS_REFUSAL = `An area's condition lasts one of: ${AREA_CONDITION_LASTS.join(', ')}`;
export const AREA_CONDITION_WITHOUT_SAVE_REFUSAL = 'A condition needs the saving throw it follows';
export const AREA_CONDITION_FIELDS_REFUSAL = 'A condition that lasts rounds names them, one that a save ends names its ability, and only a condition has either';
export const AREA_WALL_SHAPE_REFUSAL = 'Only a line blocks sight or movement';
export const AREA_KIND_REFUSAL = `An area's kind must be one of: ${AREA_KINDS.join(', ')}`;
export const AREA_DAMAGE_WHEN_REFUSAL = `An area deals its dice on one of: ${AREA_DAMAGE_WHEN.join(', ')}`;
export const AREA_MOVEMENT_COST_REFUSAL = `A foot inside an area costs a whole number of feet from ${AREA_LIMITS.minMovementCost} to ${AREA_LIMITS.maxMovementCost}`;
export const AREA_CONCENTRATION_REFUSAL = 'An area is held by a character\'s concentration, named by its id';
export const TRIGGER_FIRES_ON_REFUSAL = `A trigger fires on one of: ${TRIGGER_FIRES_ON.join(', ')}`;
export const TRIGGER_CREATURE_TYPE_REFUSAL = `A trigger's creature type is one of: ${CREATURE_TYPES.join(', ')}`;
export const TRIGGER_FIELDS_REFUSAL = 'Only a trigger has trigger fields';
export const TRIGGER_KIND_NEEDS_TYPE_REFUSAL = 'A trigger for one kind of creature needs its creature type';
export const TRIGGER_ON_REFUSAL = `A trigger is set off on one of: ${TRIGGER_ON.join(', ')}`;
export const TRIGGER_DOOR_REFUSAL = 'A trigger set off by a door names that door';
export const TRIGGER_BURST_REFUSAL = `A trigger's burst is a whole number of feet from ${AREA_LIMITS.minSizeFt} to ${AREA_LIMITS.maxSizeFt}`;
export const TRIGGER_STORED_SPELL_REFUSAL = `The spell a glyph holds has a name of at most ${AREA_LIMITS.maxStoredSpellNameLength} characters and a level from ${AREA_LIMITS.minStoredSpellLevel} to ${AREA_LIMITS.maxStoredSpellLevel}, or up to the glyph's slot level when it is cast with a higher slot (${AREA_LIMITS.minGlyphSlotLevel} to ${AREA_LIMITS.maxGlyphSlotLevel})`;
export const TRAP_DC_REFUSAL = `A trap's DC is a whole number from ${AREA_LIMITS.minTrapDc} to ${AREA_LIMITS.maxTrapDc}`;
export const TRAP_DISPEL_REFUSAL = 'Only a magical trap has a DC to dispel it';
export const TRAP_DAMAGE_REFUSAL = 'A trap\'s damage is dice such as 3d8 or 2d10+2, or a whole number from 1 to 99';
export const TRAP_ON_SAVE_REFUSAL = `What a save leaves of a trap's damage is one of: ${DAMAGE_ON_SAVE.join(', ')}`;
export const TRAP_EXTRA_REFUSAL = 'A damage type and what a save leaves need the damage they are for';
export const TRAP_ATTACK_REFUSAL = `A trap's attack has a bonus from ${AREA_LIMITS.minAttackBonus} to ${AREA_LIMITS.maxAttackBonus}, makes 1 to ${AREA_LIMITS.maxAttacks} rolls, and picks its targets as one of: ${TRAP_ATTACK_TARGETS.join(', ')}`;
export const TRAP_ATTACK_RANGE_REFUSAL = 'An attack on random creatures names its range in feet, any other none, and a trigger has it in place of a burst';
export const TRAP_ALWAYS_REFUSAL = 'A trap\'s condition that no save prevents is another than the one a failed save gives';
export const TRAP_FALL_REFUSAL = `A trap drops a creature a whole number of feet from ${AREA_LIMITS.minFallFt} to ${AREA_LIMITS.maxFallFt}`;
export const TRAP_FALL_ATTACK_REFUSAL = 'A trap that attacks drops nobody: place the pit as a trap of its own';
export const TRAP_ESCAPE_REFUSAL = 'Getting free takes an ability and a DC, and a condition to get free from';
export const TRIGGER_SHAPE_REFUSAL = 'A trigger neither follows a token, nor blocks sight or movement, nor acts as a zone';
export const AREA_OUTSIDE_MAP_MESSAGE = 'An area must be placed on the map.';
export const AREA_SHARE_FULL = {
  GM: `This map holds ${AREA_LIMITS.perShare} areas of the DM's already. Erase one, then place it again.`,
  PLAYERS: `The players have placed ${AREA_LIMITS.perShare} areas on this map already. Erase one, then place it again.`,
} as const;

/** Dice an area deals: up to 99 dice of one kind, and a flat part. */
export const AREA_DICE = /^[1-9]\d?d(4|6|8|10|12|20)([+-]\d{1,2})?$/;

/** What a trap deals: an area's dice, or a whole number. */
const TRAP_DAMAGE = new RegExp(`${AREA_DICE.source}|^[1-9]\\d?$`);
const trapDamage = z.string({ error: TRAP_DAMAGE_REFUSAL }).regex(TRAP_DAMAGE, { error: TRAP_DAMAGE_REFUSAL }).nullable().default(null);
const onSave = z.enum(DAMAGE_ON_SAVE, { error: TRAP_ON_SAVE_REFUSAL }).nullable().default(null);

/** The attack rolls a trap makes (services/trapAttacks.ts). */
export const TrapAttackSchema = z.object({
  bonus: z.number({ error: TRAP_ATTACK_REFUSAL }).int({ error: TRAP_ATTACK_REFUSAL }).min(AREA_LIMITS.minAttackBonus, { error: TRAP_ATTACK_REFUSAL }).max(AREA_LIMITS.maxAttackBonus, { error: TRAP_ATTACK_REFUSAL }),
  count: z.number({ error: TRAP_ATTACK_REFUSAL }).int({ error: TRAP_ATTACK_REFUSAL }).min(1, { error: TRAP_ATTACK_REFUSAL }).max(AREA_LIMITS.maxAttacks, { error: TRAP_ATTACK_REFUSAL }),
  targets: z.enum(TRAP_ATTACK_TARGETS, { error: TRAP_ATTACK_REFUSAL }),
  rangeFt: z.number({ error: TRAP_ATTACK_RANGE_REFUSAL }).int({ error: TRAP_ATTACK_RANGE_REFUSAL })
    .min(AREA_LIMITS.minSizeFt, { error: TRAP_ATTACK_RANGE_REFUSAL }).max(AREA_LIMITS.maxSizeFt, { error: TRAP_ATTACK_RANGE_REFUSAL }).optional(),
}, { error: TRAP_ATTACK_REFUSAL }).strict()
  .refine((a) => (a.targets === 'random') === (a.rangeFt !== undefined), { error: TRAP_ATTACK_RANGE_REFUSAL });
export type TrapAttack = z.infer<typeof TrapAttackSchema>;

const trapDc = z.number({ error: TRAP_DC_REFUSAL }).int({ error: TRAP_DC_REFUSAL })
  .min(AREA_LIMITS.minTrapDc, { error: TRAP_DC_REFUSAL }).max(AREA_LIMITS.maxTrapDc, { error: TRAP_DC_REFUSAL }).nullable().default(null);

const coordinate = z.number({ error: AREA_ANCHOR_REFUSAL }).finite({ error: AREA_ANCHOR_REFUSAL });

/** Whether an area says anything a trap alone has. */
export const hasTrapFields = (a: { detectDc: number | null; disableDc: number | null; magical: boolean | null; dispelDc: number | null; disabled: boolean }): boolean =>
  a.detectDc !== null || a.disableDc !== null || a.magical !== null || a.dispelDc !== null || a.disabled;


const TRAP_TURN_REFUSAL = `A trap in the initiative order has an initiative from ${AREA_LIMITS.minTrapInitiative} to ${AREA_LIMITS.maxTrapInitiative} and 1 to ${AREA_LIMITS.maxTrapActions} actions, and stays on the scene`;
/** A trap's place in the initiative order and how often it acts there (services/trapTurns.ts). */
export const TrapTurnSchema = z.object({
  initiative: z.number({ error: TRAP_TURN_REFUSAL }).int({ error: TRAP_TURN_REFUSAL }).min(AREA_LIMITS.minTrapInitiative, { error: TRAP_TURN_REFUSAL }).max(AREA_LIMITS.maxTrapInitiative, { error: TRAP_TURN_REFUSAL }),
  actions: z.number({ error: TRAP_TURN_REFUSAL }).int({ error: TRAP_TURN_REFUSAL }).min(1, { error: TRAP_TURN_REFUSAL }).max(AREA_LIMITS.maxTrapActions, { error: TRAP_TURN_REFUSAL }),
}, { error: TRAP_TURN_REFUSAL }).strict();
export type TrapTurn = z.infer<typeof TrapTurnSchema>;

/** Whether an area says anything of what a trap alone does as it goes off. */
export const hasAttackFields = (a: Record<'turnOrder' | 'attack' | 'extraDamage' | 'extraDamageType' | 'damageOnSave' | 'extraDamageOnSave' | 'conditionAlways' | 'escapeDc' | 'escapeAbility' | 'fallFt', unknown>): boolean =>
  a.turnOrder !== null || a.attack !== null || a.extraDamage !== null || a.extraDamageType !== null || a.damageOnSave !== null || a.extraDamageOnSave !== null
  || a.conditionAlways !== null || a.escapeDc !== null || a.escapeAbility !== null || a.fallFt !== null;

/** An area as it is placed: everything but its id, author and time, which the server sets. */
export const NewAreaSchema = z
  .object(
    {
      shape: z.enum(AREA_SHAPES, { error: AREA_SHAPE_REFUSAL }),
      anchorX: coordinate,
      anchorY: coordinate,
      angle: z.number({ error: AREA_ANGLE_REFUSAL }).finite({ error: AREA_ANGLE_REFUSAL })
        .min(-2 * Math.PI, { error: AREA_ANGLE_REFUSAL }).max(2 * Math.PI, { error: AREA_ANGLE_REFUSAL }).default(0),
      sizeFt: z.number({ error: AREA_SIZE_REFUSAL }).int({ error: AREA_SIZE_REFUSAL })
        .min(AREA_LIMITS.minSizeFt, { error: AREA_SIZE_REFUSAL }).max(AREA_LIMITS.maxSizeFt, { error: AREA_SIZE_REFUSAL }),
      widthFt: z.number({ error: AREA_WIDTH_REFUSAL }).int({ error: AREA_WIDTH_REFUSAL })
        .min(AREA_LIMITS.minWidthFt, { error: AREA_WIDTH_REFUSAL }).max(AREA_LIMITS.maxWidthFt, { error: AREA_WIDTH_REFUSAL })
        .nullable().default(null),
      exact: z.boolean().default(false),
      element: z.enum(AREA_ELEMENTS, { error: AREA_ELEMENT_REFUSAL }).default('none'),
      animated: z.boolean().default(true),
      // Cleaned as a drawing's text is; a blank one is none.
      label: z.string({ error: AREA_LABEL_REFUSAL }).transform(cleanLabel)
        .pipe(z.string().max(AREA_LIMITS.maxLabelLength, { error: AREA_LABEL_REFUSAL }))
        .transform((s) => (s === '' ? null : s)).nullable().default(null),
      spellId: z.string({ error: AREA_SPELL_REFUSAL }).min(1, { error: AREA_SPELL_REFUSAL })
        .max(AREA_LIMITS.maxSpellIdLength, { error: AREA_SPELL_REFUSAL }).nullable().default(null),
      audience: z.enum(DRAWING_AUDIENCES).default('ALL'),
      // Areas, auras and zones (services/areaZones.ts).
      followTokenId: z.string({ error: AREA_FOLLOW_REFUSAL }).min(1, { error: AREA_FOLLOW_REFUSAL }).max(100, { error: AREA_FOLLOW_REFUSAL }).nullable().default(null),
      remainingRounds: z.number({ error: AREA_ROUNDS_REFUSAL }).int({ error: AREA_ROUNDS_REFUSAL })
        .min(1, { error: AREA_ROUNDS_REFUSAL }).max(AREA_LIMITS.maxRounds, { error: AREA_ROUNDS_REFUSAL }).nullable().default(null),
      effect: z.enum(AREA_EFFECTS, { error: AREA_EFFECT_REFUSAL }).default('none'),
      // Dice; a trigger's may be a whole number (below).
      damage: z.string({ error: AREA_DAMAGE_REFUSAL }).regex(TRAP_DAMAGE, { error: AREA_DAMAGE_REFUSAL }).nullable().default(null),
      damageType: z.enum(DAMAGE_TYPES, { error: AREA_DAMAGE_TYPE_REFUSAL }).nullable().default(null),
      saveAbility: z.enum(ABILITY_KEYS, { error: AREA_SAVE_REFUSAL }).nullable().default(null),
      saveDc: z.number({ error: AREA_DC_REFUSAL }).int({ error: AREA_DC_REFUSAL })
        .min(AREA_LIMITS.minSaveDc, { error: AREA_DC_REFUSAL }).max(AREA_LIMITS.maxSaveDc, { error: AREA_DC_REFUSAL }).nullable().default(null),
      // The condition a failed save gives, how long it lasts and the ability of the repeat save (services/areaConditions.ts).
      condition: z.enum(EFFECT_CONDITIONS, { error: AREA_CONDITION_REFUSAL }).nullable().default(null),
      conditionLasts: z.enum(AREA_CONDITION_LASTS, { error: AREA_CONDITION_LASTS_REFUSAL }).nullable().default(null),
      conditionRounds: z.number({ error: AREA_ROUNDS_REFUSAL }).int({ error: AREA_ROUNDS_REFUSAL })
        .min(1, { error: AREA_ROUNDS_REFUSAL }).max(AREA_LIMITS.maxRounds, { error: AREA_ROUNDS_REFUSAL }).nullable().default(null),
      conditionSave: z.enum(ABILITY_KEYS, { error: AREA_SAVE_REFUSAL }).nullable().default(null),
      blocksSight: z.boolean().default(false),
      blocksMovement: z.boolean().default(false),
      // Its squares are difficult terrain (services/movement.ts), whatever `effect` says.
      difficultTerrain: z.boolean().default(false),
      // A foot inside costs this many (Plant Growth, Wall of Thorns: 4); null: difficultTerrain decides (services/movement.ts).
      movementCost: z.number({ error: AREA_MOVEMENT_COST_REFUSAL }).int({ error: AREA_MOVEMENT_COST_REFUSAL })
        .min(AREA_LIMITS.minMovementCost, { error: AREA_MOVEMENT_COST_REFUSAL }).max(AREA_LIMITS.maxMovementCost, { error: AREA_MOVEMENT_COST_REFUSAL })
        .nullable().default(null),
      // When the dice are dealt (services/areaZones.ts).
      damageWhen: z.enum(AREA_DAMAGE_WHEN, { error: AREA_DAMAGE_WHEN_REFUSAL }).default('enter'),
      // The character whose concentration holds it (services/areaConcentration.ts): checked against the campaign by addArea.
      concentrationOf: z.string({ error: AREA_CONCENTRATION_REFUSAL }).min(1, { error: AREA_CONCENTRATION_REFUSAL }).max(100, { error: AREA_CONCENTRATION_REFUSAL }).nullable().default(null),
      // The character that casts it, concentrating or not (services/mapAreas.ts casterOf checks it).
      casterCharacterId: z.string().min(1).max(100).nullable().default(null),
      // Triggers (p10, services/areaTriggers.ts): the GM's alone.
      kind: z.enum(AREA_KINDS, { error: AREA_KIND_REFUSAL }).default('area'),
      triggerFiresOn: z.enum(TRIGGER_FIRES_ON, { error: TRIGGER_FIRES_ON_REFUSAL }).nullable().default(null),
      triggerCreatureType: z.enum(CREATURE_TYPES as [string, ...string[]], { error: TRIGGER_CREATURE_TYPE_REFUSAL }).nullable().default(null),
      onceOnly: z.boolean().default(true),
      hiddenFromPlayers: z.boolean().default(false),
      // Glyph of Warding (services/areaTriggers.ts): what sets it off, its burst, the spell it holds.
      triggerOn: z.enum(TRIGGER_ON, { error: TRIGGER_ON_REFUSAL }).default('enter'),
      triggerDoorId: z.uuid({ error: TRIGGER_DOOR_REFUSAL }).nullable().default(null),
      burstFt: z.number({ error: TRIGGER_BURST_REFUSAL }).int({ error: TRIGGER_BURST_REFUSAL })
        .min(AREA_LIMITS.minSizeFt, { error: TRIGGER_BURST_REFUSAL }).max(AREA_LIMITS.maxSizeFt, { error: TRIGGER_BURST_REFUSAL }).nullable().default(null),
      storedSpellId: z.string({ error: AREA_SPELL_REFUSAL }).min(1, { error: AREA_SPELL_REFUSAL })
        .max(AREA_LIMITS.maxSpellIdLength, { error: AREA_SPELL_REFUSAL }).nullable().default(null),
      storedSpellName: z.string({ error: TRIGGER_STORED_SPELL_REFUSAL }).transform(cleanLabel)
        .pipe(z.string().max(AREA_LIMITS.maxStoredSpellNameLength, { error: TRIGGER_STORED_SPELL_REFUSAL }))
        .transform((s) => (s === '' ? null : s)).nullable().default(null),
      storedSpellLevel: z.number({ error: TRIGGER_STORED_SPELL_REFUSAL }).int({ error: TRIGGER_STORED_SPELL_REFUSAL })
        .min(AREA_LIMITS.minStoredSpellLevel, { error: TRIGGER_STORED_SPELL_REFUSAL }).max(AREA_LIMITS.maxGlyphSlotLevel, { error: TRIGGER_STORED_SPELL_REFUSAL })
        .nullable().default(null),
      // The slot the glyph is cast with, when above 3rd: a spell glyph then holds a spell up to that level (SRD At Higher Levels).
      glyphSlotLevel: z.number({ error: TRIGGER_STORED_SPELL_REFUSAL }).int({ error: TRIGGER_STORED_SPELL_REFUSAL })
        .min(AREA_LIMITS.minGlyphSlotLevel, { error: TRIGGER_STORED_SPELL_REFUSAL }).max(AREA_LIMITS.maxGlyphSlotLevel, { error: TRIGGER_STORED_SPELL_REFUSAL })
        .nullable().default(null),
      // A trap found and disarmed (services/trapDetection.ts).
      detectDc: trapDc,
      disableDc: trapDc,
      magical: z.boolean().nullable().default(null),
      dispelDc: trapDc,
      disabled: z.boolean().default(false),
      // What a trap does as it goes off (services/trapAttacks.ts, areaZones.ts zoneDamage).
      attack: TrapAttackSchema.nullable().default(null),
      extraDamage: trapDamage,
      extraDamageType: z.enum(DAMAGE_TYPES, { error: AREA_DAMAGE_TYPE_REFUSAL }).nullable().default(null),
      damageOnSave: onSave,
      extraDamageOnSave: onSave,
      conditionAlways: z.enum(EFFECT_CONDITIONS, { error: AREA_CONDITION_REFUSAL }).nullable().default(null),
      escapeDc: trapDc,
      escapeAbility: z.enum(ABILITY_KEYS, { error: AREA_SAVE_REFUSAL }).nullable().default(null),
      fallFt: z.number({ error: TRAP_FALL_REFUSAL }).int({ error: TRAP_FALL_REFUSAL })
        .min(AREA_LIMITS.minFallFt, { error: TRAP_FALL_REFUSAL }).max(AREA_LIMITS.maxFallFt, { error: TRAP_FALL_REFUSAL }).nullable().default(null),
      turnOrder: TrapTurnSchema.nullable().default(null),
    },
    { error: 'Invalid area' }
  )
  .refine((a) => a.shape === 'line' || a.widthFt === null, { error: AREA_WIDTH_ON_SHAPE_REFUSAL })
  .refine((a) => a.saveDc === null || a.saveAbility !== null, { error: AREA_DC_WITHOUT_SAVE_REFUSAL })
  .refine((a) => a.condition === null || a.saveAbility !== null, { error: AREA_CONDITION_WITHOUT_SAVE_REFUSAL })
  .refine((a) => (a.condition !== null || a.conditionLasts === null) && (a.conditionSave !== null) === (a.conditionLasts === 'save')
    && (a.conditionLasts === 'rounds' ? a.conditionRounds !== null : a.conditionLasts === 'save' || a.conditionRounds === null), { error: AREA_CONDITION_FIELDS_REFUSAL })
  .refine((a) => a.shape === 'line' || !(a.blocksSight || a.blocksMovement), { error: AREA_WALL_SHAPE_REFUSAL })
  .refine((a) => a.kind === 'trigger' || (a.triggerFiresOn === null && a.triggerCreatureType === null && !a.hiddenFromPlayers
    && a.triggerOn === 'enter' && a.triggerDoorId === null && a.burstFt === null && a.storedSpellId === null && a.storedSpellName === null && a.storedSpellLevel === null && a.glyphSlotLevel === null && !hasTrapFields(a) && !hasAttackFields(a)), { error: TRIGGER_FIELDS_REFUSAL })
  .refine((a) => a.kind === 'trigger' || a.damage === null || AREA_DICE.test(a.damage), { error: AREA_DAMAGE_REFUSAL })
  .refine((a) => (a.extraDamage !== null || (a.extraDamageType === null && a.extraDamageOnSave === null)) && (a.damage !== null || a.damageOnSave === null), { error: TRAP_EXTRA_REFUSAL })
  .refine((a) => a.attack?.targets !== 'random' || a.burstFt === null, { error: TRAP_ATTACK_RANGE_REFUSAL })
  .refine((a) => a.fallFt === null || a.attack === null, { error: TRAP_FALL_ATTACK_REFUSAL })
  .refine((a) => a.conditionAlways === null || a.conditionAlways !== a.condition, { error: TRAP_ALWAYS_REFUSAL })
  .refine((a) => (a.escapeDc !== null) === (a.escapeAbility !== null) && (a.escapeDc === null || a.condition !== null || a.conditionAlways !== null), { error: TRAP_ESCAPE_REFUSAL })
  .refine((a) => a.turnOrder === null || (a.kind === 'trigger' && !a.onceOnly), { error: TRAP_TURN_REFUSAL })
  .refine((a) => a.dispelDc === null || a.magical === true, { error: TRAP_DISPEL_REFUSAL })
  .refine((a) => (a.triggerOn === 'door') === (a.triggerDoorId !== null), { error: TRIGGER_DOOR_REFUSAL })
  .refine((a) => a.storedSpellName !== null || (a.storedSpellId === null && a.storedSpellLevel === null && a.glyphSlotLevel === null), { error: TRIGGER_STORED_SPELL_REFUSAL })
  // 3rd level or lower, or up to the slot the glyph is cast with.
  .refine((a) => a.storedSpellLevel === null || a.storedSpellLevel <= (a.glyphSlotLevel ?? AREA_LIMITS.maxStoredSpellLevel), { error: TRIGGER_STORED_SPELL_REFUSAL })
  .refine((a) => a.triggerFiresOn !== 'kind' || a.triggerCreatureType !== null, { error: TRIGGER_KIND_NEEDS_TYPE_REFUSAL })
  .refine((a) => a.kind !== 'trigger' || (a.followTokenId === null && !a.blocksSight && !a.blocksMovement && !a.difficultTerrain && a.movementCost === null && a.damageWhen === 'enter' && a.effect === 'none'), { error: TRIGGER_SHAPE_REFUSAL });

export type NewArea = z.infer<typeof NewAreaSchema>;

/** Whether an area's anchor lies outside the region its map's walls and drawings may reach (validators/maps.ts). */
export function areaOutsideMap(area: { anchorX: number; anchorY: number }, map: MapExtent): boolean {
  const r = geometryRegion(map);
  return area.anchorX < r.minX || area.anchorX > r.maxX || area.anchorY < r.minY || area.anchorY > r.maxY;
}

const MapIdSchema = z.uuid({ error: 'Map not found' });

/** `area:add`: an area for a map. */
/** `anyway`: the answer to a refusal that carries `anyway` (services/creatureConcentration.ts areaRefusal). */
export const AreaAddEventSchema = z.object({ mapId: MapIdSchema, area: NewAreaSchema, anyway: z.literal(true).optional() }, { error: 'Map not found' });

/** `area:remove`: one area, by its id. */
export const AreaRemoveEventSchema = z.object(
  { mapId: MapIdSchema, areaId: z.uuid({ error: 'Area not found' }) },
  { error: 'Map not found' }
);

/** `area:clear`: a map's areas, every one for the GM, a player's own for a player. */
export const AreaClearEventSchema = z.object({ mapId: MapIdSchema }, { error: 'Map not found' });

/** `areas:request`: a map's areas, as the sender may be sent them. */
export const AreasRequestEventSchema = z.object({ mapId: MapIdSchema });

/** `trigger.resolve`: the DM answers a fired trigger's card (services/areaTriggers.ts). */
export const TriggerResolveSchema = z.object(
  { id: z.uuid({ error: 'That trap is no longer waiting' }), choice: z.enum(['resolve', 'skip'], { error: 'Resolve or skip' }) },
  { error: 'That trap is no longer waiting' }
);

/** `trigger.fire`: the DM sets a trigger off (a glyph on a chest opened); `tokenId` the creature that set it off (services/areaTriggers.ts). */
export const TriggerFireSchema = z.object(
  { mapId: MapIdSchema, areaId: z.uuid({ error: 'That trap is not on this scene' }), tokenId: z.string().min(1).max(100).nullable().default(null) },
  { error: 'That trap is not on this scene' }
);
