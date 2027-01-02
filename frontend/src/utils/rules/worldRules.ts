// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1's rules of the world as pure functions: suffocating, fighting under water, jumping, travel pace and objects.
 * Results are data; nothing here rolls a die or changes a creature. Falling and the cost of a move are in
 * utils/movementCost.ts.
 *
 * The same file, byte for byte, in backend/src/utils/rules and frontend/src/utils/rules (worldRules.test.ts).
 */

import { srdWeaponByName } from './effects/attacks';
import type { DamageType } from './effects/model';
import { abilityModifier } from './fifthEdition';
import type { CreatureSize } from './targetContext';

/** A number of feet that is none where it is missing, negative or no number. */
const feet = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

// ---------------------------------------------------------------------------
// Suffocating
// ---------------------------------------------------------------------------

/** SRD 5.1, Suffocating: 1 + Constitution modifier minutes of held breath, at least 30 seconds. */
export function holdBreathSeconds(constitutionModifier: number): number {
  return Math.max(30, (1 + constitutionModifier) * 60);
}

/** SRD 5.1, Suffocating: out of breath or choking, a creature survives Constitution modifier rounds, at least 1. */
export function chokingRounds(constitutionModifier: number): number {
  return Math.max(1, constitutionModifier);
}

export type ChokingState =
  | { suffocated: false; roundsLeft: number }
  /** Drops to 0 hit points and is dying until it can breathe again. */
  | { suffocated: true; hitPoints: 0; dying: true; canRegainHitPoints: false; canBeStabilized: false };

/** SRD 5.1, Suffocating: `turnsStarted` counts the creature's turns begun since it ran out of breath; the one after the last round drops it. */
export function chokingState(constitutionModifier: number, turnsStarted: number): ChokingState {
  const rounds = chokingRounds(constitutionModifier);
  if (turnsStarted > rounds) return { suffocated: true, hitPoints: 0, dying: true, canRegainHitPoints: false, canBeStabilized: false };
  return { suffocated: false, roundsLeft: rounds - Math.max(0, turnsStarted) };
}

// ---------------------------------------------------------------------------
// Underwater combat
// ---------------------------------------------------------------------------

const MELEE_WEAPONS_UNDERWATER = ['dagger', 'javelin', 'shortsword', 'spear', 'trident'];
/** The crossbows, and the weapons thrown like a javelin. The net is not in the weapon table (isNet). */
const RANGED_WEAPONS_UNDERWATER = ['light crossbow', 'hand crossbow', 'heavy crossbow', 'javelin', 'spear', 'trident', 'dart'];
/** SRD 5.1, "Weapons" table: the net's range, which srdWeaponByName leaves out with the net. */
const NET_NORMAL_RANGE_FT = 5;

/** Whether a weapon of this name is a net, a plain magic bonus and all. */
export const isNet = (name: string): boolean => /^\s*(?:(?:an?|the)\s+)?(?:\+[1-3]\s+)?nets?(?:,?\s+\+[1-3])?\s*$/i.test(name);

/** Whether `name` is one of `weapons`, matched as the weapon table matches names (effects/attacks.ts). */
function isOneOf(name: string, weapons: readonly string[]): boolean {
  const found = JSON.stringify(srdWeaponByName(name));
  return found !== undefined && weapons.some((w) => JSON.stringify(srdWeaponByName(w)) === found);
}

/** The weapon a name holds, as the weapon table or the net: the longest run of its words that is one ("Trident of Fish Command" is a trident); the name as it is where it holds none. */
export function baseWeaponName(name: string): string {
  const words = name.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
  for (let size = Math.min(3, words.length); size >= 1; size--) {
    for (let at = 0; at + size <= words.length; at++) {
      const run = words.slice(at, at + size).join(' ');
      if (isNet(run) || srdWeaponByName(run)) return run;
    }
  }
  return name;
}

export interface UnderwaterAttack {
  /** The weapon's name, a plain magic bonus and all; of any other magic weapon the weapon it is (baseWeaponName). */
  weapon: string;
  /** The kind of weapon attack made: a thrown melee weapon makes a ranged one. */
  attack: 'melee' | 'ranged';
  /** The attacker's swimming speed, natural or granted by magic; 0 or missing for none. */
  swimSpeedFt?: number | null;
  /** How far the target is. */
  distanceFt?: number | null;
  /** The weapon's own normal range, where it has one; else the weapon table's. */
  normalRangeFt?: number | null;
}

export interface UnderwaterAttackResult {
  autoMiss: boolean;
  disadvantage: boolean;
  reason: 'Beyond normal range underwater' | 'Ranged weapon underwater' | 'No swimming speed underwater' | null;
}

/** SRD 5.1, Underwater Combat: which weapon attacks have disadvantage and which miss by themselves. */
export function underwaterAttack(attack: UnderwaterAttack): UnderwaterAttackResult {
  const clear: UnderwaterAttackResult = { autoMiss: false, disadvantage: false, reason: null };
  if (attack.attack === 'melee') {
    if (feet(attack.swimSpeedFt ?? 0) > 0 || isOneOf(attack.weapon, MELEE_WEAPONS_UNDERWATER)) return clear;
    return { autoMiss: false, disadvantage: true, reason: 'No swimming speed underwater' };
  }
  const net = isNet(attack.weapon);
  const normal = attack.normalRangeFt ?? (net ? NET_NORMAL_RANGE_FT : srdWeaponByName(attack.weapon)?.range?.normal);
  if (normal !== undefined && (attack.distanceFt ?? 0) > normal) return { autoMiss: true, disadvantage: false, reason: 'Beyond normal range underwater' };
  if (net || isOneOf(attack.weapon, RANGED_WEAPONS_UNDERWATER)) return clear;
  return { autoMiss: false, disadvantage: true, reason: 'Ranged weapon underwater' };
}

/** SRD 5.1, Underwater Combat: creatures and objects fully immersed in water have resistance to fire damage. */
export function immersionResistances(fullyImmersed: boolean): DamageType[] {
  return fullyImmersed ? ['fire'] : [];
}

// ---------------------------------------------------------------------------
// Jumping
// ---------------------------------------------------------------------------

/** The feet on foot right before a jump that make it a running one. */
export const JUMP_RUN_UP_FT = 10;

export interface JumpCheck {
  ability: 'str' | 'dex';
  skill: 'athletics' | 'acrobatics';
  dc: number;
  reason: 'Low obstacle' | 'Landing in difficult terrain';
  /** Made only where the DM asks for it (SRD 5.1: "At your GM's option"). */
  optional?: true;
}

export interface Jumper {
  strengthScore: number;
  /** Feet moved on foot immediately before the jump. */
  runUpFt: number;
  /** Feet of movement left at the take-off; each foot of the jump costs one. */
  movementLeftFt: number;
}

export interface JumpResult {
  running: boolean;
  /** What Strength allows. */
  maxFt: number;
  /** What the movement left allows of it: the length or height jumped, and the movement it costs. */
  jumpFt: number;
}

function jumped(runningFt: number, jumper: Jumper): JumpResult {
  const running = jumper.runUpFt >= JUMP_RUN_UP_FT;
  const maxFt = Math.max(0, running ? runningFt : Math.floor(runningFt / 2));
  return { running, maxFt, jumpFt: Math.min(maxFt, Math.floor(feet(jumper.movementLeftFt))) };
}

/** SRD 5.1, Jumping, Long Jump: Strength score in feet running, half standing; the DC 10 checks for a low obstacle and difficult ground. */
export function longJump(jumper: Jumper & { obstacleHeightFt?: number; landsInDifficultTerrain?: boolean }): JumpResult & { maxLowObstacleFt: number; checks: JumpCheck[] } {
  const result = jumped(jumper.strengthScore, jumper);
  const maxLowObstacleFt = result.jumpFt / 4;
  const obstacle = feet(jumper.obstacleHeightFt ?? 0);
  const checks: JumpCheck[] = [];
  if (obstacle > 0 && obstacle <= maxLowObstacleFt) checks.push({ ability: 'str', skill: 'athletics', dc: 10, reason: 'Low obstacle', optional: true });
  if (jumper.landsInDifficultTerrain && result.jumpFt > 0) checks.push({ ability: 'dex', skill: 'acrobatics', dc: 10, reason: 'Landing in difficult terrain' });
  return { ...result, maxLowObstacleFt, checks };
}

/** SRD 5.1, Jumping, High Jump: 3 + Strength modifier feet running, half standing; arms reach the jump plus 1½ times the creature's height. */
export function highJump(jumper: Jumper & { heightFt?: number }): JumpResult & { reachFt: number | null } {
  const result = jumped(3 + abilityModifier(jumper.strengthScore), jumper);
  const height = feet(jumper.heightFt ?? 0);
  return { ...result, reachFt: height > 0 ? result.jumpFt + height * 1.5 : null };
}

// ---------------------------------------------------------------------------
// Travel
// ---------------------------------------------------------------------------

export type TravelPace = 'fast' | 'normal' | 'slow';

export interface PaceRules {
  feetPerMinute: number;
  milesPerHour: number;
  milesPerDay: number;
  passivePerceptionModifier: number;
  canUseStealth: boolean;
}

/** SRD 5.1, "Travel Pace" table. A day is 8 hours of travel. */
const TRAVEL_PACES: Record<TravelPace, PaceRules> = {
  fast: { feetPerMinute: 400, milesPerHour: 4, milesPerDay: 30, passivePerceptionModifier: -5, canUseStealth: false },
  normal: { feetPerMinute: 300, milesPerHour: 3, milesPerDay: 24, passivePerceptionModifier: 0, canUseStealth: false },
  slow: { feetPerMinute: 200, milesPerHour: 2, milesPerDay: 18, passivePerceptionModifier: 0, canUseStealth: true },
};
export const TRAVEL_DAY_HOURS = 8;

/** SRD 5.1, Travel Pace and Difficult Terrain: what a pace covers and does; difficult terrain halves every distance. */
export function travelPace(pace: TravelPace, difficultTerrain = false): PaceRules {
  const rules = TRAVEL_PACES[pace];
  const share = difficultTerrain ? 0.5 : 1;
  return { ...rules, feetPerMinute: rules.feetPerMinute * share, milesPerHour: rules.milesPerHour * share, milesPerDay: rules.milesPerDay * share };
}

export interface ForcedMarchSave {
  /** The hour of travel at whose end the save is made: 9 for the first beyond the day. */
  hour: number;
  ability: 'con';
  dc: number;
  /** What a failed save costs. */
  exhaustionLevels: 1;
}

/** SRD 5.1, Travel Pace, Forced March: each full hour beyond 8 asks a Constitution save, DC 10 + 1 for each hour past 8. */
export function forcedMarchSaves(hours: number): ForcedMarchSave[] {
  const extra = Number.isFinite(hours) ? Math.max(0, Math.floor(hours - TRAVEL_DAY_HOURS)) : 0;
  return Array.from({ length: extra }, (_, i) => ({ hour: TRAVEL_DAY_HOURS + i + 1, ability: 'con', dc: 11 + i, exhaustionLevels: 1 }));
}

/** SRD 5.1, Travel Pace: miles in `hours`; 8 hours are the table's day, each hour beyond adds the Hour column's distance. */
export function travelDistance(pace: TravelPace, hours: number, difficultTerrain = false): { miles: number; saves: ForcedMarchSave[] } {
  const { milesPerHour, milesPerDay } = travelPace(pace, difficultTerrain);
  const time = Number.isFinite(hours) && hours > 0 ? hours : 0;
  const miles = time >= TRAVEL_DAY_HOURS ? milesPerDay + (time - TRAVEL_DAY_HOURS) * milesPerHour : Math.min(milesPerDay, time * milesPerHour);
  return { miles, saves: forcedMarchSaves(time) };
}

// ---------------------------------------------------------------------------
// Objects
// ---------------------------------------------------------------------------

/** SRD 5.1, "Object Armor Class" table, by substance. */
export const OBJECT_ARMOR_CLASS = {
  cloth: 11, paper: 11, rope: 11,
  crystal: 13, glass: 13, ice: 13,
  wood: 15, bone: 15,
  stone: 17,
  iron: 19, steel: 19,
  mithral: 21,
  adamantine: 23,
} as const;
export type ObjectSubstance = keyof typeof OBJECT_ARMOR_CLASS;

/** SRD 5.1, Objects, Armor Class: the suggested AC of an object of a substance. */
export function objectArmorClass(substance: ObjectSubstance): number {
  return OBJECT_ARMOR_CLASS[substance];
}

export const OBJECT_STURDINESS = ['fragile', 'resilient'] as const;
export type ObjectSturdiness = (typeof OBJECT_STURDINESS)[number];

/** SRD 5.1, "Object Hit Points" table: the average and the dice, Tiny to Large. */
const OBJECT_HIT_POINTS: Partial<Record<CreatureSize, Record<ObjectSturdiness, { average: number; dice: string }>>> = {
  Tiny: { fragile: { average: 2, dice: '1d4' }, resilient: { average: 5, dice: '2d4' } },
  Small: { fragile: { average: 3, dice: '1d6' }, resilient: { average: 10, dice: '3d6' } },
  Medium: { fragile: { average: 4, dice: '1d8' }, resilient: { average: 18, dice: '4d8' } },
  Large: { fragile: { average: 5, dice: '1d10' }, resilient: { average: 27, dice: '5d10' } },
};

/** SRD 5.1, Objects, Hit Points: null for Huge and Gargantuan, which the table does not give. */
export function objectHitPoints(size: CreatureSize, sturdiness: ObjectSturdiness): { average: number; dice: string } | null {
  const row = OBJECT_HIT_POINTS[size];
  return row ? { ...row[sturdiness] } : null;
}

/** What the tables suggest for an object: its AC and hit points, null where the DM tracks it by section (Huge and Gargantuan). */
export function suggestedObject(size: CreatureSize, substance: ObjectSubstance, sturdiness: ObjectSturdiness): { ac: number; hitPoints: { average: number; dice: string } | null } {
  return { ac: objectArmorClass(substance), hitPoints: objectHitPoints(size, sturdiness) };
}

/** What the DM says an object token is made of (the token's `object`): the DM's alone, never sent to a player. */
export interface TokenObject {
  substance: ObjectSubstance;
  sturdiness: ObjectSturdiness;
  /** In place of the substance's. */
  ac?: number;
  damageThreshold?: number;
  /** The DC of a Strength check to break it, kept for the DM. */
  breakDc?: number;
  /** Damaging areas on the map hit it. */
  takesAreas?: boolean;
}

/** The object rules a token follows: null for a creature, and for an object the DM has given no substance. */
export const objectOf = (token: { type?: string; characterId?: string | null; object?: TokenObject | null } | null | undefined): TokenObject | null =>
  (token?.type === 'object' && !token.characterId && token.object ? token.object : null);

/** An object fails a Strength or Dexterity save without a roll, and what asks any other save leaves it unaffected. The app's rule: SRD 5.1 says nothing of an object's saves. */
export const objectFailsSave = (ability: string): boolean => ability === 'str' || ability === 'dex';

/** SRD 5.1, Objects and Damage Types: every object is immune to these. */
export const OBJECT_IMMUNITIES: readonly DamageType[] = ['poison', 'psychic'];

export interface ObjectDamage {
  /** What comes off the object's hit points. */
  amount: number;
  reason: 'Objects are immune' | 'Below damage threshold' | null;
}

/**
 * SRD 5.1, Objects, Damage Threshold and immunities: `parts` are one attack's or effect's damage; what is left after the
 * immunities must reach the threshold, else none of it counts. Resistance and the like are the caller's, before this.
 */
export function objectDamage(parts: ReadonlyArray<{ amount: number; type?: DamageType | null }>, damageThreshold = 0): ObjectDamage {
  const dealt = parts.filter((p) => p.amount > 0);
  const counted = dealt.filter((p) => !p.type || !OBJECT_IMMUNITIES.includes(p.type));
  const amount = counted.reduce((sum, p) => sum + p.amount, 0);
  if (amount === 0) return { amount: 0, reason: dealt.length > 0 ? 'Objects are immune' : null };
  if (amount < damageThreshold) return { amount: 0, reason: 'Below damage threshold' };
  return { amount, reason: null };
}

/** One hit's parts, after resistances and the like, as an object takes them (objectDamage): a part that does nothing reads as an immunity, its source the reason. */
export function objectHit<P extends { amount: number; type?: DamageType | null }>(parts: readonly P[], damageThreshold?: number): { amount: number; parts: Array<P | (P & { level: 'immunity'; sources: string[] })>; reason: ObjectDamage['reason'] } {
  const { amount, reason } = objectDamage(parts, damageThreshold);
  return {
    amount, reason,
    parts: parts.map((p) => {
      if (p.amount <= 0) return p;
      const immune = !!p.type && OBJECT_IMMUNITIES.includes(p.type);
      return immune || amount === 0 ? { ...p, amount: 0, level: 'immunity' as const, sources: [immune ? 'Objects are immune' : 'Below damage threshold'] } : p;
    }),
  };
}

// ── Doors and wall pieces as objects ──

/** What the DM says a door or a wall piece is made of, with its hit points (types/walls.ts `structure`): the DM's alone. */
export interface WallStructure {
  substance: ObjectSubstance;
  hp: { current: number; max: number };
  ac?: number;
  damageThreshold?: number;
  /** What it was before it broke, for who mends it. */
  was?: 'wall' | 'window' | 'door-closed' | 'door-open' | 'door-locked';
}

/** A door nobody described: a Medium resilient object of wood (SRD 5.1, Objects). */
export const PLAIN_DOOR: WallStructure = { substance: 'wood', hp: { current: 18, max: 18 } };

/** A door or wall piece as something that can be hit: its own, a plain door's for a door without, null for a wall the DM gave no hit points and for what is broken already. */
export function structureOf(wall: { type: string; structure?: WallStructure; broken?: true }): WallStructure | null {
  if (wall.broken) return null;
  return wall.structure ?? (wall.type.startsWith('door-') ? PLAIN_DOOR : null);
}

export const structureArmorClass = ({ ac, substance }: WallStructure): number => ac ?? objectArmorClass(substance);
