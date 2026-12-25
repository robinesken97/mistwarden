// Added for Mistwarden on 2026-12-25.
/**
 * Multiclassing (SRD 5.1) on the server, for every mix of classes and levels of helpers/classMixes.ts: the validator takes the sheet
 * the rules give, and what the server works out from it is what the rules say. frontend/src/utils/__tests__/multiclassRules.test.ts
 * holds the level-up to the same sheet, so the two sides agree through it. The rule files themselves are compared byte for byte
 * by the parity tests.
 */

import fs from 'fs';
import path from 'path';
import {
  CLASS_NAMES, MIX_SCORES, abilityOf, attacksOf, casterOf, classMixes, classNumbersOf, levelOf, mayTake, mixName, modifierOf, pactOf, preparedOf, proficiencyOf, seeded, sheetByRule, slotsOf,
  totalLevelOf, unarmoredOf, type Mix, type MixAbility,
} from '../../../__tests__/helpers/classMixes';
import { highestSlotLevel, readerClasses } from '../../../services/itemUse';
import { destroysUpTo } from '../../../services/turnUndead';
import { levelUpRefusal } from '../../../utils/levelUpRules';
import {
  fifthEditionArmorClassBreakdown, fifthEditionPreparedMax, fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, sheetClassLevel, sheetProficiencyBonus, slotEditionOf, spellSlotPools,
} from '../../../utils/rules/fifthEdition';
import { attacksPerActionOf, sheetModifiers } from '../../../utils/rules/effects';
import { castingClasses, withSpellAbility } from '../../../utils/rules/spellAbility';
import { TABLE_RULE_DEFAULTS, classMinimums } from '../../../utils/rules/tableRules';
import { classesOf } from '../../../utils/sheetClasses';
import { fifthEditionCharacterDataSchema } from '../fifthEdition.schema';

const MIXES = classMixes();
const each = (check: (mix: Mix, sheet: Record<string, unknown>) => void): void => {
  for (const mix of MIXES) {
    try { check(mix, sheetByRule(mix)); } catch (error) {
      if (error instanceof Error) error.message = `${mixName(mix)}: ${error.message}`;
      throw error;
    }
  }
};

it('reads the mixes the frontend reads', () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '../../../../..', file), 'utf8');
  expect(read('frontend/src/test/classMixes.ts')).toBe(read('backend/src/__tests__/helpers/classMixes.ts'));
});

it('takes the sheet of every mix as it is', () => each((_, sheet) => {
  const read = fifthEditionCharacterDataSchema.safeParse(sheet);
  expect(read.success ? [] : read.error.issues).toEqual([]);
  expect(read.data).toMatchObject(sheet);
}));

it('takes no level above 20', () => {
  const sheet = sheetByRule([{ name: 'Fighter', level: 20 }]);
  expect(fifthEditionCharacterDataSchema.safeParse({ ...sheet, level: 21 }).success).toBe(false);
});

it('reads the classes, the total level and the proficiency bonus', () => each((mix, sheet) => {
  expect(classesOf('FIFTH_EDITION', sheet)).toEqual({ classes: mix.map(({ name, level }) => ({ name, level })), level: totalLevelOf(mix) });
  expect(readerClasses(sheet)).toEqual(mix.map((c) => c.name));
  expect(sheetProficiencyBonus({ ...sheet, proficiencyBonus: undefined })).toBe(proficiencyOf(mix));
}));

it('works out the slots, the prepared maximum, attacks, Armor Class and Destroy Undead', () => each((mix, sheet) => {
  // The kinds as the library and the subclass name them; the rules decide from which level each counts.
  const kinds = mix.map((c) => ({ kind: c.subclass ? 'third' as const : casterOf({ ...c, level: 20 }), level: c.level }));
  expect(spellSlotPools(kinds, slotEditionOf(undefined))).toMatchObject({ slots: slotsOf(mix), pact: pactOf(mix) });
  expect(highestSlotLevel(sheet)).toBe(Math.max(slotsOf(mix).filter((n) => n > 0).length, pactOf(mix)?.level ?? 0));
  const prepared = mix.flatMap((c) => preparedOf(c) ?? []);
  expect(fifthEditionPreparedMax(sheet).computed?.total).toBe(prepared.length ? prepared.reduce((a, b) => a + b, 0) : undefined);
  expect(attacksPerActionOf(sheetModifiers(sheet), sheet)?.count ?? 1).toBe(attacksOf(mix));
  expect(fifthEditionArmorClassBreakdown(sheet).total).toBe(unarmoredOf(mix));
  expect(destroysUpTo(sheetClassLevel(sheet, 'cleric')) ?? 0).toBe(classNumbersOf(mix).destroyUndeadCr);
}));

it('casts each class\'s spell with its ability', () => each((mix, sheet) => {
  const casting = mix.filter((c) => abilityOf(c));
  expect(castingClasses(sheet).map((c) => [c.name, c.ability])).toEqual(casting.map((c) => [c.name, abilityOf(c)!.slice(0, 3)]));
  const rows = ((sheet.spellcasting as { spells?: Array<{ class: string }> } | undefined)?.spells ?? []);
  rows.forEach((row, i) => {
    const cast = withSpellAbility(sheet, row);
    const bonus = proficiencyOf(mix) + modifierOf(MIX_SCORES[abilityOf(casting[i])!]);
    expect([fifthEditionSpellSaveDC(cast), fifthEditionSpellAttackBonus(cast)]).toEqual([8 + bonus, bonus]);
  });
}));

it('refuses a new class below the minimums of any class, whether the sheet kept its classes or only its class line', () => {
  const random = seeded(4);
  const own = classMinimums([{ name: 'Tinker', progression: { multiclass: { minimums: { all: ['intelligence'] } } } }]);
  each((mix, sheet) => {
    const name = CLASS_NAMES.find((n) => !levelOf(mix, n));
    if (!name || totalLevelOf(mix) >= 20) return;
    const scores = Object.fromEntries(Object.keys(MIX_SCORES).map((a) => [a, 11 + Math.floor(random() * 6)])) as Record<MixAbility, number>;
    const stored = { ...sheet, stats: Object.fromEntries(Object.entries(scores).map(([a, score]) => [a, { score }])) };
    const level = totalLevelOf(mix) + 1;
    const next = { ...stored, level, classes: [...(sheet.classes as unknown[]), { name, level: 1 }], levelUps: [{ className: name, classLevel: 1, level, choices: { hp: 'average' } }] };
    const { classes: _classes, ...line } = stored as Record<string, unknown>;
    const allowed = mayTake(name, mix.map((c) => c.name), scores);
    for (const from of [stored, line]) expect(levelUpRefusal(TABLE_RULE_DEFAULTS, true, from, next, own)?.code ?? null).toBe(allowed ? null : 'MULTICLASS_MINIMUMS');
    expect(levelUpRefusal({ ...TABLE_RULE_DEFAULTS, multiclassMinimums: false }, true, stored, next, own)).toBeNull();
  });
});
