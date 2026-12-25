/**
 * Pact slots kept apart (spellcasting.pactSlots) reach every reader that used
 * to see them inside the level counts: the print sheet and the PDF form.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { PrintSheet } from '../print/PrintSheet';
import { sheetFormValues } from '@/utils/sheetForm/sheetFormFields';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { fifthEditionCharacter } from './fifthEditionFixture';

const spellcasting = { ability: 'charisma', spells: [], slots: { '1': { total: 4, expended: 1 }, '3': { total: 2, expended: 0 } }, pactSlots: { total: 2, expended: 1, level: 3 } };
const warlock = () => fifthEditionCharacter({ class: 'Warlock', level: 5, classes: [{ name: 'Warlock', level: 5 }], spellcasting });

describe('pact slots in the readers that do not draw the slot strip', () => {
  it('the print sheet lists them after the levels, with their level', () => {
    const { container } = render(<PrintSheet character={warlock()} />);
    // Circles to fill in by hand, one a slot, named for a screen reader.
    for (const [level, total] of [['1st', 4], ['3rd', 2], ['Pact (3)', 2]] as const) expect(container.querySelector(`[aria-label="${total} ${level} level slots"]`)!.children).toHaveLength(total);
  });

  it('the PDF form counts them in their level\'s box', () => {
    const values = sheetFormValues(warlock().data as FifthEditionCharacterData);
    expect(values.text['SlotsTotal 21']).toBe('4');
    expect(values.text['SlotsRemaining 21']).toBe('1');
    expect(values.text['SlotsTotal 19']).toBe('4');
  });
});
