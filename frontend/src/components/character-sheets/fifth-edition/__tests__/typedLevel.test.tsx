// Added for Mistwarden on 2027-01-02.
/**
 * A level, class or Constitution typed into a 5E sheet without the builder: the hit point maximum and the Hit Dice go
 * along while nobody typed them (utils/sheetDefaults.ts followed). The boxes commit with every key, so "1" on the way to
 * "10" is a level too, and nothing may be lost over it.
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import type { CharacterData } from '../../../../types';
import { FIFTH_EDITION_SHEET, fifthEditionCharacter } from './fifthEditionFixture';
import { goTo } from './editorNav';

const read = vi.hoisted(() => ({ library: {} as object }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/hooks/useSheetLibrary', () => ({ useSheetLibrary: () => read.library }));
const FIGHTER = { id: 'f', name: 'Fighter', source: 'srd', progression: { hitDie: 10, subclasses: [], featuresByLevel: {} } };

const con = (score: number) => ({ ...(FIFTH_EDITION_SHEET.stats as object), constitution: { score, modifier: Math.floor((score - 10) / 2) } });
const pool = (maximum: number, remaining = maximum, die = 'd10') => [{ class: 'Fighter', die, maximum, remaining }];
const hp = (maximum: number, current = maximum) => ({ maximum, current, temporary: 0 });

function edit(sheet: object) {
  const onSave = vi.fn<(data: CharacterData) => Promise<void>>().mockResolvedValue(undefined);
  const editor = () => (
    <FifthEditionCharacterEditor onSave={onSave} onCancel={vi.fn()} character={character} />
  );
  const character = fifthEditionCharacter({
    class: 'Fighter', classes: undefined, level: 1, proficiencyBonus: 2, levelUps: undefined, featuresAndTraits: [], stats: con(16), hp: hp(13), hitDice: pool(1), ...sheet,
  });
  const { rerender } = render(editor());
  return {
    again: () => rerender(editor()),
    saved: async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(onSave).toHaveBeenCalled());
      return onSave.mock.calls[0][0] as unknown as { hp: object; hitDice: object[] };
    },
  };
}
const type = (section: string, label: string, ...keys: string[]) => {
  goTo(section);
  for (const value of keys) fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const level = (...keys: string[]) => type('Character', 'Level', ...keys);

beforeEach(() => { read.library = {}; });

describe('a level typed by hand', () => {
  it('gives the hit points and Hit Dice of that level', async () => {
    const sheet = edit({});
    level('5');
    // 13, then four times 6 + 3.
    expect(await sheet.saved()).toMatchObject({ hp: hp(49), hitDice: pool(5) });
  });

  it('leaves a maximum somebody typed', async () => {
    const sheet = edit({ hp: hp(20) });
    level('1', '10');
    expect(await sheet.saved()).toMatchObject({ hp: hp(20), hitDice: pool(10) });
  });

  // 13 + 8 times 9 is 85 at level 9, 94 at 10.
  const hurt = { level: 9, proficiencyBonus: 4, hp: hp(85, 40), hitDice: pool(9, 2) };

  it('keeps the wounds and the spent dice of a hurt character, over the "1" on the way to "10"', async () => {
    const sheet = edit(hurt);
    level('1', '10');
    expect(await sheet.saved()).toMatchObject({ hp: hp(94, 40), hitDice: pool(10, 3) });
  });

  it('gives the old numbers back with the old level', async () => {
    const sheet = edit(hurt);
    level('1', '10', '1', '9');
    expect(await sheet.saved()).toMatchObject({ hp: hp(85, 40), hitDice: pool(9, 2) });
  });
});

it('a Constitution typed by hand keeps the wounds, over the "1" on the way to "16"', async () => {
  const sheet = edit({ level: 9, proficiencyBonus: 4, stats: con(14), hp: hp(76, 40), hitDice: pool(9, 2) });
  type('Stats', 'Constitution score', '1', '16');
  expect(await sheet.saved()).toMatchObject({ hp: hp(85, 40), hitDice: pool(9, 2) });
});

it("changes nothing when the library comes late, a die of the table's own included", async () => {
  const sheet = edit({ hp: hp(15), hitDice: pool(1, 1, 'd12') });
  read.library = { classes: [FIGHTER] };
  sheet.again();
  expect(await sheet.saved()).toMatchObject({ hp: hp(15), hitDice: pool(1, 1, 'd12') });
});

it("says what a typed level does on this sheet", () => {
  edit({});
  goTo('Character');
  expect(screen.getByLabelText('Level')).toHaveAccessibleDescription('A new level here changes the proficiency bonus, and hit points and Hit Dice nobody typed. Level up does the rest.');
});

it('sends a sheet the builder made to Level up', () => {
  edit({ classes: [{ name: 'Fighter', level: 1 }] });
  goTo('Character');
  expect(screen.getByLabelText('Level')).toHaveAccessibleDescription('A new level here changes only the proficiency bonus. Level up does the rest.');
});
