/**
 * The Overview lists the abilities with their saves and the skills in a
 * fixed order, whatever order a stored sheet holds them in, and shows
 * darkvision with the senses where the sheet has it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { FIFTH_EDITION_SHEET, fifthEditionCharacter } from './fifthEditionFixture';

const reversed = (record: unknown) => Object.fromEntries(Object.entries(record as object).reverse());

describe('the Overview', () => {
  it('lists the abilities Str to Cha, each with its save under it', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ savingThrows: reversed(FIFTH_EDITION_SHEET.savingThrows) })} />);
    const abilities = screen.getAllByText(/^(STR|DEX|CON|INT|WIS|CHA)$/).map((label) => label.textContent);
    expect(abilities).toEqual(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
    const saves = screen.getAllByRole('group', { name: / Save / }).map((pill) => pill.getAttribute('aria-label')!.split(' ')[0]);
    expect(saves).toEqual(['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']);
    // The save sits in its ability's column.
    expect(screen.getByText('DEX').closest('.flex-col.gap-2\\.5')).toContainElement(screen.getByRole('group', { name: /^Dexterity Save/ }));
  });

  it('rolls a saving throw from its pill, by click or by Enter', async () => {
    const onRoll = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter()} onRoll={onRoll} />);
    const pills = screen.getAllByRole('button', { name: /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Save [+-]\d/ });
    expect(pills.map((pill) => pill.getAttribute('aria-label')!.split(' ')[0])).toEqual(['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']);
    await userEvent.click(pills[0]);
    expect(onRoll).toHaveBeenLastCalledWith(expect.stringMatching(/^1d20[+-]\d+$/), 'Strength Save');
    pills[1].focus();
    await userEvent.keyboard('{Enter}');
    expect(onRoll).toHaveBeenLastCalledWith(expect.stringMatching(/^1d20[+-]\d+$/), 'Dexterity Save');
  });

  it('rolls initiative from its tile, with the advantage the sheet gives', async () => {
    const onRoll = vi.fn();
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ initiativeAdvantage: true })} onRoll={onRoll} />);
    await userEvent.click(screen.getByText('Initiative').closest('button')!);
    expect(onRoll).toHaveBeenLastCalledWith('2d20kh1+0', 'Initiative (Advantage)');
  });

  it('lists the skills alphabetically, down one column and then the next', () => {
    const { container } = render(<FifthEditionCharacterView character={fifthEditionCharacter({ skills: reversed(FIFTH_EDITION_SHEET.skills) })} />);
    const names = [...container.querySelectorAll('[data-skill-row]')]
      .map((row) => row.children[1]?.textContent ?? '')
      .filter(Boolean);
    expect(names[0]).toBe('Acrobatics');
    expect(names).toEqual([...names].sort());
    expect(names).toHaveLength(18);
    expect(container.querySelector('[data-skill-row]')!.parentElement).toHaveClass('columns-1', '@min-[28rem]:columns-2');
  });

  it('shows darkvision with the senses, with passive Insight and Investigation', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ darkvisionFeet: 60 })} />);
    expect(screen.getByText('Senses').parentElement!.textContent).toBe('Senses darkvision 60 ft., passive Perception 10, passive Insight 10, passive Investigation 10');
  });

  it('leaves darkvision out without it', () => {
    render(<FifthEditionCharacterView character={fifthEditionCharacter({ darkvisionFeet: 0 })} />);
    expect(screen.queryByText(/Darkvision/i)).toBeNull();
    expect(screen.getByText('Senses').parentElement!.textContent).not.toContain('darkvision');
  });
});
