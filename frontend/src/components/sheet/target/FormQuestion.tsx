// Added for Mistwarden on 2026-12-26.
/**
 * What a cast of Polymorph or its kin leaves open once it is applied: the new form of each creature it took hold of. The
 * event says so (`awaitsForm`) only to who may choose it; the list is the server's (services/castForms.ts). The picker is
 * Wild Shape's.
 */

import { useMemo, useState, type ReactElement } from 'react';
import { Sparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import { FormPicker } from '@/components/character-sheets/fifth-edition/components/FormPicker';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { warnResult } from '@/stores/targetStore';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { transformSpell } from '@/utils/rules/transform';

/** "Choose a beast", or "a creature" where the spell takes any kind. */
export const formWord = (event: CombatEventSent): string => `Choose a ${transformSpell(event.spell?.name)?.types[0] ?? 'creature'}`;

export default function FormQuestion({ event, symbol, nameOf }: { event: CombatEventSent; symbol: ReactElement | null; nameOf: (tokenId: string) => string }) {
  const socket = useOptionalWebSocket()?.socket;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // One after the other, as the server still has them open.
  const waiting = event.awaitsForm ?? [];
  const tokenId = waiting[0];
  const eventId = event.id;
  const shape = useMemo(() => ({
    options: () => socket!.castFormOptions({ eventId, tokenId }),
    take: (creatureId: string) => {
      setBusy(true);
      void socket!.startCastForm({ eventId, tokenId }, creatureId).then((done) => { if (!done.ok) warnResult(`${done.error.replace(/\.$/, '')}.`); }).finally(() => setBusy(false));
    },
  }), [socket, eventId, tokenId]);
  if (!socket || !tokenId) return null;
  const more = waiting.length - 1;
  return (
    <>
      {more > 0 && <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">For {nameOf(tokenId)} first, {more} more {more === 1 ? 'waits' : 'wait'}.</p>}
      <Button variant="soft-accent" className="w-full" disabled={busy} onClick={() => setOpen(true)}>{formWord(event)}</Button>
      {open && <FormPicker title={event.spell!.name} subtitle={nameOf(tokenId)} icon={symbol ?? Sparkles} shape={shape} onClose={() => setOpen(false)} />}
    </>
  );
}
