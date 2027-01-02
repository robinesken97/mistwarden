// Added for Mistwarden on 2027-01-02.
// ============================================
// Undo of another class, species or background: the sheet from before the
// change as a whole. Nothing is merged or worked out from the library: what
// was changed since goes with it, and is named first (changedSince). Only
// what happens in play stays as it is now, and the inventory with the coins
// once one of the two was changed. Pure.
// ============================================

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { readFeatureEntries } from '@/utils/featureEntries';
import { sameValue } from '@/utils/reapplyEdits';
import { settleDerivedStats } from '@/utils/sheetMechanics';

type Sheet = FifthEditionCharacterData;

/** What each part of the sheet is called; `null` for what an undo leaves as it is now: play state, what was earned or cast, loot, and what the server alone writes. The inventory: gearStays. */
const PARTS: Record<keyof Sheet, string | null> = {
  conditions: null, exhaustionLevel: null, needsExhaustion: null, chaseExhaustion: null, daysWithoutFood: null, deathSaves: null, inspiration: null, currency: null,
  downtime: null, lastTravelDay: null, aheadDice: null, typedNames: null, experiencePoints: null, grantedDice: null, activeEffects: null, concentration: null,
  hp: 'Hit point maximum', hitDice: 'Hit Dice', hitDiceTreated: 'Hit Dice', hitDiceAction: 'Hit Dice', songOfRestHeard: 'Hit Dice',
  class: 'Class', classes: 'Class', level: 'Level', levelUps: 'Level', race: 'Race', background: 'Background',
  characterName: 'Name', playerName: 'Player name', alignment: 'Alignment', portraitUrl: 'Picture', themeColor: 'Theme color',
  stats: 'Ability scores', scoreParts: 'Ability scores', savingThrows: 'Saving throws', skills: 'Skills', customSkills: 'Skills', passivePerception: 'Skills', passivePerceptionBonus: 'Skills',
  proficiencyBonus: 'Proficiencies', proficiencies: 'Proficiencies', proficienciesAndLanguages: 'Proficiencies',
  armorClass: 'Armor Class', acMode: 'Armor Class', initiative: 'Initiative', initiativeBonus: 'Initiative', initiativeAdvantage: 'Initiative',
  speed: 'Speed', baseSpeed: 'Speed', speedMode: 'Speed', darkvisionFeet: 'Darkvision',
  featuresAndTraits: 'Features', additionalFeaturesAndTraits: 'Features', choices: 'Features', originPicks: 'Features', riderUses: 'Features', zeroHpSaves: 'Features', overchannelUsed: 'Features',
  fortuneDice: 'Features', foretoldRolls: 'Features', longRest: 'Last long rest',
  spellcasting: 'Spells', preparedMax: 'Spells', preparedMaxMode: 'Spells', slotsMode: 'Spells',
  attacks: 'Attacks', inventory: null, treasure: null,
  appearance: 'Appearance', personality: 'Personality', backstory: 'Backstory', alliesAndOrganizations: 'Allies and organizations',
};
const STAYS = (Object.keys(PARTS) as (keyof Sheet)[]).filter((key) => PARTS[key] === null && key !== 'inventory');
/** The pick that says what the class or background gave to start with. */
const ofGear = (pick: { id: string }) => pick.id.endsWith(':gear');

/** Whether the inventory and the coins stay as they are now: one of them was changed since `saved`, and nothing found, bought or identified is ever lost by an undo. */
export const gearStays = (now: Sheet, saved: Sheet): boolean => !sameValue(now.inventory ?? [], saved.inventory ?? []) || !sameValue(now.currency, saved.currency);

/** `sheet` with what an undo leaves as it is `now`. The attacks go with the inventory, whose rows they name by place. */
function withNow(sheet: Sheet, now: Sheet, gear: boolean): Sheet {
  const out = { ...sheet } as Record<string, unknown>;
  for (const key of [...STAYS, ...(gear ? ['inventory', 'attacks'] as const : [])]) { if (now[key] === undefined) delete out[key]; else out[key] = now[key]; }
  return out as unknown as Sheet;
}

/** The parts that are another now than in `then`, by name, for the question before they are lost; none where only what an undo leaves alone is. */
export function changedSince(now: Sheet, then: Sheet): string[] {
  // Armor Class and speed follow what is worn and what happens in play.
  const [is, was] = [now, withNow(then, now, gearStays(now, then))].map((sheet) => settleDerivedStats({ ...sheet, originPicks: (sheet.originPicks ?? []).filter((p) => !ofGear(p)) }));
  const keys = [...new Set([...Object.keys(was), ...Object.keys(is)])] as (keyof Sheet)[];
  return [...new Set(keys.flatMap((key) => {
    // The marks of conditions only the DM sees go with the conditions; a field from elsewhere has no name here.
    const part = (key as string) === 'hiddenConditions' ? null : key in PARTS ? PARTS[key] : 'Other notes';
    return part === null || (key === 'hp' ? is.hp?.maximum === was.hp?.maximum : sameValue(is[key], was[key])) ? [] : [part];
  }))];
}

/** The parts of PARTS that are lists, by their entries. */
const LISTS: Record<string, (sheet: Sheet) => { name: string }[]> = {
  Features: (sheet) => readFeatureEntries(sheet.featuresAndTraits),
  Spells: (sheet) => [...(sheet.spellcasting?.cantrips ?? []).map((name) => ({ name })), ...sheet.spellcasting?.spells ?? []],
  Attacks: (sheet) => sheet.attacks ?? [],
};

/** What is another in the parts that are lists: "Shield added". */
export function changedNames(now: Sheet, then: Sheet): Record<string, string[]> {
  return Object.fromEntries(Object.entries(LISTS).map(([part, list]) => {
    const [is, was] = [list(now), list(then)];
    return [part, [...new Set([...is, ...was].map((entry) => entry.name))].flatMap((name) => {
      const [here, there] = [is, was].map((entries) => entries.filter((entry) => entry.name === name));
      return sameValue(here, there) ? [] : [`${name} ${here.length > there.length ? 'added' : here.length < there.length ? 'removed' : 'changed'}`];
    })];
  }));
}

const missing = (hp: NonNullable<Sheet['hp']>) => hp.maximum - hp.current;

/** `before` as a whole, with what happened in play since `saved` (the sheet right after the change): as many hit points lost or healed, what STAYS, and the inventory where `gearStays`. */
export function wentBack(now: Sheet, saved: Sheet, before: Sheet): Sheet {
  const gear = gearStays(now, saved);
  const back = withNow(before, now, gear);
  // The first gear was traded and does not come back: a later row of the same name is no longer it.
  if (gear && before.originPicks && !sameValue(saved.inventory ?? [], before.inventory ?? [])) back.originPicks = before.originPicks.filter((p) => !ofGear(p) || saved.originPicks?.some((s) => s.id === p.id));
  if (before.hp && now.hp) {
    const { maximum, current } = before.hp;
    // Counted from the maximum, which a later change may have raised.
    const moved = missing(saved.hp ?? now.hp) - missing(now.hp);
    // At 0 is at 0, and nobody falls by an undo.
    back.hp = { ...now.hp, maximum, current: !moved ? current : now.hp.current <= 0 ? 0 : Math.min(maximum, Math.max(1, current + moved)) };
  }
  return back;
}

/** What the character is, by name: race, background, each class and its subclass. Not the levels, which may change on their own. */
const originNames = (sheet: Sheet): string[] => [
  `race:${sheet.race ?? ''}`, `background:${sheet.background ?? ''}`,
  ...(sheet.classes?.length ? sheet.classes : [{ name: sheet.class, subclass: undefined }]).flatMap((c) => [`class:${c.name}`, ...(c.subclass ? [`class:${c.name}:${c.subclass}`] : [])]),
];

/** Whether the server stored a try whose answer never came (`before` with the change is `sent`): the sheet of `now` has what the change brought, or, where it only took, lacks that. */
export function wasStored(now: Sheet, { before, sent }: { before: Sheet; sent: Sheet }): boolean {
  const [is, was, made] = [now, before, sent].map(originNames);
  const gained = made.filter((name) => !was.includes(name)), gone = was.filter((name) => !made.includes(name));
  return gained.length ? gained.some((name) => is.includes(name)) : gone.length > 0 && !gone.some((name) => is.includes(name));
}
