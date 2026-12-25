// Added for Mistwarden on 2026-12-12.
/**
 * The GM's Pass time window (`time.pass`, sketch tisch-panels 5): minutes outside a fight, at ten rounds each, or a
 * rest (as long as the campaign's rest variant says) that also ends the effects that last until it. A press on a row
 * passes the time and closes the window. What it did is said in a live region for a screen reader; the effects' own
 * lists show the rounds that are left.
 */

import { useState } from 'react';
import { Clock, Moon, Timer, Footprints } from 'lucide-react';
import { usePending } from '@/hooks/usePending';
import { useWebSocket } from '@/contexts/WebSocketContext';
import type { TimePassRequest } from '@/types/effects';
import { PictureGroup } from '@/components/common/ChangeList';
import Modal, { ModalLead } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { durationWords, restMinutes, tableRulesOf } from '@/utils/rules/tableRules';

interface Step { title: string; line: string; icon: typeof Clock; said: string; request: TimePassRequest }

const MINUTES: readonly Step[] = [
  { title: '1 minute', line: '10 rounds', icon: Clock, said: 'One minute passed', request: { minutes: 1 } },
  { title: '10 minutes', line: '100 rounds', icon: Clock, said: 'Ten minutes passed', request: { minutes: 10 } },
  { title: '1 hour', line: '600 rounds', icon: Clock, said: 'One hour passed', request: { minutes: 60 } },
];

/** `rules` is the campaign's (Campaign.rules): its rest variant sets how long a rest takes. */
export default function PassTime({ open, rules, onClose, onTravel }: { open: boolean; rules?: unknown; onClose: () => void; /** Sketch: opens the travel day window. */ onTravel?: () => void }) {
  const { socket } = useWebSocket();
  // The rest variant (Rules tab) sets how long a rest takes: the server passes that much time.
  const variant = tableRulesOf(rules).restVariant;
  const takes = (kind: 'short' | 'long') => `Takes ${durationWords(restMinutes(variant, kind))}`;
  const rests: readonly Step[] = [
    { title: 'Short rest', line: takes('short'), icon: Timer, said: 'A short rest passed', request: { rest: 'short' } },
    { title: 'Long rest', line: takes('long'), icon: Moon, said: 'A long rest passed', request: { rest: 'long' } },
  ];
  const [said, setSaid] = useState('');
  // One pass at a time: a double click lets the time pass once.
  const passing = usePending();
  const pass = (step: Step) => void passing.run('', async () => {
    const answer = await socket.emitTimePass(step.request);
    if (!answer.ok) return;
    setSaid(step.said);
    onClose();
  });
  const rows = (steps: readonly Step[]) => steps.map((step) => ({
    id: step.title,
    as: 'button' as const,
    type: 'button' as const,
    disabled: passing.pending(),
    onClick: () => pass(step),
    className: 'w-full text-left',
    fill: 'hover:before:bg-fill',
    lead: <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary"><step.icon className="size-5" /></span>,
    title: step.title,
    line: step.line,
  }));
  return (
    <>
      <p aria-live="polite" className="sr-only" data-pass-time-said>{said}</p>
      <Modal open={open} onClose={onClose} title="Pass time" icon={Clock} size="sm" footer={<Button variant="soft" onClick={onClose}>Cancel</Button>}>
        <div data-pass-time="">
          <ModalLead>A minute is ten rounds. A rest also ends what lasts until it.</ModalLead>
          <PictureGroup name="Time" rows={rows(MINUTES)} />
          <PictureGroup name="Rest" rows={rows(rests)} />
          {onTravel && <PictureGroup name="Travel" rows={[{ id: 'travel', as: 'button', type: 'button', onClick: onTravel, className: 'w-full text-left', fill: 'hover:before:bg-fill', lead: <span aria-hidden="true" className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary"><Footprints className="size-5" /></span>, title: 'Travel day', line: 'Pace, rations, forced march' }]} />}
        </div>
      </Modal>
    </>
  );
}
