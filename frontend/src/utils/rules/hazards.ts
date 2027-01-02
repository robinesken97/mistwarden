// Added for Mistwarden on 2027-01-02.

/**
 * Natural hazards ready to place, as bodies for `area:add` without a position. SRD 5.1 has rules for none of them: the
 * names, the numbers and the words are ours, made of what a scene's areas can do, and the DM changes what does not fit.
 *
 * A hazard nobody sees before it is stepped on is a trigger, hidden from the players, as the sample traps are (srdTraps.ts):
 * it can be found, and it can hold what it catches. One that lies open is a plain area, which the players are sent. What the map does
 * not do by itself stands in `note`, for the DM.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/hazards.ts
 *   frontend/src/utils/rules/hazards.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * It imports only files that are duplicated the same way.
 * ---------------------------------------------------------------------------
 */

import type { AbilityKey, DamageType, EffectCondition } from './effects/model';

/** What a hazard is placed as: the fields of an area it sets, the others at their defaults. */
export interface HazardArea {
  kind: 'trigger' | 'area';
  shape: 'cube' | 'sphere';
  sizeFt: number;
  element: 'none' | 'acid' | 'cold' | 'poison';
  label: string;
  hiddenFromPlayers?: true;
  onceOnly?: boolean;
  detectDc?: number;
  difficultTerrain?: true;
  damage?: string;
  damageType?: DamageType;
  damageWhen?: 'enter' | 'moved';
  /** Of a trigger alone: an area's damage is halved by a success. */
  damageOnSave?: 'half' | 'none';
  burstFt?: number;
  saveAbility?: AbilityKey;
  saveDc?: number;
  condition?: EffectCondition;
  conditionLasts?: 'rounds' | 'save' | 'removed';
  conditionRounds?: number;
  conditionSave?: AbilityKey;
  escapeAbility?: AbilityKey;
  escapeDc?: number;
}

export interface HazardPreset {
  id: string;
  name: string;
  area: HazardArea;
  /** For the DM: what the fields do not hold. */
  note: string;
}

/** One that waits unseen. */
const hidden = (id: string, name: string, sizeFt: number, detectDc: number, rest: Partial<HazardArea>, note: string): HazardPreset =>
  ({ id, name, note, area: { kind: 'trigger', shape: 'cube', sizeFt, element: 'none', label: name, hiddenFromPlayers: true, onceOnly: false, detectDc, ...rest } });
/** One that lies open. */
const open = (id: string, name: string, sizeFt: number, rest: Partial<HazardArea>, note: string): HazardPreset =>
  ({ id, name, note, area: { kind: 'area', shape: 'cube', sizeFt, element: 'none', label: name, ...rest } });

export const HAZARDS: readonly HazardPreset[] = [
  hidden('dripping-slime', 'Dripping slime', 5, 12, {
    element: 'acid', saveAbility: 'dex', saveDc: 11, damage: '2d4', damageType: 'acid', damageOnSave: 'none',
  }, 'It sits on the ceiling and drops on whoever passes below. What it hits stays covered: deal the damage again at the end of each of its turns until somebody uses an action to scrape it off. Salt or any flame kills a patch.'),
  open('frost-mould', 'Frost mould', 10, {
    shape: 'sphere', element: 'cold', saveAbility: 'con', saveDc: 12, damage: '2d6', damageType: 'cold',
  }, 'A pale crust that drinks warmth, felt as a chill from 15 feet away. Lights carried through it gutter. Daylight or a bucket of brine kills it within a minute.'),
  hidden('choking-mould', 'Choking mould', 5, 13, {
    element: 'poison', burstFt: 10, saveAbility: 'con', saveDc: 13, damage: '1d8', damageType: 'poison', damageOnSave: 'none', condition: 'poisoned', conditionLasts: 'save', conditionSave: 'con',
  }, 'Touching it throws up a cloud of spores. Set it off by hand at every other creature in the burst. Who holds a wet cloth over the mouth has advantage on the save. Water poured over it first keeps the spores down.'),
  hidden('quicksand', 'Quicksand', 10, 13, {
    saveAbility: 'str', saveDc: 12, condition: 'restrained', conditionLasts: 'removed', escapeAbility: 'str', escapeDc: 12,
  }, 'It is stuck to the knees. Each time it fails to get free it sinks deeper, and after the third time it is under and out of breath. Help from firm ground with a rope or a pole gives advantage.'),
  hidden('thin-ice', 'Thin ice', 10, 12, {
    element: 'cold', saveAbility: 'dex', saveDc: 13, damage: '1d6', damageType: 'cold', damageOnSave: 'none',
  }, 'Skip it for a Tiny or Small creature, whom the ice bears, and for one that crawls. A failed save means the creature is in the water: use extreme cold on the scene, and Strength (Athletics) DC 12 to climb out. Afterwards the hole is open: remove the hazard there.'),
  open('thick-webs', 'Thick webs', 10, {
    difficultTerrain: true, saveAbility: 'dex', saveDc: 12, condition: 'restrained', conditionLasts: 'save', conditionSave: 'str',
  }, 'Sheets of old web across the passage. Fire burns a 5-foot square away in a round, with 1d6 fire damage to a creature caught in it. Any blade cuts a way through at the cost of an action for each square.'),
  open('razor-growth', 'Razor-sharp growth', 10, {
    difficultTerrain: true, damage: '1d4', damageType: 'slashing', damageWhen: 'moved',
  }, 'Creepers with edges like glass. The damage is for every 5 feet moved through it. Each square has Armor Class 11 and 15 hit points, and fire or a good axe clears it.'),
];
