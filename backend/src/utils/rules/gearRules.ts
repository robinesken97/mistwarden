// Added for Mistwarden on 2026-12-25.
/**
 * What the adventuring gear of SRD 5.1 does, as data and pure functions: lights, gear spread over the ground, the hunting
 * trap, what binds and what breaks it, and the flasks and vials. Nothing here rolls a die, counts time or changes a
 * creature. The healer's kit and antitoxin are used by utils/rules/itemUse.ts and services/itemUse.ts.
 *
 * Read by the DM's light presets (GmLightControls.tsx) and the areas an item makes (frontend utils/itemAreas.ts); the
 * rest waits for its screen. The attacks of the flasks are rules/effects/attacks.ts flaskAttack, thrown by services/thrownFlasks.ts.
 *
 * The same file, byte for byte, in backend/src/utils/rules and frontend/src/utils/rules (gearRules.test.ts).
 */

import type { DamageType } from './effects/model';
import type { AbilityKey } from './fifthEdition';
import type { CreatureSize } from './targetContext';

/** A gear's name to look it up by: lower case, straight apostrophes, no bracket at its end ("Caltrops (bag of 20)"). */
export const gearKey = (name: string): string => name.replace(/\u2019/g, "'").replace(/\s*\([^()]*\)\s*$/, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** A saving throw or an ability check and its DC. */
export interface GearDc { ability: AbilityKey; dc: number }

// ---------------------------------------------------------------------------
// Lights
// ---------------------------------------------------------------------------

export interface GearLight {
  /** Feet of bright light, and of dim light beyond it. */
  brightFt: number;
  dimFt: number;
  shape: 'radius' | 'cone';
  /** Hours one of it burns, or one flask (1 pint) of oil where it takes oil. */
  hours: number;
  oil?: true;
  /** An action lowers the hood: this light in place of the other. */
  hoodDown?: { brightFt: number; dimFt: number };
  /** Fire damage of a melee attack that hits with it burning. */
  hitFire?: number;
}

export const GEAR_LIGHTS = {
  candle: { brightFt: 5, dimFt: 5, shape: 'radius', hours: 1 },
  torch: { brightFt: 20, dimFt: 20, shape: 'radius', hours: 1, hitFire: 1 },
  lamp: { brightFt: 15, dimFt: 30, shape: 'radius', hours: 6, oil: true },
  hoodedLantern: { brightFt: 30, dimFt: 30, shape: 'radius', hours: 6, oil: true, hoodDown: { brightFt: 0, dimFt: 5 } },
  bullseyeLantern: { brightFt: 60, dimFt: 60, shape: 'cone', hours: 6, oil: true },
} as const satisfies Record<string, GearLight>;

/** A light's two radii in grid squares as the map keeps them: `dim` is the whole reach, the bright part included. */
export const lightSquares = (light: Pick<GearLight, 'brightFt' | 'dimFt'>, feetPerSquare = 5): { bright: number; dim: number } => ({
  bright: light.brightFt / feetPerSquare, dim: (light.brightFt + light.dimFt) / feetPerSquare,
});

/** A light's whole reach in feet where its radii could not hold it on a map's scale, with those radii (squares): once others are set, it counts no more. */
export interface LightReach { brightFt: number; dimFt: number; bright: number; dim: number }
/** The most a light's radius may be and the least its dim one may, in squares (backend validators/walls.ts). */
const MOST_LIT = 100;
const LEAST_DIM = 0.5;

/** A light on a map of `to` feet a square that reaches as many feet as on one of `from`: there and back is the same light, also past what a radius may be. */
export function lightAtScale<T extends { brightRadius: number; dimRadius: number; reach?: LightReach }>(light: T, from: number, to: number): T {
  const { reach, ...rest } = light;
  const held = reach && reach.bright === light.brightRadius && reach.dim === light.dimRadius;
  const [brightFt, dimFt] = held ? [reach.brightFt, reach.dimFt] : [light.brightRadius * from, light.dimRadius * from];
  const bright = Math.min(MOST_LIT, brightFt / to);
  const dim = Math.max(LEAST_DIM, Math.min(MOST_LIT, dimFt / to));
  const whole = bright * to === brightFt && dim * to === dimFt;
  return { ...rest, brightRadius: bright, dimRadius: dim, ...(!whole && { reach: { brightFt, dimFt, bright, dim } }) } as T;
}

/** The hours a light still burns after `hoursLit`; `count` is how many candles, torches or flasks of oil it had in all. Never below 0. */
export const lightHoursLeft = (light: Pick<GearLight, 'hours'>, hoursLit: number, count = 1): number =>
  Math.max(0, light.hours * Math.max(0, count) - Math.max(0, hoursLit));

/** The gear lights a token can carry, by the name the Lights panel gives each. The bullseye lantern is a cone, which a carried light is not. */
const CARRIED_LIGHTS = [['Candle', 'candle'], ['Torch', 'torch'], ['Lamp', 'lamp'], ['Lantern', 'hoodedLantern']] as const;

/**
 * Which gear a carried light is, read by its two radii as the token's light fields name it, a lantern with its hood down too;
 * null for any other light. Read in the map's squares first (rules/itemUse.ts lanternLight), then in 5-foot squares, which
 * the Lights panel's presets were on every map before 2027-01-01.
 */
export function carriedGearLight(light: { brightRadius: number; dimRadius: number }, feetPerSquare: number): { label: string; hours: number } | null {
  for (const feet of [feetPerSquare > 0 ? feetPerSquare : 5, 5]) {
    // A light on the map reaches half a square at least, and one worked out again for another scale is off by a rounding.
    const is = (of: Pick<GearLight, 'brightFt' | 'dimFt'>) => { const { bright, dim } = lightSquares(of, feet); return Math.abs(bright - light.brightRadius) < 0.01 && Math.abs(Math.max(0.5, dim) - light.dimRadius) < 0.01; };
    const found = CARRIED_LIGHTS.find(([, key]) => { const gear: GearLight = GEAR_LIGHTS[key]; return is(gear) || (!!gear.hoodDown && is(gear.hoodDown)); });
    if (found) return { label: found[0], hours: GEAR_LIGHTS[found[1]].hours };
  }
  return null;
}

/** The gear a carried light is, by that name; null for none. */
export function gearLightNamed(name: unknown): { label: string; hours: number } | null {
  const found = CARRIED_LIGHTS.find(([label]) => label === name);
  return found ? { label: found[0], hours: GEAR_LIGHTS[found[1]].hours } : null;
}

// ---------------------------------------------------------------------------
// Spread over the ground, or set in it
// ---------------------------------------------------------------------------

/** Gear an action spreads over a square: a creature entering or crossing it makes the save, none at half speed. */
export interface SpreadGear {
  label: string;
  /** The square's side in feet. */
  sideFt: number;
  save: GearDc;
  /** On a failed save. */
  fails: { stops?: true; prone?: true; damage?: { amount: number; type: DamageType }; walkingSpeed?: number };
  /** What `walkingSpeed` lasts until. */
  until?: 'regainsHitPoint';
}

export const SPREAD_GEAR = {
  caltrops: {
    label: 'Caltrops', sideFt: 5, save: { ability: 'dex', dc: 15 },
    fails: { stops: true, damage: { amount: 1, type: 'piercing' }, walkingSpeed: -10 }, until: 'regainsHitPoint',
  },
  'ball bearings': { label: 'Ball bearings', sideFt: 10, save: { ability: 'dex', dc: 10 }, fails: { prone: true } },
} as const satisfies Record<string, SpreadGear>;

/** The save a creature moving through spread gear makes; null at half speed. */
export const spreadGearSave = (gear: Pick<SpreadGear, 'save'>, atHalfSpeed: boolean): GearDc | null => (atHalfSpeed ? null : gear.save);

/**
 * The hunting trap: set with an action; a creature stepping on its plate fails the save and takes the damage, stops, and
 * moves no further than the chain until freed. Freeing it or another in reach is an action; each failed check hurts the trapped one.
 */
export const HUNTING_TRAP = {
  save: { ability: 'dex', dc: 13 },
  damage: { dice: '1d4', type: 'piercing' },
  chainFt: 3,
  free: { ability: 'str', dc: 13 },
  freeFails: { amount: 1, type: 'piercing' },
} as const satisfies { save: GearDc; damage: { dice: string; type: DamageType }; chainFt: number; free: GearDc; freeFails: { amount: number; type: DamageType } };

// ---------------------------------------------------------------------------
// Bonds and locks
// ---------------------------------------------------------------------------

export interface GearBond {
  hitPoints?: number;
  /** Slipping out, bursting or breaking it, and picking its lock (proficiency with thieves' tools, no key). */
  escape?: GearDc;
  burst?: GearDc;
  pick?: GearDc;
  /** The sizes it binds. */
  sizes?: readonly CreatureSize[];
}

export const GEAR_BONDS = {
  manacles: { hitPoints: 15, escape: { ability: 'dex', dc: 20 }, burst: { ability: 'str', dc: 20 }, pick: { ability: 'dex', dc: 15 }, sizes: ['Small', 'Medium'] },
  chain: { hitPoints: 10, burst: { ability: 'str', dc: 20 } },
  /** Hempen or silk. */
  rope: { hitPoints: 2, burst: { ability: 'str', dc: 17 } },
  /** The common lock; the DM may have better ones. */
  lock: { pick: { ability: 'dex', dc: 15 } },
} as const satisfies Record<string, GearBond>;

/** The net: a creature hit is restrained until freed, one attack with it however many the wielder has; no effect on a formless or a Huge or larger creature. */
export const NET = {
  rangeFt: { normal: 5, long: 15 },
  sizes: ['Tiny', 'Small', 'Medium', 'Large'],
  condition: 'restrained',
  /** An action, by the creature or another within reach. */
  free: { ability: 'str', dc: 10 },
  /** Slashing damage that frees the creature unharmed and destroys the net. */
  cut: { ac: 10, damage: 5, type: 'slashing' },
} as const satisfies { rangeFt: { normal: number; long: number }; sizes: readonly CreatureSize[]; condition: string; free: GearDc; cut: { ac: number; damage: number; type: DamageType } };

// ---------------------------------------------------------------------------
// Tools that help a check, and the climber's kit
// ---------------------------------------------------------------------------

/** What a portable ram gives a Strength check to break down a door: +4, and advantage where one other character helps. */
export const portableRam = (helper: boolean): { bonus: number; advantage: boolean } => ({ bonus: 4, advantage: helper });

/** What a crowbar gives a Strength check: advantage where its leverage can be applied. */
export const crowbar = (leverage: boolean): { bonus: number; advantage: boolean } => ({ bonus: 0, advantage: leverage });

/** The climber's kit: anchored with an action, a creature neither falls nor climbs more than this far from the anchor. */
export const CLIMBERS_KIT_FT = 25;

/** The feet a creature falls: no more than 25 from its anchor. */
export const anchoredFallFt = (fallFt: number, anchored: boolean): number => (anchored ? Math.min(CLIMBERS_KIT_FT, fallFt) : fallFt);

// ---------------------------------------------------------------------------
// Flasks and vials: their numbers
// ---------------------------------------------------------------------------

/** How a flask or vial is used: splashed within 5 feet or thrown up to 20, a ranged attack with an improvised weapon. Alchemist's fire is only thrown. */
const SPLASH_OR_THROW = { splashFt: 5, throwFt: 20 } as const;

export const GEAR_VIALS = {
  acid: { ...SPLASH_OR_THROW, damage: { dice: '2d6', type: 'acid' } },
  /** At the start of each of the target's turns, until an action and the check put it out. */
  alchemistsFire: { throwFt: 20, damage: { dice: '1d4', type: 'fire' }, each: 'turnStart', extinguish: { ability: 'dex', dc: 10 } },
  /** Hurts only a fiend or an undead. */
  holyWater: { ...SPLASH_OR_THROW, damage: { dice: '2d6', type: 'radiant' }, only: ['fiend', 'undead'] },
  /** `covered`: more fire damage the next time the target takes any, until the oil dries. `poured` on level ground and lit: to a creature entering or ending its turn there, once a turn. */
  oil: {
    ...SPLASH_OR_THROW,
    covered: { amount: 5, type: 'fire', minutes: 1 },
    poured: { sideFt: 5, amount: 5, type: 'fire', rounds: 2 },
  },
  /** Coats one slashing or piercing weapon or up to three pieces of ammunition, with an action. */
  basicPoison: { damage: { dice: '1d4', type: 'poison' }, save: { ability: 'con', dc: 10 }, minutes: 1, ammunition: 3 },
} as const;

/** The flasks and vials that are thrown. */
export const THROWN_FLASKS = ['acid', 'alchemistsFire', 'holyWater', 'oil'] as const;
export type ThrownFlask = (typeof THROWN_FLASKS)[number];
const FLASK_NAMES: ReadonlyMap<string, ThrownFlask> = new Map([
  ['acid', 'acid'], ["alchemist's fire", 'alchemistsFire'], ['holy water', 'holyWater'], ['oil', 'oil'], ['lamp oil', 'oil'], ['flask of oil', 'oil'],
]);
/** Which of them an item is, by its name ("Acid (vial)"); null for any other. */
export const thrownFlaskOf = (name: string): ThrownFlask | null => FLASK_NAMES.get(gearKey(name)) ?? null;

/** Whether an item is basic poison, by its name ("Poison, basic (vial)"). */
export const isBasicPoison = (name: string): boolean => ['basic poison', 'poison, basic'].includes(gearKey(name));

// ---------------------------------------------------------------------------
// Healer's kit and antitoxin
// ---------------------------------------------------------------------------

/** The uses of a healer's kit. */
export const HEALERS_KIT_USES = 10;

/** Antitoxin: advantage on saving throws against poison, for this many hours; nothing for these creature types. */
export const ANTITOXIN = { hours: 1, noBenefit: ['undead', 'construct'] } as const;

// ---------------------------------------------------------------------------
// Equipment packs, and ammunition by the bundle
// ---------------------------------------------------------------------------

/** One thing in a pack: an item of the Adventuring Gear or Tools table by its name there, or one no table has ("Vestments"). */
export interface PackItem { name: string; quantity: number; /** Strapped to the side: not in the pack's own container. */ outside?: true }

const ROPE: PackItem = { name: 'Rope, hempen (50 feet)', quantity: 1, outside: true };
const packed = (things: Record<string, number>, ...more: PackItem[]): PackItem[] => [...Object.entries(things).map(([name, quantity]) => ({ name, quantity })), ...more];

/** SRD 5.1, Equipment Packs: what is in each, its container first. */
export const PACK_CONTENTS: Readonly<Record<string, readonly PackItem[]>> = {
  "burglar's pack": packed({
    Backpack: 1, 'Ball bearings (bag of 1,000)': 1, 'String (10 feet)': 1, Bell: 1, Candle: 5, Crowbar: 1, Hammer: 1, Piton: 10,
    'Lantern, hooded': 1, 'Oil (flask)': 2, 'Rations (1 day)': 5, Tinderbox: 1, Waterskin: 1,
  }, ROPE),
  "diplomat's pack": packed({
    Chest: 1, 'Case, map or scroll': 2, 'Clothes, fine': 1, 'Ink (1 ounce bottle)': 1, 'Ink pen': 1, Lamp: 1, 'Oil (flask)': 2,
    'Paper (one sheet)': 5, 'Perfume (vial)': 1, 'Sealing wax': 1, Soap: 1,
  }),
  "dungeoneer's pack": packed({ Backpack: 1, Crowbar: 1, Hammer: 1, Piton: 10, Torch: 10, Tinderbox: 1, 'Rations (1 day)': 10, Waterskin: 1 }, ROPE),
  "entertainer's pack": packed({ Backpack: 1, Bedroll: 1, 'Clothes, costume': 2, Candle: 5, 'Rations (1 day)': 5, Waterskin: 1, 'Disguise kit': 1 }),
  "explorer's pack": packed({ Backpack: 1, Bedroll: 1, 'Mess kit': 1, Tinderbox: 1, Torch: 10, 'Rations (1 day)': 10, Waterskin: 1 }, ROPE),
  "priest's pack": packed({
    Backpack: 1, Blanket: 1, Candle: 10, Tinderbox: 1, 'Alms box': 1, 'Block of incense': 2, Censer: 1, Vestments: 1, 'Rations (1 day)': 2, Waterskin: 1,
  }),
  "scholar's pack": packed({
    Backpack: 1, Book: 1, 'Ink (1 ounce bottle)': 1, 'Ink pen': 1, 'Parchment (one sheet)': 10, 'Little bag of sand': 1, 'Small knife': 1,
  }),
};
const PACKS = new Map(Object.entries(PACK_CONTENTS));
/** What is in the pack of this name; null for an item that is none. */
export const packContentsOf = (name: string): readonly PackItem[] | null => PACKS.get(gearKey(name)) ?? null;

const BUNDLE = /^(arrows|blowgun needles|crossbow bolts|sling bullets)\s*\((\d{1,4})\)$/i;
/**
 * The ammunition the SRD sells by the bundle, a piece of it: "Arrows (20)" is twenty "Arrows" on a sheet, each with a twentieth of the
 * weight and the price, as each shot takes one. Any other item is itself, one piece.
 */
export function inPieces<T extends { name: string; costCp: number | null; weightLb: number | null }>(item: T): { item: T; pieces: number } {
  const bundle = BUNDLE.exec(item.name.trim());
  const pieces = Number(bundle?.[2] ?? 1);
  if (!bundle || pieces < 1) return { item, pieces: 1 };
  const each = (n: number | null) => (n === null ? null : n / pieces);
  return { item: { ...item, name: bundle[1], costCp: each(item.costCp), weightLb: each(item.weightLb) }, pieces };
}
