// Added for Mistwarden on 2026-12-25.

/**
 * The sample traps of SRD 5.1 ("Traps", "Sample Traps") that act once, as bodies for `area:add` without a position. The
 * Rolling Sphere and the Sphere of Annihilation act over turns and are not here.
 *
 * `detectDc` is the DC of Wisdom (Perception) alone, which a passive score is held against. A DC of another check, a way
 * round the trap without one, and what the map does not do stand in `note`, for the DM. The SRD gives no size for the
 * roof, the pits, the plate of the darts and the needle's lock: those are ours.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/srdTraps.ts
 *   frontend/src/utils/rules/srdTraps.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * ---------------------------------------------------------------------------
 */

import type { AbilityKey, DamageType, EffectCondition } from './effects/model';

type OnSave = 'half' | 'none' | 'full';

/** What a sample trap is placed as: a trigger's fields, those it leaves out at their defaults. */
export interface TrapPresetArea {
  kind: 'trigger';
  shape: 'cube' | 'cone';
  sizeFt: number;
  angle: number;
  widthFt: null;
  exact: boolean;
  element: 'none' | 'fire';
  label: string;
  hiddenFromPlayers: true;
  onceOnly: boolean;
  triggerOn: 'enter' | 'manual';
  burstFt?: number;
  magical: boolean;
  detectDc?: number;
  disableDc?: number;
  dispelDc?: number;
  attack?: { bonus: number; count: number; targets: 'random'; rangeFt: number };
  damage?: string;
  damageType?: DamageType;
  damageOnSave?: OnSave;
  extraDamage?: string;
  extraDamageType?: DamageType;
  extraDamageOnSave?: OnSave;
  fallFt?: number;
  saveAbility?: AbilityKey;
  saveDc?: number;
  condition?: EffectCondition;
  conditionLasts?: 'rounds' | 'removed';
  conditionRounds?: number;
  conditionAlways?: EffectCondition;
  escapeAbility?: AbilityKey;
  escapeDc?: number;
}

export interface TrapPreset {
  id: string;
  name: string;
  area: TrapPresetArea;
  /** For the DM: what the fields do not hold. */
  note: string | null;
}

/** A trap a creature sets off by moving in, on a square of `sizeFt`; mechanical unless it says otherwise. */
const trap = (id: string, name: string, sizeFt: number, rest: Partial<TrapPresetArea>, note: string | null = null): TrapPreset => ({
  id, name, note,
  area: { kind: 'trigger', shape: 'cube', sizeFt, angle: 0, widthFt: null, exact: false, element: 'none', label: name, hiddenFromPlayers: true, onceOnly: false, triggerOn: 'enter', magical: false, ...rest },
});

const WEDGE = 'Wedging an iron spike or other object under the pressure plate prevents the trap from activating.';
const PIT = 'Usually 10 feet deep, some are deeper: change the fall to fit.';
const COVER = 'Intelligence (Investigation) DC 15 confirms that the floor is the cover of a pit. Once found, an iron spike or similar object wedged beside the cover keeps it shut, and so does Arcane Lock.';
const BY_HAND = 'Only the creature that sets it off gets a card: set it off by hand at every other creature in its area.';

/** The sample traps, in the SRD's order. */
export const SRD_TRAPS: readonly TrapPreset[] = [
  trap('collapsing-roof', 'Collapsing Roof', 10, {
    onceOnly: true, burstFt: 10, detectDc: 10, disableDc: 15, saveAbility: 'dex', saveDc: 15, damage: '4d10', damageType: 'bludgeoning', damageOnSave: 'half',
  }, 'Afterwards the floor of the area is rubble: difficult terrain.'),
  trap('falling-net', 'Falling Net', 10, {
    detectDc: 10, disableDc: 15, saveAbility: 'str', saveDc: 10, conditionAlways: 'restrained', condition: 'prone', conditionLasts: 'removed', escapeAbility: 'str', escapeDc: 10,
  }, `${BY_HAND} A creature can free another within its reach. The net has AC 10 and 20 hit points; 5 slashing damage frees any creature in a 5-foot-square section. Disable the trap once the net is down.`),
  trap('fire-breathing-statue', 'Fire-Breathing Statue', 30, {
    shape: 'cone', element: 'fire', magical: true, detectDc: 15, dispelDc: 13, saveAbility: 'dex', saveDc: 13, damage: '4d10', damageType: 'fire', damageOnSave: 'half',
  }, `The cone is the fire. The pressure plate that releases it is a single square. ${BY_HAND} ${WEDGE}`),
  trap('simple-pit', 'Simple Pit', 10, { detectDc: 10, fallFt: 10 }, PIT),
  trap('hidden-pit', 'Hidden Pit', 10, { detectDc: 15, fallFt: 10 }, `${PIT} ${COVER}`),
  trap('locking-pit', 'Locking Pit', 10, { detectDc: 15, fallFt: 10 },
    `${PIT} ${COVER} The cover snaps shut over whoever falls in: Strength DC 20 pries it open, and thieves' tools DC 15 disable the spring from the inside, where it can be reached and seen.`),
  trap('spiked-pit', 'Spiked Pit', 10, { detectDc: 15, fallFt: 10, damage: '2d10', damageType: 'piercing' }, `${PIT} ${COVER}`),
  trap('spiked-pit-poisoned', 'Spiked Pit, poisoned', 10, {
    detectDc: 15, fallFt: 10, saveAbility: 'con', saveDc: 13, damage: '2d10', damageType: 'piercing', damageOnSave: 'full', extraDamage: '4d10', extraDamageType: 'poison', extraDamageOnSave: 'half',
  }, `${PIT} ${COVER} The poison and its save are only for a creature that takes piercing damage from the spikes.`),
  trap('poison-darts', 'Poison Darts', 5, {
    onceOnly: true, detectDc: 15, attack: { bonus: 8, count: 4, targets: 'random', rangeFt: 10 }, saveAbility: 'con', saveDc: 15,
    damage: '1d4', damageType: 'piercing', damageOnSave: 'full', extraDamage: '2d10', extraDamageType: 'poison', extraDamageOnSave: 'half',
  }, `Intelligence (Investigation) DC 15 finds the pressure plate too. ${WEDGE} Stuffing the holes with cloth or wax stops the darts.`),
  trap('poison-needle', 'Poison Needle', 5, {
    onceOnly: true, triggerOn: 'manual', disableDc: 15, saveAbility: 'con', saveDc: 15, condition: 'poisoned', conditionLasts: 'rounds', conditionRounds: 600,
    damage: '1', damageType: 'piercing', damageOnSave: 'full', extraDamage: '2d10', extraDamageType: 'poison', extraDamageOnSave: 'full',
  }, 'Found by Intelligence (Investigation) DC 20 alone, so nobody notices it in passing. Set it off at whoever opens the lock without its key, or fails to pick it.'),
];
