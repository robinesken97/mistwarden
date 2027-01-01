// Added for Mistwarden on 2027-01-01.
// Dev only: /dev/themes-table?scene=travel, a day's journey on a travel map of our own (valley.webp, drawn by valley.draw.mjs).
//   &s=empty (default) the morning, no route yet; route, stopped, arrived: the same day further on
//   &player  what the server would send a player: no route, no stop, no hidden place
// The server's part (POST .../maps/:id/travel) is answered here, so the whole walk can be pressed through. Names are invented.

import { create } from 'zustand';
import api from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import { TokenDisposition, TokenType, type CampaignMap, type Token } from '@/types';
import type { MapTravel, MapTravelRequest, TravelApplied, TravelForecast, TravelNumbers, TravelPreview, TravelRequest, TravelResult } from '@/types/travel';
import { advanceDate, dayOf, type GameDate } from '@/utils/calendar';
import { cellAt, cellCentre, type GridFrame } from '@/utils/tokenCentre';
import { FEET_PER_MILE, fiveMinutes, MILES_PER_HOUR, planRoute, routeCells, type RoutePoint } from '@/utils/travelRoute';
import { PLAYER, token } from '../panelHarness';
import type { ReadmeScene } from './readmeScenes';
import picture from './valley.webp';
import castle from './valley-castle.webp';
import mill from './valley-mill.webp';
import stones from './valley-stones.webp';
import village from './valley-village.webp';
import valley from './valley.json';

const CELL = 70;
const MILES_PER_CELL = 0.25;
const MAP = { width: 46, height: 30, imageUrl: picture, name: 'The Hollow Valley', gridType: 'hexFlat' as const, feetPerSquare: MILES_PER_CELL * FEET_PER_MILE, showGrid: true };
const FRAME: GridFrame = { width: MAP.width, height: MAP.height, gridSize: CELL, gridType: MAP.gridType, gridOffsetX: 0, gridOffsetY: 0 };
/** A place of valley.json (squares from the top left corner) as the grid's own cell. */
const cellOf = ([x, y]: number[]) => cellAt({ x: x! * CELL, y: y! * CELL }, FRAME);

const points: RoutePoint[] = [...valley.road.map(cellOf), ...valley.track.slice(1).map((p) => ({ ...cellOf(p), hard: true }))];
/** Leaves no cell twice where the drawing bends tightly. */
const WAY = routeCells(points, FRAME).filter((c, i, all) => i === 0 || c.x !== all[i - 1]!.x || c.y !== all[i - 1]!.y);
const START = WAY[0]!, END = WAY[WAY.length - 1]!;

const object = (id: string, name: string, at: { x: number; y: number }, imageUrl: string, extra: Partial<Token> = {}) =>
  token(id, name, TokenType.OBJECT, TokenDisposition.NEUTRAL, { position: at, imageUrl, showHpBar: false, size: { width: 2, height: 2 }, ...extra } as Partial<Token>);
const PLACES = [
  object('village', 'Ashford', START, village, { sceneId: 'ashford' }),
  object('castle', 'Greywatch Keep', END, castle, { sceneId: 'greywatch', visible: false }),
  object('mill', 'The Old Mill', cellOf(valley.mill), mill, { visible: false }),
  object('stones', 'Standing Stones', cellOf(valley.stones), stones, { visible: false }),
];

const PEOPLE = [['corvin', 'Corvin', 6], ['maren', 'Maren', 4], ['tamsin', 'Tamsin', 5], ['pell', 'Pell', 3]] as const;
const WOLVES: NonNullable<MapTravel['stop']> = { encounter: { name: '2 Wolves', table: 'Random encounters', roll: 4, icon: 'beast' } };
/** The cell the wolves come at, three miles out. */
const WOLVES_AT = 12;

interface Journey { travel: MapTravel; date: GameDate; at: { x: number; y: number } }
const MORNING: GameDate = { day: dayOf(1203, 11, 27), minute: 10 * 60 };
const bare = (cells: readonly RoutePoint[]) => cells.map(({ x, y }) => ({ x, y }));
const hoursOf = (cells: readonly RoutePoint[]) => planRoute(cells, { milesPerCell: MILES_PER_CELL, milesPerHour: MILES_PER_HOUR.normal, hoursToday: 24, hoursADay: 24 }).hours;

/** The day at each of its moments. Between the wolves and the road again lie a fight and a short rest: 70 minutes. */
const MOMENTS: Record<string, () => Journey> = {
  empty: () => ({ travel: { trail: [], today: { hours: 0, miles: 0 } }, date: MORNING, at: START }),
  route: () => ({ travel: { trail: [], route: WAY, today: { hours: 0, miles: 0 } }, date: MORNING, at: START }),
  stopped: () => ({ travel: { trail: bare(WAY.slice(0, WOLVES_AT + 1)), route: WAY.slice(WOLVES_AT), stop: WOLVES, today: { hours: 1, miles: 3 } }, date: advanceDate(MORNING, 60), at: WAY[WOLVES_AT]! }),
  arrived: () => ({
    travel: { trail: bare(WAY), stop: { placeTokenId: 'castle' }, today: { hours: hoursOf(WAY), miles: (WAY.length - 1) * MILES_PER_CELL } },
    date: advanceDate(MORNING, 70 + fiveMinutes(hoursOf(WAY))), at: END,
  }),
};

const Q = new URLSearchParams(window.location.search);
export const useJourney = create<Journey>(() => (MOMENTS[Q.get('s') ?? 'empty'] ?? MOMENTS.empty!)());

/** A player is sent the trail alone. */
export const travelMap = (travel: MapTravel): Partial<CampaignMap> => ({ travel: PLAYER ? { trail: travel.trail } : travel });

/** What the party has seen: a mile and a half around the trail and the place they left. */
export const seenOnTheWay = (x: number, y: number): boolean => {
  const { travel } = useJourney.getState();
  return [START, ...travel.trail].some((c) => { const p = cellCentre(c, FRAME); return Math.hypot(p.x - x, p.y - y) <= 6.5 * CELL; });
};

const party = token('party', 'The party', TokenType.PLAYER, TokenDisposition.FRIENDLY, { icon: 'person', party: true, position: useJourney.getState().at, size: { width: 2, height: 2 }, showHpBar: false, controlledBy: null } as Partial<Token>);

export const TRAVEL_SCENE: ReadmeScene = {
  map: MAP as unknown as ReadmeScene['map'],
  turn: 'party',
  tokens: [...PLACES.filter((t) => !PLAYER || t.visible), party],
  areas: [],
};

const numbers = (): TravelNumbers => ({ exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 0 });
const FED = { food: { daysWithoutFood: 0, exhaustionLevels: 0, reason: 'Ate enough' }, water: { save: null, exhaustionLevels: 0, reason: 'Drank enough' } };
const previewOf = (request: TravelRequest): TravelPreview => ({
  miles: MILES_PER_HOUR[request.pace] * request.hours, hotWeather: false,
  pace: { name: request.pace, milesPerHour: MILES_PER_HOUR[request.pace], milesPerDay: MILES_PER_HOUR[request.pace] * 8, passivePerceptionModifier: request.pace === 'fast' ? -5 : 0, canUseStealth: request.pace === 'slow', reasons: [] },
  characters: PEOPLE.filter(([id]) => request.characterIds.includes(id)).map(([id, name, rations]): TravelForecast => ({
    characterId: id, name, status: 'ready', saves: [], ...FED, waterIfMarchFails: null, before: numbers(), best: numbers(), worst: numbers(), reasons: [], rations: [{ name: 'Rations', quantity: rations }],
  })),
});

/** As the server would: the encounter is rolled before the party moves, and only the hours to it pass. */
async function travelOnMap(_campaign: string, _map: string, request: MapTravelRequest): Promise<TravelApplied> {
  const { travel, date } = useJourney.getState();
  const plan = planRoute(request.route, { milesPerCell: MILES_PER_CELL, milesPerHour: MILES_PER_HOUR[request.pace], hoursToday: (request.hours || 8) - (travel.today?.hours ?? 0), hoursADay: 8 });
  const wolves = travel.trail.length === 0 && plan.days[0]! > WOLVES_AT;
  const to = wolves ? WOLVES_AT : plan.days[0]!;
  const walked = request.route.slice(0, to + 1), ahead = request.route.slice(to);
  const end = walked[walked.length - 1]!;
  const place = PLACES.find((p) => p.position.x === end.x && p.position.y === end.y);
  const hours = hoursOf(walked);
  useGameStore.getState().applyTokenMove('party', { x: end.x, y: end.y });
  useJourney.setState({
    at: end, date: advanceDate(date, fiveMinutes(hours)),
    travel: {
      trail: [...travel.trail, ...bare(walked.slice(travel.trail.length ? 1 : 0))], ...(ahead.length > 1 && { route: ahead }),
      stop: wolves ? WOLVES : place ? { placeTokenId: place.id } : null,
      today: { hours: (travel.today?.hours ?? 0) + hours, miles: (travel.today?.miles ?? 0) + to * MILES_PER_CELL },
    },
  });
  const preview = previewOf({ ...request, hours });
  return { ...preview, dayId: request.dayId, mode: 'auto', timePassed: true, characters: PEOPLE.map(([id, name]): TravelResult => ({ characterId: id, name, status: 'applied', reasons: [], ...FED })) };
}

/** Called once by the page where this scene is asked for. */
export function answerTravel(): void {
  Object.assign(api, {
    getCampaignCharacters: async () => ({ roster: PEOPLE.map(([id, name]) => ({ userId: id, userName: name, userAvatar: null, role: 'PLAYER', joinedAt: '2026-12-01T00:00:00.000Z', characters: [{ id, name, tokenImageUrl: null, gameSystem: 'FIFTH_EDITION', userId: id, hp: { current: 40, max: 40, temp: 0 } }] })) }),
    previewTravel: async (_id: string, request: TravelRequest) => previewOf(request),
    updateToken: async () => ({}),
    travelOnMap,
  });
}
