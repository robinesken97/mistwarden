// Added for Mistwarden on 2026-12-23.
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CampaignRole } from '@/types';
import LogHeadActions from '../LogHeadActions';

const props = () => ({
  role: CampaignRole.GM, hasSecret: true, showSecret: true, onShowSecret: vi.fn(), hasRolls: true,
  socket: { clearDiceHistory: vi.fn().mockResolvedValue({ ok: true }) }, onRemoveJoinLeave: vi.fn().mockResolvedValue(true),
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
  choose('Clear roll history');
  expect(p.socket.clearDiceHistory).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not cleared: Only the DM can clear the history.');
});

it('asks before it removes join and leave messages', async () => {
  const p = props();
  render(<LogHeadActions {...p} hasRolls={false} />);
  fireEvent.click(more());
  expect(screen.queryByRole('menuitem', { name: 'Clear roll history' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear join and leave messages' }));
  expect(p.onRemoveJoinLeave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  await waitFor(() => expect(p.onRemoveJoinLeave).toHaveBeenCalled());
});

it('lists the two clearings in the sketch\'s order, both red, in the app\'s menu look', () => {
  render(<LogHeadActions {...props()} />);
  fireEvent.click(more());
  const rows = screen.getAllByRole('menuitem');
  expect(rows.map((r) => r.textContent)).toEqual(['Clear join and leave messages', 'Clear roll history']);
  for (const row of rows) expect(row.className).toContain('text-danger-ink');
  // At least the sketch's width, wider where a row's words need it (jsdom lays nothing out, so the words' line is not measured here).
  expect(screen.getByRole('menu').style.minWidth).toBe('264px');
  expect(screen.getByRole('menu').style.width).toBe('max-content');
});

it('keeps the question open with a sentence where there is no connection', async () => {
  render(<LogHeadActions {...props()} socket={null} />);
  choose('Clear roll history');
  fireEvent.click(screen.getByRole('button', { name: 'Clear history' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not cleared: Not connected to server.');
  expect(screen.getByRole('dialog')).toBeTruthy();
});

it('says so where the join and leave messages could not be removed', async () => {
  const p = props();
  p.onRemoveJoinLeave.mockResolvedValue(false);
  render(<LogHeadActions {...p} />);
  choose('Clear join and leave messages');
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not cleared. Check your connection and try again.');
  expect(screen.getByRole('dialog')).toBeTruthy();
});

it('has Compare Stealth over the clearings where it is given', () => {
  const onCompareStealth = vi.fn();
  render(<LogHeadActions {...props()} onCompareStealth={onCompareStealth} />);
  choose('Compare Stealth');
  expect(onCompareStealth).toHaveBeenCalledTimes(1);
});
