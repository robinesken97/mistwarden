// Added for Mistwarden on 2027-01-02. Duplicated file: byte for byte the same in backend/src and frontend/src (keepInStep.test.ts).
/**
 * Siege weapons as object tokens: what one is (`siege` on the token), the ones the app ships with, and their stat blocks.
 *
 * A weapon is worked in steps (load, aim, fire), each one action of a creature beside it; `done` counts those taken. Firing
 * is an attack against one target, or a save of everyone in an area (services/siege.ts). Every number here is the app's own
 * starting value, meant to be changed by the DM: none is a rule of the SRD 5.1, which has no siege weapons.
 */

import type { DamageType } from './effects/model';
import type { AbilityKey } from './fifthEdition';
import { OBJECT_ARMOR_CLASS, OBJECT_IMMUNITIES, type ObjectSubstance, type TokenObject } from './worldRules';

export const SIEGE_KINDS = ['ballista', 'catapult', 'trebuchet', 'cannon', 'ram', 'cauldron', 'tower', 'custom'] as const;
export type SiegeKind = (typeof SIEGE_KINDS)[number];
/** What a step does: `fire` is the last one and makes the attack; the others make ready. */
export const SIEGE_STEPS = ['load', 'aim', 'fire'] as const;
export interface SiegeStep { do: (typeof SIEGE_STEPS)[number]; label: string }

/** What firing it does: an attack roll (`bonus`) against one target, or a save (`save`) of everyone in its area. */
export interface SiegeShot {
  bonus?: number;
  save?: { ability: AbilityKey; dc: number; /** A passed save takes half. */ half?: true };
  damage: string;
  type: DamageType;
  /** In feet. Beyond `rangeFt`, up to `longFt`, an attack roll has disadvantage (a save has no long range); nothing nearer than `minFt` can be hit. */
  rangeFt: number;
  longFt?: number;
  minFt?: number;
  /** Centred where it lands: a sphere's radius or a cube's side. */
  area?: { shape: 'sphere' | 'cube'; sizeFt: number };
  /** Thrown high: what stands between is flown over. */
  arc?: true;
  /** It strikes doors, walls and objects alone. */
  only?: 'structures';
}

/** A token's `siege`: the DM's to change, every value of it. */
export interface TokenSiege {
  kind: SiegeKind;
  steps: SiegeStep[];
  /** How many of the steps are taken. */
  done: number;
  shot?: SiegeShot;
  /** What it gives creatures in its own space. */
  cover?: 'half' | 'threeQuarters';
  /** One creature may take every step with the one action. */
  solo?: true;
}

/** A taken step as the server keeps it (the token's `siegeLog`), to take it back. Never sent to a player, never written by a client. */
export interface SiegeLogEntry {
  id: string;
  /** `done` before the step. */
  done: number;
  mapId: string;
  userId: string;
  crewTokenId: string | null;
  /** The turn of the fight it was taken in, and the claim its action was counted under; `claimId` absent where nothing was. */
  turnId?: string;
  claimId?: string;
  shot?: true;
  /** What firing did: its combat event, who had how many hit points, and the walls it hit as they were. */
  eventId?: string;
  hits?: Array<{ tokenId: string; current: number; temp: number }>;
  walls?: Array<{ id: string; lost: number; before: unknown }>;
}
/** How many steps back a weapon remembers. */
export const SIEGE_LOG_MAX = 8;

/** The step that comes next; null for a thing without steps (a tower). */
export const nextSiegeStep = (siege: Pick<TokenSiege, 'steps' | 'done'>): SiegeStep | null => siege.steps[siege.done] ?? null;

/** The siege weapon a token is, or null: only an object is one. */
export const siegeOf = <T extends { type?: string; characterId?: string | null; siege?: TokenSiege | null }>(token: T | null | undefined): TokenSiege | null =>
  (token?.type === 'object' && !token.characterId && token.siege ? token.siege : null);

interface ShippedWeapon {
  name: string;
  size: 'Medium' | 'Large' | 'Huge' | 'Gargantuan';
  hp: number;
  object: TokenObject;
  siege: Omit<TokenSiege, 'done' | 'kind'>;
  text: string;
}

const wood = (ac: number, damageThreshold?: number): TokenObject => ({ substance: 'wood', sturdiness: 'resilient', ac, ...(damageThreshold && { damageThreshold }) });
const LOAD: SiegeStep = { do: 'load', label: 'Load' };
const AIM: SiegeStep = { do: 'aim', label: 'Aim' };
const FIRE: SiegeStep = { do: 'fire', label: 'Fire' };

/** The weapons the app ships with. */
export const SIEGE_WEAPONS: Readonly<Record<Exclude<SiegeKind, 'custom'>, ShippedWeapon>> = {
  ballista: {
    name: 'Ballista', size: 'Large', hp: 45, object: wood(14),
    text: 'A crossbow on a frame, as long as a cart, that shoots a heavy bolt straight at one target.',
    siege: { steps: [LOAD, AIM, FIRE], shot: { bonus: 7, damage: '4d8', type: 'piercing', rangeFt: 150, longFt: 450 } },
  },
  catapult: {
    name: 'Catapult', size: 'Large', hp: 80, object: wood(14),
    text: 'A throwing arm that lobs a stone in a high arc, over walls and heads.',
    siege: { steps: [LOAD, AIM, FIRE], shot: { save: { ability: 'dex', dc: 14, half: true }, damage: '4d10', type: 'bludgeoning', rangeFt: 500, minFt: 50, area: { shape: 'sphere', sizeFt: 5 }, arc: true } },
  },
  trebuchet: {
    name: 'Trebuchet', size: 'Huge', hp: 130, object: wood(14, 5),
    text: 'A tall beam with a counterweight. Slow to make ready, it hurls a boulder in an arc far over the field.',
    siege: { steps: [{ do: 'load', label: 'Raise the counterweight' }, LOAD, AIM, FIRE], shot: { save: { ability: 'dex', dc: 15, half: true }, damage: '7d10', type: 'bludgeoning', rangeFt: 900, minFt: 100, area: { shape: 'sphere', sizeFt: 10 }, arc: true } },
  },
  cannon: {
    name: 'Cannon', size: 'Large', hp: 70, object: { substance: 'iron', sturdiness: 'resilient', ac: 18, damageThreshold: 5 },
    text: 'An iron barrel on wheels that fires a heavy ball with black powder.',
    siege: { steps: [LOAD, AIM, FIRE], shot: { bonus: 7, damage: '7d10', type: 'bludgeoning', rangeFt: 500, longFt: 1500 } },
  },
  ram: {
    name: 'Battering Ram', size: 'Large', hp: 90, object: wood(14, 5),
    text: 'A capped beam slung under a small roof, swung against a gate or a wall.',
    siege: { steps: [{ do: 'aim', label: 'Swing back' }, { do: 'fire', label: 'Strike' }], shot: { bonus: 9, damage: '5d10', type: 'bludgeoning', rangeFt: 5, only: 'structures' }, cover: 'half' },
  },
  cauldron: {
    name: 'Cauldron of Oil', size: 'Medium', hp: 25, object: { substance: 'iron', sturdiness: 'resilient', ac: 18 },
    text: 'An iron pot of boiling oil on a hinge, tipped over whoever stands below.',
    siege: { steps: [{ do: 'load', label: 'Fill and heat' }, { do: 'aim', label: 'Swing out' }, { do: 'fire', label: 'Pour' }], shot: { save: { ability: 'dex', dc: 13, half: true }, damage: '8d6', type: 'fire', rangeFt: 15, area: { shape: 'cube', sizeFt: 10 }, arc: true } },
  },
  tower: {
    name: 'Siege Tower', size: 'Gargantuan', hp: 180, object: wood(14, 10),
    text: 'A rolling wooden tower with floors and ladders. Whoever is inside has cover.',
    siege: { steps: [], cover: 'threeQuarters' },
  },
};

const SPACE_FEET = { Medium: 5, Large: 10, Huge: 15, Gargantuan: 20 } as const;
const ABILITY_WORDS: Record<AbilityKey, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };

/** What firing does, as a stat block says it. */
function shotText({ bonus, save, damage, type, rangeFt, longFt, minFt, area, arc, only }: SiegeShot): string {
  const near = rangeFt <= 5;
  const reach = near ? 'reach 5 ft.' : `range ${rangeFt}${longFt ? `/${longFt}` : ''} ft.`;
  const at = [only ? 'one door, wall or object' : 'one target', ...(minFt ? [`not within ${minFt} ft.`] : [])].join(', ');
  const over = arc ? ' It flies over what stands between.' : '';
  if (!save) return `${near ? 'Melee' : 'Ranged'} Weapon Attack: ${(bonus ?? 0) < 0 ? '' : '+'}${bonus ?? 0} to hit, ${reach}, ${at}. Hit: ${damage} ${type} damage.${over}`;
  const where = area ? `Each creature in a ${area.sizeFt}-foot${area.shape === 'sphere' ? '-radius sphere' : ' cube'} around a point (${reach}${minFt ? `, not within ${minFt} ft.` : ''})` : `The target (${reach}, ${at})`;
  return `${where} makes a DC ${save.dc} ${ABILITY_WORDS[save.ability]} saving throw, taking ${damage} ${type} damage on a failed save${save.half ? ', or half as much on a successful one' : ''}.${over}`;
}

/** The steps as a stat block's actions, from the numbers the weapon has now. */
export const siegeActions = ({ steps, shot }: Pick<TokenSiege, 'steps' | 'shot'>): Array<{ name: string; description: string }> =>
  steps.map((step) => ({
    name: step.label,
    description: step.do === 'fire' && shot ? shotText(shot) : 'A creature beside it takes an action to do this.',
  }));

/**
 * A stat block's actions once the weapon changed from `before` to `after`: its steps with the new numbers, then whatever else
 * stood there. An action that is not word for word what a step gave is the DM's own, and stays in place of a step of its name.
 */
export function siegeActionsKept(actions: unknown, before: Pick<TokenSiege, 'steps' | 'shot'> | null | undefined, after: Pick<TokenSiege, 'steps' | 'shot'>): Array<{ name: string; description: string }> {
  const gave = before ? siegeActions(before) : [];
  const own = (Array.isArray(actions) ? actions as Array<{ name: string; description: string }> : []).filter((a) => !gave.some((g) => g.name === a.name && g.description === a.description));
  return [...siegeActions(after).filter((a) => !own.some((o) => o.name === a.name)), ...own];
}

/** A shipped weapon as the body of a new token (POST .../maps/:id/tokens), without its place: `feetPerSquare` is the map's. */
export function siegeTokenBody(kind: Exclude<SiegeKind, 'custom'>, feetPerSquare = 5) {
  const { name, size, hp, object, siege, text } = SIEGE_WEAPONS[kind];
  // As utils/tokenSize.ts cellsForFeet: quarters of a square, at most ten.
  const side = Math.min(10, Math.max(0.25, Math.round((SPACE_FEET[size] / feetPerSquare) * 4) / 4));
  return {
    name, type: 'object' as const, size: { width: side, height: side },
    hp: { current: hp, max: hp, temp: 0 },
    object: { ...object },
    siege: { kind, ...structuredClone(siege), done: 0 } as TokenSiege,
    statBlock: {
      ac: object.ac ?? OBJECT_ARMOR_CLASS[object.substance as ObjectSubstance], hpMax: hp, speed: '0 ft.', creatureType: `${size} object`, gameSystem: 'FIFTH_EDITION',
      abilities: { str: 10, dex: 1, con: 10, int: 1, wis: 1, cha: 1 },
      damageImmunities: OBJECT_IMMUNITIES.join(', '),
      traits: [
        { name: 'Siege Weapon', description: text },
        ...(object.damageThreshold ? [{ name: 'Damage Threshold', description: `A hit for less than ${object.damageThreshold} damage does nothing to it.` }] : []),
      ],
      actions: siegeActions(siege),
    },
  };
}

/** What a player who is sent the weapon is told of it: its steps and how far they are. Its numbers are the DM's, as a stat block is. */
export type SiegeSent = Pick<TokenSiege, 'kind' | 'steps' | 'done'>;
