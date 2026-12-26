/**
 * The sheet lists the abilities, the saves and the skills in a
 * fixed order, whatever order a stored sheet holds them in, and shows
 * darkvision with the senses where the sheet has it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WideSheet from '@/test/wideSheet';
import { FIFTH_EDITION_SHEET, fifthEditionCharacter } from './fifthEditionFixture';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
  useCampaignItemsQuery: () => ({ data: undefined }),
  useCampaignSpellsQuery: () => ({ data: undefined }),
}));

const reversed = (record: unknown) => Object.fromEntries(Object.entries(record as object).reverse());

describe('the sheet\'s order and rolls', () => {
  const ABILITIES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'];
  const named = (role: string, name: RegExp) => screen.getAllByRole(role, { name }).map((el) => el.getAttribute('aria-label')!.split(' ')[0]);

  it('lists the abilities Str to Cha, and their saves', () => {
    render(<WideSheet character={fifthEditionCharacter({ savingThrows: reversed(FIFTH_EDITION_SHEET.savingThrows) })} />);
    expect(named('group', / check /)).toEqual(ABILITIES);
    expect(named('group', / saving throw /)).toEqual(ABILITIES);
  });

  it('rolls a saving throw by click or by Enter', async () => {
    const onRoll = vi.fn();
    render(<WideSheet character={fifthEditionCharacter()} onRoll={onRoll} />);
    expect(named('button', / saving throw /)).toEqual(ABILITIES);
    const saves = screen.getAllByRole('button', { name: / saving throw / });
    await userEvent.click(saves[0]);
    expect(onRoll).toHaveBeenLastCalledWith(expect.stringMatching(/^1d20[+-]\d+$/), 'Strength Save');
    saves[1].focus();
    await userEvent.keyboard('{Enter}');
    expect(onRoll).toHaveBeenLastCalledWith(expect.stringMatching(/^1d20[+-]\d+$/), 'Dexterity Save');
  });

  it('rolls initiative from the head, with the advantage the sheet gives', async () => {
    const onRoll = vi.fn();
    render(<WideSheet character={fifthEditionCharacter({ initiativeAdvantage: true })} onRoll={onRoll} />);
    await userEvent.click(screen.getByRole('button', { name: /^Initiative / }));
    expect(onRoll).toHaveBeenLastCalledWith('2d20kh1+0', 'Initiative (Advantage)');
  });

  it('lists the skills alphabetically', () => {
    render(<WideSheet character={fifthEditionCharacter({ skills: reversed(FIFTH_EDITION_SHEET.skills) })} />);
    const names = [...document.querySelectorAll('[data-skill-row]')].map((row) => row.querySelector('.flex-1')!.textContent);
    expect(names[0]).toBe('Acrobatics');
    expect(names).toEqual([...names].sort());
    expect(names).toHaveLength(18);
  });

  it('shows darkvision with the senses, with passive Insight and Investigation', () => {
    render(<WideSheet character={fifthEditionCharacter({ darkvisionFeet: 60 })} />);
    ['Darkvision 60 ft.', 'Perception 10', 'Insight 10', 'Investigation 10'].forEach((text) => expect(screen.getByText(text)).toBeInTheDocument());
  });

  it('leaves darkvision out without it', () => {
    render(<WideSheet character={fifthEditionCharacter({ darkvisionFeet: 0 })} />);
    expect(screen.queryByText(/Darkvision/i)).toBeNull();
  });
});
