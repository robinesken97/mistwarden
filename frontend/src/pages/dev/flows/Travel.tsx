// Dev only. Flow 1: the travel day (components/campaign/TravelDay.tsx), each state from sample answers of /travel/preview, apply and confirm.
//   /dev/flows?f=travel&s=   menu, usual, march, check, confirm, and beside the drawing: done, left (someone is left out), hand (effects by hand), refused,
//                            again (sent before, its answer lost), nocheck (the check was refused)
import { useState } from 'react';
import PassTime from '@/components/campaign/PassTime';
import Downtime, { newDowntime } from '@/components/campaign/Downtime';
import type { DowntimeRequest, DowntimeResult } from '@/types/downtime';
import TravelDay, { newTravelDay, TravelOutcome, type TravelDraft } from '@/components/campaign/TravelDay';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import api from '@/services/api';
import type { TravelApplied, TravelForecast, TravelNumbers, TravelPreview, TravelRequest, TravelResult, TravelSave } from '@/types/travel';
import { nothing } from './kit';

const STATE = new URLSearchParams(window.location.search).get('s') ?? 'usual';
const PEOPLE = [['maren', 'Maren', 6], ['tovi', 'Tovi', 0], ['ilsa', 'Ilsa', 4], ['bram', 'Bram', 9]] as const;
const MILES = { fast: 4, normal: 3, slow: 2 };

const numbers = (exhaustionLevel: number, daysWithoutFood = 0): TravelNumbers => ({ exhaustionLevel, needsExhaustion: 0, daysWithoutFood });
const march = (hour: number): TravelSave => ({ for: 'march', hour, ability: 'con', dc: 2 + hour });
const thirst: TravelSave = { for: 'water', ability: 'con', dc: 15 };
const FED = { food: { daysWithoutFood: 0, exhaustionLevels: 0, reason: 'Ate enough' }, water: { save: null, exhaustionLevels: 0, reason: 'Drank enough' } };
const HALF = { daysWithoutFood: 0.5, exhaustionLevels: 0, reason: 'Within the days without food' };
const DRY = { save: { ability: 'con' as const, dc: 15 }, exhaustionLevels: 1, reason: 'Half water' };
const forecast = (id: string, over: Partial<TravelForecast> = {}): TravelForecast => {
  const [, name, rations] = PEOPLE.find((p) => p[0] === id)!;
  return { characterId: id, name, status: 'ready', saves: [], ...FED, waterIfMarchFails: null, before: numbers(0), best: numbers(0), worst: numbers(0), reasons: [], rations: [{ name: 'Rations', quantity: rations }], ...over };
};
const HARD: TravelForecast[] = [
  forecast('maren', { saves: [march(9), march(10)], worst: numbers(2) }),
  forecast('ilsa', { saves: [thirst], food: HALF, water: DRY, before: numbers(1), best: numbers(1, 0.5), worst: numbers(5, 0.5) }),
  forecast('bram', { saves: [thirst], water: DRY, worst: numbers(3) }),
  forecast('tovi', { food: { ...HALF, daysWithoutFood: 1.5 }, before: numbers(0, 1), best: numbers(0, 1.5), worst: numbers(0, 1.5) }),
];

const previewOf = (request: TravelRequest): TravelPreview => {
  const fast = request.pace === 'fast';
  const going = (STATE === 'march' || STATE === 'hand' ? HARD : PEOPLE.map(([id]) => forecast(id))).filter((c) => request.characterIds.includes(c.characterId));
  return {
    miles: MILES[request.pace] * request.hours * (request.difficultTerrain ? 0.5 : 1),
    hotWeather: !!request.hotWeather,
    pace: { name: request.pace, milesPerHour: MILES[request.pace], milesPerDay: MILES[request.pace] * 8, passivePerceptionModifier: fast ? -5 : 0, canUseStealth: request.pace === 'slow', reasons: [] },
    ...(request.check && { check: { purpose: request.check.purpose, request: null } }),
    characters: STATE === 'left' ? going.map((c) => (c.characterId === 'tovi' ? { characterId: 'tovi', name: 'Tovi', status: 'dead', reasons: ['Dead: no march, food or water'] } : c)) : going,
  };
};

const REQUEST: TravelRequest = {
  characterIds: PEOPLE.map(([id]) => id), pace: 'fast', hours: 10,
  perCharacter: { maren: { pounds: 1, gallons: 1 }, tovi: { pounds: 0.5, gallons: 1 }, ilsa: { pounds: 0.5, gallons: 0.5 }, bram: { pounds: 1, gallons: 0.5 } },
};
const status: TravelResult['status'] = STATE === 'done' ? 'applied' : STATE === 'hand' ? 'by-hand' : 'waiting';
const result = (characterId: string, name: string, over: Partial<TravelResult>): TravelResult => ({ characterId, name, status, reasons: [], ...FED, ...over });
const APPLIED = (): TravelApplied => ({
  ...previewOf(REQUEST), dayId: 'day', mode: STATE === 'hand' ? 'manual' : STATE === 'done' ? 'auto' : 'suggest', timePassed: STATE === 'done',
  characters: STATE === 'hand' ? PEOPLE.map(([id, name]) => ({ characterId: id, name, status, reasons: [] })) : [
    result('maren', 'Maren', { saves: [{ ...march(9), total: 14, passed: true }, { ...march(10), total: 9, passed: false }], before: numbers(0), after: numbers(1) }),
    result('ilsa', 'Ilsa', { saves: [{ ...thirst, total: 8, passed: false }], food: HALF, water: DRY, before: numbers(1), after: numbers(3, 0.5) }),
    result('bram', 'Bram', { saves: [{ ...thirst, total: 17, passed: true }], water: DRY, before: numbers(0), after: numbers(0) }),
    result('tovi', 'Tovi', { food: HALF, before: numbers(0, 1), after: numbers(0, 1.5) }),
  ],
});

/** What the days between adventures cost one of them; the second cannot pay. */
const costsOf = (characterId: string, name: string, days: number, poor: boolean): DowntimeResult => ({
  characterId, name, status: poor ? 'short' : 'ready', costs: [{ what: 'Modest lifestyle', cp: 100 * days }, { what: 'Instructor', cp: 100 * days }], totalCp: 200 * days, purseCp: poor ? 900 : 12000,
  ...(poor && { shortCp: 200 * days - 900 }), notes: [`Elvish: ${days} of 250 days`],
});

// Dev only: the API answered from the sample data, so the page needs no server or sign-in.
Object.assign(api, {
  getCampaignCharacters: async () => ({ roster: [{ userName: 'Ida', characters: PEOPLE.map(([id, name]) => ({ id, name, gameSystem: 'FIFTH_EDITION' })) }] }),
  previewTravel: async (_id: string, request: TravelRequest) => (STATE === 'refused' ? Promise.reject({ response: { status: 400, data: { message: 'hours must be a number from 0 to 24' } } }) : previewOf(request)),
  previewDowntime: async (_id: string, request: DowntimeRequest) => ({ days: request.days, characters: request.characters.map((c, i) => costsOf(c.characterId, PEOPLE.find(([id]) => id === c.characterId)![1], request.days, i === 1)) }),
  applyTravel: async () => APPLIED(),
  confirmTravel: async () => ({ dayId: 'day', characters: APPLIED().characters.map((c) => ({ characterId: c.characterId, name: c.name, status: 'applied', reasons: [] })), timePassed: true }),
});

const CAMPAIGN = { campaign: { id: 'dev-travel', name: 'Practice', gameSystem: 'FIFTH_EDITION', rules: {}, automation: {} }, viewedMap: null, userRole: 'GM', refreshCampaign: async () => {} } as never;
const SOCKET = { socket: { emitTimePass: async () => ({ ok: false }), requestCheck: async () => ({ ok: true }) }, connected: true, joinedEpoch: 1 } as never;
const INITIAL: Record<string, Partial<TravelDraft>> = {
  march: { pace: 'fast', hours: 10, each: { pounds: 0.5, gallons: 0.5 } },
  check: { check: 'forage', dc: 12, rollers: ['tovi'] },
};

function Days() {
  const [days, setDays] = useState(newDowntime);
  return <Downtime campaignId="dev-travel" state={days} onState={setDays} onClose={nothing} />;
}

function Window({ state }: { state: string }) {
  const [day, setDay] = useState(() => ({ ...newTravelDay(INITIAL[state]), unsure: state === 'again' }));
  return <TravelDay day={day} onDay={setDay} onClose={nothing} />;
}

export default function Travel({ state }: { state: string }) {
  return (
    <CampaignContext.Provider value={CAMPAIGN}>
      <WebSocketContext.Provider value={SOCKET}>
        {state === 'menu' ? <AuthContext.Provider value={{ user: { id: 'me' } } as never}><PassTime open rules={{}} onClose={nothing} /></AuthContext.Provider>
          : state === 'downtime' ? <Days />
          : ['confirm', 'done', 'hand', 'nocheck'].includes(state)
            ? <TravelOutcome campaignId="dev-travel" applied={APPLIED()} request={REQUEST} preview={previewOf(REQUEST)} after={{ passTime: true, announce: true }} checkRefused={state === 'nocheck' ? 'No answer from the server.' : null} onAsk={async () => null} onUnsure={nothing} onClose={nothing} />
            : <Window state={state} />}
      </WebSocketContext.Provider>
    </CampaignContext.Provider>
  );
}
