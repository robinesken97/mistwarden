// Added for Mistwarden on 2026-12-18.
/**
 * sheetForm.ts: what the 5E sheet shows while the character is in a form (Wild Shape, Polymorph).
 *
 * The server keeps the form on the sheet (`hp.form`, types/game-systems/fifthEdition.ts); the form's values come from its creature.
 * `SheetForm` is the part of the creature's view the sheet reads: its field names are those of `FormView` in rules/transform.ts
 * (backend PR "Transformation, server logic"), so that view fits it as it is; `attacks` is the form's actions as sheet attack rows.
 * Without a form nothing here applies and the sheet draws as before.
 */

import type { FifthEditionAttack, FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

export type FormAbility = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';

export interface SheetForm {
  abilities: Record<FormAbility, { score: number; modifier: number; from: 'form' | 'own' }>;
  ac: number | null;
  speeds: { walk: number | null; fly: number | null; swim: number | null; climb: number | null; burrow: number | null };
  /** The form's attacks (its actions that roll to hit or deal damage), as sheet rows. */
  attacks: FifthEditionAttack[];
  /** The character's own save and skill proficiencies count beside the form's (Wild Shape), or not (the spells). */
  keepsProficiencies: boolean;
  /** The form creature's proficiency bonus (by its challenge rating). Polymorph replaces all game statistics, the bonus too; Wild Shape keeps the character's own (SRD 5.1). */
  proficiencyBonus?: number;
  /** The time left, as the effect's row says it ("112 min"); absent for a form with no clock. */
  timeLeft?: string;
  /** Ends the form. Absent where the viewer may not (a reader). */
  onRevert?: () => void;
}

const SHEET_ABILITY: Record<FormAbility, keyof FifthEditionCharacterData['stats']> = {
  str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma',
};
export const FORM_ABILITIES = Object.keys(SHEET_ABILITY) as FormAbility[];
export const sheetAbilityOf = (key: FormAbility) => SHEET_ABILITY[key];

/** The sheet's data as the form reads it: its ability scores and attacks, and the proficiencies the rule drops. Everything else is the character's own. */
export function withForm(data: FifthEditionCharacterData, form: SheetForm): FifthEditionCharacterData {
  const stats = { ...data.stats };
  for (const key of FORM_ABILITIES) stats[SHEET_ABILITY[key]] = { score: form.abilities[key].score, modifier: form.abilities[key].modifier };
  const dropped = form.keepsProficiencies ? {} : {
    savingThrows: data.savingThrows && Object.fromEntries(Object.entries(data.savingThrows).map(([k, v]) => [k, { ...v, proficient: false }])),
    skills: data.skills && Object.fromEntries(Object.entries(data.skills).map(([k, v]) => [k, { ...v, proficient: false, expertise: false }])),
  };
  // Polymorph: the creature's proficiency bonus stands for the character's in every roll the sheet works out.
  const bonus = !form.keepsProficiencies && form.proficiencyBonus !== undefined ? { proficiencyBonus: form.proficiencyBonus } : {};
  return { ...data, stats, attacks: form.attacks, ...dropped, ...bonus } as FifthEditionCharacterData;
}
