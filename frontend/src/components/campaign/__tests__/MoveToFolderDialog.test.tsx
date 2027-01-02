import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MoveToFolderDialog from '../MoveToFolderDialog';

it('asks before a typed folder is lost, and Discard closes the window', async () => {
  const onClose = vi.fn();
  render(<MoveToFolderDialog itemName="Old road" current={null} folders={['Act I']} onSubmit={async () => null} onClose={onClose} />);
  await userEvent.type(screen.getByLabelText('Folder'), 'Act II');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
