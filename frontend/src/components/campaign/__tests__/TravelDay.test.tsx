// Added for Mistwarden on 2026-12-25.
/** The DM's travel day: what is previewed, what is applied and confirmed, the check that goes with it, refusals, and nothing for a player. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import PassTime from '../PassTime';
import TravelDay, { newTravelDay } from '../TravelDay';
import type { TravelRequest } from '@/types/travel';

const seat = vi.hoisted(() => ({ role: 'GM', user: 'u1' }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: seat.user } }) }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1', gameSystem: 'FIFTH_EDITION' }, userRole: seat.role }) }));
const requestCheck = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: { requestCheck, emitInitiativeRequestState: () => {} } }) }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
const api = vi.hoisted(() => ({ getCampaignCharacters: vi.fn(), previewTravel: vi.fn(), applyTravel: vi.fn(), confirmTravel: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

const refusal = (message: string, status = 400) => Object.assign(new Error('refused'), { response: { status, data: { message } } });
const n = (exhaustionLevel: number, daysWithoutFood = 0) => ({ exhaustionLevel, needsExhaustion: 0, daysWithoutFood });
const fed = { food: { daysWithoutFood: 0, exhaustionLevels: 0, reason: 'Ate enough' }, water: { save: null, exhaustionLevels: 0, reason: 'Drank enough' } };
const ready = (characterId: string, name: string, over = {}) => ({ characterId, name, status: 'ready', saves: [], ...fed, waterIfMarchFails: null, before: n(0), best: n(0), worst: n(0), reasons: [], rations: [{ name: 'Rations', quantity: 6 }], ...over });
const journey = (r: TravelRequest) => ({
  miles: 3 * r.hours, hotWeather: r.hotWeather ?? true, pace: { name: r.pace, milesPerHour: 3, milesPerDay: 24, passivePerceptionModifier: r.pace === 'fast' ? -5 : 0, canUseStealth: false, reasons: [] },
  ...(r.check && { check: { purpose: r.check.purpose, request: { targets: r.characterIds.map((characterId) => ({ characterId })), check: { kind: 'skill', skill: 'survival' }, dc: r.check.dc } } }),
});
const march = { for: 'march', hour: 9, ability: 'con', dc: 11 };
const waiting = (over = {}) => ({ characterId: 'a', name: 'Maren', status: 'waiting', reasons: [], saves: [{ ...march, total: 7, passed: false }], ...fed, before: n(0), after: n(1), ...over });
const applied = (r: TravelRequest & { dayId: string }, characters: object[], over = {}) => ({ ...journey(r), dayId: r.dayId, mode: 'suggest', characters, timePassed: false, ...over });

type Way = React.ComponentProps<typeof TravelDay>['way'];
const Held = ({ initial, onClose, way }: { initial: object; onClose: () => void; way?: Way }) => {
  const [day, setDay] = useState(() => newTravelDay(initial));
  return <TravelDay day={day} onDay={setDay} onClose={onClose} way={way} />;
};
/** Pass time as the tracker has it: mounted all the time, opened by a button. */
const Tracker = () => {
  const [shown, setShown] = useState(false);
  return <><button type="button" onClick={() => setShown(true)}>Pass time</button><PassTime open={shown} onClose={() => setShown(false)} /></>;
};
const openFromTracker = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Pass time' }));
  await userEvent.click(await screen.findByRole('button', { name: /^Travel day/ }));
};
/** Of the Travel day: Pass time may still be fading out behind it, with a Cancel of its own. */
const cancel = () => userEvent.click(within(screen.getByRole('dialog', { name: 'Travel day' })).getByRole('button', { name: 'Cancel' }));
const sentDays = () => api.applyTravel.mock.calls.map((c) => c[1].dayId);

const open = (initial = {}, way?: Way) => {
  const onClose = vi.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Held initial={initial} onClose={onClose} way={way} /></QueryClientProvider>);
  return onClose;
};
const travel = () => screen.getByRole('button', { name: 'Travel' });
const pressTravel = async () => { await waitFor(() => expect(travel()).toBeEnabled()); await userEvent.click(travel()); };

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  seat.role = 'GM';
  seat.user = 'u1';
  api.getCampaignCharacters.mockResolvedValue({ roster: [{ userName: 'Ida', characters: [{ id: 'a', name: 'Maren', gameSystem: 'FIFTH_EDITION' }, { id: 'b', name: 'Tovi', gameSystem: 'FIFTH_EDITION' }, { id: 'x', name: 'Other', gameSystem: 'HORROR_D100' }] }] });
  api.previewTravel.mockImplementation(async (_c: string, r: TravelRequest) => ({ ...journey(r), characters: [ready('a', 'Maren'), ready('b', 'Tovi')].filter((c) => r.characterIds.includes(c.characterId)) }));
  requestCheck.mockResolvedValue({ ok: true });
});

describe('TravelDay', () => {
  it('asks for the first preview as soon as the characters are there, without the wait that typing has', async () => {
    vi.useFakeTimers();
    try {
      open();
      await act(() => vi.advanceTimersByTimeAsync(50));
      expect(api.previewTravel).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('on a travel map sends the route\'s day, says its miles, and stays only for what is to confirm', async () => {
    const send = vi.fn(async (r) => applied(r, [{ ...waiting(), status: 'applied' }], { timePassed: true }));
    const onClose = open({}, { send, miles: () => 11 } as unknown as Way);
    expect(await screen.findByText(/^11 miles at a normal pace/)).toBeTruthy();
    expect(screen.queryByText('Difficult terrain')).toBeNull();
    await pressTravel();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.applyTravel).not.toHaveBeenCalled();
    onClose.mockClear();
    send.mockImplementation(async (r) => applied(r, [waiting()], { timePassed: true }));
    await pressTravel();
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeTruthy();
    // The party may have stopped before the hours asked for.
    expect(screen.getByText(/The time passed\.$/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is nothing for a player, and asks the server for nothing', () => {
    seat.role = 'PLAYER';
    open();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.getCampaignCharacters).not.toHaveBeenCalled();
  });

  it('previews the usual day of every 5E character, the weather left to the scene', async () => {
    open();
    expect(await screen.findByText('24 miles at a normal pace. Everyone eats and drinks enough, nothing changes.')).toBeInTheDocument();
    expect(api.previewTravel).toHaveBeenCalledExactlyOnceWith('c1', { characterIds: ['a', 'b'], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 } });
    expect(screen.getByRole('button', { name: 'Hot weather' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('asks once for changes that follow each other, and Travel waits for that answer', async () => {
    open();
    await waitFor(() => expect(travel()).toBeEnabled());
    fireEvent.click(screen.getByRole('radio', { name: 'Fast' }));
    fireEvent.click(screen.getByRole('button', { name: 'Difficult terrain' }));
    expect(travel()).toBeDisabled();
    await waitFor(() => expect(travel()).toBeEnabled());
    expect(api.previewTravel).toHaveBeenCalledTimes(2);
    expect(api.previewTravel.mock.lastCall![1]).toMatchObject({ pace: 'fast', difficultTerrain: true });
  });

  it('shows the last answer when an earlier one comes late', async () => {
    let late: (value: unknown) => void = () => undefined;
    api.previewTravel.mockImplementation((_c: string, r: TravelRequest) => (r.pace === 'fast' ? new Promise((resolve) => { late = resolve; }) : Promise.resolve({ ...journey(r), characters: [] })));
    open({ pace: 'fast' });
    await waitFor(() => expect(api.previewTravel).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('radio', { name: 'Slow' }));
    expect(await screen.findByText(/^24 miles at a slow pace/)).toBeInTheDocument();
    late({ ...journey({ pace: 'fast', hours: 8 } as TravelRequest), characters: [] });
    await new Promise((r) => { setTimeout(r, 20); });
    expect(screen.getByText(/^24 miles at a slow pace/)).toBeInTheDocument();
  });

  it('lists what a hard day may do, and whom it is not worked out for', async () => {
    api.previewTravel.mockImplementation(async (_c: string, r: TravelRequest) => ({ ...journey(r), characters: [
      ready('a', 'Maren', { saves: [march, { ...march, hour: 10, dc: 12 }], worst: n(2) }),
      { characterId: 'b', name: 'Tovi', status: 'dead', reasons: ['Dead: no march, food or water'] },
    ] }));
    open({ pace: 'fast', hours: 10 });
    expect(await screen.findByText('30 miles at a fast pace. Passive Perception is 5 lower. Hours 9 and 10 are a forced march.')).toBeInTheDocument();
    const row = within(screen.getByRole('list', { name: 'Exhaustion' })).getByText('Maren').closest('li')!;
    expect(row).toHaveTextContent(/DC 11.*CON.*DC 12.*CON.*0 to 0 to 2/);
    expect(screen.getByText('The higher level if the saves fail.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Left out' })).getByText('Dead: no march, food or water')).toBeInTheDocument();
  });

  it('gives one character another ration, by id', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: /^Travelers/ }));
    await waitFor(() => expect(screen.getAllByText('6 rations in the pack.')).toHaveLength(2));
    fireEvent.change(screen.getByRole('textbox', { name: 'Pounds of food for Tovi' }), { target: { value: '0.5' } });
    await waitFor(() => expect(api.previewTravel.mock.lastCall![1].perCharacter).toEqual({ a: { pounds: 1, gallons: 1 }, b: { pounds: 0.5, gallons: 1 } }));
  });

  it('shows a refused preview and does not travel', async () => {
    api.previewTravel.mockRejectedValue(refusal('hours must be a number from 0 to 24'));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('hours must be a number from 0 to 24');
    expect(travel()).toBeDisabled();
  });

  it('applies what was previewed, then confirms the numbers the server rolled', async () => {
    api.applyTravel.mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting()]));
    api.confirmTravel.mockResolvedValue({ dayId: 'd', characters: [{ characterId: 'a', name: 'Maren', status: 'applied', reasons: [] }], timePassed: true });
    const onClose = open({ hours: 9 });
    await pressTravel();
    const sent = api.applyTravel.mock.lastCall![1];
    expect(sent).toEqual({ ...api.previewTravel.mock.lastCall![1], hotWeather: true, dayId: expect.any(String), passTime: true, announce: true });
    expect(await screen.findByText(/^27 miles travelled\. The saves are rolled, nothing is written on the sheets yet\./)).toBeInTheDocument();
    expect(screen.getByText('7, failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(api.confirmTravel).toHaveBeenCalledExactlyOnceWith('c1', {
      dayId: sent.dayId, characters: [{ characterId: 'a', ...n(1), before: n(0) }], passTime: true, announce: true, pace: 'normal', hours: 9, difficultTerrain: undefined,
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('says what was written at once, with nothing left to apply', async () => {
    api.applyTravel.mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting({ status: 'applied' })], { mode: 'auto', timePassed: true }));
    open();
    await pressTravel();
    expect(await screen.findByText('24 miles travelled. The saves are rolled and the sheets are written. 8 hours passed.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('keeps the day after a lost answer: the same dayId again', async () => {
    api.applyTravel.mockRejectedValueOnce(new Error('Network Error')).mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting()]));
    open();
    await pressTravel();
    expect(await screen.findByRole('alert')).toHaveTextContent('No answer from the server.');
    await pressTravel();
    await waitFor(() => expect(api.applyTravel).toHaveBeenCalledTimes(2));
    expect(api.applyTravel.mock.calls[1][1].dayId).toBe(api.applyTravel.mock.calls[0][1].dayId);
  });

  it('starts anew in the tracker once the top bar had the answer', async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PassTime open onClose={vi.fn()} /><PassTime open onClose={vi.fn()} /></QueryClientProvider>);
    api.applyTravel.mockRejectedValueOnce(new Error('Network Error')).mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, []));
    const openIn = async (i: number) => userEvent.click(screen.getAllByRole('button', { name: /^Travel day/, hidden: true })[i]);
    await openIn(0);
    await pressTravel();
    await screen.findByRole('alert');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Travel day' })).getByRole('button', { name: 'Cancel' }));
    await openIn(1);
    expect(screen.getByText('This day was sent before')).toBeInTheDocument();
    await pressTravel();
    await userEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await openIn(0);
    expect(screen.queryByText('This day was sent before')).toBeNull();
    await pressTravel();
    const [first, second, third] = sentDays();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('keeps a day that got no answer through a reload of the page, until it is answered', async () => {
    const page = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tracker /></QueryClientProvider>);
    api.applyTravel.mockRejectedValueOnce(new Error('Network Error')).mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [{ characterId: 'a', name: 'Maren', status: 'already-applied', reasons: [] }], { mode: 'auto' }));
    const before = page();
    await openFromTracker();
    fireEvent.click(screen.getByRole('radio', { name: 'Slow' }));
    await pressTravel();
    await screen.findByRole('alert');
    before.unmount();

    // Somebody else signed in on this tab has a day of their own.
    seat.user = 'u2';
    const other = page();
    await openFromTracker();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    expect(screen.queryByText('This day was sent before')).toBeNull();
    other.unmount();
    seat.user = 'u1';

    const again = page();
    await openFromTracker();
    expect(screen.getByRole('radio', { name: 'Slow' })).toBeChecked();
    expect(screen.getByText('This day was sent before')).toBeInTheDocument();
    await pressTravel();
    await screen.findByText(/This day is already on the sheets\./);
    again.unmount();

    page();
    await openFromTracker();
    expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
    await pressTravel();
    await waitFor(() => expect(sentDays()).toHaveLength(3));
    const [first, second, third] = sentDays();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  describe('closed and opened again', () => {
    beforeEach(() => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tracker /></QueryClientProvider>); });

    it('keeps the day and its fields after a lost answer, and starts a new one once it was answered', async () => {
      api.applyTravel.mockRejectedValueOnce(new Error('Network Error')).mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [{ characterId: 'a', name: 'Maren', status: 'already-applied', reasons: [] }], { mode: 'auto' }));
      await openFromTracker();
      fireEvent.click(screen.getByRole('radio', { name: 'Slow' }));
      await pressTravel();
      await screen.findByRole('alert');
      await cancel();
      await openFromTracker();
      expect(screen.getByRole('radio', { name: 'Slow' })).toBeChecked();
      await pressTravel();
      expect(await screen.findByText(/This day is already on the sheets\./)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      await openFromTracker();
      expect(screen.getByRole('radio', { name: 'Normal' })).toBeChecked();
      await pressTravel();
      const [first, second, third] = sentDays();
      expect(second).toBe(first);
      expect(third).not.toBe(first);
    });

    it('keeps the day after a refusal, says a used one in the DM’s words, and New day starts another', async () => {
      api.applyTravel.mockRejectedValueOnce(refusal('That dayId was already rolled', 409)).mockRejectedValue(refusal('Failed to work out the day of travel.', 500));
      await openFromTracker();
      await pressTravel();
      expect(await screen.findByRole('alert')).toHaveTextContent('This day is already rolled. Start a new one for other hours.');
      await cancel();
      await openFromTracker();
      await pressTravel();
      await waitFor(() => expect(sentDays()).toHaveLength(2));
      await userEvent.click(await screen.findByRole('button', { name: 'New day' }));
      expect(screen.queryByRole('alert')).toBeNull();
      await pressTravel();
      await waitFor(() => expect(sentDays()).toHaveLength(3));
      const [first, second, third] = sentDays();
      expect(second).toBe(first);
      expect(third).not.toBe(first);
    });

    it('keeps the day after a lost Confirm', async () => {
      api.applyTravel.mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting()]));
      api.confirmTravel.mockRejectedValue(new Error('Network Error'));
      await openFromTracker();
      await pressTravel();
      await userEvent.click(await screen.findByRole('button', { name: 'Apply' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Press Apply again');
      await cancel();
      await openFromTracker();
      await pressTravel();
      await waitFor(() => expect(sentDays()).toHaveLength(2));
      expect(sentDays()[1]).toBe(sentDays()[0]);
    });

    it('keeps the day while part of the group has it and one still waits', async () => {
      api.applyTravel.mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting({ status: 'applied' }), waiting({ characterId: 'b', name: 'Tovi', after: n(6) })], { mode: 'auto', timePassed: true }));
      await openFromTracker();
      await pressTravel();
      await screen.findByText(/Tovi waits for Apply/);
      await cancel();
      await openFromTracker();
      await pressTravel();
      await waitFor(() => expect(sentDays()).toHaveLength(2));
      expect(sentDays()[1]).toBe(sentDays()[0]);
    });
  });

  it('stays with a sheet that changed, and confirms against its present numbers', async () => {
    api.applyTravel.mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting()]));
    api.confirmTravel.mockResolvedValue({ dayId: 'd', characters: [{ characterId: 'a', name: 'Maren', status: 'changed', present: n(2), reasons: ['x'] }], timePassed: false });
    const onClose = open();
    await pressTravel();
    await userEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Sheet changed')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(api.confirmTravel.mock.lastCall![1].characters).toEqual([{ characterId: 'a', ...n(1), before: n(2) }]);
  });

  it('asks the check of those who roll, through the check card’s request, shows its refusal, and asks again', async () => {
    requestCheck.mockResolvedValue({ ok: false, error: 'Too many open checks.' });
    api.applyTravel.mockImplementation(async (_c: string, r: TravelRequest & { dayId: string }) => applied(r, [waiting()]));
    open();
    await userEvent.click(screen.getByRole('radio', { name: 'Forage' }));
    await userEvent.click(within(screen.getByText('Who rolls').closest('.row')!.parentElement!).getByRole('button', { name: 'Maren' }));
    await pressTravel();
    expect(api.applyTravel.mock.lastCall![1].check).toEqual({ purpose: 'forage', dc: 12 });
    expect(requestCheck).toHaveBeenCalledExactlyOnceWith({ targets: [{ characterId: 'b' }], check: { kind: 'skill', skill: 'survival' }, dc: 12 });
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many open checks.');
    requestCheck.mockResolvedValue({ ok: true });
    await userEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ask again' })).toBeNull());
    expect(requestCheck.mock.calls[1]).toEqual(requestCheck.mock.calls[0]);
    expect(api.applyTravel).toHaveBeenCalledTimes(1);
  });
});
