/**
 * The "Manage rolls" window and the saved rolls behind it.
 *
 * Two things are pinned here.
 *
 * **The server decides what is a valid expression.** The client cannot tell a
 * rollable expression from one that only looks like dice — its own helpers are
 * character-set checks that accept `2d6+` and `dddd`. So a refusal has to be
 * shown as the server worded it, not swallowed or replaced with something
 * vaguer, or someone saves a button that fails every time they press it.
 *
 * **Order is the order of the buttons.** These are aimed at without looking, so
 * editing one must leave it exactly where it was.
 *
 * A saved roll may also keep a character and a purpose of its own, free text
 * shown as text.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SavedRollsWindow from '../SavedRollsWindow';
import { useDiceMacros } from '@/hooks/useDiceMacros';
import type { DiceMacro } from '@/types';
import { MAX_MACRO_CHARACTER_NAME_LENGTH, MAX_MACRO_PURPOSE_LENGTH } from '@/constants/diceLimits';

vi.mock('@/services/api', () => {
  const client = {
    listDiceMacros: vi.fn(),
    createDiceMacro: vi.fn(),
    updateDiceMacro: vi.fn(),
    deleteDiceMacro: vi.fn(),
  };
  return { api: client, default: client };
});

import api from '@/services/api';

const listDiceMacros = api.listDiceMacros as ReturnType<typeof vi.fn>;
const createDiceMacro = api.createDiceMacro as ReturnType<typeof vi.fn>;
const updateDiceMacro = api.updateDiceMacro as ReturnType<typeof vi.fn>;
const deleteDiceMacro = api.deleteDiceMacro as ReturnType<typeof vi.fn>;

const macro = (
  id: string,
  name: string,
  expression: string,
  own: Pick<DiceMacro, 'characterName' | 'purpose'> = { characterName: null, purpose: null }
): DiceMacro => ({
  id,
  userId: 'u1',
  campaignId: 'camp-1',
  name,
  expression,
  ...own,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

/** An axios-shaped rejection, which is what apiErrorMessage reads. */
const serverRefusal = (message: string) => ({
  isAxiosError: true,
  response: { data: { error: 'Validation Error', message } },
});

/** The window over the real list, as the log's foot holds it. */
function Harness({ initialExpression }: { initialExpression: string }) {
  const saved = useDiceMacros('camp-1');
  const { load } = saved;
  useEffect(() => void load(), [load]);
  return <SavedRollsWindow open onClose={vi.fn()} saved={saved} initialExpression={initialExpression} />;
}

const renderWindow = (initialExpression = '') => render(<Harness initialExpression={initialExpression} />);

const box = (label: 'Name' | 'Formula' | 'Character (optional)' | 'Purpose (optional)') => screen.getByLabelText(label);
const type = (label: Parameters<typeof box>[0], value: string) => fireEvent.change(box(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (roll: string, item: 'Edit' | 'Delete') => {
  press(`More for ${roll}`);
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const rows = () => screen.getAllByRole('listitem').map((row) => row.textContent);
const listed = () => waitFor(() => expect(listDiceMacros).toHaveBeenCalled());

beforeEach(() => {
  vi.clearAllMocks();
  listDiceMacros.mockResolvedValue({ macros: [] });
});

describe('SavedRollsWindow', () => {
  it('lists what you have already saved', async () => {
    listDiceMacros.mockResolvedValue({
      macros: [macro('m1', 'Stat roll', '4d6kh3'), macro('m2', 'Table rule', '2d6+3')],
    });

    renderWindow();

    expect(await screen.findByText('Stat roll')).toBeInTheDocument();
    expect(document.querySelector('[data-dice-term]')).toHaveTextContent('4d6kh3');
    expect(screen.getByText('Table rule')).toBeInTheDocument();
  });

  it('pre-fills the formula from the dice field, so it is not retyped', async () => {
    renderWindow(' 2d6+3 ');

    await listed();
    expect(box('Formula')).toHaveValue('2d6+3');
  });

  it('saves a new roll and lists it', async () => {
    createDiceMacro.mockResolvedValue({ macro: macro('m9', 'Random weather', '1d100') });

    renderWindow();
    await listed();

    type('Name', 'Random weather');
    type('Formula', '1d100');
    press('Add');

    await waitFor(() =>
      expect(createDiceMacro).toHaveBeenCalledWith('camp-1', { name: 'Random weather', expression: '1d100' })
    );
    expect(await screen.findByRole('button', { name: 'More for Random weather' })).toBeInTheDocument();
  });

  it('will not add without both a name and a formula', async () => {
    renderWindow();
    await listed();

    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();

    type('Name', 'Nameless');
    expect(add).toBeDisabled();

    type('Formula', '1d20');
    expect(add).toBeEnabled();
  });

  describe('a character and a purpose of its own', () => {
    it('are saved with a new roll, trimmed', async () => {
      createDiceMacro.mockResolvedValue({
        macro: macro('m9', 'Goblin', '1d20+4', { characterName: 'Hobgoblin', purpose: 'Longsword attack' }),
      });

      renderWindow();
      await listed();

      type('Name', 'Goblin');
      type('Formula', '1d20+4');
      type('Character (optional)', ' Hobgoblin ');
      type('Purpose (optional)', 'Longsword attack ');
      press('Add');

      await waitFor(() =>
        expect(createDiceMacro).toHaveBeenCalledWith('camp-1', {
          name: 'Goblin', expression: '1d20+4', characterName: 'Hobgoblin', purpose: 'Longsword attack',
        })
      );
      // The boxes empty for the next one.
      await waitFor(() => expect(box('Character (optional)')).toHaveValue(''));
      expect(box('Purpose (optional)')).toHaveValue('');
    });

    it('stop at the longest the server stores', async () => {
      renderWindow();
      await listed();

      expect(box('Character (optional)')).toHaveAttribute('maxLength', String(MAX_MACRO_CHARACTER_NAME_LENGTH));
      expect(box('Purpose (optional)')).toHaveAttribute('maxLength', String(MAX_MACRO_PURPOSE_LENGTH));
    });

    it('are listed beside the roll, as text', async () => {
      listDiceMacros.mockResolvedValue({
        macros: [macro('m1', 'Goblin', '1d20+4', { characterName: '<b>Hobgoblin</b>', purpose: 'Longsword attack' })],
      });

      const { baseElement } = renderWindow();

      expect(await screen.findByText('<b>Hobgoblin</b>')).toBeInTheDocument();
      expect(screen.getByText('Longsword attack')).toBeInTheDocument();
      expect(baseElement.querySelector('b')).toBeNull();
    });

    it('can be changed and cleared on an edit', async () => {
      listDiceMacros.mockResolvedValue({
        macros: [macro('m1', 'Goblin', '1d20+4', { characterName: 'Hobgoblin', purpose: 'Longsword attack' })],
      });
      updateDiceMacro.mockResolvedValue({
        macro: macro('m1', 'Goblin', '1d20+4', { characterName: 'Grik', purpose: null }),
      });

      renderWindow();
      expect(await screen.findByText('Goblin')).toBeInTheDocument();

      pick('Goblin', 'Edit');
      expect(box('Character (optional)')).toHaveValue('Hobgoblin');
      expect(box('Purpose (optional)')).toHaveValue('Longsword attack');
      type('Character (optional)', 'Grik');
      type('Purpose (optional)', '  ');
      press('Save');

      await waitFor(() =>
        expect(updateDiceMacro).toHaveBeenCalledWith('camp-1', 'm1', {
          name: 'Goblin', expression: '1d20+4', characterName: 'Grik', purpose: '',
        })
      );
      expect(await screen.findByText('Grik')).toBeInTheDocument();
      expect(screen.queryByText('Longsword attack')).toBeNull();
    });
  });

  describe('when the server refuses a formula', () => {
    it('shows the reason it gave and keeps what was typed', async () => {
      createDiceMacro.mockRejectedValue(serverRefusal('Too many dice. Maximum 100 per expression.'));

      renderWindow();
      await listed();

      type('Name', 'Greedy');
      type('Formula', '101d20');
      press('Add');

      expect(await screen.findByRole('alert')).toHaveTextContent(/maximum 100 per expression/i);
      expect(box('Formula')).toHaveValue('101d20');
      expect(box('Name')).toHaveValue('Greedy');
    });
  });

  describe('editing', () => {
    beforeEach(() => {
      listDiceMacros.mockResolvedValue({
        macros: [macro('m1', 'First', '1d20'), macro('m2', 'Second', '2d6'), macro('m3', 'Third', '3d8')],
      });
    });

    it('leaves an edited roll exactly where it was', async () => {
      updateDiceMacro.mockResolvedValue({ macro: macro('m1', 'First edited', '1d20') });

      renderWindow();
      expect(await screen.findByText('First')).toBeInTheDocument();

      pick('First', 'Edit');
      type('Name', 'First edited');
      press('Save');

      // Position is the contract — these are buttons people aim at blind.
      expect(await screen.findByText('First edited')).toBeInTheDocument();
      expect(rows()).toEqual([
        expect.stringContaining('First edited'), expect.stringContaining('Second'), expect.stringContaining('Third'),
      ]);
    });

    it('can be cancelled without saving', async () => {
      renderWindow();
      expect(await screen.findByText('Second')).toBeInTheDocument();

      pick('Second', 'Edit');
      type('Name', 'Discarded');
      press('Cancel');

      expect(updateDiceMacro).not.toHaveBeenCalled();
      expect(screen.getByText('Second')).toBeInTheDocument();
      expect(box('Name')).toHaveValue('');
    });

    it('refuses to store an edit the server rejects, and says why', async () => {
      updateDiceMacro.mockRejectedValue(serverRefusal('Invalid expression'));

      renderWindow();
      expect(await screen.findByText('First')).toBeInTheDocument();

      pick('First', 'Edit');
      type('Formula', '2d6+');
      press('Save');

      expect(await screen.findByRole('alert')).toHaveTextContent(/invalid expression/i);
    });
  });

  describe('deleting', () => {
    beforeEach(() => {
      listDiceMacros.mockResolvedValue({ macros: [macro('m1', 'Doomed', '1d20')] });
    });

    it('asks before deleting', async () => {
      renderWindow();
      expect(await screen.findByText('Doomed')).toBeInTheDocument();

      pick('Doomed', 'Delete');

      expect(await screen.findByText('Delete saved roll')).toBeInTheDocument();
      expect(deleteDiceMacro).not.toHaveBeenCalled();
    });

    it('deletes once confirmed and drops it from the list', async () => {
      deleteDiceMacro.mockResolvedValue({ message: 'Macro deleted' });

      renderWindow();
      expect(await screen.findByText('Doomed')).toBeInTheDocument();

      pick('Doomed', 'Delete');
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

      await waitFor(() => expect(deleteDiceMacro).toHaveBeenCalledWith('camp-1', 'm1'));
      await waitFor(() => expect(screen.queryByText('Doomed')).toBeNull());
    });
  });

  it('reports a failure to load rather than showing an empty list as if it were true', async () => {
    listDiceMacros.mockRejectedValue(serverRefusal('nope'));
    renderWindow();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
