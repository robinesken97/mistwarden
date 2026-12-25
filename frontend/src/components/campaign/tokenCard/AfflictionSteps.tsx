// Added for Mistwarden on 2026-12-25.
// ============================================
// The DM's next step on a disease or a poison, under its effect row on the
// token card (`affliction.advance`): Next save, which the server rolls, or for
// Sight Rot Next rest, with or without a dose of Eyebright. Where the server
// can't roll the save (a creature without scores), Passed and Failed send what
// was rolled at the table. The server puts a new row in the old one's place,
// so what it says goes up to the section (`say`).
// ============================================

import { useState } from 'react';
import socket from '@/services/socket';
import type { AfflictionAdvanceRequest } from '@/types/creatureActions';
import { asSentence } from '@/utils/format';
import Button from '@/components/ui/Button';
import { usePending } from '@/hooks/usePending';

export interface AfflictionSaid { text: string; refused?: true }

export default function AfflictionSteps({ id, name, step, say }: {
  /** The effect row's id, and the affliction's name for a screen reader. */
  id: string;
  name: string;
  step: 'save' | 'rest' | 'symptoms';
  say: (said: AfflictionSaid | null) => void;
}) {
  const inFlight = usePending();
  const [byHand, setByHand] = useState(false);

  const advance = (request: Omit<AfflictionAdvanceRequest, 'id'> = {}) => inFlight.run('step', async () => {
    say(null);
    const answer = await socket.advanceAffliction({ id, ...request });
    if (!answer.ok) {
      if (step === 'save' && !answer.local) setByHand(true);
      say({ text: asSentence(answer.error), refused: true });
      return;
    }
    const rolled = answer.save && answer.save.total !== null ? [`Save ${answer.save.total}, ${answer.save.passed ? 'passed' : 'failed'}.`] : [];
    say({ text: [...rolled, ...answer.text.map(asSentence)].join(' ') });
  });
  const button = (label: string, request?: Omit<AfflictionAdvanceRequest, 'id'>) => (
    <Button key={label} variant="soft" aria-label={`${label}, ${name}`} disabled={inFlight.pending('step')} onClick={() => void advance(request)}>{label}</Button>
  );

  if (step === 'symptoms') return button('Show symptoms');
  if (step === 'rest') return <>{button('Next rest')}{button('Eyebright', { ointment: true })}</>;
  return <>{button('Next save')}{byHand && <>{button('Passed', { result: 'success' })}{button('Failed', { result: 'failure' })}</>}</>;
}
