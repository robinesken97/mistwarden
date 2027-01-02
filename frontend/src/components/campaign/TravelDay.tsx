// Added for Mistwarden on 2026-12-25.
/**
 * The DM's travel day (Pass time, "Travel day"; the approved drawing is /dev/flows?f=travel). The server works a day out
 * (travel/preview) as its fields change, rolls it (travel/apply) and writes it, at once or, as the campaign's effects say,
 * once the DM presses Apply (travel/confirm). Nothing here is counted by the client: the rows are the server's numbers.
 *
 * A day keeps its id and its fields (TravelDayState, held by PassTime, and by the tab once it was sent) until the server has
 * answered that it is done with: a second press, or a lost answer and the window or the page opened again, never counts it twice.
 */
import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Footprints } from 'lucide-react';
import api from '@/services/api';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useDebounce } from '@/hooks/useDebounce';
import { usePending } from '@/hooks/usePending';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DcPart from '@/components/ui/DcPart';
import ElementIcon from '@/components/ui/ElementIcon';
import { Hint } from '@/components/ui/Block';
import Modal from '@/components/ui/Modal';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import TogglePill from '@/components/ui/TogglePill';
import { elementSymbol, symbolPart } from '@/components/ui/nameSymbol';
import { facts } from '@/components/common/rowParts';
import UnitNumber from '@/components/ui/UnitNumber';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { listed } from '@/components/campaign/combat/CombatCards';
import { Change, ListBody, ListGroup, type ListRow } from '@/components/common/ChangeList';
import { CampaignRole } from '@/types';
import type { Ration, TravelAfter, TravelApplied, TravelApplyRequest, TravelBy, TravelForecast, TravelPace, TravelPreview, TravelRequest, TravelResult, TravelSave } from '@/types/travel';
import type { WaterVehicle } from '@/utils/rules/dayRules';
import { GHOST_IN_ROW, Select } from '@/components/ui/Input';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import { optionalSessionStorage } from '@/utils/optionalStorage';
import { randomId } from '@/utils/uuid';

/** As the server's (backend validators/travel.ts, rollRequests.ts). */
const TRAVELLERS_MAX = 20;
const DC_MAX = 30;
const RATION_MAX = 1000;
/** More march saves than this are counted, not listed. */
const SAVES_LISTED = 3;
const DEADLY = 6;

type Check = 'none' | 'navigate' | 'forage';
const CHECK_LINE = { navigate: 'Whether the party keeps to its way or gets lost.', forage: 'Whether the party finds food and water on its way.' } as const;

const VESSELS: ReadonlyArray<[WaterVehicle, string]> = [['galley', 'Galley'], ['keelboat', 'Keelboat'], ['longship', 'Longship'], ['rowboat', 'Rowboat'], ['sailingShip', 'Sailing ship'], ['warship', 'Warship']];
/** The saves for travelling too long, on the march or in the water. */
const isTiring = (save: TravelSave) => save.for !== 'water';

/** What the DM has set. What is left out follows the campaign: every player's character travels, an NPC sheet only where picked, everyone rolls, the scene says how hot it is. */
export interface TravelDraft {
  by: TravelBy;
  vessel: WaterVehicle;
  gallop: boolean;
  pace: TravelPace;
  hours: number;
  terrain: boolean;
  hot?: boolean;
  each: Ration;
  /** Who is given something else. */
  own: Record<string, Ration>;
  check: Check;
  dc: number;
  going?: string[];
  rollers?: string[];
  passTime: boolean;
  announce: boolean;
}
const USUAL: TravelDraft = { by: 'foot', vessel: 'sailingShip', gallop: false, pace: 'normal', hours: 8, terrain: false, each: { pounds: 1, gallons: 1 }, own: {}, check: 'none', dc: 12, passTime: true, announce: true };

/** The day the window is on. `unsure`: it was sent, and the group may have it on some of its sheets, so its id must not change by itself. */
export interface TravelDayState { id: string; draft: TravelDraft; unsure: boolean }
export const newTravelDay = (draft?: Partial<TravelDraft>): TravelDayState => ({ id: randomId(), draft: { ...USUAL, ...draft }, unsure: false });

/** Whose day and of which campaign: the next one to sign in here has none of it. */
export interface TravelDayOwner { campaignId: string; userId: string }
const keptUnder = ({ campaignId, userId }: TravelDayOwner) => `mistwarden.travelDay.${campaignId}.${userId}`;
/** Keep a day that was sent and not answered in this tab, for a reload; forget the one kept with any other. */
export function keepTravelDay(owner: TravelDayOwner, day: TravelDayState): void {
  if (day.unsure) optionalSessionStorage.setItem(keptUnder(owner), JSON.stringify(day));
  else optionalSessionStorage.removeItem(keptUnder(owner));
}
/** The day kept, or null. */
export function keptTravelDay(owner: TravelDayOwner): TravelDayState | null {
  try {
    const kept = JSON.parse(optionalSessionStorage.getItem(keptUnder(owner)) ?? 'null') as Partial<TravelDayState> | null;
    return typeof kept?.id === 'string' && kept.draft ? { id: kept.id, draft: { ...USUAL, ...kept.draft }, unsure: true } : null;
  } catch {
    return null;
  }
}
interface DayProps {
  day: TravelDayState; onDay: (change: (was: TravelDayState) => TravelDayState) => void; onClose: () => void;
  /** A travel map's route: it is sent with the day and says how far that goes and what is difficult, so the day does not ask. */
  way?: { send: (request: TravelApplyRequest) => Promise<TravelApplied>; miles: (preview: TravelPreview, hours: number) => number };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const isReady = (c: TravelPreview['characters'][number]): c is TravelForecast => c.status === 'ready';
const rationOf = ({ perCharacter }: TravelRequest, id: string): Ration => ('pounds' in perCharacter && typeof perCharacter.pounds === 'number' ? perCharacter as Ration : (perCharacter as Record<string, Ration>)[id]);
const foodWords = (pounds: number) => (pounds >= 1 ? 'Ate enough' : pounds === 0.5 ? 'Half a pound of food' : pounds === 0 ? 'No food' : `${pounds} lb of food`);
const range = (best: number, worst: number) => (best === worst ? String(best) : `${best} to ${worst}`);

const traveller = (c: { characterId: string; name?: string }, parts: NonNullable<ListRow['parts']>, change?: [from: number, to: string | number]): ListRow => ({
  id: c.characterId,
  symbol: <TokenSymbolAvatar name={c.name} type="player" disposition="friendly" characterId={c.characterId} className="size-10" />,
  bare: true,
  title: c.name ?? 'Unknown character',
  parts,
  trailing: change && <Change from={change[0]} to={change[1]} />,
});
const savePart = (save: TravelSave) => <DcPart save key={`${save.for}${save.hour ?? ''}`} dc={save.dc} ability="constitution" />;

/** The characters the day is not worked out for, each with the server's reason. */
const LeftOut = ({ characters }: { characters: ReadonlyArray<{ characterId: string; name?: string; reasons: string[] }> }) => (
  <ListGroup name="Left out" rows={characters.map((c) => traveller(c, c.reasons))} />
);

function forecastRows(preview: TravelPreview, request: TravelRequest): { exhaustion: ListRow[]; food: ListRow[]; saves: boolean } {
  const ready = preview.characters.filter(isReady);
  const tired = ready.filter((c) => c.saves.length > 0 || c.worst.exhaustionLevel !== c.before.exhaustionLevel || c.best.exhaustionLevel !== c.before.exhaustionLevel);
  return {
    saves: tired.some((c) => c.best.exhaustionLevel !== c.worst.exhaustionLevel),
    exhaustion: tired.map((c) => {
      const march = c.saves.filter(isTiring);
      return traveller(c, [
        ...(march.length > SAVES_LISTED ? [`${march.length} ${march[0].for === 'swim' ? 'swimming' : 'march'} saves`, <span key="dcs">{savePart(march[0])} to {savePart(march[march.length - 1])}</span>] : march.map(savePart)),
        ...(c.food?.exhaustionLevels ? [c.food.reason] : []),
        ...(c.water?.exhaustionLevels ? [c.water.reason] : []),
        ...c.saves.filter((s) => s.for === 'water').map(savePart),
        ...(c.worst.exhaustionLevel >= DEADLY ? ['Level 6 is death'] : []),
      ], [c.before.exhaustionLevel, range(c.best.exhaustionLevel, c.worst.exhaustionLevel)]);
    }),
    food: ready.filter((c) => c.best.daysWithoutFood !== c.before.daysWithoutFood)
      .map((c) => traveller(c, [foodWords(rationOf(request, c.characterId).pounds)], [c.before.daysWithoutFood, c.best.daysWithoutFood])),
  };
}

/** The group's day in sentences: how far, what the pace does, which hours are a forced march, or that nothing changes. */
function forecastLead(preview: TravelPreview, changes: boolean, by?: TravelBy): string {
  const { miles, pace } = preview;
  const ready = preview.characters.filter(isReady);
  const hours = [...new Set(ready.flatMap((c) => c.saves.flatMap((s) => (s.for === 'march' && s.hour !== undefined ? [s.hour] : []))))].sort((a, b) => a - b);
  const [first, last] = [hours[0], hours[hours.length - 1]];
  const fed = ready.every((c) => c.food?.daysWithoutFood === 0 && c.water?.exhaustionLevels === 0);
  return [
    by === 'ship' ? `${plural(miles, 'mile')} by ship.` : `${plural(miles, 'mile')} at a ${pace.name} pace.`,
    pace.passivePerceptionModifier && `Passive Perception is ${Math.abs(pace.passivePerceptionModifier)} ${pace.passivePerceptionModifier < 0 ? 'lower' : 'higher'}.`,
    pace.canUseStealth && 'The group can use Stealth.',
    // The rest of the server's reasons names who slows the group. The others are said above, or counted in the miles.
    ...pace.reasons.filter((r) => /, exhaustion \d/.test(r)).map((r) => `${r}.`),
    hours.length === 1 && `Hour ${first} is a forced march.`,
    hours.length > 1 && `Hours ${first} ${hours.length === 2 ? 'and' : 'to'} ${last} are a forced march.`,
    ready.some((c) => c.saves.some((s) => s.for === 'swim')) && 'Whoever has no swimming speed saves after each hour.',
    ready.length > 0 && !changes && (fed ? 'Everyone eats and drinks enough, nothing changes.' : 'Nothing changes.'),
  ].filter(Boolean).join(' ');
}

function ForecastGroups({ preview, request }: { preview: TravelPreview; request: TravelRequest }) {
  const { exhaustion, food, saves } = forecastRows(preview, request);
  return (
    <>
      <ListGroup name="Exhaustion" note={saves ? 'The higher level if the saves fail.' : undefined} rows={exhaustion} />
      <ListGroup name="Days without food" symbol={elementSymbol('food', 16)} rows={food} />
      <LeftOut characters={preview.characters.filter((c) => !isReady(c))} />
    </>
  );
}

/** The window is the DM's: nobody else is shown it, and the server refuses anyone else. */
export default function TravelDay(props: DayProps) {
  const { campaign, userRole } = useCampaign();
  if (!campaign || userRole !== CampaignRole.GM) return null;
  return <TravelWindow campaignId={campaign.id} {...props} />;
}

function TravelWindow({ campaignId, day, onDay, onClose, way }: DayProps & { campaignId: string }) {
  const { socket } = useWebSocket();
  const people = useCampaignCharacters(campaignId);
  const { draft } = day;
  const set = (change: Partial<TravelDraft>) => onDay((was) => ({ ...was, draft: { ...was.draft, ...change } }));
  const setUnsure = (unsure: boolean) => onDay((was) => ({ ...was, unsure }));
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ applied: TravelApplied; request: TravelRequest; preview: TravelPreview; checkRefused: string | null } | null>(null);
  const sending = usePending();

  const going = useMemo(() => (draft.going ? people.characters.filter((c) => draft.going!.includes(c.id)) : people.characters.filter((c) => !c.npc).slice(0, TRAVELLERS_MAX)), [people.characters, draft.going]);
  const rollers = going.filter((c) => !draft.rollers || draft.rollers.includes(c.id));
  const hasOwn = going.some((c) => draft.own[c.id]);
  const wanted: TravelRequest = {
    characterIds: going.map((c) => c.id),
    ...(draft.by !== 'foot' && { by: draft.by }),
    ...(draft.by === 'ship' && { vessel: draft.vessel }),
    ...(draft.by === 'mount' && draft.pace === 'fast' && draft.gallop && { gallop: true }),
    pace: draft.pace,
    hours: draft.hours,
    ...(draft.terrain && draft.by !== 'ship' && { difficultTerrain: true }),
    ...(draft.hot !== undefined && { hotWeather: draft.hot }),
    perCharacter: hasOwn ? Object.fromEntries(going.map((c) => [c.id, draft.own[c.id] ?? draft.each])) : draft.each,
    ...(draft.check !== 'none' && { check: { purpose: draft.check, dc: draft.dc } }),
  };
  const now = going.length > 0 ? JSON.stringify(wanted) : 'null';
  const settled = useDebounce(now, 300, 'null');
  // One query per set of fields, so the answer shown is always the last one's, whatever order they come in.
  const query = useQuery({
    queryKey: ['travel-preview', campaignId, settled],
    queryFn: async () => { const request = JSON.parse(settled) as TravelRequest; return { request, preview: await api.previewTravel(campaignId, request) }; },
    enabled: now !== 'null',
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const shown = going.length > 0 ? query.data : undefined;
  const fresh = !!shown && settled === now && query.isSuccess && !query.isPlaceholderData && !query.isFetching;

  /** The check of those who roll, by the check card's own request. It answers the refusal, or null. */
  const ask = async (applied: TravelApplied): Promise<string | null> => {
    const check = applied.check?.request;
    const targets = check?.targets.filter((t) => 'characterId' in t && rollers.some((c) => c.id === t.characterId)) ?? [];
    if (!check || targets.length === 0) return null;
    const asked = await socket.requestCheck({ ...check, targets });
    return asked.ok ? null : asked.error;
  };

  const travel = () => void sending.run('', async () => {
    if (!shown || !fresh) return;
    const { request, preview } = shown;
    setProblem(null);
    let applied: TravelApplied;
    setUnsure(true);
    try {
      // What was previewed, the weather it was counted with included.
      applied = await (way?.send ?? ((sent) => api.applyTravel(campaignId, sent)))({ ...request, hotWeather: preview.hotWeather, dayId: day.id, passTime: draft.passTime, announce: draft.announce });
    } catch (err) {
      setProblem((apiErrorStatus(err) === 409 ? 'This day is already rolled. Start a new one for other hours.' : apiErrorMessage(err)) ?? 'No answer from the server. Press Travel again, the day counts once.');
      return;
    }
    setUnsure(partlyWritten(applied.characters));
    // The map's card says how far it went: this window stays only for what is still to confirm.
    if (way && !request.check && applied.timePassed && applied.characters.every((c) => WRITTEN.includes(c.status))) return onClose();
    setDone({ applied, request, preview, checkRefused: await ask(applied) });
  });

  if (done) return <TravelOutcome campaignId={campaignId} {...done} onMap={!!way} after={{ passTime: draft.passTime, announce: draft.announce }} onAsk={() => ask(done.applied)} onUnsure={setUnsure} onClose={onClose} />;

  const refused = query.isError && settled === now ? apiErrorMessage(query.error) ?? 'The day could not be worked out.' : null;
  const changes = shown ? forecastRows(shown.preview, shown.request) : null;
  const lead = shown && changes ? forecastLead(way ? { ...shown.preview, miles: way.miles(shown.preview, shown.request.hours) } : shown.preview, changes.exhaustion.length + changes.food.length > 0, shown.request.by)
    : people.isError ? 'The characters could not be loaded.'
      : people.isSuccess && people.characters.length === 0 ? 'No 5E character in this campaign yet.'
        : people.isSuccess && going.length === 0 ? 'Choose who travels.'
          : query.isError ? 'The day is not worked out.' : 'Working out the day.';
  const rations = (id: string) => shown?.preview.characters.filter(isReady).find((c) => c.characterId === id)?.rations.reduce((sum, r) => sum + r.quantity, 0);
  const setOwn = (id: string, change: Partial<Ration>) => set({ own: { ...draft.own, [id]: { ...(draft.own[id] ?? draft.each), ...change } } });
  // The figure for everyone is everyone's, whoever had another one.
  const setEach = (change: Partial<Ration>) => set({ each: { ...draft.each, ...change }, own: Object.fromEntries(Object.entries(draft.own).map(([id, ration]) => [id, { ...ration, ...change }])) });
  const toggled = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const food = { max: RATION_MAX, step: 0.5, integer: false };

  return (
    <Modal open onClose={onClose} title="Travel day" icon={Footprints} size="sm" phoneSheet fitContent closeDisabled={sending.pending()}
      footer={(
        <>
          <Button type="button" variant="soft" onClick={onClose} disabled={sending.pending()}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={travel} loading={sending.pending()} disabled={!fresh || (draft.check !== 'none' && rollers.length === 0)}>Travel</Button>
        </>
      )}>
      <ListBody lead={<span role="status">{lead}</span>} problem={problem ?? refused}>
        {day.unsure && !sending.pending() && (
          <div className="mt-6">
            <SettingsRow label="This day was sent before" hint="Its sheets may be written. Travel counts it once.">
              <Button type="button" variant="soft" onClick={() => { setProblem(null); onDay((was) => newTravelDay(was.draft)); }}>New day</Button>
            </SettingsRow>
          </div>
        )}
        <div className="mt-6">
          <ChoiceSegments<TravelBy> label="Travel by" value={draft.by} options={[['foot', 'Foot'], ['mount', 'Mount'], ['ship', 'Ship'], ['swim', 'Swim']]} onChange={(by) => set({ by })} className="fields-mid" />
        </div>
        {draft.by === 'ship' ? (
          <div className="mt-3">
            <SettingsRow label="Vessel">
              <Select className={GHOST_IN_ROW} aria-label="Vessel" value={draft.vessel} onChange={(e) => set({ vessel: e.target.value as WaterVehicle })}>
                {VESSELS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
              </Select>
            </SettingsRow>
          </div>
        ) : (
          <div className="mt-6">
            <ChoiceSegments label="Pace" value={draft.pace} options={[['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']]} onChange={(pace) => set({ pace })} className="fields-mid" />
          </div>
        )}
        <div className="mt-3">
          <SettingsRow label="Hours"><UnitNumber label="Hours of travel" value={draft.hours} onChange={(hours) => set({ hours })} max={24} step={0.5} integer={false} /></SettingsRow>
          <div className="flex flex-wrap gap-2 py-3">
            {draft.by !== 'ship' && !way && <TogglePill on={draft.terrain} onToggle={() => set({ terrain: !draft.terrain })}>Difficult terrain</TogglePill>}
            {draft.by === 'mount' && draft.pace === 'fast' && <TogglePill on={draft.gallop} onToggle={() => set({ gallop: !draft.gallop })}>Gallop for an hour</TogglePill>}
            <TogglePill on={draft.hot ?? !!shown?.preview.hotWeather} onToggle={() => set({ hot: !(draft.hot ?? !!shown?.preview.hotWeather) })}>Hot weather</TogglePill>
          </div>
          <SettingsRow label="Food and water" hint="What each one gets.">
            <span className="flex gap-3">
              <UnitNumber symbol={elementSymbol('food')} label="Pounds of food each" value={draft.each.pounds} onChange={(pounds) => setEach({ pounds })} unit="lb" {...food} />
              <UnitNumber symbol={elementSymbol('water')} label="Gallons of water each" value={draft.each.gallons} onChange={(gallons) => setEach({ gallons })} unit="gal" {...food} />
            </span>
          </SettingsRow>
        </div>
        {shown && <ForecastGroups {...shown} />}
        <div className="fields-mid block-col mt-3 flex flex-col gap-3">
          <ChoiceSegments<Check> label="Check" value={draft.check} options={[['none', 'None'], ['navigate', 'Navigate'], ['forage', 'Forage']]} onChange={(check) => set({ check })} />
          {draft.check !== 'none' && <Hint>{CHECK_LINE[draft.check]}</Hint>}
        </div>
        {draft.check !== 'none' && (
          <div className="mt-1">
            <SettingsRow label="Difficulty" hint={facts(symbolPart('WIS', <b className="font-bold tracking-[.05em]">WIS</b>, 'ability'), symbolPart('Survival', 'Survival', 'skill'))}><UnitNumber label="Check DC" symbol={<ElementIcon name="dc" size={18} />} value={draft.dc} onChange={(dc) => set({ dc })} before="DC" min={1} max={DC_MAX} /></SettingsRow>
            <SettingsRow label="Who rolls" stacked>
              <span className="flex flex-wrap gap-1.5">
                {going.map((c) => <TogglePill key={c.id} on={rollers.includes(c)} onToggle={() => set({ rollers: toggled(rollers.map((r) => r.id), c.id) })}>{c.name}</TogglePill>)}
              </span>
            </SettingsRow>
          </div>
        )}
        <FoldHead title="Travelers" value={going.length === people.characters.length ? `all ${going.length}` : `${going.length} of ${people.characters.length}`}>
          <div>
            <div className="flex flex-wrap gap-1.5">
              {people.characters.map((c) => <TogglePill key={c.id} on={going.includes(c)} onToggle={() => set({ going: toggled(going.map((g) => g.id), c.id) })}>{c.name}</TogglePill>)}
            </div>
            <div className="mt-2">
              {going.map((c) => {
                const ration = draft.own[c.id] ?? draft.each;
                const packed = rations(c.id);
                return (
                  <SettingsRow key={c.id} label={c.name} hint={packed === undefined ? undefined : `${plural(packed, 'ration')} in the pack.`}>
                    <span className="flex gap-3">
                      <UnitNumber symbol={elementSymbol('food')} label={`Pounds of food for ${c.name}`} value={ration.pounds} onChange={(pounds) => setOwn(c.id, { pounds })} unit="lb" {...food} />
                      <UnitNumber symbol={elementSymbol('water')} label={`Gallons of water for ${c.name}`} value={ration.gallons} onChange={(gallons) => setOwn(c.id, { gallons })} unit="gal" {...food} />
                    </span>
                  </SettingsRow>
                );
              })}
            </div>
          </div>
        </FoldHead>
        <FoldHead title="Afterwards" value={draft.passTime ? 'time passes' : 'time does not pass'}>
          <div>
            <SettingsRow label="Pass the time" hint={`Effects run down by ${plural(draft.hours, 'hour')}.`}><OnOff label="Pass the time" checked={draft.passTime} onChange={(passTime) => set({ passTime })} /></SettingsRow>
            <SettingsRow label="Tell the table" hint="A line in the log with the miles."><OnOff label="Tell the table" checked={draft.announce} onChange={(announce) => set({ announce })} /></SettingsRow>
          </div>
        </FoldHead>
      </ListBody>
    </Modal>
  );
}

const WRITTEN: ReadonlyArray<TravelResult['status']> = ['applied', 'already-applied'];
const LEFT_OUT: ReadonlyArray<TravelResult['status']> = ['by-hand', 'dead', 'not-found'];
const isOpen = (c: TravelResult) => !!c.after && (c.status === 'waiting' || c.status === 'changed');
/** Some sheets have the day and others wait for it: under a new id those that have it would count it again. */
const partlyWritten = (results: readonly TravelResult[]) => results.some(isOpen) && results.some((c) => WRITTEN.includes(c.status));

/** What the day did, or, where it waits for the DM, what Apply writes. */
export function TravelOutcome({ campaignId, applied, request, preview, after, checkRefused, onMap, onAsk, onUnsure, onClose }: {
  campaignId: string; applied: TravelApplied; request: TravelRequest; preview: TravelPreview; after: TravelAfter;
  /** Why the Survival check was not asked. */
  checkRefused: string | null;
  /** A walk on a travel map, which may have stopped before the hours asked for: the map's card says when. */
  onMap?: boolean;
  /** Asks for it again, and answers the refusal, or null. */
  onAsk: () => Promise<string | null>;
  /** Whether some of the sheets may have the day while others do not. */
  onUnsure: (unsure: boolean) => void;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const [results, setResults] = useState(applied.characters);
  // Undefined where the server has not said: the day was stored by a request whose answer did not come.
  const [timePassed, setTimePassed] = useState(applied.timePassed || (applied.characters.some((c) => c.status === 'applied') ? false : undefined));
  const [problem, setProblem] = useState<string | null>(null);
  const sending = usePending();
  const [notAsked, setNotAsked] = useState(checkRefused);
  const asking = usePending();
  const askAgain = () => void asking.run('', async () => setNotAsked(await onAsk()));
  const manual = applied.mode === 'manual';
  const open = results.filter(isOpen);
  const written = results.filter((c) => WRITTEN.includes(c.status));

  const confirm = () => void sending.run('', async () => {
    setProblem(null);
    onUnsure(true);
    try {
      const answer = await api.confirmTravel(campaignId, {
        dayId: applied.dayId,
        characters: open.map((c) => ({ characterId: c.characterId, ...c.after!, ...((c.present ?? c.before) && { before: c.present ?? c.before }) })),
        ...after, pace: request.pace, hours: request.hours, difficultTerrain: request.difficultTerrain, by: request.by, vessel: request.vessel, gallop: request.gallop,
      });
      const told = new Map(answer.characters.map((c) => [c.characterId, c]));
      const next = results.map((c) => { const a = told.get(c.characterId); return a ? { ...c, status: a.status, present: a.present, reasons: a.reasons } : c; });
      const passed = timePassed || answer.timePassed || (answer.characters.some((c) => c.status === 'applied') ? false : timePassed);
      setResults(next);
      onUnsure(partlyWritten(next));
      setTimePassed(passed);
      if (next.every((c) => WRITTEN.includes(c.status) || !told.has(c.characterId)) && !(after.passTime && passed === false && request.hours > 0)) {
        showToast('The travel day is on the sheets.', 'success');
        onClose();
      }
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? 'No answer from the server. Press Apply again, the day counts once.');
    }
  });

  const rows = results.filter((c) => !LEFT_OUT.includes(c.status) && c.after && c.before);
  const tired = rows.flatMap((c) => {
    const from = (c.present ?? c.before)!.exhaustionLevel;
    const saves = c.saves ?? [];
    const march = saves.filter(isTiring);
    if (saves.length === 0 && from === c.after!.exhaustionLevel && !c.present) return [];
    const rolled = (s: (typeof saves)[number]) => [savePart(s), `${s.total === null ? '' : `${s.total}, `}${s.passed ? 'passed' : 'failed'}`];
    return [traveller(c, [
      ...(c.present ? ['Sheet changed'] : []),
      ...(march.length > SAVES_LISTED ? [`${march.filter((s) => !s.passed).length} of ${march.length} ${march[0].for === 'swim' ? 'swimming' : 'march'} saves failed`] : march.flatMap(rolled)),
      ...(c.food?.exhaustionLevels ? [c.food.reason] : []),
      ...(c.water?.exhaustionLevels ? [c.water.reason] : []),
      ...saves.filter((s) => s.for === 'water').flatMap(rolled),
      ...(c.after!.exhaustionLevel >= DEADLY ? ['Level 6 is death'] : []),
    ], [from, c.after!.exhaustionLevel])];
  });
  const hungry = rows.flatMap((c) => {
    const from = (c.present ?? c.before)!.daysWithoutFood;
    return from === c.after!.daysWithoutFood ? [] : [traveller(c, [foodWords(rationOf(request, c.characterId).pounds)], [from, c.after!.daysWithoutFood])];
  });
  const rolled = rows.some((c) => c.saves?.length);
  const names = listed(open.map((c) => c.name ?? 'Unknown character'));
  const lead = [
    `${plural(applied.miles, 'mile')} travelled.`,
    manual ? 'This campaign keeps effects by hand, so nothing is rolled or written.'
      : open.length > 0 && written.length === 0 ? `${rolled ? 'The saves are rolled, nothing' : 'Nothing'} is written on the sheets yet.`
        : open.length > 0 ? `The other sheets are written, ${names} ${open.length === 1 ? 'waits' : 'wait'} for Apply.`
          : written.length === 0 ? 'Nothing is written on the sheets.'
            : rows.length === 0 ? 'This day is already on the sheets.'
              : `${rolled ? 'The saves are rolled and the' : 'The'} sheets are written.`,
    open.some((c) => c.present) && 'A sheet changed since the day was worked out, so look at its numbers.',
    rows.length > 0 && tired.length + hungry.length === 0 && 'No level changes.',
    after.passTime && request.hours > 0 && (timePassed ? onMap ? 'The time passed.' : `${plural(request.hours, 'hour')} passed.`
      : open.length > 0 && written.length === 0 ? 'The time passes with Apply.'
        : (timePassed === false || manual || written.length === 0) && 'The time did not pass, let it pass from Pass time.'),
  ].filter(Boolean).join(' ');

  return (
    <Modal open onClose={onClose} title="Travel day" icon={Footprints} size="sm" phoneSheet fitContent closeDisabled={sending.pending()}
      footer={open.length > 0 ? (
        <>
          <Button type="button" variant="soft" onClick={onClose} disabled={sending.pending()}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={confirm} loading={sending.pending()}>Apply</Button>
        </>
      ) : <Button type="button" variant="soft-accent" onClick={onClose}>Done</Button>}>
      <ListBody lead={<span role="status">{lead}</span>} problem={problem}>
        {notAsked && (
          <div className="mt-6">
            <SettingsRow label="The check was not asked" hint={<span role="alert" className="text-danger-ink">{notAsked}</span>}>
              <Button type="button" variant="soft" onClick={askAgain} loading={asking.pending()}>Ask again</Button>
            </SettingsRow>
          </div>
        )}
        {manual ? <ForecastGroups preview={preview} request={request} /> : (
          <>
            <ListGroup name="Exhaustion" rows={tired} />
            <ListGroup name="Days without food" symbol={elementSymbol('food', 16)} rows={hungry} />
            <LeftOut characters={results.filter((c) => LEFT_OUT.includes(c.status))} />
          </>
        )}
      </ListBody>
    </Modal>
  );
}
