// Added for Mistwarden on 2027-01-02.
// ============================================
// Undo of another class, species or background: the sheet from before the
// change as a whole. Nothing is merged or worked out from the library: what
// was changed since goes with it, and is named first (changedSince). Only
// what happens in play stays as it is now. Pure.
// ============================================

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { sameValue } from '@/utils/reapplyEdits';

type Sheet = FifthEditionCharacterData;

/** What each part of the sheet is called; `null` for what an undo leaves as it is now: play state, coins, and what the server alone writes. */
const PARTS: Record<keyof Sheet, string | null> = {
  conditions: null, exhaustionLevel: null, needsExhaustion: null, chaseExhaustion: null, daysWithoutFood: null, deathSaves: null, inspiration: null, currency: null,
  downtime: null, lastTravelDay: null, aheadDice: null,
  hp: 'Hit point maximum', hitDice: 'Hit Dice', hitDiceTreated: 'Hit Dice', hitDiceAction: 'Hit Dice', songOfRestHeard: 'Hit Dice',
  class: 'Class', classes: 'Class', level: 'Level', levelUps: 'Level', experiencePoints: 'Experience points', race: 'Race', background: 'Background',
  characterName: 'Name', playerName: 'Player name', alignment: 'Alignment', portraitUrl: 'Picture', themeColor: 'Theme color',
  stats: 'Ability scores', scoreParts: 'Ability scores', savingThrows: 'Saving throws', skills: 'Skills', customSkills: 'Skills', passivePerception: 'Skills', passivePerceptionBonus: 'Skills',
  proficiencyBonus: 'Proficiencies', proficiencies: 'Proficiencies', proficienciesAndLanguages: 'Proficiencies', typedNames: 'Proficiencies',
  armorClass: 'Armor Class', acMode: 'Armor Class', initiative: 'Initiative', initiativeBonus: 'Initiative', initiativeAdvantage: 'Initiative',
  speed: 'Speed', baseSpeed: 'Speed', speedMode: 'Speed', darkvisionFeet: 'Darkvision',
  featuresAndTraits: 'Features', additionalFeaturesAndTraits: 'Features', choices: 'Features', originPicks: 'Features', riderUses: 'Features', zeroHpSaves: 'Features', overchannelUsed: 'Features',
  fortuneDice: 'Features', foretoldRolls: 'Features', grantedDice: 'Dice from others', activeEffects: 'Effects', longRest: 'Last long rest',
  spellcasting: 'Spells', preparedMax: 'Spells', preparedMaxMode: 'Spells', slotsMode: 'Spells', concentration: 'Concentration',
  attacks: 'Attacks', inventory: 'Inventory', treasure: 'Treasure',
  appearance: 'Appearance', personality: 'Personality', backstory: 'Backstory', alliesAndOrganizations: 'Allies and organizations',
};
const STAYS = (Object.keys(PARTS) as (keyof Sheet)[]).filter((key) => PARTS[key] === null);

/** The parts that are another now than in `then`, by name, for the question before they are lost; none where only what an undo leaves alone is. */
export function changedSince(now: Sheet, then: Sheet): string[] {
  const keys = [...new Set([...Object.keys(then), ...Object.keys(now)])] as (keyof Sheet)[];
  return [...new Set(keys.flatMap((key) => {
    // The marks of conditions only the DM sees go with the conditions; a field from elsewhere has no name here.
    const part = (key as string) === 'hiddenConditions' ? null : key in PARTS ? PARTS[key] : 'Other notes';
    const [is, was] = key === 'hp' ? [now.hp?.maximum, then.hp?.maximum] : [now[key], then[key]];
    return part === null || sameValue(is, was) ? [] : [part];
  }))];
}

const missing = (hp: NonNullable<Sheet['hp']>) => hp.maximum - hp.current;

/** `before` as a whole, with what happened in play since `saved` (the sheet right after the change): as many hit points lost or healed, and what STAYS. */
export function wentBack(now: Sheet, saved: Sheet, before: Sheet): Sheet {
  const back = { ...before } as Record<string, unknown>;
  for (const key of STAYS) { if (now[key] === undefined) delete back[key]; else back[key] = now[key]; }
  if (before.hp && now.hp) {
    const { maximum, current } = before.hp;
    // Counted from the maximum, which a later change may have raised.
    const moved = missing(saved.hp ?? now.hp) - missing(now.hp);
    // At 0 is at 0, and nobody falls by an undo.
    back.hp = { ...now.hp, maximum, current: !moved ? current : now.hp.current <= 0 ? 0 : Math.min(maximum, Math.max(1, current + moved)) };
  }
  return back as unknown as Sheet;
}
