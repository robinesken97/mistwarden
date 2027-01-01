// Added for Mistwarden on 2026-12-12.
/**
 * The GM's Pass time window (`time.pass`, sketch tisch-panels 5): minutes outside a fight, at ten rounds each, or a
 * rest (as long as the campaign's rest variant says) that also ends the effects that last until it. A press on a row
 * passes the time and closes the window. What it did is said in a live region for a screen reader; the effects' own
 * lists show the rounds that are left. In a 5E campaign the last rows open the travel day (TravelDay.tsx) and the days between
 * adventures (Downtime.tsx). A long rest within 24 hours of a character's last one is asked about first.
 */

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { CalendarDays, Clock, Footprints, Moon, Timer } from 'lucide-react';
import { usePending } from '@/hooks/usePending';
import { useAuth } from '@/contexts/AuthContext';
import { useCampaign } from '@/contexts/CampaignContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import type { TimePassRequest } from '@/types/effects';
import { PictureGroup } from '@/components/common/ChangeList';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { durationWords, restMinutes, tableRulesOf } from '@/utils/rules/tableRules';
import { CampaignRole } from '@/types';
import Downtime, { newDowntime, type DowntimeState } from './Downtime';
import TravelDay, { keepTravelDay, keptTravelDay, newTravelDay } from './TravelDay';
import RuleText from '@/components/ui/RuleText';

interface Step { title: string; line: string; icon: typeof Clock; said: string; request: TimePassRequest }

const MINUTES: readonly Step[] = [
  { title: '1 minute', line: '10 rounds', icon: Clock, said: 'One minute passed', request: { minutes: 1 } },
  { title: '10 minutes', line: '100 rounds', icon: Clock, said: 'Ten minutes passed', request: { minutes: 10 } },
  { title: '1 hour', line: '600 rounds', icon: Clock, said: 'One hour passed', request: { minutes: 60 } },
];

/**
 * The days of downtime the DM is on, by campaign and user. The window hangs on the initiative tracker and on the top bar's
 * card: days whose answer did not come keep their id and fields for the next opening at either.
 */
const useDowntimes = create<Record<string, DowntimeState>>(() => ({}));

/** `rules` is the campaign's (Campaign.rules): its rest variant sets how long a rest takes. */
export default function PassTime({ open, rules, onClose }: { open: boolean; rules?: unknown; onClose: () => void }) {
  const { socket } = useWebSocket();
  const { campaign, userRole } = useCampaign();
  const { user } = useAuth();
  // The server works a day of travel out in a 5E campaign only, and for its DM.
  const travels = userRole === CampaignRole.GM && campaign?.gameSystem === 'FIFTH_EDITION';
  const [travelling, setTravelling] = useState(false);
  // Held here, as the window goes when it closes: a day whose answer did not come keeps its id and fields for the next opening.
  const [day, setDay] = useState(() => newTravelDay());
  const openTravel = () => { setDay((was) => (campaign && user && keptTravelDay({ campaignId: campaign.id, userId: user.id })) ?? was); setTravelling(true); };
  // A reload of the page keeps it too.
  const campaignId = campaign?.id;
  const userId = user?.id;
  useEffect(() => { if (travelling && campaignId && userId) keepTravelDay({ campaignId, userId }, day); }, [travelling, campaignId, userId, day]);
  const closeTravel = () => { setTravelling(false); setDay((was) => (was.unsure ? was : newTravelDay())); };
  const [between, setBetween] = useState(false);
  const owner = `${campaignId}.${userId}`;
  const days = useDowntimes((s) => s[owner]);
  const setDays = (change: (was: DowntimeState) => DowntimeState) => useDowntimes.setState((s) => ({ [owner]: change(s[owner] ?? newDowntime()) }));
  const closeBetween = () => { setBetween(false); setDays((was) => (was.unsure ? was : newDowntime())); };
  // The rest variant (Rules tab) sets how long a rest takes: the server passes that much time.
  const variant = tableRulesOf(rules).restVariant;
  const takes = (kind: 'short' | 'long') => `Takes ${durationWords(restMinutes(variant, kind))}`;
  const rests: readonly Step[] = [
    { title: 'Short rest', line: takes('short'), icon: Timer, said: 'A short rest passed', request: { rest: 'short' } },
    { title: 'Long rest', line: takes('long'), icon: Moon, said: 'A long rest passed', request: { rest: 'long' } },
  ];
  const [said, setSaid] = useState('');
  /** What the server asks before the time passes, and the step that says yes. */
  const [asks, setAsks] = useState<{ why: string; step: Step } | null>(null);
  const close = () => { setAsks(null); onClose(); };
  // One pass at a time: a double click lets the time pass once.
  const passing = usePending();
  const pass = (step: Step) => void passing.run('', async () => {
    const answer = await socket.emitTimePass(step.request);
    if (!answer.ok) {
      setAsks('anyway' in answer && answer.anyway ? { why: `${answer.error}.`, step: { ...step, request: { rest: 'long', anyway: true } } } : null);
      return;
    }
    setSaid(step.said);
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
  const rows = (steps: readonly Step[]) => steps.map((step) => row(step, () => pass(step)));
  return (
    <>
      <p aria-live="polite" className="sr-only" data-pass-time-said>{said}</p>
      <Modal open={open} onClose={close} title="Pass time" icon={Clock} size="sm" footer={(
        <>
          <Button variant="soft" onClick={close}>Cancel</Button>
          {asks && <Button variant="soft-accent" loading={passing.pending()} onClick={() => pass(asks.step)}>Rest anyway</Button>}
        </>
      )}>
        <div data-pass-time="">
          <ModalLead>{asks ? <span role="alert">{asks.why}</span> : <RuleText text="A minute is ten rounds. A rest also ends what lasts until it." />}</ModalLead>
          <PictureGroup name="Time" rows={rows(MINUTES)} />
          <PictureGroup name="Rest" rows={rows(rests)} />
          {travels && <PictureGroup name="Travel" rows={[row({ title: 'Travel day', line: 'Pace, rations, forced march', icon: Footprints }, () => { openTravel(); close(); })]} />}
          {travels && <PictureGroup name="Between adventures" rows={[row({ title: 'Days of downtime', line: 'Lifestyle, crafting, training, services', icon: CalendarDays }, () => { setDays((was) => was); setBetween(true); close(); })]} />}
        </div>
      </Modal>
      {travelling && <TravelDay day={day} onDay={setDay} onClose={closeTravel} />}
      {between && days && campaignId && <Downtime levelTraining={tableRulesOf(rules).levelUpTraining} campaignId={campaignId} state={days} onState={setDays} onClose={closeBetween} />}
    </>
  );
}
