// Added for Mistwarden on 2027-01-01.
/**
 * A phone's table with a save owed: the notice folds the sheet, the sheet takes the notice's place. Drawn in one
 * go, each took the other away without end.
 */
import { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Character } from '@/types';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import { useSheetShowsDeathSaves } from '@/components/character/useDeathSaves';
import { useTableChrome } from '@/stores/tableChromeStore';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), socket: new Proxy({}, { get: () => () => undefined }) }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter }, default: {} }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: mocks.socket, status: 'connected', joinedEpoch: 1 }) }));

import { TableCharacterNotices, TableNoticeHost } from '../DeathSaveTurnNotice';

const owing = { ...fifthEditionCharacter({ concentration: { spell: 'Bless', pendingSaves: [{ dc: 10, damage: 7 }] } }), campaignId: 'c1' } as unknown as Character;
const MINE = new Set([owing.id]);
const notice = () => document.querySelector('[data-concentration-notice]');

/** The dock's sheet, its head alone while a notice waits (DesktopTable's `peek`). */
function Sheet({ open }: { open: boolean }) {
  const waiting = useTableChrome((s) => s.waiting);
  const shown = useTableChrome((s) => s.sheetShown);
  useEffect(() => useTableChrome.setState({ sheetShown: open && waiting === 0 }), [open, waiting]);
  useSheetShowsDeathSaves(owing.id, shown);
  return null;
}
const table = (open: boolean) => <><TableNoticeHost /><Sheet open={open} /><TableCharacterNotices userId="user-1" mine={MINE} isGm /></>;
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1000); });

beforeEach(() => {
  vi.useFakeTimers();
  useTableChrome.setState({ waiting: 0, sheetShown: false });
  return () => { vi.useRealTimers(); };
});

it.each([0, 1, 2])('settles on the sheet or the notice, whichever order they come in (%i)', async (order) => {
  let answer = (_: { character: Character }) => {};
  mocks.getCharacter.mockReturnValue(new Promise((done) => { answer = done; }));
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { rerender } = render(table(order === 0));
  await settle();
  await act(async () => { answer({ character: owing }); if (order === 1) rerender(table(true)); });
  await settle();
  if (order === 2) { rerender(table(true)); await settle(); }
  expect(errors).not.toHaveBeenCalled();
  // One of the two says it, never both and never neither.
  expect([!!notice(), useTableChrome.getState().sheetShown].filter(Boolean)).toHaveLength(1);
  errors.mockRestore();
});
