// Added for Mistwarden on 2027-01-01.
// ============================================
// The DM's Travel card beside the map's rail on a travel map. One card, three moments: the route ahead (miles, hours, arrival),
// stopped on the way (what has come, the rest of the route waits), and arrived at a place. Pace, food, checks and who travels are
// the travel day's own window (TravelDay.tsx), opened from its row: nothing of a day is set twice.
// ============================================

import { useRef } from 'react';
import { ChevronRight, Footprints } from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import { facts } from '@/components/common/rowParts';
import { TokenSheetPicture } from '@/components/campaign/compact/tokenSheetHeader';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import TravelDay, { newTravelDay } from '@/components/campaign/TravelDay';
import { BlockRows, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';
import { TokenDisposition, TokenType, type Token } from '@/types';
import { advanceDate, clockOf, dateWords, gameDateOf } from '@/utils/calendar';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { fiveMinutes, hoursWords, milesWords } from '@/utils/travelRoute';
import { ButtonRow, CardButton, CardMore, GroupHeading, RailCard, Seg } from './cardParts';
import type { TravelRoute } from './useTravelRoute';

const PACE = { fast: 'Fast pace', normal: 'Normal pace', slow: 'Slow pace' } as const;
const BY = { foot: 'On foot', mount: 'Mounted', ship: 'By ship', swim: 'Swimming' } as const;
const MINUTES_A_DAY = 1440;

const Figure = ({ children }: { children: string }) => <span className="block text-base font-semibold whitespace-nowrap tabular-nums [text-box:trim-both_cap_alphabetic]">{children}</span>;

export default function TravelCard({ travel, tokens, strip, onShowPlace, onOpenScene }: {
  travel: TravelRoute; tokens: readonly Token[]; strip: boolean;
  /** Shows the players the place they have reached. */
  onShowPlace: (token: Token) => void;
  /** Opens the place's own scene. */
  onOpenScene: (mapId: string) => void;
}) {
  const { campaign } = useCampaign();
  const people = useCampaignCharacters(campaign?.id ?? '');
  const { plan, cells, journey } = travel;
  const now = gameDateOf(campaign?.calendar);
  const end = cells[cells.length - 1];
  const placeAt = (cell: { x: number; y: number } | undefined) => (cell ? tokens.find((t) => !t.party && t.type === TokenType.OBJECT && t.position.x === cell.x && t.position.y === cell.y) : undefined);
  const goal = placeAt(end);
  // Every day but the last ends where it began on the clock: they leave at the same hour.
  const days = plan.days.length;
  const arrival = now && plan.hours > 0 ? advanceDate(now, (days - 1) * MINUTES_A_DAY + fiveMinutes(plan.lastHours)) : null;
  const encounter = journey?.stop?.encounter;
  const reached = tokens.find((t) => t.id === journey?.stop?.placeTokenId);
  const today = journey?.today;
  const { draft } = travel.day;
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

  const way = plan.hours > 0 && (
    <>
      <GroupHeading>{goal ? `To ${tokenDisplayName(goal)}` : 'The way'}</GroupHeading>
      <BlockRows>
        <Row title="Distance" line={plan.hardMiles > 0 && facts(plan.miles > plan.hardMiles && `${plan.miles - plan.hardMiles} road`, `${plan.hardMiles} difficult`)}
          trailing={<Figure>{milesWords(plan.miles)}</Figure>} />
        <Row as="button" className="w-full text-left" aria-haspopup="dialog" onClick={openDay} title="Travel time" line={facts(BY[draft.by], PACE[draft.pace])}
          trailing={<span className="flex items-center gap-1.5"><Figure>{days > 1 ? `${days} days` : hoursWords(plan.hours)}</Figure><ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden="true" /></span>} />
        {arrival && (
          <Row title="Arrival" line={dateWords(arrival).split(',')[0]} trailing={<Figure>{clockOf(arrival.minute)}</Figure>} />
        )}
      </BlockRows>
    </>
  );
  const buttons = (
    <ButtonRow more={plan.hours > 0 && <CardMore actions={[{ id: 'clear', label: 'Clear the route', run: travel.clear }]} />}>
      <CardButton onClick={travel.undo} disabled={!travel.changed}>Undo</CardButton>
      <CardButton primary onClick={() => void travel.go(people.characters.map((c) => c.id))} disabled={plan.hours === 0 || travel.busy || !people.isSuccess}>{encounter ? 'Go on' : 'Travel'}</CardButton>
    </ButtonRow>
  );

  return (
    <RailCard title="Travel" icon={Footprints} closeLabel="Close Travel" onClose={travel.close} strip={strip}>
      {reached && !travel.changed ? (
        <>
          <GroupHeading>{now ? `Arrived at ${clockOf(now.minute)}` : 'Arrived'}</GroupHeading>
          <BlockRows>
            <Row lead={<TokenSheetPicture token={reached} imageSrc={reached.imageUrl ?? undefined} />} title={tokenDisplayName(reached)}
              line={facts(...[today && `${milesWords(today.miles)} today`, today && hoursWords(today.hours), reached.visible === false && 'Hidden'].filter(Boolean))} />
          </BlockRows>
          <ButtonRow>
            {reached.visible === false && <CardButton onClick={() => onShowPlace(reached)}>Show on map</CardButton>}
            {reached.sceneId && <CardButton primary onClick={() => onOpenScene(reached.sceneId!)}>Open scene</CardButton>}
          </ButtonRow>
        </>
      ) : (
        <>
          {encounter && (
            <>
              <GroupHeading>{now ? `Stopped at ${clockOf(now.minute)}` : 'Stopped'}</GroupHeading>
              <BlockRows>
                <Row lead={<TokenSymbolAvatar token={{ name: encounter.name, icon: encounter.icon ?? null, characterId: null }} type={TokenType.NPC} disposition={TokenDisposition.HOSTILE} className="size-10" />}
                  title={encounter.name} line={facts(encounter.table, `Rolled ${encounter.roll}`)} />
              </BlockRows>
            </>
          )}
          {!encounter && (
            <>
              <Seg<boolean> label="Next stretch" options={[{ value: false, label: 'Road' }, { value: true, label: 'Difficult' }]} value={travel.hard} onChange={(v) => travel.setHard(v === true)} size="field" />
              <Hint>Difficult ground takes twice as long.</Hint>
            </>
          )}
          {way || <Hint>Draw from the party along the road, or tap where it bends. Only you see the route.</Hint>}
          {travel.problem && <Hint role="alert" className="text-danger-ink">{travel.problem}</Hint>}
          {buttons}
        </>
      )}
      {travel.dayOpen && <TravelDay day={travel.day} onDay={travel.setDay} onClose={closeDay} way={travel} />}
    </RailCard>
  );
}
