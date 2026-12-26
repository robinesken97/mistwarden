// Added for Mistwarden on 2026-12-18 (D2).
// ============================================
// Push or pull... on a token's menu: forced movement (token.push, backend
// services/forcedMove.ts). The token is pushed away from, or pulled toward, a
// creature on the map (the caster, the shover) by a number of feet; the
// server walks it square by square and stops it at a wall, a creature or the
// map's edge. It costs the creature no movement and provokes no opportunity
// attack. Thunderwave (10 ft) and Shove (5 ft) fill the feet and the name the
// chat's line gives; any other push is typed. A preview from the server says
// how far it would go before it is sent.
//
// Opened from a push card (PushPrompts.tsx, P8) it carries the `grant`: the
// combat event's push, fixed away from (or toward) its caster, at most its
// feet; only the feet can be lowered, and the server checks it again.
// ============================================

import { cn } from '@/utils/cn';
import { NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { MoveRight, Ruler } from 'lucide-react';
import { BlockStack, Button, Field, Hint, Input, Modal, Select } from '@/components/ui';
import type { Token } from '@/types';
import type { ForcedMoveAck, ForcedMoveRequest, PushResult } from '@/types/movement';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { Seg } from './cardParts';
import { selectSymbol, symbolOf } from '@/components/ui/TermParts';
import ActionIcon from '@/components/ui/ActionIcon';
import RuleText from '@/components/ui/RuleText';

/** What the dialog offers to fill in: the SRD 5.1 pushes the map knows by name. */
export const PUSH_SOURCES: ReadonlyArray<{ name: string; feet: number }> = [
  { name: 'Thunderwave', feet: 10 },
  { name: 'Shove', feet: 5 },
];

const STOPPED: Record<Exclude<PushResult['stoppedBy'], null | 'early'>, string> = {
  edge: 'the edge of the map', wall: 'a wall', creature: 'another creature', origin: 'the creature it is pulled to',
};

/** The preview's words: how far it goes, and what stops it short. */
export function pushPreview(result: PushResult, feet: number): string {
  const by = result.stoppedBy;
  // `early`: something this player is not sent stops it, and is not named.
  if (result.movedFt === 0) return by === 'early' ? 'It is stopped at once.' : `It cannot move: ${STOPPED[by ?? 'edge']} is in the way.`;
  const short = result.movedFt < feet && by ? (by === 'early' ? ', then it is stopped early' : `, then ${STOPPED[by]} stops it`) : '';
  return `It moves ${result.movedFt} ft${short}.`;
}

/** A push a resolved combat event grants (backend services/pushGrants.ts): what the dialog keeps fixed. */
export interface PushGrant {
  eventId: string;
  fromTokenId: string;
  feet: number;
  /** `either`: chosen in the dialog. */
  direction: 'away' | 'toward' | 'either';
  source: string;
}

interface PushDialogProps {
  token: Token;
  mapId: string;
  /** The creatures it may be pushed from: the DM's any, a player's those they control. */
  origins: readonly Token[];
  push: (data: ForcedMoveRequest) => Promise<ForcedMoveAck>;
  onClose: () => void;
  /** The combat event's push: origin, direction and source fixed, the feet at most its. */
  grant?: PushGrant;
  /** The push was made (before onClose). */
  onPushed?: () => void;
}

export default function PushDialog({ token, mapId, origins, push, onClose, grant, onPushed }: PushDialogProps) {
  const formId = useId();
  const [fromTokenId, setFromTokenId] = useState(grant?.fromTokenId ?? origins.find((t) => t.id !== token.id)?.id ?? '');
  const [direction, setDirection] = useState<'away' | 'toward'>(grant?.direction === 'toward' ? 'toward' : 'away');
  const [feetText, setFeetText] = useState(String(grant?.feet ?? 10));
  const [source, setSource] = useState(grant?.source ?? 'Thunderwave');
  const [preview, setPreview] = useState<string | null>(null);
  // A refusal. `shut`: the server itself refused, so the same push would be refused again; one that is only a lost connection or a missing answer leaves Push on, to try again.
  const [problem, setProblem] = useState<{ text: string; shut: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const feet = /^\d+$/.test(feetText.trim()) ? Number(feetText.trim()) : null;
  const most = grant?.feet ?? 1000;
  const ready = !!fromTokenId && feet !== null && feet >= 1 && feet <= most;
  const request = (preview: boolean): ForcedMoveRequest => ({
    mapId, tokenId: token.id, fromTokenId, feet: feet ?? 0, direction, ...(source.trim() && { source: source.trim() }),
    ...(grant && { eventId: grant.eventId }), ...(preview && { preview }),
  });

  // Ask the server where it would stop whenever what is asked changes.
  useEffect(() => {
    if (!ready) { setPreview(null); setProblem(null); return; }
    const n = ++asked.current;
    void push(request(true)).then((ack) => {
      if (n !== asked.current) return;
      setPreview(ack.ok ? pushPreview(ack.result, feet!) : null);
      setProblem(ack.ok ? null : { text: ack.error, shut: !ack.local });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- request() reads exactly these
  }, [ready, fromTokenId, feet, direction, token.id, mapId, push]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const ack = await push(request(false));
    setBusy(false);
    if (ack.ok) { onPushed?.(); onClose(); } else setProblem({ text: ack.error, shut: !ack.local });
  };

  const pick = (name: string) => {
    const known = PUSH_SOURCES.find((s) => s.name === name);
    setSource(name);
    if (known) { setFeetText(String(known.feet)); setDirection('away'); }
  };

  // A refusal (the preview's or the push's) stands in the hint's slot, as the apply-effect dialog's error does. The server's keeps Push off until the input changes (the preview then clears it); a lost connection does not.
  // Else the reason Push is off (no number, under 1, over what is allowed), else the preview.
  const why = feet === null ? 'Enter the feet as a whole number.' : feet < 1 ? 'Enter at least 1 ft.' : feet > most ? (grant ? `${grant.source} pushes at most ${grant.feet} ft.` : `A push is at most ${most} ft.`) : null;
  const note = (fallback: string | null) => (problem
    ? <p role="alert" className="hint text-center text-sm text-danger-ink">{problem.text}</p>
    : <Hint className="text-center"><RuleText text={why ?? fallback ?? 'It costs no movement and provokes no opportunity attack.'} /></Hint>);

  const footer = (
    <Fragment>
      <Button type="button" variant="soft" onClick={onClose}>Cancel</Button>
      <Button type="submit" form={formId} variant="soft-accent" disabled={!ready || busy || !!problem?.shut}>{direction === 'away' ? 'Push' : 'Pull'}</Button>
    </Fragment>
  );

  const directions = <Seg size="field" label="Direction" caption={null} options={[{ value: 'away', label: 'Push away' }, { value: 'toward', label: 'Pull toward' }]} value={direction} onChange={(v) => v && setDirection(v as 'away' | 'toward')} />;

  if (grant) {
    const from = origins.find((t) => t.id === grant.fromTokenId);
    const verb = direction === 'away' ? 'away from' : 'toward';
    const moves = grant.direction === 'either';
    return (
      <Modal mid open onClose={onClose} title={`${moves ? 'Move' : direction === 'away' ? 'Push' : 'Pull'} ${tokenDisplayName(token)}`} icon={MoveRight} size="sm" footer={footer}>
        <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
          <BlockStack>
            {moves && directions}
            <Field label="Feet" icon={<Ruler />} hint={`${grant.source}: up to ${grant.feet} ft ${verb} ${from ? tokenDisplayName(from) : 'its caster'}.`}>
              {(control) => <Input {...control} className={cn(NUMBER_BOX, 'w-24! self-center')} type="number" inputMode="numeric" min={1} max={grant.feet} step={1} value={feetText} onChange={(e) => setFeetText(e.target.value)} data-autofocus />}
            </Field>
          </BlockStack>
          {note(preview)}
        </form>
      </Modal>
    );
  }

  return (
    <Modal mid open onClose={onClose} title={`Push or pull ${tokenDisplayName(token)}`} icon={MoveRight} size="sm" footer={footer}>
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <BlockStack>
          {directions}
          <Field label={direction === 'away' ? 'Away from' : 'Toward'}>
            {(control) => (
              <Select {...control} className={SELECT_BOX} value={fromTokenId} onChange={(e) => setFromTokenId(e.target.value)}>
                {origins.length === 0 && <option value="">No creature of yours on the map</option>}
                {origins.filter((t) => t.id !== token.id).map((t) => <option key={t.id} value={t.id}>{tokenDisplayName(t)}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Feet" icon={<Ruler />}>
            {(control) => <Input {...control} className={cn(NUMBER_BOX, 'w-full')} type="number" inputMode="numeric" min={1} max={1000} step={1} value={feetText} onChange={(e) => setFeetText(e.target.value)} data-autofocus />}
          </Field>
          <Field label="By" hint="The chat's line says what pushed it.">
            {(control) => (
              <Select {...control} className={SELECT_BOX} value={PUSH_SOURCES.some((s) => s.name === source) ? source : ''} onChange={(e) => pick(e.target.value)}
                optionIcon={(name, closed) => (name === 'Shove' ? <ActionIcon name="shove" size={closed ? 14 : 16} /> : name ? selectSymbol(symbolOf({ kind: 'spell', label: name, amount: 0 }), closed) : null)}>
                {PUSH_SOURCES.map((s) => <option key={s.name} value={s.name}>{`${s.name} (${s.feet} ft)`}</option>)}
                <option value="">Something else</option>
              </Select>
            )}
          </Field>
        </BlockStack>
        {note(preview)}
      </form>
    </Modal>
  );
}
