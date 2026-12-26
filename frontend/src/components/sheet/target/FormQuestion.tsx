// Added for Mistwarden on 2026-12-26.
/**
 * What a cast of Polymorph or its kin leaves open once it is applied: the new form of each creature it took hold of. The
 * event says so (`awaitsForm`) only to who may choose it; the list is the server's (services/castForms.ts). The picker is
 * Wild Shape's.
 */

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
import { FormPicker } from '@/components/character-sheets/fifth-edition/components/FormPicker';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { warnResult } from '@/stores/targetStore';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { transformSpell } from '@/utils/rules/transform';

/** "Choose a beast", or "a creature" where the spell takes any kind. */
/** What the button and every note call it: "beast" where the spell takes only beasts, else "creature". */
export const formNoun = (event: CombatEventSent): string => transformSpell(event.spell?.name)?.types[0] ?? 'creature';
export const formWord = (event: CombatEventSent): string => `Choose a ${formNoun(event)}`;

/** Whose turn it is where several wait: they are chosen one after the other, as the server still has them open. */
export function FormOrder({ event, nameOf }: { event: CombatEventSent; nameOf: (tokenId: string) => string }) {
  const [first, ...rest] = event.awaitsForm ?? [];
  if (!rest.length) return null;
  return <p className="-mt-1 text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{formWord(event)} for {nameOf(first)}, then for {rest.length === 1 ? nameOf(rest[0]) : `${rest.length} more`}.</p>;
}

export default function FormQuestion({ event, tokenId, name }: { event: CombatEventSent; tokenId: string; name: string }) {
  const socket = useOptionalWebSocket()?.socket;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const eventId = event.id;
  const shape = useMemo(() => ({
    options: () => socket!.castFormOptions({ eventId, tokenId }),
    take: (creatureId: string) => {
      setBusy(true);
      void socket!.startCastForm({ eventId, tokenId }, creatureId).then((done) => { if (!done.ok) warnResult(`${done.error.replace(/\.$/, '')}.`); }).finally(() => setBusy(false));
    },
  }), [socket, eventId, tokenId]);
  if (!socket) return null;
  return (
    <>
      <Button variant="soft-accent" className="w-full" disabled={busy} onClick={() => setOpen(true)}>{formWord(event)}</Button>
      {open && <FormPicker title={event.spell!.name} subtitle={name} icon={<CastSymbol name={event.spell!.name} className="size-6 text-brand-ink!" />} shape={shape} onClose={() => setOpen(false)} />}
    </>
  );
}
