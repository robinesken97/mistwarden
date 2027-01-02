// Added for Mistwarden on 2027-01-01.
// ============================================
// The DM's Travel card beside the map's rail on a travel map. One card for every moment of a day: the route ahead (miles, hours,
// arrival), stopped on the way (what has come, the scene it is fought in), night fallen on the road, and arrived at a place.
// Pace, food, checks and who travels are the travel day's own window (TravelDay.tsx), opened from its row: nothing of a day is set
// twice. A stroke on the map turns any of them back into the route ahead.
// ============================================

import { useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Footprints } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import { facts } from '@/components/common/rowParts';
import { TokenSheetPicture } from '@/components/campaign/compact/tokenSheetHeader';
import { useGoOnResting } from '@/components/campaign/combat/TableCards';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import TravelDay, { newTravelDay } from '@/components/campaign/TravelDay';
import { BlockRows, Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { Row } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import socket from '@/services/socket';
import { useBeforeFight } from '@/stores/beforeFightStore';
import { TokenDisposition, TokenType, type CampaignMap, type Token } from '@/types';
import type { TravelSceneRequest } from '@/types/travel';
import { brokenWords, clock as span } from '@/utils/beforeFight';
import { advanceDate, clockOf, dateWords, gameDateOf } from '@/utils/calendar';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { fiveMinutes, hoursWords, isTravelMap, MARCH_HOURS, milesWords, stoppedHours } from '@/utils/travelRoute';
import { AskedButton, ButtonRow, Caption, CardButton, CardMore, GroupHeading, RailCard, Seg } from './cardParts';
import type { TravelRoute } from './useTravelRoute';

const PACE = { fast: 'Fast pace', normal: 'Normal pace', slow: 'Slow pace' } as const;
const BY = { foot: 'On foot', mount: 'Mounted', ship: 'By ship', swim: 'Swimming' } as const;
const MINUTES_A_DAY = 1440;

/** As the map draws it: the road solid, difficult ground dashed. */
const LINE = 'mr-1.5 inline-flex h-[3px] w-4 align-middle -my-1 *:h-full *:rounded-full *:bg-accent-ink';
const roadLine = <span aria-hidden="true" className={LINE}><span className="w-full" /></span>;
const hardLine = <span aria-hidden="true" className={`${LINE} justify-between`}><span className="w-1.5" /><span className="w-1.5" /></span>;

const Figure = ({ children }: { children: string }) => <span className="block text-base font-semibold whitespace-nowrap tabular-nums [text-box:trim-both_cap_alphabetic]">{children}</span>;

/** A row's value: every figure ends on one line, the arrow of a row that opens stands behind it in a slot of its own. */
const Value = ({ children, opens = false }: { children?: string; opens?: boolean }) => (
  <span className="flex items-center gap-1.5">{children && <Figure>{children}</Figure>}<span className="grid size-4 shrink-0 place-items-center text-ink-muted">{opens && <ChevronRight className="size-4" aria-hidden="true" />}</span></span>
);

/** So many hidden places on the way have a row of their own. */
const PASSES_SHOWN = 3;
const TEMPLATE = 'template:';
/** As tall as the card comes on an upright screen, where its rows scroll over the buttons (`portrait:max-h-120`): a map fitted under it starts there. */
export const TRAVEL_CARD_REM = 30;

export default function TravelCard({ travel, tokens, strip, onShowPlace, onOpenScene }: {
  travel: TravelRoute; tokens: readonly Token[]; strip: boolean;
  /** Shows the players a place: the one they have reached, or one they will pass. */
  onShowPlace: (token: Token) => void;
  /** Opens a scene the party has been put into, for the DM alone. */
  onOpenScene: (map: CampaignMap) => void;
}) {
  const { campaign } = useCampaign();
  const people = useCampaignCharacters(campaign?.id ?? '');
  const night = useBeforeFight((s) => s.night);
  const { resting, resume } = useGoOnResting(socket);
  const { plan, cells, journey } = travel;
  const { draft } = travel.day;
  const now = gameDateOf(campaign?.calendar);
  const end = cells[cells.length - 1];
  const placeAt = (cell: { x: number; y: number } | undefined) => (cell ? tokens.find((t) => !t.party && t.type === TokenType.OBJECT && t.position.x === cell.x && t.position.y === cell.y) : undefined);
  const goal = placeAt(end);
  // Every day but the last ends where it began on the clock: they leave at the same hour.
  const days = plan.days.length;
  const arrival = now && plan.hours > 0 ? advanceDate(now, (days - 1) * MINUTES_A_DAY + fiveMinutes(plan.lastHours)) : null;
  // The DM's own NPC sheets come along only where they are picked.
  const everyone = people.characters.filter((c) => !c.npc).map((c) => c.id);
  // A stroke from here on is a new way: the stop waits until it is taken back.
  const stop = travel.changed ? null : journey?.stop;
  const encounter = stop?.encounter;
  const reached = tokens.find((t) => t.id === stop?.placeTokenId);

  // Where a fight is played: the scene of the last one first, and a template makes a fresh one.
  const maps = campaign?.maps ?? [];
  const scenes = maps.filter((m) => !m.isTemplate && !isTravelMap(m)).sort((a, b) => Number(b.id === journey?.lastSceneId) - Number(a.id === journey?.lastSceneId));
  const templates = maps.filter((m) => m.isTemplate);
  const [picked, setPicked] = useState<string | null>(null);
  const ground = picked ?? scenes[0]?.id ?? (templates[0] && `${TEMPLATE}${templates[0].id}`) ?? '';
  const enter = (where: Pick<TravelSceneRequest, 'sceneId' | 'templateId'>, creatures?: TravelSceneRequest['creatures']) =>
    void travel.enter({ ...where, characterIds: draft.going ?? everyone, ...(creatures && { creatures }) }, onOpenScene);
  const fight = () => enter(ground.startsWith(TEMPLATE) ? { templateId: ground.slice(TEMPLATE.length) } : { sceneId: ground }, encounter?.creatures ?? []);
  const today = journey?.today;
  /** The hours the window opens with, those of the way, and the day's own they stand in for. */
  const filled = useRef<{ hours: number; own: number } | null>(null);
  const openDay = () => {
    filled.current = days > 1 ? null : { hours: Math.ceil(plan.hours * 2) / 2, own: draft.hours };
    if (filled.current) { const { hours } = filled.current; travel.setDay((was) => ({ ...was, draft: { ...was.draft, hours } })); }
    travel.setDayOpen(true);
  };
  const closeDay = () => {
    travel.setDayOpen(false);
    // Hours the DM left alone are this way's, not the next one's.
    const own = filled.current?.hours === draft.hours ? filled.current.own : draft.hours;
    travel.setDay((was) => (was.unsure ? was : newTravelDay({ ...was.draft, hours: own })));
  };

  /** The hidden places the way ahead passes: shown while there is time to. */
  const passing = plan.hours > 0 && (
    <>
      {travel.passes.slice(0, PASSES_SHOWN).map((place) => (
        // The name stays in one piece where a line holds it.
        <Row key={place.id} title={<>The way passes <span className="inline-block">{tokenDisplayName(place)}</span></>} line="Hidden. Players will see a gap in the fog there."
          trailing={<Button variant="soft" className="h-11" aria-label={`Show ${tokenDisplayName(place)}`} onClick={() => onShowPlace(place)}>Show it</Button>} />
      ))}
      {travel.passes.length > PASSES_SHOWN && <Row title={`and ${travel.passes.length - PASSES_SHOWN} more`} />}
    </>
  );
  const way = plan.hours > 0 && (
    <>
      <GroupHeading>{goal ? `To ${tokenDisplayName(goal)}` : 'The way'}</GroupHeading>
      <BlockRows>
        {passing}
        <Row title="Distance" line={plan.hardMiles > 0 && facts(plan.miles > plan.hardMiles && <>{roadLine}{`${plan.miles - plan.hardMiles} road`}</>, <>{hardLine}{`${plan.hardMiles} difficult`}</>)}
          trailing={<Value>{milesWords(plan.miles)}</Value>} />
        <Row as="button" className="w-full text-left" aria-haspopup="dialog" onClick={openDay} title="Travel time" line={facts(BY[draft.by], PACE[draft.pace])}
          trailing={<Value opens>{days > 1 ? `${days} days` : hoursWords(plan.hours)}</Value>} />
        {arrival && (
          <Row title="Arrival" line={facts(`From ${clockOf(now!.minute)}`, days > 1 && dateWords(arrival).split(',')[0])} trailing={<Value>{clockOf(arrival.minute)}</Value>} />
        )}
      </BlockRows>
    </>
  );
  /** The rest of the way in one row: at a stop it only waits, and what it passes is said again. */
  const wayOn = plan.hours > 0 && (
    <>
      <Row as="button" className="w-full text-left" aria-haspopup="dialog" onClick={openDay} title={goal ? `To ${tokenDisplayName(goal)}` : 'Left to go'}
        line={facts(milesWords(plan.miles), days > 1 ? `${days} days` : hoursWords(plan.hours))} trailing={<Value opens />} />
      {passing}
    </>
  );
  const walked = today && now && (
    <Row title={`${milesWords(today.miles)} today`}
      line={facts(`Walked ${hoursWords(today.hours)}`, today.began && stoppedHours(today.began, now, today.hours) > 0 && `Stopped ${hoursWords(stoppedHours(today.began, now, today.hours))}`)} />
  );
  const takeBack = { id: 'take-back', label: 'Take back the last walk', run: () => void travel.takeBack() };
  const more = (
    <CardMore actions={[
      ...(!stop && plan.hours > 0 ? [{ id: 'clear', label: 'Clear the route', run: travel.clear }] : []),
      ...(journey?.canTakeBack ? [{ ...takeBack, ask: 'Press again: hours and rations go back too' }] : []),
    ]} />
  );
  const walks = plan.hours > 0 && !travel.busy && people.isSuccess;
  const goOn = (primary: boolean, word = encounter ? 'Go on' : 'Travel') => <CardButton primary={primary} onClick={() => void travel.go(everyone)} disabled={!walks}>{word}</CardButton>;
  const stopped = (head: string, rows: ReactNode, buttons: ReactNode, field?: ReactNode, first?: ReactNode) => ({
    body: (
      <>
        <GroupHeading>{head}</GroupHeading>
        <BlockRows>{rows}</BlockRows>
        {field}
      </>
    ),
    buttons,
    first,
  });
  const clock = now && clockOf((stop?.at ?? now).minute);
  /** A fight or a rest since they stopped has taken its time. */
  const later = now && stop?.at && (stop.at.day !== now.day || stop.at.minute !== now.minute) && `Now ${clockOf(now.minute)}`;

  /** What ended the day, where the server kept it. A day's march may end a stretch short of its eight hours. */
  const ended = () => {
    if (!stop?.why) return false;
    const miles = today && milesWords(today.miles), hours = today && `Walked ${hoursWords(today.hours)}`;
    if (stop.why === 'day' && today && fiveMinutes(today.hours) < MARCH_HOURS * 60) return <Row title={hours} line={facts(`The next stretch would pass ${MARCH_HOURS} hours.`, later)} />;
    return <Row title={{ chosen: 'The hours chosen for today are walked', day: "The day's march is done", forced: 'The forced march is done' }[stop.why]} line={today && facts(miles, hours, later)} />;
  };
  /** Any hour more today is past the eight: as the server kept it, and by the hours for a stop from before it did. A ship's crew never marches. */
  const forced = stop?.why ? stop.why !== 'chosen' : travel.marched;
  /** A fight is ahead and there is a scene to play it in. */
  const chooses = !reached && !stop?.night && !!encounter && !encounter.fought && ground !== '';

  const moment = () => {
    if (reached) return stopped(clock ? `Arrived at ${clock}` : 'Arrived', (
      <>
        <Row lead={<TokenSheetPicture token={reached} imageSrc={reached.imageUrl ?? undefined} />} title={tokenDisplayName(reached)} line={(reached.visible === false || later) && facts(reached.visible === false && 'Hidden from the players', later)} />
        {walked}
      </>
    ), (reached.visible === false || reached.sceneId) && (
      <>
        {reached.visible === false && <CardButton onClick={() => onShowPlace(reached)}>Show place</CardButton>}
        {reached.sceneId && <CardButton primary onClick={() => enter({ sceneId: reached.sceneId! })} disabled={travel.busy || !people.isSuccess}>Open scene</CardButton>}
      </>
    ), <Hint className="mt-u12">Draw on from the party to travel further.</Hint>);
    // An encounter broke the long rest: it goes on first, before any way on that would give it up.
    if (stop && night && !chooses) return stopped('The long rest is broken', (
      <>
        <Hint>{brokenWords(night)}</Hint>
        <Row title={`${span(night.restMinutes - night.restedMinutes)} of rest to go`} line={now && `Now ${clockOf(now.minute)}`} />
        {wayOn}
      </>
    ), goOn(false, 'Travel on'), <Hint className="mt-u12">Travelling on gives this rest up. Nobody gets the long rest.</Hint>, (
      <CardButton primary onClick={resume} disabled={resting || travel.busy}>Go on resting</CardButton>
    ));
    // The calendar has gone on since: nothing of the new day is walked.
    if (stop?.night && travel.newDay) return stopped(clock ? `Stopped at ${clock}` : 'Stopped', (
      <>
        <Row title="A new day has begun" line={later} />
        {wayOn}
      </>
    ), goOn(true, 'Go on'));
    // The day is over by the hours walked, whatever the clock says.
    if (stop?.night) return stopped(clock ? `Stopped for the day at ${clock}` : 'Stopped for the day', (
      <>
        {ended()}
        {wayOn}
      </>
    ), (
      <CardButton onClick={openDay}>{forced ? 'March on, forced march' : 'Go on today'}</CardButton>
    ), forced && <Hint className="mt-u12">Going on after 8 hours is a forced march: each hour more asks for a CON save.</Hint>, (
      <CardButton primary onClick={() => void travel.go(everyone, 'long')} disabled={!walks}>Long rest, then on in the morning</CardButton>
    ));
    if (encounter) {
      return stopped(clock ? `Stopped at ${clock}` : 'Stopped', (
        <>
          <Row lead={<TokenSymbolAvatar token={{ name: encounter.name, icon: encounter.icon ?? null, characterId: null }} type={TokenType.NPC} disposition={TokenDisposition.HOSTILE} className="size-10" />}
            title={encounter.name} line={encounter.fought ? facts('Fought', later) : facts(encounter.table, `Rolled ${encounter.roll}`, later)} />
          {!chooses && wayOn}
        </>
      ), (
        <>
          {goOn(!chooses)}
          {chooses && <CardButton primary onClick={fight} disabled={travel.busy || !people.isSuccess}>Fight</CardButton>}
        </>
      ), chooses && (
        <>
          <Caption>Scene for the fight</Caption>
          <Select aria-label="Scene for the fight" value={ground} onChange={(e) => setPicked(e.target.value)} fit menuLook={{ search: { label: 'Search scenes', air: 12 } }}>
            {scenes.map((m) => <option key={m.id} value={m.id} data-hint={m.id === journey?.lastSceneId ? 'Last used' : undefined}>{m.name}</option>)}
            {templates.length > 0 && <optgroup label="New from a template">{templates.map((m) => <option key={m.id} value={`${TEMPLATE}${m.id}`}>{m.name}</option>)}</optgroup>}
          </Select>
          {/* After what the fight needs: a phone cuts the card here. */}
          <BlockRows ruleFirst>{wayOn}</BlockRows>
        </>
      ));
    }
    return {
      body: (
        <>
          {way || <Hint>Draw from the party along the road, or tap where it bends. Only you see the route. Close this card to drag the party itself.</Hint>}
          <Seg<boolean> label="Ground for the next stroke" options={[{ value: false, label: 'Road' }, { value: true, label: 'Difficult' }]} value={travel.hard} onChange={(v) => travel.setHard(v === true)} size="field" />
          <Hint>Difficult ground takes twice as long.{plan.hours > 0 && ' Drag from any point of the route to redraw it from there.'}</Hint>
        </>
      ),
      buttons: (
        <>
          <CardButton onClick={travel.undo} disabled={!travel.canUndo}>Undo</CardButton>
          {goOn(true)}
        </>
      ),
      first: null,
    };
  };
  const { body, buttons, first } = moment();

  // On a phone a stop shows whole, but where the way passes hidden places the map keeps its room and the rows scroll.
  const tall = passing && travel.passes.length > 0 ? 'max-h-[65cqh]!' : 'max-h-[80cqh]!';

  return (
    <RailCard title="Travel" icon={Footprints} closeLabel="Close Travel" onClose={travel.close} strip={strip} className={!strip ? 'portrait:max-h-120' : chooses || first ? tall : undefined}
      // Always in reach: on a phone the card is half a screen and its rows scroll under them.
      foot={(buttons || journey?.canTakeBack) && (
        // 16 from the last words to the first button, the body's own padding: without the row's air.
        <div className="flex flex-col gap-u8 *:mt-0!">
          {/* Words this long take a row each. */}
          {first && <ButtonRow>{first}</ButtonRow>}
          {buttons ? <ButtonRow more={more}>{buttons}</ButtonRow> : <ButtonRow><AskedButton {...takeBack} ask="Press again, time and rations too" /></ButtonRow>}
        </div>
      )}>
      {body}
      {travel.problem && <Hint role="alert" className="text-danger-ink!">{travel.problem}</Hint>}
      {travel.dayOpen && <TravelDay day={travel.day} onDay={travel.setDay} onClose={closeDay} way={travel} />}
    </RailCard>
  );
}
