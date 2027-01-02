// Added for Mistwarden on 2027-01-01.
/** What the Travel card's bright button is at each stop: the fight, the way on, the night's rest, the place's own scene. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TokenType, type Token } from '@/types';
import type { MapTravel } from '@/types/travel';

const SCENES = [{ id: 'inn', name: 'Inn' }, { id: 'pond', name: 'Pond' }, { id: 'wood', name: 'Wood', isTemplate: true }, { id: 'valley', name: 'Valley', feetPerSquare: 1320 }];
const h = vi.hoisted(() => ({ maps: [] as unknown[], calendar: null as unknown, pass: vi.fn(), toast: vi.fn() }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1', maps: h.maps, calendar: h.calendar } }) }));
vi.mock('@/hooks/useCampaignCharacters', () => ({ useCampaignCharacters: () => ({ isSuccess: true, characters: [{ id: 'a', npc: false }, { id: 'keeper', npc: true }, { id: 'b', npc: false }] }) }));
vi.mock('@/services/socket', () => ({ default: { emitTimePass: h.pass } }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: h.toast }) }));
vi.mock('../../TravelDay', async (original) => ({ ...(await original<object>()), default: () => null }));

import { NOTHING_BEFORE, useBeforeFight } from '@/stores/beforeFightStore';
import { newTravelDay } from '../../TravelDay';
import TravelCard from '../TravelCard';
import type { TravelRoute } from '../useTravelRoute';

const WOLVES = { name: '2 Wolves', table: 'Road', roll: 4, creatures: [{ name: 'Wolf', count: 2 }] };
const travel = { enter: vi.fn(), go: vi.fn(), undo: vi.fn() };
const showPlace = vi.fn();
const show = (journey: object, over: Partial<TravelRoute> = {}, tokens: Token[] = []) => render(
  <TravelCard tokens={tokens} strip={false} onShowPlace={showPlace} onOpenScene={vi.fn()} travel={{
    ...travel, plan: { miles: 8, hardMiles: 0, hours: 3, days: [4], lastHours: 3 }, cells: [{ x: 1, y: 1 }, { x: 5, y: 1 }], passes: [], day: newTravelDay(), journey: journey as MapTravel,
    changed: false, canUndo: true, busy: false, problem: null, hard: false, dayOpen: false, setDay: vi.fn(), setDayOpen: vi.fn(), setHard: vi.fn(), clear: vi.fn(), close: vi.fn(), takeBack: vi.fn(), ...over,
  } as unknown as TravelRoute} />,
);
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const buttons = () => screen.getAllByRole('button').map((b) => b.textContent).filter((t) => /^(Go on|Go on resting|Travel on|Fight|Travel|Undo|Go on today|March on, forced march|Long rest, then on in the morning|Show place|Open scene)$/.test(t ?? ''));

beforeEach(() => { vi.clearAllMocks(); h.maps = SCENES; h.calendar = null; useBeforeFight.setState(NOTHING_BEFORE); });

it('offers the fight on the scene used last, with the party and what was rolled', async () => {
  show({ trail: [], lastSceneId: 'pond', stop: { encounter: WOLVES } });
  expect(buttons()).toEqual(['Go on', 'Fight']);
  await press('Fight');
  expect(travel.enter).toHaveBeenCalledWith({ sceneId: 'pond', characterIds: ['a', 'b'], creatures: WOLVES.creatures }, expect.any(Function));
  await press('Go on');
  expect(travel.go).toHaveBeenCalledWith(['a', 'b']);
});

it('makes a scene from a template where there is no other', async () => {
  h.maps = SCENES.filter((m) => m.isTemplate);
  show({ trail: [], stop: { encounter: WOLVES } });
  await press('Fight');
  expect(travel.enter.mock.calls[0]![0]).toMatchObject({ templateId: 'wood' });
});

it('goes on after the fight, and where there is no scene at all', () => {
  const { unmount } = show({ trail: [], stop: { encounter: { ...WOLVES, fought: true } } });
  expect(buttons()).toEqual(['Go on']);
  expect(screen.getByText('Fought')).toBeTruthy();
  unmount();
  h.maps = [];
  show({ trail: [], stop: { encounter: WOLVES } });
  expect(buttons()).toEqual(['Go on']);
});

it('rests at the day\'s end in one press, and says what marching on means only where it is a forced march', async () => {
  const { unmount } = show({ trail: [], stop: { night: true, why: 'day' }, today: { miles: 24, hours: 8 } });
  expect(buttons()).toEqual(['Long rest, then on in the morning', 'March on, forced march']);
  expect(screen.getByText(/^Going on after 8 hours is a forced march/)).toBeTruthy();
  await press('Long rest, then on in the morning');
  expect(travel.go).toHaveBeenCalledWith(['a', 'b'], 'long');
  unmount();
  show({ trail: [], stop: { night: true, why: 'chosen' }, today: { miles: 12, hours: 4 } });
  expect(buttons()).toEqual(['Long rest, then on in the morning', 'Go on today']);
  expect(screen.getByText('The hours chosen for today are walked')).toBeTruthy();
  expect(screen.queryByText(/forced march/)).toBeNull();
});

it('goes on without a rest once the calendar shows a new day', async () => {
  show({ trail: [], stop: { night: true } }, { newDay: true });
  expect(screen.getByText('A new day has begun')).toBeTruthy();
  await press('Go on');
  expect(travel.go).toHaveBeenCalledWith(['a', 'b']);
});

it('puts a broken long rest first, before a new day and the night\'s own rest', async () => {
  useBeforeFight.setState({ night: { restMinutes: 480, restedMinutes: 60, brokenMinutes: 0, by: { text: 'A dead horse lies on the road.' }, awake: [], asleep: [] } });
  h.pass.mockResolvedValue({ ok: true, ended: 0, offered: 2 });
  for (const newDay of [false, true]) {
    const { unmount } = show({ trail: [], stop: { night: true, why: 'day' } }, { newDay });
    expect(buttons()).toEqual(['Go on resting', 'Travel on']);
    expect(screen.getByText('7 hours of rest to go')).toBeTruthy();
    expect(screen.getByText('The long rest is broken by an encounter after 1 hour.')).toBeTruthy();
    unmount();
  }
  show({ trail: [], stop: { night: true } });
  await press('Go on resting');
  expect(h.pass).toHaveBeenCalledWith({ rest: 'long', resume: true });
  expect(h.toast).toHaveBeenCalledWith('The long rest is over. 2 characters have a rest card.', 'success');
  expect(travel.go).not.toHaveBeenCalled();
});

it('opens the scene of the place reached', async () => {
  const keep = { id: 'keep', name: 'Keep', type: TokenType.OBJECT, sceneId: 'inn', visible: false, position: { x: 1, y: 1 }, size: { width: 1, height: 1 } } as unknown as Token;
  show({ trail: [], stop: { placeTokenId: 'keep' } }, {}, [keep]);
  await press('Open scene');
  expect(travel.enter).toHaveBeenCalledWith({ sceneId: 'inn', characterIds: ['a', 'b'] }, expect.any(Function));
  expect(buttons()).toEqual(['Show place', 'Open scene']);
});

it('takes the route for a new one once it is changed at a stop', () => {
  show({ trail: [], stop: { encounter: WOLVES } }, { changed: true });
  expect(buttons()).toEqual(['Undo', 'Travel']);
});

it('takes an NPC sheet of the DM along only where it was picked', async () => {
  show({ trail: [], stop: { encounter: WOLVES } }, { day: newTravelDay({ ...newTravelDay().draft, going: ['a', 'keeper'] }) });
  await press('Fight');
  expect(travel.enter.mock.calls[0]![0]).toMatchObject({ characterIds: ['a', 'keeper'] });
});

it('says when they stopped and what time it is since, and at the day\'s end the hours walked', () => {
  h.calendar = { day: 3, minute: 730 };
  const at = { day: 3, minute: 660 };
  const { unmount } = show({ trail: [], stop: { encounter: { ...WOLVES, fought: true }, at } });
  expect(screen.getByText('Stopped at 11:00')).toBeTruthy();
  expect(screen.getByText('Now 12:10')).toBeTruthy();
  unmount();
  show({ trail: [], stop: { night: true, why: 'day', at: h.calendar }, today: { miles: 24, hours: 8 } });
  expect(screen.getByText('Stopped for the day at 12:10')).toBeTruthy();
  expect(screen.getByText("The day's march is done")).toBeTruthy();
  expect(screen.getByText('Walked 8 h')).toBeTruthy();
  expect(screen.queryByText(/^Now/)).toBeNull();
});

it('says how to go on from a place that is shown and has no scene', () => {
  const stones = { id: 'stones', name: 'Standing Stones', type: TokenType.OBJECT, visible: true, position: { x: 1, y: 1 }, size: { width: 1, height: 1 } } as unknown as Token;
  show({ trail: [], stop: { placeTokenId: 'stones' } }, { plan: { miles: 0, hardMiles: 0, hours: 0, days: [], lastHours: 0 } as unknown as TravelRoute['plan'], cells: [] }, [stones]);
  expect(buttons()).toEqual([]);
  expect(screen.getByText('Draw on from the party to travel further.')).toBeTruthy();
});

it('calls a march ended before the eighth hour stopped, not done', () => {
  show({ trail: [], stop: { night: true, why: 'day' }, today: { miles: 23.5, hours: 7.83 } });
  expect(screen.getByText('Stopped for the day')).toBeTruthy();
  expect(screen.getByText('The next stretch would pass 8 hours.')).toBeTruthy();
  expect(screen.queryByText("The day's march is done")).toBeNull();
  expect(buttons()).toEqual(['Long rest, then on in the morning', 'March on, forced march']);
});

it('gives no reason for a stop that has none, and tells a forced march from the day\'s', () => {
  const today = { miles: 24, hours: 8 };
  const { unmount } = show({ trail: [], stop: { night: true }, today }, { marched: true });
  expect(screen.getByText('Stopped for the day')).toBeTruthy();
  expect(screen.queryByText(/is done|are walked|^Walked/)).toBeNull();
  unmount();
  show({ trail: [], stop: { night: true, why: 'forced' }, today: { miles: 30, hours: 10 } });
  expect(screen.getByText('The forced march is done')).toBeTruthy();
});

it('names them again at a stop, a night or an encounter', async () => {
  const mill = { id: 'mill', name: 'Mill', type: TokenType.OBJECT } as unknown as Token;
  for (const stop of [{ night: true }, { encounter: WOLVES }]) {
    const { unmount } = show({ trail: [], stop }, { passes: [mill] });
    await press('Show Mill');
    expect(showPlace).toHaveBeenLastCalledWith(mill);
    unmount();
  }
});

it('names the hidden places the way passes before they set out, three at most, and shows one on a press', async () => {
  const passes = ['Mill', 'Stones', 'Cave', 'Tower', 'Tomb'].map((name) => ({ id: name, name, type: TokenType.OBJECT }) as unknown as Token);
  const { unmount } = show({ trail: [] }, { passes });
  expect(screen.getAllByText(/^The way passes/).map((el) => el.textContent)).toEqual(['The way passes Mill', 'The way passes Stones', 'The way passes Cave']);
  expect(screen.getByText('and 2 more')).toBeTruthy();
  await press('Show Stones');
  expect(showPlace).toHaveBeenCalledWith(passes[1]);
  unmount();
  show({ trail: [] }, { passes: passes.slice(0, 1) });
  expect(screen.queryByText(/more$/)).toBeNull();
});

it('takes the last walk back with a button of its own where there is no other, on the second press', async () => {
  const takeBack = vi.fn();
  const stones = { id: 'stones', name: 'Standing Stones', type: TokenType.OBJECT, visible: true, position: { x: 1, y: 1 }, size: { width: 1, height: 1 } } as unknown as Token;
  show({ trail: [], stop: { placeTokenId: 'stones' }, canTakeBack: true }, { takeBack, plan: { miles: 0, hardMiles: 0, hours: 0, days: [], lastHours: 0 } as unknown as TravelRoute['plan'], cells: [] }, [stones]);
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  await press('Take back the last walk');
  expect(takeBack).not.toHaveBeenCalled();
  await press('Press again, time and rations too');
  expect(takeBack).toHaveBeenCalledOnce();
});
