/**
 * A submenu of a popover stands in the menu's place, not beside it, under a row
 * back that returns the focus to the command it was opened from.
 */

import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ScenesMenu from '../ScenesMenu';

it('shows a submenu\'s choices instead of the rows, and goes back', () => {
  const run = vi.fn();
  render(
    <ScenesMenu
      label="Card"
      items={[
        { kind: 'command', id: 'move', label: 'Move to folder', children: [{ id: 'a', label: 'Act I', run }] },
        { kind: 'command', id: 'edit', label: 'Edit', run: vi.fn() },
      ]}
    >
      More
    </ScenesMenu>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder' }));

  expect(screen.getAllByRole('menu')).toHaveLength(1);
  expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
  expect(screen.getByRole('menuitem', { name: 'Act I' })).toHaveFocus();

  fireEvent.click(screen.getByRole('menuitem', { name: 'Back' }));
  expect(screen.getByRole('menuitem', { name: 'Move to folder' })).toHaveFocus();

  fireEvent.click(screen.getByRole('menuitem', { name: 'Move to folder' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Act I' }));
  expect(run).toHaveBeenCalled();
});
