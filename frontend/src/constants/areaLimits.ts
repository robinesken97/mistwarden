/**
 * What a spell area on a map can be, and the limits on it.
 *
 * The server enforces them and the AoE panel keeps to them. This file exists
 * twice, as backend/src/validators/areaLimits.ts and
 * frontend/src/constants/areaLimits.ts, and a test keeps the two copies
 * identical, so the panel never offers what the server refuses.
 */

/** A sphere and a cylinder are a circle seen from above; a cube stays square to the grid. */
export const AREA_SHAPES = ['sphere', 'cylinder', 'cone', 'line', 'cube'] as const;
export type AreaShape = (typeof AREA_SHAPES)[number];

/**
 * How an area looks: a colour and a pattern each, not a damage type. `none`
 * is a plain template.
 */
export const AREA_ELEMENTS = [
  'fire', 'cold', 'water', 'lightning', 'acid', 'poison', 'necrotic', 'radiant', 'thunder', 'force', 'psychic', 'none',
] as const;
export type AreaElement = (typeof AREA_ELEMENTS)[number];

/**
 * What an area does to the creatures inside it (services/areaZones.ts):
 * - `slowed`: half speed, moving costs double (Spirit Guardians); a `Slowed` effect while inside;
 * - `damage`: only the dice below, on entering and at the start of a turn inside;
 * - `difficult`: moving costs double, no effect on the creature;
 * - `heavilyObscured`, `magicalDarkness`: what sight reads off the map, no effect on the creature;
 * - `protection`: the followed creature's Charisma modifier (at least +1) on its allies' saving throws (Aura of Protection);
 * - `courage`: the followed creature and its allies can't be frightened (Aura of Courage);
 * - `light`: a light at its centre, bright to its radius and dim as far again (Light, Daylight, Continual Flame);
 * - `dimLight`: a light at its centre, dim to its radius (Dancing Lights). Both light what sight reads (areaGeometry.ts areaLights).
 * Dice set with any of them are dealt as well (Spirit Guardians is `slowed` with 3d8).
 */
export const AREA_EFFECTS = ['none', 'slowed', 'damage', 'difficult', 'heavilyObscured', 'magicalDarkness', 'protection', 'courage', 'light', 'dimLight'] as const;
export type AreaEffect = (typeof AREA_EFFECTS)[number];

/**
 * What an area is (p10): `area` is drawn on the map; `trigger` waits on its
 * square for a creature to enter it, then asks the DM (services/areaTriggers.ts).
 */
export const AREA_KINDS = ['area', 'trigger'] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

/**
 * When an area's dice are dealt (services/areaZones.ts):
 * - `enter`: on entering it and at the start of a turn inside (Cloudkill, Spirit Guardians);
 * - `moved`: for every 5 feet a creature travels inside it, counted along its path (Spike Growth);
 * - `turnEnd`: to a creature that ends its turn within the area's size in feet of its square (the one its anchor lies in: the area
 *   stands in a square, drawn as the square's sphere with its reach round it, utils/areaGeometry.ts turnEndStand), and to one it is
 *   rammed into as it is moved (Flaming Sphere);
 * - `appear`: only to the creatures inside as it appears (Entangle);
 * - `appearEnterTurnEnd`: to the creatures inside as it appears, on entering it, and to one that ends its turn inside, never at a turn's
 *   start (Grease).
 */
export const AREA_DAMAGE_WHEN = ['enter', 'moved', 'turnEnd', 'appear', 'appearEnterTurnEnd'] as const;
export type AreaDamageWhen = (typeof AREA_DAMAGE_WHEN)[number];

/**
 * How long the condition of a failed save lasts (services/areaConditions.ts):
 * - `inside`: while the creature is inside the area (Web); also where none is named;
 * - `area`: until the area ends, wherever the creature is (Entangle);
 * - `rounds`: a number of rounds (`conditionRounds`);
 * - `save`: until a save at the end of one of its turns succeeds (`conditionSave`), or `conditionRounds` pass where given;
 * - `removed`: until it is taken off (Grease: prone, until the creature stands up).
 */
export const AREA_CONDITION_LASTS = ['inside', 'area', 'rounds', 'save', 'removed'] as const;
export type AreaConditionLasts = (typeof AREA_CONDITION_LASTS)[number];

/**
 * The SRD spells whose area gives a condition on a failed save, with that save: the card sends a typed DC for one though
 * it deals no dice. What each gives is the server's table (backend services/areaConditions.ts).
 */
export const CONDITION_AREA_SAVES: Readonly<Record<string, 'str' | 'dex'>> = {
  entangle: 'str', web: 'dex', grease: 'dex', 'sleet storm': 'dex', 'black tentacles': 'dex',
};

/** Whom a trigger fires for: any creature, or one kind (its `triggerCreatureType`). */
export const TRIGGER_FIRES_ON = ['any', 'kind'] as const;
export type TriggerFiresOn = (typeof TRIGGER_FIRES_ON)[number];

/**
 * What sets a trigger off (Glyph of Warding: "a creature entering the glyph's area or another creature opening the
 * warded object"): `enter`, a creature moving in; `door`, its door (`triggerDoorId`) opened; `manual`, the GM,
 * for a chest or a book opened, which the map does not know of.
 */
export const TRIGGER_ON = ['enter', 'door', 'manual'] as const;
export type TriggerOn = (typeof TRIGGER_ON)[number];

/** Whom a trap's attack rolls are made against: the creature it deals to, or for each roll one picked at random within its range. */
export const TRAP_ATTACK_TARGETS = ['trigger', 'random'] as const;
export type TrapAttackTargets = (typeof TRAP_ATTACK_TARGETS)[number];

/** What a passed save leaves of a trap's damage: `full`, the save does not touch it. */
export const DAMAGE_ON_SAVE = ['half', 'none', 'full'] as const;
export type DamageOnSave = (typeof DAMAGE_ON_SAVE)[number];

export const AREA_LIMITS = {
  /**
   * Areas one share of a map holds: the GM's (those for the GM alone, and
   * the campaign's GM's own) and the players' (every other), so players
   * filling theirs never stop the GM placing one.
   */
  perShare: 100,
  /** A radius, length or side, in feet. */
  minSizeFt: 5,
  maxSizeFt: 500,
  /** A line's width, in feet. */
  minWidthFt: 5,
  maxWidthFt: 100,
  /** Characters in a label. */
  maxLabelLength: 60,
  /** Characters in the reference to the spell it came from. */
  maxSpellIdLength: 64,
  /** Rounds an area lasts at most: a day, as an effect's (validators/effects.ts). */
  maxRounds: 14400,
  /** A save DC. */
  minSaveDc: 1,
  maxSaveDc: 30,
  /** The DC to detect, disable or dispel a trap. */
  minTrapDc: 1,
  maxTrapDc: 30,
  /** A trap's attack rolls: the bonus of each, and how many it makes. */
  minAttackBonus: -5,
  maxAttackBonus: 20,
  maxAttacks: 10,
  /** Feet a trap drops a creature: up to what deals the most falling damage. */
  minFallFt: 10,
  minTrapInitiative: -10,
  maxTrapInitiative: 50,
  maxTrapActions: 5,
  maxFallFt: 200,
  /** Feet of movement one foot inside an area may cost: difficult terrain's 2 up to Plant Growth's 4. */
  minMovementCost: 2,
  maxMovementCost: 4,
  /**
   * The spell level a trigger may hold (Glyph of Warding's spell glyph): 3rd
   * or lower, or up to the level of a higher slot the glyph is cast with.
   */
  minStoredSpellLevel: 1,
  maxStoredSpellLevel: 3,
  /** The slot a spell glyph is cast with, above the 3rd level it holds a spell of anyway. */
  minGlyphSlotLevel: 3,
  maxGlyphSlotLevel: 9,
  /** Characters in the name of the spell a trigger holds. */
  maxStoredSpellNameLength: 60,
} as const;
