// Added for Mistwarden on 2027-01-01.
/** The encounter cards from the server's events: strip, card, waiting, a retried part, and the player's card. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/contexts/ToastContext';
import ToastContainer from '@/components/common/ToastContainer';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import type { Campaign, CombatantEntry } from '@/types';
import type { EncounterSpottedEvent } from '@/types/encounters';
import { api } from '@/services/api';
import TableEncounters from '../TableEncounters';

const listeners = vi.hoisted(() => new Map<string, (data: unknown) => void>());
const socket = vi.hoisted(() => {
  const on = (event: string) => (cb: (data: unknown) => void) => { listeners.set(event, cb); };
  return {
    onEncounterSpotted: on('encounter.spotted'), onEncounterClosed: on('encounter.closed'), onInitiativeMissing: on('initiative.missing'), onInitiativeAsk: on('initiative.ask'), onEncounterNear: on('encounter.near'), onEncounterAttack: on('encounter.attack'), off: vi.fn(),
    onServerRefusal: on('error'), emitInitiativeRequestState: vi.fn(), rollInitiativeGroup: vi.fn(),
    compareStealth: vi.fn(), startEncounter: vi.fn(), dismissEncounter: vi.fn(), resetEncounters: vi.fn(), emitInitiativeRoll: vi.fn(), startPreparedCombat: vi.fn(), callOffInitiative: vi.fn(),
    joinEncounter: vi.fn(), askPartyStealth: vi.fn(), emitTimePass: vi.fn(), wake: vi.fn(),
  };
});
const join = vi.hoisted(() => ({ epoch: 1 }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket, joinedEpoch: join.epoch }), useOptionalWebSocket: () => ({ socket }) }));

const event: EncounterSpottedEvent = {
  encounterId: 'e1', mapId: 'm1', surprise: { surprised: [], unknown: [] }, surpriseWhy: [],
  pairs: [{ creature: { tokenId: 'spy', name: 'Spy', hidden: true }, character: { tokenId: 'aria', name: 'Aria' }, creatureSees: true, characterSees: false, distanceFt: 30, isNew: true }],
};
const entry = (tokenId: string, name: string, over: Partial<CombatantEntry> = {}): CombatantEntry => ({ tokenId, mapId: 'm1', name, imageUrl: '', initiative: null, hp: null, type: 'npc', disposition: 'hostile', characterId: null, ...over });
const ARIA = entry('aria', 'Aria', { type: 'player', characterId: 'c-aria' });
const campaign = { id: 'camp', gameSystem: 'FIFTH_EDITION', rules: {}, maps: [{ id: 'm1', feetPerSquare: 5 }, { id: 'valley', feetPerSquare: 1320 }], characters: [{ id: 'c-aria', userId: 'p1' }], memberships: [{ userId: 'p1', role: 'PLAYER', user: { displayName: 'Ilse' } }] } as unknown as Campaign;

const tell = (name: string, data: unknown) => act(async () => listeners.get(name)!(data));
const order = (combatants: CombatantEntry[], active = false) => act(() => useGameStore.getState().setCombatState({ active, round: 0, currentTokenId: null, combatants }));
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const client = new QueryClient();
const page = (isGm: boolean) => <QueryClientProvider client={client}><ToastProvider><div role="application" aria-label="Map" tabIndex={0} /><TableNoticeHost /><ToastContainer /><TableEncounters isGm={isGm} campaign={campaign} /></ToastProvider></QueryClientProvider>;
const at = (isGm: boolean) => render(page(isGm));
const started = (over = {}) => ({ ok: true, mapId: 'm1', shown: [], added: [], surprised: [], rolls: [], asked: [], failed: [], ...over });

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  useTableChrome.setState({ playerPreview: false });
  useBeforeFight.setState(NOTHING_BEFORE, true);
  order([]);
  join.epoch = 1;
  socket.rollInitiativeGroup.mockResolvedValue({ ok: true, rolls: [] });
  socket.compareStealth.mockResolvedValue({ ok: true, hidden: [] });
  socket.dismissEncounter.mockResolvedValue({ ok: true, dismissed: true });
  socket.resetEncounters.mockResolvedValue({ ok: true });
});

describe('the DM', () => {
  it('is told in the strip, opens the card, and neither shows while looking as a player', async () => {
    at(true);
    await tell('encounter.spotted', event);
    expect(screen.getByText(/^Nobody rolled Stealth, so nobody is surprised\./)).toBeTruthy();
    act(() => useTableChrome.setState({ playerPreview: true }));
    expect(screen.queryByText(/Nobody rolled Stealth/)).toBeNull();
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
    // Only where nothing is set: the player, or another DM, may have been quicker.
    expect(socket.rollInitiativeGroup).toHaveBeenCalledWith({ mapId: 'm1', tokenIds: ['aria'], unsetOnly: true });
    order([{ ...ARIA, initiative: 9 }, entry('spy', 'Spy', { initiative: 12 })]);
    expect(screen.getByText('Everyone has rolled.')).toBeTruthy();
    // Each is pressed once: both wait for the answer.
    const busy = () => ['Start combat', 'Call it off'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled);
    let answer = (_: unknown) => {};
    socket.startPreparedCombat.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await press('Start combat');
    expect([busy(), socket.startPreparedCombat.mock.calls.length]).toEqual([[true, true], 1]);
    await act(async () => answer({ ok: false, error: 'No answer from the server.' }));
    socket.callOffInitiative.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await press('Call it off');
    expect(busy()).toEqual([true, true]);
    await act(async () => answer({ ok: true }));
    order([]);
    expect(screen.queryByText('Everyone has rolled.')).toBeNull();
  });

  it('keeps who was left out and marked through a look as a player and a reconnect, not for another encounter', async () => {
    const { rerender } = at(true);
    const two = { ...event, pairs: [...event.pairs, { ...event.pairs[0], creature: { tokenId: 'rat', name: 'Rat', hidden: false } }], surprise: { surprised: ['aria'], unknown: [] } };
    const marks = () => [screen.getByRole('checkbox', { name: /Rat/ }), screen.getByRole('switch', { name: 'Aria surprised' })].map((el) => el.getAttribute('aria-checked') ?? String((el as HTMLInputElement).checked));
    await tell('encounter.spotted', two);
    await press('Look');
    fireEvent.click(screen.getByRole('checkbox', { name: /Rat/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Aria surprised' }));
    expect(marks()).toEqual(['false', 'false']);
    act(() => useTableChrome.setState({ playerPreview: true }));
    act(() => useTableChrome.setState({ playerPreview: false }));
    expect(marks()).toEqual(['false', 'false']);
    join.epoch = 2;
    rerender(page(true));
    await tell('encounter.spotted', two);
    expect(marks()).toEqual(['false', 'false']);
    await tell('encounter.spotted', { ...two, encounterId: 'e2' });
    await press('Look');
    expect(marks()).toEqual(['true', 'true']);
  });

  it('takes its reason from the event where the server gives it, and reads no log', async () => {
    at(true);
    await tell('encounter.spotted', { ...event, surpriseWhy: [{ tokenId: 'aria', surprised: false, reason: 'noticed', opponents: [{ tokenId: 'spy', total: 9, passive: 13, notices: true }] }] });
    expect(screen.getByText(/^Everyone notices an opponent, so nobody is surprised\./)).toBeTruthy();
    expect(socket.compareStealth).not.toHaveBeenCalled();
  });

  it('forgets the encounter as the page joins again and as a fight runs: one that closed meanwhile is not told', async () => {
    const { rerender } = at(true);
    await tell('encounter.spotted', event);
    expect(screen.getByRole('button', { name: 'Look' })).toBeTruthy();
    join.epoch = 2;
    rerender(page(true));
    expect(screen.queryByRole('button', { name: 'Look' })).toBeNull();
    await tell('encounter.spotted', event);
    expect(screen.getByRole('button', { name: 'Look' })).toBeTruthy();
    order([ARIA], true);
    order([]);
    expect(screen.queryByRole('button', { name: 'Look' })).toBeNull();
  });

  it('dismisses only the encounter it was pressed for', async () => {
    let answer = (_: unknown) => {};
    socket.dismissEncounter.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    at(true);
    await tell('encounter.spotted', event);
    await press('Dismiss');
    await tell('encounter.spotted', { ...event, encounterId: 'e2' });
    await act(async () => answer({ ok: true, dismissed: true }));
    expect(screen.getByRole('button', { name: 'Look' })).toBeTruthy();
  });

  it('announces the strip and moves the focus to the card, and back to the map', async () => {
    socket.startEncounter.mockImplementationOnce(async () => { order([ARIA, entry('spy', 'Spy', { initiative: 12 })]); return started(); });
    at(true);
    await tell('encounter.spotted', event);
    expect(screen.getAllByRole('status').map((el) => el.textContent).join()).toContain('Spy meets Aria.');
    await press('Look');
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Encounter' }));
    await press('Dismiss');
    expect(document.activeElement).toBe(screen.getByRole('application', { name: 'Map' }));
    await tell('encounter.spotted', event);
    await press('Roll initiative');
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Initiative' }));
  });

  it('keeps the encounter and says why where nobody came into the order', async () => {
    socket.startEncounter.mockResolvedValueOnce(started({ failed: [{ step: 'add', tokenIds: ['spy', 'aria'], error: 'No longer on the map' }] }));
    at(true);
    await tell('encounter.spotted', event);
    await press('Roll initiative');
    expect(screen.getByText('No longer on the map.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Look' })).toBeTruthy();
  });
});

describe('the DM, around a fight', () => {
  const near = { encounterId: 'n1', mapId: 'm1', groups: [{ creatures: ['Goblin 1', 'Goblin 2', 'Goblin 3'].map((name, i) => ({ tokenId: `g${i}`, name })), nearestFt: 60, isNew: true }] };
  it('hears that creatures are near and asks the party for Stealth, not at a pace that forbids it', async () => {
    socket.askPartyStealth.mockResolvedValue({ ok: true });
    at(true);
    await tell('encounter.near', near);
    expect(screen.getAllByText(/are near, about 60 ft away\./).map((el) => el.textContent)).toEqual(['3 goblins are near, about 60 ft away.', '3 goblins are near, about 60 ft away.']);
    act(() => useBeforeFight.setState({ pace: { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } }));
    expect((screen.getByRole('button', { name: 'Sneak' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/^At a fast pace nobody can sneak\./)).toBeTruthy();
    act(() => useBeforeFight.setState({ pace: null }));
    await press('Sneak');
    expect(socket.askPartyStealth).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Sneak' })).toBeNull();
  });

  it('rolls initiative out of an attack with the surprise the event brings, and an encounter goes first', async () => {
    socket.startEncounter.mockResolvedValue(started());
    at(true);
    await tell('encounter.attack', { mapId: 'm1', attacker: { tokenId: 'aria', name: 'Aria' }, target: { tokenId: 'spy', name: 'Spy' }, surprise: { surprised: ['spy'], unknown: [] }, surpriseWhy: [] });
    expect(screen.getByText('Spy notices no opponent and would be surprised.')).toBeTruthy();
    await tell('encounter.spotted', event);
    expect(screen.queryByText(/attacks Spy before combat/)).toBeNull();
    await tell('encounter.closed', { encounterId: 'e1', reason: 'map' });
    await press('Roll initiative');
    expect(socket.startEncounter).toHaveBeenCalledWith({ mapId: 'm1', tokenIds: ['aria', 'spy'], show: [], surprised: ['spy'] });
  });

  it('adds a second group to the fight that runs and says who is surprised and what did not work', async () => {
    socket.joinEncounter.mockResolvedValue(started({ added: ['spy'], surprised: ['spy'], failed: [{ step: 'show', tokenIds: ['spy'], error: 'Still under the fog' }] }));
    at(true);
    order([{ ...ARIA, initiative: 9 }], true);
    await tell('encounter.spotted', event);
    expect(screen.queryByRole('button', { name: 'Look' })).toBeNull();
    await tell('encounter.spotted', { ...event, duringFight: true });
    await press('Add to combat');
    expect(socket.joinEncounter).toHaveBeenCalledWith({ mapId: 'm1', tokenIds: ['spy'], show: ['spy'], surprised: [] });
    expect(screen.getByText('Spy joins combat. Spy is surprised.')).toBeTruthy();
    expect(screen.getByText('Spy: In combat, but the players do not see it. Still under the fog.')).toBeTruthy();
  });

  it('leaves out who already fights, from the card and from all three lists it sends', async () => {
    socket.joinEncounter.mockResolvedValue(started({ added: ['rat'] }));
    at(true);
    order([{ ...ARIA, initiative: 9 }, entry('spy', 'Spy', { initiative: 12 })], true);
    const rat = { ...event.pairs[0], creature: { tokenId: 'rat', name: 'Rat', hidden: true } };
    await tell('encounter.spotted', { ...event, duringFight: true, pairs: [...event.pairs, rat], surprise: { surprised: ['spy', 'rat'], unknown: [] } });
    await press('Look');
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label') ?? box.closest('label')?.textContent ?? box.textContent).join()).not.toContain('Spy');
    expect(screen.queryByRole('switch', { name: 'Spy surprised' })).toBeNull();
    await press('Add to combat');
    expect(socket.joinEncounter).toHaveBeenCalledWith({ mapId: 'm1', tokenIds: ['rat'], show: ['rat'], surprised: ['rat'] });
  });

  it('puts the attack away with the map it was on and with a token that is gone', async () => {
    const hit = { mapId: 'm1', attacker: { tokenId: 'aria', name: 'Aria' }, target: { tokenId: 'spy', name: 'Spy' }, surprise: { surprised: [], unknown: [] }, surpriseWhy: [] };
    const onMap = (mapId: string, ...ids: string[]) => act(() => useGameStore.getState().setTokens(ids.map((id) => ({ id, name: id, type: 'NPC', visible: id !== 'spy' }) as never), mapId));
    const strip = () => screen.queryByText(/Roll initiative shows Spy to the players\.$/);
    at(true);
    onMap('m1', 'aria', 'spy');
    await tell('encounter.attack', hit);
    expect(strip()).not.toBeNull();
    onMap('m2', 'aria', 'spy');
    expect(strip()).toBeNull();
    onMap('m1', 'aria', 'spy');
    await tell('encounter.attack', hit);
    onMap('m1', 'aria');
    expect(strip()).toBeNull();
  });

  it('tells of a broken night until it is put away, wakes, goes on and ends', async () => {
    const night = { restMinutes: 480, restedMinutes: 180, brokenMinutes: 0, by: { text: '3 wolves', creatures: [{ count: 3, name: 'Wolf' }] }, awake: [{ characterId: 'b', name: 'Borin' }], asleep: [{ characterId: 'c-aria', name: 'Aria' }] };
    socket.wake.mockResolvedValue({ ok: true, woken: ['Aria'] });
    socket.emitTimePass.mockResolvedValue({ ok: true, ended: [], night: { ...night, restedMinutes: 240 } });
    at(true);
    act(() => useBeforeFight.setState({ night }));
    expect(screen.getAllByText('The long rest is broken by 3 Wolves after 3 hours.')).toHaveLength(2);
    expect(screen.getByText('Borin is awake, Aria is asleep. 5 hours of rest to go.')).toBeTruthy();
    await press('Look');
    await press('Wake Aria');
    expect(socket.wake).toHaveBeenLastCalledWith({ characterId: 'c-aria' });
    await press('End the night');
    expect(socket.wake).toHaveBeenLastCalledWith({ end: true });
    await press('Go on resting');
    expect(socket.emitTimePass).toHaveBeenCalledWith({ rest: 'long', resume: true });
    await press('Close');
    await press('Later');
    expect(screen.getByText('The long rest waits in Pass time.')).toBeTruthy();
    expect(screen.queryByText('The long rest is broken by 3 Wolves after 3 hours.')).toBeNull();
    act(() => useBeforeFight.setState({ night: { ...night, restedMinutes: 240 } }));
    expect(screen.getAllByText('The long rest is broken by 3 Wolves after 4 hours.')).toHaveLength(2);
  });
});

describe('a night broken by creatures', () => {
  const night = { restMinutes: 480, restedMinutes: 180, brokenMinutes: 0, by: { text: 'Wolves', creatures: [{ count: 1, name: 'Wolf' }] }, awake: [], asleep: [{ characterId: 'c-aria', name: 'Aria' }] };
  const brightOf = () => screen.getAllByRole('button').filter((b) => /(^| )bg-accent( |$)/.test(b.className)).map((b) => b.textContent);
  const answer = { start: { mapId: 'm1', tokenIds: ['aria', 'wolf'], show: ['wolf'], surprised: ['aria'] }, met: [{ tokenId: 'aria', name: 'Aria' }, { tokenId: 'wolf', name: 'Wolf' }] };
  const on = (tokensMapId: string) => act(() => useGameStore.setState({ tokensMapId }));

  it('leads to the fight with them, in the strip and on the card, where resting on stays at hand', async () => {
    const asked = vi.spyOn(api, 'fightOfTheNight').mockResolvedValue(answer);
    socket.startEncounter.mockImplementation(async () => { order([ARIA, entry('wolf', 'Wolf', { initiative: 12 })]); return started({ surprised: ['aria'] }); });
    at(true);
    on('m1');
    act(() => useBeforeFight.setState({ night }));
    expect(brightOf()).toEqual(['Fight']);
    await press('Look');
    expect(brightOf()).toEqual(['Fight']);
    await press('Go on resting');
    expect(socket.emitTimePass).toHaveBeenCalledWith({ rest: 'long', resume: true });
    await press('Fight');
    expect(asked).toHaveBeenCalledWith('camp', 'm1');
    expect(socket.startEncounter).toHaveBeenCalledWith(answer.start);
    await tell('initiative.missing', { tokens: [{ tokenId: 'aria', mapId: 'm1', name: 'Aria', userIds: ['p1'] }] });
    expect(screen.getByRole('button', { name: 'Call it off' })).toBeTruthy();
  });

  it('says why where the server refuses, and starts nothing', async () => {
    vi.spyOn(api, 'fightOfTheNight').mockRejectedValue({ response: { data: { message: 'None of the characters is on this map' } } });
    at(true);
    on('m1');
    act(() => useBeforeFight.setState({ night }));
    await press('Fight');
    expect(screen.getByText('None of the characters is on this map.')).toBeTruthy();
    expect(socket.startEncounter).not.toHaveBeenCalled();
  });

  it.each([
    ['nothing the table knows broke it', { by: { text: 'Howling' } }, 'm1'], ['the fight has been', { fought: true as const }, 'm1'], ['the map is a travel map', {}, 'valley'],
  ])('goes on resting first where %s', (_why, more, map) => {
    at(true);
    on(map);
    act(() => useBeforeFight.setState({ night: { ...night, ...more } }));
    expect(screen.queryByRole('button', { name: 'Fight' })).toBeNull();
    expect(brightOf()).toEqual(['Go on resting']);
  });
});

describe('a player', () => {
  it('rolls for each creature asked for, sees the totals, and the card goes with the start of the fight', async () => {
    at(false);
    const owl = entry('owl', 'Owl');
    order([ARIA, owl]);
    await tell('initiative.ask', { tokens: [{ tokenId: 'aria', mapId: 'm1', bonus: 3 }, { tokenId: 'owl', mapId: 'm1', bonus: 0 }] });
    expect([screen.getByText('Bonus +3'), screen.getByText('No bonus')]).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Total of Owl'), { target: { value: '12' } });
    await press('Use 12, roll for 1');
    expect(socket.emitInitiativeRoll.mock.calls).toEqual([[{ tokenId: 'aria', mapId: 'm1' }], [{ tokenId: 'owl', mapId: 'm1', typed: { total: 12 } }]]);
    order([{ ...ARIA, initiative: 17 }, { ...owl, initiative: 12 }]);
    await tell('initiative.ask', { tokens: [] });
    expect(screen.getByText('17')).toBeTruthy();
    expect(screen.getByText('You have rolled. The DM starts combat.')).toBeTruthy();
    order([{ ...ARIA, initiative: 17 }, { ...owl, initiative: 12 }], true);
    expect(screen.queryByText('17')).toBeNull();
  });

  it('rolls once however often it is pressed, and again after a refusal', async () => {
    at(false);
    order([ARIA]);
    await tell('initiative.ask', { tokens: [{ tokenId: 'aria', mapId: 'm1' }] });
    const roll = () => screen.getByRole('button', { name: 'Roll' });
    await act(async () => { fireEvent.click(roll()); });
    await act(async () => { fireEvent.click(roll()); });
    expect(socket.emitInitiativeRoll).toHaveBeenCalledOnce();
    await tell('error', { message: 'The session is paused.' });
    await act(async () => { fireEvent.click(roll()); });
    expect(socket.emitInitiativeRoll).toHaveBeenCalledTimes(2);
  });

  it('shows nothing for a creature that left the order', async () => {
    at(false);
    order([ARIA]);
    await tell('initiative.ask', { tokens: [{ tokenId: 'aria', mapId: 'm1' }] });
    expect(screen.getByText('Aria')).toBeTruthy();
    await tell('initiative.ask', { tokens: [] });
    expect(screen.queryByText('Aria')).toBeNull();
  });
});
