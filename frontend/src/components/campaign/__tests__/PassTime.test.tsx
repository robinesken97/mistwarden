// Added for Mistwarden on 2026-12-12.
/** The GM's Pass time window: three spans of minutes and two rests as rows, every one sending its own `time.pass`. */
import type { ReactNode } from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PassTime from '../PassTime';

const emitTimePass = vi.fn((_request: unknown): Promise<{ ok: boolean; error?: string; anyway?: true; offered?: number }> => Promise.resolve({ ok: true }));
const { wake, emitInitiativeRequestState, listCampaignTables } = vi.hoisted(() => ({ wake: vi.fn(), emitInitiativeRequestState: vi.fn(), listCampaignTables: vi.fn(async (): Promise<object[]> => []) }));
vi.mock('@/services/api', () => ({ default: { listCampaignTables } }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { emitTimePass, wake, emitInitiativeRequestState } }) }));
const seat = vi.hoisted(() => ({ role: 'GM', gameSystem: 'FIFTH_EDITION' }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1', gameSystem: seat.gameSystem }, userRole: seat.role }) }));
vi.mock('../TravelDay', () => ({ default: () => <p>The travel window</p>, newTravelDay: () => ({ unsure: false }), keptTravelDay: () => null, keepTravelDay: () => undefined }));

vi.mock('../Downtime', () => ({
  default: ({ state, onState, onClose }: { state: { unsure: boolean }; onState: (change: (was: object) => object) => void; onClose: () => void }) => (
    <>
      <p>The downtime window{state.unsure && ', unanswered'}</p>
      <button type="button" onClick={() => onState((was) => ({ ...was, unsure: !state.unsure }))}>Answer</button>
      <button type="button" onClick={onClose}>Close downtime</button>
    </>
  ),
  newDowntime: () => ({ unsure: false }),
}));

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const open = (rules?: unknown) => {
  const onClose = vi.fn();
  render(<PassTime open rules={rules} onClose={onClose} />, { wrapper });
  return onClose;
};

describe('PassTime', () => {
  it.each([
    [/^1 minute/, { minutes: 1 }, 'One minute passed.'],
    [/^10 minutes/, { minutes: 10 }, 'Ten minutes passed.'],
    [/^1 hour/, { minutes: 60 }, 'One hour passed.'],
    [/^Short rest/, { rest: 'short' }, 'A short rest passed.'],
    [/^Long rest/, { rest: 'long' }, 'A long rest passed.'],
  ])('%s asks first, then sends %o, says so and closes', async (name, request, said) => {
    emitTimePass.mockClear();
    const onClose = open();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('alert')).toHaveTextContent(/\.$/);
    expect(emitTimePass).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(emitTimePass).toHaveBeenCalledWith(request);
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith(said, 'success'));
    expect(onClose).toHaveBeenCalled();
  });

  it('a double click lets the time pass once while the first is unanswered (logic audit 2026-12-14)', async () => {
    emitTimePass.mockClear();
    let answer: (value: { ok: boolean }) => void = () => undefined;
    emitTimePass.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    open();
    fireEvent.click(screen.getByRole('button', { name: /^Long rest/ }));
    const button = screen.getByRole('button', { name: /^Long rest/ });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(emitTimePass).toHaveBeenCalledTimes(1);
    answer({ ok: true });
    await waitFor(() => expect(screen.getByRole('button', { name: /^1 minute/ })).not.toBeDisabled());
  });

  it('stays open when the server refuses', async () => {
    emitTimePass.mockResolvedValueOnce({ ok: false });
    const onClose = open();
    showToast.mockClear();
    await userEvent.click(screen.getByRole('button', { name: /^1 minute/ }));
    await userEvent.click(screen.getByRole('button', { name: /^1 minute/ }));
    expect(onClose).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('asks before a second long rest in 24 hours, and takes it anyway', async () => {
    emitTimePass.mockClear();
    emitTimePass.mockResolvedValueOnce({ ok: false, anyway: true, error: 'One long rest in 24 hours. Mira: the last one ended 9 hours ago' });
    const onClose = open();
    await userEvent.click(screen.getByRole('button', { name: /^Long rest/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Long rest/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('One long rest in 24 hours. Mira: the last one ended 9 hours ago.');
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Rest anyway' }));
    expect(emitTimePass).toHaveBeenLastCalledWith({ rest: 'long', anyway: true });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  describe('the night', () => {
    const canWatch = [{ characterId: 'a', name: 'Aria' }, { characterId: 'b', name: 'Borin' }];
    const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
    afterEach(() => act(() => useBeforeFight.setState(NOTHING_BEFORE, true)));

    it('asks who is on watch without having to be answered, and keeps the answer through the question of a second rest', async () => {
      emitTimePass.mockClear();
      useBeforeFight.setState({ canWatch });
      open();
      expect(screen.getByRole('button', { name: /^Long rest/ })).toHaveTextContent('Asks who is on watch');
      await press(/^Long rest/);
      expect(screen.getByText('Nobody is on watch. Everybody sleeps.')).toBeInTheDocument();
      await press(/^Long rest/);
      expect(emitTimePass).toHaveBeenLastCalledWith({ rest: 'long', watch: [] });
      await press(/^Long rest/);
      await userEvent.click(screen.getByRole('combobox', { name: 'Watches' }));
      await userEvent.click(screen.getByRole('option', { name: '2 watches' }));
      expect(screen.getByText('Each lasts 4 hours.')).toBeInTheDocument();
      await userEvent.click(within(screen.getByRole('group', { name: 'Awake in watch 2' })).getByRole('button', { name: 'Borin' }));
      expect(screen.getByText('After 4 hours.')).toBeInTheDocument();
      emitTimePass.mockResolvedValueOnce({ ok: false, anyway: true, error: 'A long rest waits to go on. Begin another in its place?' });
      await press(/^Long rest/);
      expect(await screen.findByRole('alert')).toHaveTextContent('Begin another in its place?');
      await press('Rest anyway');
      expect(emitTimePass).toHaveBeenLastCalledWith({ rest: 'long', anyway: true, watch: [[], ['b']] });
    });

    it('asks who can stand watch as the window opens, and says what a random encounter does where the table for it exists', async () => {
      open();
      expect(emitInitiativeRequestState).toHaveBeenCalled();
      useBeforeFight.setState({ canWatch });
      await press(/^Long rest/);
      expect(screen.getByText('Nobody is on watch. Everybody sleeps.')).toBeInTheDocument();
      expect(screen.queryByText(/is rolled every 4 hours/)).toBeNull();
      cleanup();
      listCampaignTables.mockResolvedValueOnce([{ id: 't', name: 'random encounters ' }]);
      open();
      await press(/^Long rest/);
      expect(await screen.findByText(/Your table "Random encounters" is rolled every 4 hours: an encounter on it breaks the rest off\.$/)).toBeInTheDocument();
    });

    it('goes on with a night that was broken, or ends it', async () => {
      useBeforeFight.setState({ canWatch, night: { restMinutes: 480, restedMinutes: 180, brokenMinutes: 0, awake: [], asleep: canWatch } });
      open();
      await press(/^Go on resting/);
      await press(/^Go on resting/);
      expect(emitTimePass).toHaveBeenLastCalledWith({ rest: 'long', resume: true });
      wake.mockResolvedValueOnce({ ok: true, woken: [] });
      await press(/^End the night/);
      await press(/^End the night/);
      expect(wake).toHaveBeenCalledWith({ end: true });
      await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('The night is over, without a long rest.', 'success'));
    });
  });

  it('goes back without letting any time pass', async () => {
    emitTimePass.mockClear();
    open();
    await userEvent.click(screen.getByRole('button', { name: /^Long rest/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Each player gets a card to rest their own character.');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('button', { name: /^1 minute/ })).toBeInTheDocument();
    expect(emitTimePass).not.toHaveBeenCalled();
  });

  it('says how many characters were sent a rest card', async () => {
    emitTimePass.mockResolvedValueOnce({ ok: true, offered: 3 });
    open();
    await userEvent.click(screen.getByRole('button', { name: /^Short rest/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Short rest/ }));
    await waitFor(() => expect(showToast).toHaveBeenLastCalledWith('A short rest passed. 3 characters have a rest card.', 'success'));
  });

  it('opens the days between adventures in their own place', async () => {
    const onClose = open();
    await userEvent.click(screen.getByRole('button', { name: /^Days of downtime/ }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByText('The downtime window')).toBeInTheDocument();
  });

  it('keeps unanswered days of downtime for the next opening at either of its two places', async () => {
    const places = ['tracker', 'top bar'].map((place) => render(<section aria-label={place}><PassTime open onClose={vi.fn()} /></section>));
    const openIn = async (i: number) => userEvent.click(screen.getAllByRole('button', { name: /^Days of downtime/ })[i]);
    const press = async (name: string) => userEvent.click(screen.getByRole('button', { name }));
    await openIn(0);
    expect(screen.getByText('The downtime window')).toBeInTheDocument();
    await press('Answer');
    await press('Close downtime');
    await openIn(1);
    expect(screen.getByText('The downtime window, unanswered')).toBeInTheDocument();
    // Answered there, the first place starts anew too.
    await press('Answer');
    await press('Close downtime');
    await openIn(0);
    expect(screen.getByText('The downtime window')).toBeInTheDocument();
    places.forEach((p) => p.unmount());
  });

  // The rest variant (Rules tab) sets how long a rest takes; the server passes that much time.
  it.each([
    [undefined, '1 hour', '8 hours'],
    [{ restVariant: 'gritty' }, '8 hours', '7 days'],
    [{ restVariant: 'epic' }, '5 minutes', '1 hour'],
  ])('says how long a rest takes under %o', (stored, short, long) => {
    open(stored);
    expect(screen.getByRole('button', { name: /^Short rest/ })).toHaveTextContent(`Takes ${short}`);
    expect(screen.getByRole('button', { name: /^Long rest/ })).toHaveTextContent(`Takes ${long}`);
  });

  it('opens the travel day in its own place', async () => {
    const onClose = open();
    await userEvent.click(screen.getByRole('button', { name: /^Travel day/ }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByText('The travel window')).toBeInTheDocument();
  });

  it.each([['PLAYER', 'FIFTH_EDITION'], ['GM', 'HORROR_D100']])('has no travel day for a %s in %s', (role, gameSystem) => {
    Object.assign(seat, { role, gameSystem });
    open();
    expect(screen.queryByRole('button', { name: /^Travel day/ })).toBeNull();
    Object.assign(seat, { role: 'GM', gameSystem: 'FIFTH_EDITION' });
  });
});
