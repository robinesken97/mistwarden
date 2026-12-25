// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import table from './fixtures/spellAbility.json';
import { fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC } from '../rules/fifthEdition';
import { sheetSpellAbility, withSpellAbility, type AbilitySpell } from '../rules/spellAbility';

/** The table's stats and sheets; the server reads the same file (backend utils/rules/__tests__/spellAbility.test.ts). */
const sheetOf = (key: string, spells: unknown[]) => {
  const { classes, casting } = table.sheets[key as keyof typeof table.sheets];
  const stats = { strength: { score: 10 }, intelligence: { score: 18 }, wisdom: { score: 14 }, charisma: { score: 12 } };
  return { level: 6, class: classes.map((c) => c.name).join(' / '), classes, stats, spellcasting: { ...casting, spells } };
};

describe('the ability a spell is cast with, as the sheet shows it', () => {
  it.each(table.cases)('$name', ({ sheet: key, spell, ability, dc, attack }) => {
    const id = (spell as { librarySpellId?: string }).librarySpellId;
    const sheet = withSpellAbility(sheetOf(key, [spell]), spell as AbilitySpell, id ? table.library[id as keyof typeof table.library] : undefined);
    expect([sheetSpellAbility(sheet), fifthEditionSpellSaveDC(sheet), fifthEditionSpellAttackBonus(sheet)]).toEqual([ability, dc, attack]);
  });
});
