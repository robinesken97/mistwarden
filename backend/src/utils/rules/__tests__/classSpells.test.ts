// Added for Mistwarden on 2027-01-02.
/** rules/classSpells.ts is one file on both sides; its rules are tested in frontend/src/utils/__tests__/classSpells.test.ts. Here: what the server stores and refuses. */
import fs from 'fs';
import path from 'path';
import { fifthEditionCharacterDataSchema } from '../../../validators/game-systems/fifthEdition.schema';
import { getBlankCharacterTemplate } from '../../../validators/game-systems';
import { GameSystem } from '@prisma/client';
import { onlyPrepared, prepareSpell, unpreparedOfList } from '../classSpells';
import { ritualCastable } from '../effects/castingOptions';

const root = path.resolve(__dirname, '../../../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

it('is the same file on the server and the client', () => {
  expect(read('frontend/src/utils/rules/classSpells.ts')).toBe(read('backend/src/utils/rules/classSpells.ts'));
});

const sheet = (classes: Array<{ name: string; level: number }>, spells: unknown[] = []) => ({ level: 3, classes, stats: { wisdom: { score: 16 }, intelligence: { score: 16 } }, spellcasting: { spells } });
const DETECT = { name: 'Detect Magic', level: 1, spell: { id: '7f0c6d5e-1f6e-4a52-9a1c-3f2b8f6f2f10', name: 'Detect Magic', level: 1, ritual: true, concentration: true, classes: ['Cleric', 'Wizard'], updatedAt: '2027-01-01T00:00:00.000Z' } };

it('a row preparing wrote is stored whole, and is still known for one', () => {
  const blank = { ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as unknown as Record<string, unknown>), characterName: 'Edda', classes: [{ name: 'Cleric', level: 1 }] };
  const on = prepareSpell(blank, { name: 'Cleric', way: 'list' }, DETECT, true) as unknown as { spellcasting: { spells: unknown[] } };
  const stored = fifthEditionCharacterDataSchema.parse(on) as unknown as typeof on;
  expect(stored.spellcasting.spells).toEqual(on.spellcasting.spells);
  expect(onlyPrepared(stored.spellcasting.spells[0])).toBe(true);
});

it('a ritual goes by the class\'s rule: prepared for a cleric, in the book for a wizard', () => {
  const on = prepareSpell(sheet([{ name: 'Cleric', level: 3 }]), { name: 'Cleric', way: 'list' }, DETECT, true);
  const [row] = on.spellcasting.spells as Array<Parameters<typeof ritualCastable>[1]>;
  expect(ritualCastable(on, row)).toBe(true);
  expect(ritualCastable(on, { ...row, prepared: false })).toBe(false);
  const asked = { name: 'Detect Magic', level: 1, classes: ['Cleric', 'Wizard'] };
  const book = (spells: unknown[]) => sheet([{ name: 'Wizard', level: 3 }], spells);
  expect(unpreparedOfList(book([]), asked, { ritual: true })).toBe(true);
  // Cast with a slot, a wizard's spell without a row is the table's to judge, as it was.
  expect(unpreparedOfList(book([]), asked)).toBe(false);
  expect(unpreparedOfList(book([{ name: 'Detect Magic', level: 1, prepared: false, ritual: true, concentration: true }]), asked, { ritual: true })).toBe(false);
});
