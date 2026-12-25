// Added for Mistwarden on 2026-12-25.
/** The editor by keyboard alone: a switched skill counts as a change, and a refused row stays open while its name is typed. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { goTo } from './editorNav';

vi.mock('@/hooks/queries', () => ({
  useServerConfigQuery: () => ({ data: undefined }),
}));

const open = (over: Record<string, unknown> = {}) => {
  const onDirtyChange = vi.fn();
  render(<FifthEditionCharacterEditor character={fifthEditionCharacter(over)} onSave={vi.fn()} onCancel={vi.fn()} onDirtyChange={onDirtyChange} />);
  return onDirtyChange;
};

describe('the sheet editor by keyboard', () => {
  it('a skill switched with Space is an unsaved change', async () => {
    const user = userEvent.setup();
    const onDirtyChange = open();
    screen.getByRole('radio', { name: 'Skills' }).focus();
    await user.keyboard('[Space]');
    screen.getAllByRole('button', { name: /Stealth/ })[0].focus();
    await user.keyboard('[Space]');
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));
  });

  it('a row that was refused for its missing name stays open while the name is typed', async () => {
    const user = userEvent.setup();
    open({ inventory: [{ name: '', quantity: 1, weight: 3 }, { name: '', quantity: 1, weight: 4 }] });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    goTo(/Inventory/);
    const name = await screen.findByRole('textbox', { name: 'Name of item 1' });
    await user.click(name);
    await user.keyboard('Rope');
    expect(screen.getByRole('textbox', { name: 'Name of item 1' })).toHaveValue('Rope');
  });
});
