// Added for Mistwarden on 2026-12-12.
/**
 * The GM's Pass time control (`time.pass`): minutes outside a fight, at ten
 * rounds each, or a rest (as long as the campaign's rest variant says) that also ends the effects that
 * last until it. Two rows that each fill the width: three lengths of time,
 * then the two rests. Every button is 44 px high with its label on its cap
 * height. What it did is said in a live region for a screen reader; the
 * effects' own lists show the rounds that are left.
 */

import { useState } from 'react';
import { usePending } from '@/hooks/usePending';
import { useWebSocket } from '@/contexts/WebSocketContext';
import type { TimePassRequest } from '@/types/effects';
import { RowGroup } from '@/components/ui/Row';
import { Hint } from '@/components/ui/Block';
import { durationWords, restMinutes, tableRulesOf } from '@/utils/rules/tableRules';

/** `label` is what the button shows, short enough for one line in a third of a 288 px row; `name` is what it is called. */
interface Step { label: string; name?: string; said: string; request: TimePassRequest }

const MINUTES: readonly Step[] = [
  { label: '1 min', name: '1 minute', said: 'One minute passed', request: { minutes: 1 } },
  { label: '10 min', name: '10 minutes', said: 'Ten minutes passed', request: { minutes: 10 } },
  { label: '1 hour', said: 'One hour passed', request: { minutes: 60 } },
];
const RESTS: readonly Step[] = [
  { label: 'Short rest', said: 'A short rest passed', request: { rest: 'short' } },
  { label: 'Long rest', said: 'A long rest passed', request: { rest: 'long' } },
];

const BUTTON = 'inline-flex h-11 min-w-0 items-center whitespace-nowrap justify-center rounded-lg border border-ink/20 bg-ink/[.03] px-2 text-sm pointer-coarse:text-base font-medium text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand';
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** `rules` is the campaign's (Campaign.rules): its rest variant sets how long a rest takes. */
export default function PassTime({ rules }: { rules?: unknown }) {
  const { socket } = useWebSocket();
  // The rest variant (Rules tab) sets how long a rest takes: the server passes that much time.
  const variant = tableRulesOf(rules).restVariant;
  const takes = (kind: 'short' | 'long') => durationWords(restMinutes(variant, kind));
  const [said, setSaid] = useState('');
  // One pass at a time: a double click lets the time pass once.
  const passing = usePending();
  const pass = (step: Step) => void passing.run('', async () => {
    const answer = await socket.emitTimePass(step.request);
    if (answer.ok) setSaid(step.said);
  });
  const button = (step: Step, span: string) => (
    <button key={step.label} type="button" aria-label={step.name} className={`${BUTTON} ${span}`} disabled={passing.pending()} onClick={() => pass(step)}><span className={CAP}>{step.label}</span></button>
  );
  return (
    <RowGroup data-pass-time="" title="Pass time" className="row-group-ruled">
      <div className="grid grid-cols-6 gap-2">
        {MINUTES.map((step) => button(step, 'col-span-2'))}
        {RESTS.map((step) => button(step, 'col-span-3'))}
      </div>
      <Hint className="mt-3">A minute is ten rounds. A short rest takes {takes('short')}, a long rest {takes('long')}, and each also ends what lasts until it.</Hint>
      <p aria-live="polite" className="sr-only" data-pass-time-said>{said}</p>
    </RowGroup>
  );
}
