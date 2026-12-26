// Added for Mistwarden on 2026-12-18.
/**
 * sheetForm.ts: what the 5E sheet shows while the character is in a form (Wild Shape, Polymorph).
 *
 * The server keeps the form on the sheet (`hp.form`, types/game-systems/fifthEdition.ts) and works its values out (`FormView`,
 * rules/transform.ts formView). The sheet then shows the form's stat block: `formStatBlock` puts those values into the creature's
 * printed block, `withForm` into the sheet's own data, so the sheet's checks, saves and skills roll the same numbers with their
 * breakdown. Without a form nothing here applies and the sheet draws as before.
 */

import type { Character, NpcStatBlock } from '@/types';
import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { Ability, FormView } from '@/utils/rules/transform';
import { FIFTH_EDITION_SKILLS, formAbility, proficiencyBonusForCR, sheetProficiencyBonus } from '@/utils/rules/fifthEdition';
import { formInitiativeSheet } from '@/utils/rules/initiative';

export interface SheetForm extends Pick<FormView, 'abilities' | 'ac' | 'speeds' | 'saves' | 'skills'>, Partial<Pick<FormView, 'acTerms'>> {
  /** The creature's stat block as printed: what it has beside the values worked out (armor, speed, senses, traits, actions). */
  printed: NpcStatBlock;
  /** The form's attacks (its actions that roll to hit), as sheet rows. */
  attacks: FifthEditionAttack[];
  /** The creature's picture. */
  picture?: string | null;
  /** The character's own save and skill proficiencies count beside the form's (Wild Shape), or not (the spells). */
  keepsProficiencies: boolean;
  /** The time left, as the effect's row says it ("112 min"); absent for a form with no clock. */
  timeLeft?: string;
  /** Ends the form. Absent where the viewer may not (a reader). */
  onRevert?: () => void;
}

/** The form a character is in. Without a campaign there is no table to meet or end it: a form an older leaving left behind counts for nothing. */
export const heldForm = ({ campaignId, data }: Pick<Character, 'campaignId' | 'data'>) => (campaignId ? (data as FifthEditionCharacterData).hp?.form : undefined);

const SHEET_ABILITY: Record<Ability, keyof FifthEditionCharacterData['stats']> = {
  str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma',
};
const ABILITIES = Object.keys(SHEET_ABILITY) as Ability[];

/** The bonuses `rows` gives a proficiency, by key: what a stat block lists. */
const listed = (rows: Record<string, { bonus: number; proficient: boolean }>) =>
  Object.fromEntries(Object.entries(rows).filter(([, r]) => r.proficient).map(([key, r]) => [key, r.bonus]));

/** The creature's stat block with the values of this form: the kept scores, the higher save and skill bonuses, the passive Perception they give. No hit points: the sheet shows the form's own. */
export function formStatBlock({ printed, abilities, ac, saves, skills }: SheetForm): NpcStatBlock {
  return {
    ...printed,
    ac: ac ?? printed.ac,
    hpMax: undefined,
    hitDice: undefined,
    abilities: Object.fromEntries(ABILITIES.map((a) => [a, abilities[a].score])) as NpcStatBlock['abilities'],
    savingThrows: listed(saves),
    skills: listed(skills),
    proficiencies: undefined,
    senses: printed.senses?.replace(/(passive Perception) \d+/i, `$1 ${10 + skills.perception.bonus}`),
  };
}

/** The sheet's data as the form reads it: its scores, attacks, saves, skills and initiative, and its proficiency bonus where the character's own does not stay. Everything else is the character's own. */
export function withForm(data: FifthEditionCharacterData, { abilities, saves, skills, attacks, keepsProficiencies, printed }: SheetForm): FifthEditionCharacterData {
  const stats = { ...data.stats };
  for (const a of ABILITIES) stats[SHEET_ABILITY[a]] = formAbility(abilities[a].score);
  // The proficiency is the character's where it gives the total; what the creature's printed bonus has over that is the "Other" of the breakdown.
  const proficiency = sheetProficiencyBonus(data);
  const entry = (own: { proficient?: boolean; expertise?: boolean } | undefined, modifier: number, total: number) => {
    const times = !keepsProficiencies || !own?.proficient ? 0 : own.expertise ? 2 : 1;
    const kept = modifier + times * proficiency;
    return kept >= total ? { proficient: times > 0, expertise: times > 1, otherBonus: 0 } : { proficient: false, expertise: false, otherBonus: total - modifier };
  };
  return formInitiativeSheet({
    ...data,
    stats,
    attacks,
    ...(!keepsProficiencies && { proficiencyBonus: proficiencyBonusForCR(printed.challengeRating) }),
    // Tool checks and homebrew are the character's own proficiencies: they stay where the form keeps them, on its scores.
    customSkills: keepsProficiencies ? data.customSkills : [],
    savingThrows: Object.fromEntries(ABILITIES.map((a) => [SHEET_ABILITY[a], entry(data.savingThrows?.[SHEET_ABILITY[a]], abilities[a].modifier, saves[a].bonus)])),
    skills: Object.fromEntries(FIFTH_EDITION_SKILLS.map(({ key, ability }) => [key, entry(data.skills?.[key as keyof NonNullable<typeof data.skills>], abilities[ability].modifier, skills[key].bonus)])),
  } as unknown as FifthEditionCharacterData, abilities.dex.score);
}
