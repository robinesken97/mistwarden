// Added for Mistwarden on 2027-01-01.
// Dev only: /dev/themes-table?scene=travel, a day's journey on a travel map of our own (valley.webp, drawn by valley.draw.mjs).
//   &s=empty (default) the morning, no route yet; route, stopped, back (from the fight), arrived: the same day further on
//   &s=prepare, fight  the fight's own scene, open for the DM alone, then with everyone on it
//   &s=night  a longer way, where the day's march has ended
//   &s=slept  the next day on that way, the night behind them marked on the trail
//   &s=hand  on their way again after a leg the DM moved them by hand
//   &s=shown  arrived at a place the players know already and that has no scene
//   &player  what the server would send a player: no route, no stop, no hidden place
// The server's part (POST .../maps/:id/travel) is answered here, so the whole walk can be pressed through. Names are invented.

import { create } from 'zustand';
import api from '@/services/api';
import mapService from '@/services/map.service';
import { useGameStore } from '@/stores/gameStore';
import { TokenDisposition, TokenType, type CampaignMap, type Token } from '@/types';
import type { MapTravel, MapTravelRequest, TravelApplied, TravelForecast, TravelNumbers, TravelPreview, TravelRequest, TravelResult, TravelSceneRequest } from '@/types/travel';
import { advanceDate, dayOf, type GameDate } from '@/utils/calendar';
import { cellAt, cellCentre, type GridFrame } from '@/utils/tokenCentre';
import { FEET_PER_MILE, fiveMinutes, MILES_PER_HOUR, openedAlong, planRoute, routeCells, type RoutePoint } from '@/utils/travelRoute';
import { PLAYER, token } from '../panelHarness';
import { PARTY, type ReadmeScene } from './readmeScenes';
import meadow from './meadow.svg?url';
import picture from './valley.webp';
import castle from './valley-castle.webp';
import mill from './valley-mill.webp';
import stones from './valley-stones.webp';
import village from './valley-village.webp';
import valley from './valley.json';

const Q = new URLSearchParams(window.location.search);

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
  object('stones', 'Standing Stones', cellOf(valley.stones), stones, { visible: Q.get('s') === 'shown' }),
];

const PEOPLE = [['corvin', 'Corvin', 6], ['maren', 'Maren', 4], ['tamsin', 'Tamsin', 5], ['pell', 'Pell', 3]] as const;
const WOLVES: NonNullable<MapTravel['stop']> = { encounter: { name: '2 Wolves', table: 'Random encounters', roll: 4, icon: 'beast', creatures: [{ name: 'Wolf', count: 2 }] } };
/** The cell the wolves come at, three miles out. */
const WOLVES_AT = 12;

/** The campaign's other scenes, and its templates. */
const ground = (id: string, name: string, isTemplate = false) =>
  ({ id, name, isTemplate, width: 24, height: 18, gridSize: 70, gridType: 'square', feetPerSquare: 5, imageUrl: meadow, showGrid: true, fogEnabled: false, lightingEnabled: false, tokens: [] }) as unknown as CampaignMap;
const SCENES = [
  ground('ashford', 'Ashford'), ground('pond', 'Pond by the road'), ground('greywatch', 'Greywatch Keep'), ground('mill', 'The Old Mill'), ground('camp', 'Camp under the pines'),
  ground('bridge', 'Stone bridge'), ground('clearing', 'Forest clearing', true), ground('road', 'Road through the woods', true), ground('night', 'Camp at night', true),
];
/** Who stands on a scene the party was put into. */
const standing: Record<string, Token[]> = {};

interface Journey {
  travel: MapTravel; date: GameDate; at: { x: number; y: number };
  /** The scene the table is on and the one the DM prepares; null is the travel map. */
  table: string | null; prepared: string | null;
  /** What the last walk changed, for taking it back. */
  last?: Pick<Journey, 'travel' | 'date' | 'at'>;
}
const MORNING: GameDate = { day: dayOf(1203, 11, 27), minute: 10 * 60 };
const bare = (cells: readonly RoutePoint[]) => cells.map(({ x, y }) => ({ x, y }));
const hoursOf = (cells: readonly RoutePoint[]) => planRoute(cells, { milesPerCell: MILES_PER_CELL, milesPerHour: MILES_PER_HOUR.normal, hoursToday: 24, hoursADay: 24 }).hours;

/** Over the mill and the standing stones first: more than a day. */
const LONG = routeCells([START, ...[valley.mill, valley.stones].map((p) => ({ ...cellOf(p), hard: true })), ...points.slice(6)], FRAME);

/** As the server would: the characters as they are, the creatures hidden. */
function putInto(sceneId: string, characterIds: readonly string[], creatures: TravelSceneRequest['creatures'] = []): void {
  const people = PEOPLE.filter(([id]) => characterIds.includes(id)).map(([id, name], i) =>
    token(`at-${id}`, name, TokenType.PLAYER, TokenDisposition.FRIENDLY, { icon: PARTY[name as keyof typeof PARTY]?.icon ?? 'person', position: { x: 8 + (i % 2) * 2, y: 3 + Math.floor(i / 2) * 2 } } as Partial<Token>));
  const met = creatures.flatMap(({ name, count }) => Array.from({ length: count }, (_, i) =>
    token(`met-${name}-${i}`, `${name} ${i + 1}`, TokenType.NPC, TokenDisposition.HOSTILE, { icon: 'beast', visible: false, position: { x: 9 + i * 3, y: 12 } } as Partial<Token>)));
  standing[sceneId] = [...people, ...met];
}

/** The day at each of its moments. Between the wolves and the road again lie a fight and a short rest: 70 minutes. */
const NEW_DAY = { hours: 0, miles: 0, began: MORNING };
const morning = (route?: RoutePoint[]) => ({ travel: { trail: [], ...(route && { route }), today: NEW_DAY, lastSceneId: 'pond' }, date: MORNING, at: START });
const MOMENTS: Record<string, () => Omit<Journey, 'table' | 'prepared'> & Partial<Journey>> = {
  empty: () => morning(),
  route: () => morning(WAY),
  stopped: () => ({
    travel: { trail: bare(WAY.slice(0, WOLVES_AT + 1)), route: WAY.slice(WOLVES_AT), stop: { ...WOLVES, at: advanceDate(MORNING, 60) }, today: { hours: 1, miles: 3, began: MORNING }, lastSceneId: 'pond', canTakeBack: true },
    date: advanceDate(MORNING, 60), at: WAY[WOLVES_AT]!, last: morning(WAY),
  }),
  prepare: () => { putInto('pond', ['corvin', 'maren', 'tamsin', 'pell'], WOLVES.encounter!.creatures); return { ...MOMENTS.stopped!(), prepared: 'pond' }; },
  fight: () => ({ ...MOMENTS.prepare!(), table: 'pond', prepared: null }),
  back: () => { const now = MOMENTS.stopped!(); return { ...now, date: advanceDate(now.date, 70), travel: { ...now.travel, stop: { ...now.travel.stop, encounter: { ...WOLVES.encounter!, fought: true } }, canTakeBack: false } }; },
  night: () => {
    const end = planRoute(LONG, { milesPerCell: MILES_PER_CELL, milesPerHour: MILES_PER_HOUR.normal, hoursToday: 8, hoursADay: 8 }).days[0]!;
    return {
      travel: { trail: bare(LONG.slice(0, end + 1)), route: LONG.slice(end), stop: { night: true, why: 'day', at: advanceDate(MORNING, 480) }, today: { hours: hoursOf(LONG.slice(0, end + 1)), miles: end * MILES_PER_CELL, began: MORNING }, lastSceneId: 'pond', canTakeBack: true },
      date: advanceDate(MORNING, 480), at: LONG[end]!, last: morning(LONG),
    };
  },
  slept: () => {
    const was = MOMENTS.night!(), night = was.travel.trail.length - 1, to = night + 10, walked = LONG.slice(night, to + 1);
    const began = { day: MORNING.day + 1, minute: 480 }, date = advanceDate(began, fiveMinutes(hoursOf(walked)));
    return {
      travel: { trail: bare(LONG.slice(0, to + 1)), nights: [{ ...was.at, day: MORNING.day }], route: LONG.slice(to), today: { hours: hoursOf(walked), miles: 10 * MILES_PER_CELL, began }, lastSceneId: 'pond' },
      date, at: LONG[to]!,
    };
  },
  hand: () => {
    const walked = [...WAY.slice(0, 11), ...WAY.slice(19, 25)], date = advanceDate(MORNING, fiveMinutes(hoursOf(WAY.slice(0, 16))));
    return { travel: { trail: bare(walked), route: WAY.slice(24), today: { hours: hoursOf(WAY.slice(0, 16)), miles: 15 * MILES_PER_CELL, began: MORNING }, lastSceneId: 'pond' }, date, at: WAY[24]! };
  },
  arrived: () => ({
    travel: { trail: bare(WAY), stop: { placeTokenId: 'castle', at: advanceDate(MORNING, 70 + fiveMinutes(hoursOf(WAY))) }, today: { hours: hoursOf(WAY), miles: (WAY.length - 1) * MILES_PER_CELL, began: MORNING }, canTakeBack: true },
    date: advanceDate(MORNING, 70 + fiveMinutes(hoursOf(WAY))), at: END, last: morning(WAY),
  }),
  shown: () => {
    const way = routeCells([START, { ...cellOf(valley.stones), hard: true }], FRAME), date = advanceDate(MORNING, fiveMinutes(hoursOf(way)));
    return { travel: { trail: bare(way), stop: { placeTokenId: 'stones', at: date }, today: { hours: hoursOf(way), miles: (way.length - 1) * MILES_PER_CELL, began: MORNING }, canTakeBack: true }, date, at: way[way.length - 1]!, last: morning(way) };
  },
};

export const useJourney = create<Journey>(() => ({ table: null, prepared: null, ...(MOMENTS[Q.get('s') ?? 'empty'] ?? MOMENTS.empty!)() }));

/** A player is sent the trail and the nights on it alone. */
export const travelMap = (travel: MapTravel): Partial<CampaignMap> => ({ travel: PLAYER ? { trail: travel.trail, nights: travel.nights } : travel });

/** The scene on screen and the table's, as the campaign context holds them; null on the travel map. */
export const sceneOf = (id: string | null): CampaignMap | null => {
  const scene = id === null ? null : SCENES.find((m) => m.id === id);
  return scene ? { ...scene, tokens: standing[scene.id] ?? [], ...(standing[scene.id]?.length && { travelFrom: { mapId: 'keep', name: MAP.name } }) } : null;
};
export const campaignScenes = [{ ...MAP, id: 'keep', gridSize: CELL, isTemplate: false } as unknown as CampaignMap, ...SCENES];

let valleyTokens: Token[] = [];
/** Shows a scene's tokens, or the travel map's again. */
function show(id: string | null): void {
  const { tokens, setTokens } = useGameStore.getState();
  if (tokens.party) valleyTokens = Object.values(tokens);
  setTokens(id === null ? valleyTokens : sceneOf(id)?.tokens ?? [], id ?? 'keep');
}
/** Called once the page's tokens are in the store: a moment that is not on the travel map. */
export const startOnScene = (): void => { const { table, prepared } = useJourney.getState(); if (prepared ?? table) show(prepared ?? table); };
export const sceneSwitch = {
  openToPrepare: async (id: string) => { const prepared = id === 'keep' ? null : id; useJourney.setState({ prepared }); show(prepared); return true; },
  backToTable: async () => { const { table } = useJourney.getState(); useJourney.setState({ prepared: null }); show(table); return true; },
  showTableMap: () => { const { table } = useJourney.getState(); useJourney.setState({ prepared: null }); show(table); },
};

/** What the party has seen: a mile and a half around the trail and the place they left, bar the ground of the places still hidden. */
export const seenOnTheWay = (): ((x: number, y: number) => boolean) => {
  const { travel } = useJourney.getState();
  const shown = useGameStore.getState().tokens;
  const hidden = PLACES.filter((t) => !(shown[t.id] ?? valleyTokens.find((v) => v.id === t.id) ?? t).visible).map((t) => ({ ...t.position, ground: t.hiddenGround ?? 1 }));
  const way = [START, ...travel.trail], open = openedAlong([...way, ...(travel.route ?? [])], hidden, 6.5, FRAME);
  const round = way.map((c, i) => ({ ...cellCentre(c, FRAME), far: open[i]! * CELL }));
  return (x, y) => round.some((p) => p.far > 0 && Math.hypot(p.x - x, p.y - y) <= p.far);
};

const party = token('party', 'The party', TokenType.PLAYER, TokenDisposition.FRIENDLY, { icon: 'party', party: true, position: useJourney.getState().at, size: { width: 2, height: 2 }, showHpBar: false, controlledBy: null } as Partial<Token>);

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
  const was = useJourney.getState();
  const { travel } = was;
  // After a long rest the day begins at eight.
  const date = request.rest ? { day: was.date.day + 1, minute: 480 } : was.date;
  const today = request.rest || !travel.today ? { hours: 0, miles: 0, began: date } : travel.today;
  const plan = planRoute(request.route, { milesPerCell: MILES_PER_CELL, milesPerHour: MILES_PER_HOUR[request.pace], hoursToday: (request.hours || 8) - today.hours, hoursADay: 8 });
  const wolves = travel.trail.length === 0 && plan.days[0]! > WOLVES_AT;
  const to = wolves ? WOLVES_AT : plan.days[0]!;
  const walked = request.route.slice(0, to + 1), ahead = request.route.slice(to);
  const end = walked[walked.length - 1]!;
  const place = PLACES.find((p) => p.position.x === end.x && p.position.y === end.y);
  const hours = hoursOf(walked);
  useGameStore.getState().applyTokenMove('party', { x: end.x, y: end.y });
  useJourney.setState({
    last: { travel, date: was.date, at: was.at },
    at: end, date: advanceDate(date, fiveMinutes(hours)),
    travel: {
      trail: [...travel.trail, ...bare(walked.slice(travel.trail.length ? 1 : 0))], nights: [...(travel.nights ?? []), ...(request.rest ? [{ ...bare(walked)[0]!, day: was.date.day }] : [])], ...(ahead.length > 1 && { route: ahead }),
      stop: { ...(wolves ? WOLVES : place ? { placeTokenId: place.id } : ahead.length > 1 ? { night: true, why: 'day' as const } : {}), at: advanceDate(date, fiveMinutes(hours)) },
      lastSceneId: travel.lastSceneId, canTakeBack: true,
      today: { ...today, hours: today.hours + hours, miles: today.miles + to * MILES_PER_CELL },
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
    updateToken: async () => { useJourney.setState({}); return {}; },
    travelOnMap,
    openTravelScene: async (_campaign: string, _map: string, { sceneId, templateId, characterIds, creatures }: TravelSceneRequest) => {
      const made = templateId ? ground('new', SCENES.find((m) => m.id === templateId)!.name) : null;
      if (made && !SCENES.some((m) => m.id === 'new')) SCENES.push(made);
      const id = sceneId ?? 'new';
      putInto(id, characterIds, creatures);
      useJourney.setState((s) => ({ travel: { ...s.travel, lastSceneId: creatures ? id : s.travel.lastSceneId, canTakeBack: false } }));
      return { map: sceneOf(id)! };
    },
    takeBackTravel: async () => {
      const { last } = useJourney.getState();
      if (!last) return;
      useGameStore.getState().applyTokenMove('party', { x: last.at.x, y: last.at.y });
      useJourney.setState({ ...last, last: undefined });
    },
  });
  Object.assign(mapService, {
    // Back from the fight an hour and ten minutes have passed: the fight and a short rest.
    setCurrentMap: async (_campaign: string, id: string) => {
      const { table, date, travel } = useJourney.getState();
      const back = id === 'keep' && table !== null && !!travel.stop?.encounter;
      useJourney.setState({
        table: id === 'keep' ? null : id,
        ...(back && { date: advanceDate(date, 70), travel: { ...travel, stop: { ...travel.stop, encounter: { ...travel.stop!.encounter!, fought: true } } } }),
      });
    },
    getMap: async (_campaign: string, id: string) => sceneOf(id) ?? campaignScenes[0],
    getMaps: async () => ({ maps: campaignScenes, folders: [] }),
  });
}
