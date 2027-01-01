// Added for Mistwarden on 2027-01-01.
/** The encounter cards from the server's events: strip, card, waiting, a retried part, and the player's card. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import type { Campaign, CombatantEntry } from '@/types';
import type { EncounterSpottedEvent } from '@/types/encounters';
import TableEncounters from '../TableEncounters';

const listeners = vi.hoisted(() => new Map<string, (data: unknown) => void>());
const socket = vi.hoisted(() => {
  const on = (event: string) => (cb: (data: unknown) => void) => { listeners.set(event, cb); };
  return {
    onEncounterSpotted: on('encounter.spotted'), onEncounterClosed: on('encounter.closed'), onInitiativeMissing: on('initiative.missing'), onInitiativeAsk: on('initiative.ask'), off: vi.fn(),
    compareStealth: vi.fn(), startEncounter: vi.fn(), dismissEncounter: vi.fn(), resetEncounters: vi.fn(), emitInitiativeRoll: vi.fn(), emitInitiativeStart: vi.fn(), emitInitiativeEnd: vi.fn(),
  };
});
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket }), useOptionalWebSocket: () => ({ socket }) }));
vi.mock('@/services/api', () => ({ api: { getCharacter: vi.fn(async () => ({ character: { data: { stats: { dexterity: { score: 16 } } } } })) } }));

const event: EncounterSpottedEvent = {
  encounterId: 'e1', mapId: 'm1', surprise: { surprised: [], unknown: [] },
  pairs: [{ creature: { tokenId: 'spy', name: 'Spy', hidden: true }, character: { tokenId: 'aria', name: 'Aria' }, creatureSees: true, characterSees: false, distanceFt: 30, isNew: true }],
};
const entry = (tokenId: string, name: string, over: Partial<CombatantEntry> = {}): CombatantEntry => ({ tokenId, mapId: 'm1', name, imageUrl: '', initiative: null, hp: null, type: 'npc', disposition: 'hostile', characterId: null, ...over });
const ARIA = entry('aria', 'Aria', { type: 'player', characterId: 'c-aria' });
const campaign = { gameSystem: 'FIFTH_EDITION', rules: {}, characters: [{ id: 'c-aria', userId: 'p1' }], memberships: [{ userId: 'p1', role: 'PLAYER', user: { displayName: 'Ilse' } }] } as unknown as Campaign;

const tell = (name: string, data: unknown) => act(async () => listeners.get(name)!(data));
const order = (combatants: CombatantEntry[], active = false) => act(() => useGameStore.getState().setCombatState({ active, round: 0, currentTokenId: null, combatants }));
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const at = (isGm: boolean) => render(<QueryClientProvider client={new QueryClient()}><ToastProvider><TableNoticeHost /><ToastContainer /><TableEncounters isGm={isGm} campaign={campaign} /></ToastProvider></QueryClientProvider>);
const started = (over = {}) => ({ ok: true, mapId: 'm1', shown: [], added: [], surprised: [], rolls: [], asked: [], failed: [], ...over });

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  useTableChrome.setState({ playerPreview: false });
  order([]);
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [] });
  socket.dismissEncounter.mockResolvedValue({ ok: true, dismissed: true });
  socket.resetEncounters.mockResolvedValue({ ok: true });
});

describe('the DM', () => {
  it('is told in the strip, opens the card, and neither shows while looking as a player', async () => {
    at(true);
    await tell('encounter.spotted', event);
    expect(screen.getByText(/^Nobody is sneaking, so nobody is surprised\./)).toBeTruthy();
    act(() => useTableChrome.setState({ playerPreview: true }));
    expect(screen.queryByText(/Nobody is sneaking/)).toBeNull();
    act(() => useTableChrome.setState({ playerPreview: false }));
    await press('Look');
    expect(screen.getByRole('checkbox', { name: /Spy/ })).toBeTruthy();
    await tell('encounter.closed', { encounterId: 'other', reason: 'map' });
    expect(screen.getByRole('checkbox', { name: /Spy/ })).toBeTruthy();
    await tell('encounter.closed', { encounterId: 'e1', reason: 'map' });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('dismisses it with a way back at hand', async () => {
    at(true);
    await tell('encounter.spotted', event);
    await press('Dismiss');
    expect(socket.dismissEncounter).toHaveBeenCalledWith({ encounterId: 'e1' });
    expect(screen.queryByRole('button', { name: 'Look' })).toBeNull();
    await press('Bring it back');
    expect(socket.resetEncounters).toHaveBeenCalled();
  });

  it('waits after the press, tries a failed part again with what was sent of it, and ends with the order', async () => {
    socket.startEncounter.mockImplementationOnce(async () => {
      order([ARIA, entry('spy', 'Spy', { initiative: 12 })]);
      return started({ failed: [{ step: 'show', tokenIds: ['spy'], error: 'Still under the fog' }] });
    });
    at(true);
    await tell('encounter.spotted', event);
    await press('Roll initiative');
    expect(socket.startEncounter).toHaveBeenCalledWith({ mapId: 'm1', tokenIds: ['spy', 'aria'], show: ['spy'], surprised: [] });
    await tell('encounter.closed', { encounterId: 'e1', reason: 'started' });
    await tell('initiative.missing', { tokens: [{ tokenId: 'aria', mapId: 'm1', name: 'Aria', userIds: ['p1'] }] });
    expect(screen.getByText('Waiting for Ilse')).toBeTruthy();
    socket.startEncounter.mockResolvedValueOnce(started());
    await press('Try again for Spy');
    expect(socket.startEncounter).toHaveBeenLastCalledWith({ mapId: 'm1', tokenIds: ['spy'], show: ['spy'], surprised: [] });
    expect(screen.queryByText('Did not work')).toBeNull();
    await press('Roll for Aria');
    expect(socket.emitInitiativeRoll).toHaveBeenCalledWith({ tokenId: 'aria', mapId: 'm1' });
    order([{ ...ARIA, initiative: 9 }, entry('spy', 'Spy', { initiative: 12 })]);
    expect(screen.getByText('Everyone has rolled.')).toBeTruthy();
    await press('Call it off');
    expect(socket.emitInitiativeEnd).toHaveBeenCalled();
    order([]);
    expect(screen.queryByText('Everyone has rolled.')).toBeNull();
  });

  it('keeps the encounter and says why where nobody came into the order', async () => {
    socket.startEncounter.mockResolvedValueOnce(started({ failed: [{ step: 'add', tokenIds: ['spy', 'aria'], error: 'No longer on the map' }] }));
    at(true);
    await tell('encounter.spotted', event);
    await press('Roll initiative');
    expect(screen.getByText('No longer on the map')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Look' })).toBeTruthy();
  });
});

describe('a player', () => {
  it('rolls for each creature asked for, sees the totals, and the card goes with the start of the fight', async () => {
    at(false);
    const owl = entry('owl', 'Owl');
    order([ARIA, owl]);
    await tell('initiative.ask', { tokens: [{ tokenId: 'aria', mapId: 'm1' }, { tokenId: 'owl', mapId: 'm1' }] });
    expect(await screen.findByText('Bonus +3')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Total of Owl'), { target: { value: '12' } });
    await press('Use 12, roll for 1');
    expect(socket.emitInitiativeRoll.mock.calls).toEqual([[{ tokenId: 'aria', mapId: 'm1' }], [{ tokenId: 'owl', mapId: 'm1', typed: { total: 12 } }]]);
    order([{ ...ARIA, initiative: 17 }, { ...owl, initiative: 12 }]);
    await tell('initiative.ask', { tokens: [] });
    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText('You have rolled. The DM starts the fight.')).toBeTruthy();
    order([{ ...ARIA, initiative: 17 }, { ...owl, initiative: 12 }], true);
    expect(screen.queryByText('17')).toBeNull();
  });

  it('shows nothing for a creature that left the order', async () => {
    at(false);
    order([ARIA]);
    await tell('initiative.ask', { tokens: [{ tokenId: 'aria', mapId: 'm1' }] });
    await tell('initiative.ask', { tokens: [] });
    expect(screen.queryByText('Aria')).toBeNull();
  });
});
