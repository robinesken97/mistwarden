// Added for Mistwarden on 2026-12-12.
/**
 * The GM's Pass time window (`time.pass`, sketch tisch-panels 5): minutes outside a fight, at ten rounds each, or a
 * rest (as long as the campaign's rest variant says) that also ends the effects that last until it. A press on a row
 * asks first, saying what it does; the yes passes the time and closes the window, and a toast says so. A rest also sends
 * each player a card for their own 5E character (backend services/restOffers.ts). In a 5E campaign the last rows open the travel day (TravelDay.tsx) and the days between
 * adventures (Downtime.tsx). A long rest within 24 hours of a character's last one is asked about first.
 * Before a long rest the DM of a 5E campaign can say who is on watch (NightWatch); a night an encounter broke off goes on or ends from here too.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { CalendarDays, Clock, Footprints, Moon, Sun, Timer } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { usePending } from '@/hooks/usePending';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useBeforeFight } from '@/stores/beforeFightStore';
import type { TimePassRequest } from '@/types/effects';
import { brokenWords, clock, restWords } from '@/utils/beforeFight';
import { PictureGroup } from '@/components/common/ChangeList';
import { facts } from '@/components/common/rowParts';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { durationWords, restMinutes, tableRulesOf } from '@/utils/rules/tableRules';
import { CampaignRole } from '@/types';
import Downtime, { newDowntime, type DowntimeState } from './Downtime';
import CalendarDate from './CalendarDate';
import TravelDay, { keepTravelDay, keptTravelDay, newTravelDay, type TravelDayState } from './TravelDay';
import NightWatch, { watchSent } from './NightWatch';
import RuleText from '@/components/ui/RuleText';

interface Step { title: string; line: ReactNode; icon: typeof Clock; /** What it does, asked before it is done. */ asks: string; said: string; request: TimePassRequest | 'end the night' }

const MINUTES: readonly Step[] = [
  { title: '1 minute', line: '10 rounds', icon: Clock, asks: 'One minute passes for everyone. Effects lose 10 rounds.', said: 'One minute passed.', request: { minutes: 1 } },
  { title: '10 minutes', line: '100 rounds', icon: Clock, asks: 'Ten minutes pass for everyone. Effects lose 100 rounds.', said: 'Ten minutes passed.', request: { minutes: 10 } },
  { title: '1 hour', line: '600 rounds', icon: Clock, asks: 'One hour passes for everyone. Effects lose 600 rounds.', said: 'One hour passed.', request: { minutes: 60 } },
];

/**
 * The days of downtime the DM is on, by campaign and user. The window hangs on the initiative tracker and on the top bar's
 * card: days whose answer did not come keep their id and fields for the next opening at either.
 */
const useDowntimes = create<Record<string, DowntimeState>>(() => ({}));
const useTravelDays = create<Record<string, TravelDayState>>(() => ({}));

/** `rules` is the campaign's (Campaign.rules): its rest variant sets how long a rest takes. */
export default function PassTime({ open, rules, onClose }: { open: boolean; rules?: unknown; onClose: () => void }) {
  const { socket } = useWebSocket();
  const { campaign, userRole } = useCampaign();
  const { user } = useAuth();
  // The server works a day of travel out in a 5E campaign only, and for its DM.
  const travels = userRole === CampaignRole.GM && campaign?.gameSystem === 'FIFTH_EDITION';
  const campaignId = campaign?.id;
  const userId = user?.id;
  const [travelling, setTravelling] = useState(false);
  // Held here, as the window goes when it closes: a day whose answer did not come keeps its id and fields for the next opening.
  const owner = `${campaignId}.${userId}`;
  const day = useTravelDays((s) => s[owner]);
  const setDay = (change: (was: TravelDayState) => TravelDayState) => useTravelDays.setState((s) => ({ [owner]: change(s[owner] ?? newTravelDay()) }));
  const openTravel = () => { setDay((was) => (campaign && user && keptTravelDay({ campaignId: campaign.id, userId: user.id })) ?? (was.unsure ? was : newTravelDay())); setTravelling(true); };
  // A reload of the page keeps it too.
  useEffect(() => { if (travelling && day && campaignId && userId) keepTravelDay({ campaignId, userId }, day); }, [travelling, campaignId, userId, day]);
  const closeTravel = () => { setTravelling(false); setDay((was) => (was.unsure ? was : newTravelDay())); };
  const [between, setBetween] = useState(false);
  const days = useDowntimes((s) => s[owner]);
  const setDays = (change: (was: DowntimeState) => DowntimeState) => useDowntimes.setState((s) => ({ [owner]: change(s[owner] ?? newDowntime()) }));
  const closeBetween = () => { setBetween(false); setDays((was) => (was.unsure ? was : newDowntime())); };
  // The rest variant (Rules tab) sets how long a rest takes: the server passes that much time.
  const variant = tableRulesOf(rules).restVariant;
  const takes = (kind: 'short' | 'long') => `Takes ${durationWords(restMinutes(variant, kind))}`;
  const cards = travels ? ' Each player gets a card to rest their own character.' : '';
  const { night, canWatch } = useBeforeFight();
  const watched = travels && canWatch.length > 0;
  const rests: readonly Step[] = [
    { title: 'Short rest', line: takes('short'), icon: Timer, asks: `The party takes a short rest of ${durationWords(restMinutes(variant, 'short'))}. What lasts until a short rest ends.${cards}`, said: 'A short rest passed.', request: { rest: 'short' } },
    { title: 'Long rest', line: watched ? facts(takes('long'), 'Asks who is on watch') : takes('long'), icon: Moon, asks: `The party takes a long rest of ${durationWords(restMinutes(variant, 'long'))}. Concentration ends, and so does everything that lasts until a rest.${cards}`, said: 'A long rest passed.', request: { rest: 'long' } },
  ];
  // Who can stand watch was told as the page joined: a character made or renamed since is not in it.
  useEffect(() => { if (open && travels) socket.emitInitiativeRequestState(); }, [open, travels, socket]);
  const left = night && clock(night.restMinutes - night.restedMinutes);
  const broken: readonly Step[] = travels && left ? [
    { title: 'Go on resting', line: `${left} to go`, icon: Moon, asks: `${brokenWords(night)} It goes on with ${left} to go, and another encounter can break it again.${cards}`, said: 'The long rest is over.', request: { rest: 'long', resume: true } },
    { title: 'End the night', line: 'Nobody gets this long rest.', icon: Sun, asks: 'The night ends here. Everyone wakes up, and nobody gets this long rest.', said: 'The night is over, without a long rest.', request: 'end the night' },
  ] : [];
  /** Who is awake in which turn of the night; none, and everybody sleeps. */
  const [watch, setWatch] = useState<string[][]>([]);
  const { showToast } = useToast();
  /** What is asked before the time passes, and the step that says yes: by this window first, then where the server has a doubt. */
  const [asks, setAsks] = useState<{ why: string; step: Step; yes: string } | null>(null);
  const close = () => { setAsks(null); setWatch([]); onClose(); };
  // One pass at a time: a double click lets the time pass once.
  const passing = usePending();
  const pass = (step: Step) => void passing.run('', async () => {
    if (step.request === 'end the night') {
      const ended = await socket.wake({ end: true });
      showToast(ended.ok ? step.said : ended.error, ended.ok ? 'success' : 'error');
      return ended.ok ? close() : setAsks(null);
    }
    const request = watched && 'rest' in step.request && step.request.rest === 'long' && !('resume' in step.request) ? { ...step.request, rest: 'long' as const, watch: watchSent(watch) } : step.request;
    const answer = await socket.emitTimePass(request);
    if (!answer.ok) {
      setAsks('anyway' in answer && answer.anyway ? { why: `${answer.error.replace(/[.?]$/, '')}${answer.error.endsWith('?') ? '?' : '.'}`, step: { ...step, request: { rest: 'long', anyway: true } }, yes: 'Rest anyway' } : null);
      return;
    }
    const came = restWords(answer, step.said);
    if (came) showToast(came, 'success');
    close();
  });
  const row = (step: Pick<Step, 'title' | 'line' | 'icon'>, onClick: () => void) => ({
    id: step.title,
    as: 'button' as const,
    type: 'button' as const,
    disabled: passing.pending(),
    onClick,
    className: 'w-full text-left',
    fill: 'hover:before:bg-fill',
    lead: <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary"><step.icon className="size-5" /></span>,
    title: step.title,
    line: step.line,
  });
  const rows = (steps: readonly Step[]) => steps.map((step) => row(step, () => setAsks({ why: step.asks, step, yes: step.title })));
  return (
    <>
      <Modal open={open} onClose={close} title={asks ? asks.step.title : 'Pass time'} icon={asks ? asks.step.icon : Clock} size="sm" footer={(
        <>
          <Button variant="soft" disabled={passing.pending()} onClick={asks ? () => setAsks(null) : close}>{asks ? 'Back' : 'Cancel'}</Button>
          {asks && <Button variant="soft-accent" loading={passing.pending()} onClick={() => pass(asks.step)}>{asks.yes}</Button>}
        </>
      )}>
        <div data-pass-time="" data-list-rows="">
          <ModalLead>{asks ? <span role="alert">{asks.why}</span> : <RuleText text="A minute is ten rounds. A rest also ends what lasts until it." />}</ModalLead>
          {!asks && userRole === CampaignRole.GM && campaign?.calendar !== undefined && <CalendarDate />}
          {!asks && <PictureGroup name="Time" rows={rows(MINUTES)} />}
          {!asks && <PictureGroup name="Rest" rows={rows([...broken, ...rests])} />}
          {asks?.step.title === 'Long rest' && asks.yes !== 'Rest anyway' && watched && <NightWatch campaignId={campaignId!} minutes={restMinutes(variant, 'long')} canWatch={canWatch} watch={watch} onWatch={setWatch} />}
          {!asks && travels && <PictureGroup name="Travel" rows={[row({ title: 'Travel day', line: 'Pace, rations, forced march', icon: Footprints }, () => { openTravel(); close(); })]} />}
          {!asks && travels && <PictureGroup name="Between adventures" rows={[row({ title: 'Days of downtime', line: 'Lifestyle, crafting, training, services', icon: CalendarDays }, () => { setDays((was) => (was.unsure ? was : newDowntime())); setBetween(true); close(); })]} />}
        </div>
      </Modal>
      {travelling && day && <TravelDay day={day} onDay={setDay} onClose={closeTravel} />}
      {between && days && campaignId && <Downtime levelTraining={tableRulesOf(rules).levelUpTraining} campaignId={campaignId} state={days} onState={setDays} onClose={closeBetween} />}
    </>
  );
}
