// Added for Mistwarden on 2026-12-23.
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CampaignRole } from '@/types';
import LogHeadActions from '../LogHeadActions';

const props = () => ({
  role: CampaignRole.GM, hasSecret: true, showSecret: true, onShowSecret: vi.fn(), hasRolls: true,
  socket: { clearDiceHistory: vi.fn().mockResolvedValue({ ok: true }) }, onRemoveJoinLeave: vi.fn().mockResolvedValue(undefined),
});
const more = () => screen.getByRole('button', { name: 'More' });
const choose = (row: string) => { fireEvent.click(more()); fireEvent.click(screen.getByRole('menuitem', { name: row })); };

it('gives a player the eye alone, and nothing where no roll is secret', () => {
  const p = props();
  const view = render(<LogHeadActions {...p} role={CampaignRole.PLAYER} />);
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Secret' }));
  expect(p.onShowSecret).toHaveBeenCalledWith(false);
  view.rerender(<LogHeadActions {...p} role={CampaignRole.PLAYER} hasSecret={false} />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('asks before it clears the roll history, and keeps the dialog with the reason where refused', async () => {
  const p = props();
  p.socket.clearDiceHistory.mockResolvedValue({ ok: false, error: 'Only the DM can clear the history.' });
  render(<LogHeadActions {...p} />);
  choose('Clear history');
  expect(p.socket.clearDiceHistory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Only the DM can clear the history.');
});

it('asks before it removes join and leave messages', async () => {
  const p = props();
  render(<LogHeadActions {...p} hasRolls={false} />);
  fireEvent.click(more());
  expect(screen.queryByRole('menuitem', { name: 'Clear history' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear join and leave messages' }));
  expect(p.onRemoveJoinLeave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  await waitFor(() => expect(p.onRemoveJoinLeave).toHaveBeenCalled());
});
