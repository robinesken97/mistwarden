// Added for Mistwarden on 2026-12-26.
/** Compare Stealth: who notices each hidden creature and why, and forgetting a total. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { HiddenCreature, StealthOpponent } from '@/types/initiativeTools';

const socket = vi.hoisted(() => ({ compareStealth: vi.fn(), clearStealth: vi.fn() }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }) }));

import StealthWindow, { noticedBy, perceptionOf } from '../StealthWindow';

const watcher = (name: string, notices: boolean | null, extra: Partial<StealthOpponent> = {}): StealthOpponent => ({ tokenId: name, name, passive: notices === null ? null : 12, mode: 'normal', notices, ...extra });
const ILSE: HiddenCreature = { tokenId: 'ilse', name: 'Ilse', total: 14, opponents: [watcher('Ogre', false, { passive: 8, mode: 'disadvantage', reasons: ['Heavy rain'] }), watcher('Wolf', true, { passive: 16 })] };
const ODO: HiddenCreature = { tokenId: 'odo', name: 'Odo', total: 9, opponents: [] };

beforeEach(() => {
  vi.clearAllMocks();
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [ILSE, ODO], hints: ['Storm: disadvantage on Perception by hearing, not counted here'] });
  socket.clearStealth.mockResolvedValue({ ok: true });
});

it('says who notices a creature, and who cannot be judged', () => {
  expect(noticedBy(ILSE)).toBe('Noticed by Wolf.');
  expect(noticedBy(ODO)).toBe('No opponent on this map.');
  expect(noticedBy({ ...ILSE, opponents: [watcher('Ogre', false), watcher('Bat', null)] })).toBe('Noticed by nobody. Not known for Bat.');
  expect(noticedBy({ ...ILSE, opponents: [watcher('Bat', null)] })).toBe('Not known for Bat.');
  expect(noticedBy({ ...ILSE, opponents: [watcher('A', true), watcher('B', true), watcher('C', true)] })).toBe('Noticed by A, B and C.');
});

it('says what a passive Perception counts', () => {
  expect(perceptionOf(ILSE.opponents[0])).toBe('Ogre 8 (disadvantage, Heavy rain).');
  expect(perceptionOf(watcher('Wolf', true, { byHearingOnly: true }))).toBe('Wolf 12 (by hearing only).');
  expect(perceptionOf(watcher('Wolf', false, { unaware: true }))).toBe('Wolf is unaware.');
  expect(perceptionOf(watcher('Bat', null))).toBe('Bat has no passive Perception to read.');
});

it('lists each with its total, and forgets one or all, reading the list again', async () => {
  render(<StealthWindow onClose={vi.fn()} />);
  expect(await screen.findByText('Noticed by Wolf. Ogre 8 (disadvantage, Heavy rain). Wolf 16.')).toBeInTheDocument();
  expect(screen.getByText('14')).toBeInTheDocument();
  expect(screen.getByText('Storm: disadvantage on Perception by hearing, not counted here.')).toBeInTheDocument();
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [ODO] });
  await userEvent.click(screen.getByRole('button', { name: 'Clear Ilse' }));
  expect(socket.clearStealth).toHaveBeenLastCalledWith('ilse');
  await waitFor(() => expect(screen.queryByText('Ilse')).toBeNull());
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [] });
  await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(socket.clearStealth).toHaveBeenLastCalledWith(undefined);
  expect(await screen.findByText('No creature on this map has a Stealth total.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
});

it('shows a refusal', async () => {
  socket.compareStealth.mockResolvedValue({ ok: false, error: 'Only the DM can compare Stealth and Perception' });
  render(<StealthWindow onClose={vi.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Only the DM can compare Stealth and Perception');
});
