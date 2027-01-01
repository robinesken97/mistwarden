// Added for Mistwarden on 2026-12-26.
/** Compare Stealth: who notices each hidden creature and why, and forgetting a total. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { HiddenCreature, StealthOpponent } from '@/types/initiativeTools';

const socket = vi.hoisted(() => ({ compareStealth: vi.fn(), clearStealth: vi.fn() }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));

import StealthWindow, { outcomeOf } from '../StealthWindow';

const watcher = (name: string, notices: boolean | null, extra: Partial<StealthOpponent> = {}): StealthOpponent => ({ tokenId: name, name, passive: notices === null ? null : 12, mode: 'normal', notices, ...extra });
const ILSE: HiddenCreature = { tokenId: 'ilse', name: 'Ilse', total: 14, opponents: [watcher('Ogre', false, { passive: 8, mode: 'disadvantage', reasons: ['Heavy rain'] }), watcher('Wolf', true, { passive: 16 })] };
const ODO: HiddenCreature = { tokenId: 'odo', name: 'Odo', total: 9, opponents: [] };

beforeEach(() => {
  vi.clearAllMocks();
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [ILSE, ODO], hints: ['Storm: disadvantage on Perception by hearing, not counted here'] });
  socket.clearStealth.mockResolvedValue({ ok: true });
});

it('says whether an opponent notices, and what counts', () => {
  expect(outcomeOf(ILSE.opponents[0])).toMatchObject({ word: 'Unaware', value: 8, facts: ['Disadvantage', 'Heavy rain'] });
  expect(outcomeOf(watcher('Wolf', true, { byHearingOnly: true }))).toMatchObject({ word: 'Noticed', value: 12, facts: ['By hearing only'] });
  expect(outcomeOf(watcher('Wolf', false, { unaware: true, mode: 'advantage' }))).toMatchObject({ word: 'Unaware', value: null, facts: ['Unconscious or petrified'] });
  expect(outcomeOf(watcher('Wolf', false, { inView: true })).facts).toEqual(['Sees it clearly']);
  expect(outcomeOf(watcher('Wolf', false, { hiddenBy: 'Naturally Stealthy: behind Ogre' })).facts).toEqual(['Naturally Stealthy: behind Ogre']);
  expect(outcomeOf(watcher('Bat', null))).toMatchObject({ word: 'Unclear', value: null, facts: ['Perception unknown'] });
});

it('lists each with its total, and forgets one or all, reading the list again', async () => {
  render(<StealthWindow onClose={vi.fn()} />);
  const seers = await screen.findByRole('list', { name: 'Who notices Ilse' });
  expect(seers).toHaveTextContent(/Ogre.*Disadvantage.*Heavy rain.*8.*Unaware.*Wolf.*16.*Noticed/);
  expect(screen.getByText('Stealth 14')).toBeInTheDocument();
  expect(screen.getByText('No opponent on this scene.')).toBeInTheDocument();
  expect(screen.getByText('Storm: disadvantage on Perception by hearing, not counted here.')).toBeInTheDocument();
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [ODO] });
  await userEvent.click(screen.getByRole('button', { name: 'Clear Ilse' }));
  expect(socket.clearStealth).toHaveBeenLastCalledWith('ilse');
  await waitFor(() => expect(screen.queryByText('Ilse')).toBeNull());
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [] });
  await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(socket.clearStealth).toHaveBeenLastCalledWith(undefined);
  expect(await screen.findByText('No creature on this scene has a Stealth total.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
});

it('shows a refusal', async () => {
  socket.compareStealth.mockResolvedValue({ ok: false, error: 'Only the DM can compare Stealth and Perception' });
  render(<StealthWindow onClose={vi.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Only the DM can compare Stealth and Perception');
});
