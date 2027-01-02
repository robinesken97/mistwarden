// Added for Mistwarden on 2026-12-22.
/**
 * A character's form on the open sheet (Wild Shape, Polymorph): the values the sheet shows while one is held, read from
 * the server, and what starts and ends one. The server decides and spends; the sheet is read again after each change.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type socketClient from '@/services/socket';
import type { FormOptionsAck, FormViewAck } from '@/services/socket';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore } from '@/stores/gameStore';
import { heldForm, type SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { wildShapeUnlimited } from '@/utils/rules/transform';
import { roundsInWords } from '@/utils/spells';
import type { Character, NpcStatBlock } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

/** What the row of the transforming feature needs to start a form. */
export interface FormShapeActions {
  /** A form is held: no second one. */
  held: boolean;
  /** Whether this reader may end the form they are in; another's spell only its caster or the DM ends. */
  canEnd?: boolean;
  /** A start or a revert is under way. */
  busy: boolean;
  /** No count of uses holds it back (SRD 5.1, Archdruid: Druid 20). */
  unlimited: boolean;
  options: () => Promise<FormOptionsAck>;
  /** Takes the creature's shape: one request, however often it is pressed. A refusal is said where the sheet says problems. */
  take: (creatureId: string) => void;
}

type Held = { key: string; page: Extract<FormViewAck, { ok: true }> };

export function useSheetForm({ character, socket, canEdit, effects, reload, warn }: {
  character: Character;
  /** The joined table's socket; without one there is no form page and no start. */
  socket?: typeof socketClient | null;
  /** The owner or the GM: the only ones who start and end a form. */
  canEdit: boolean;
  /** The table's effects on the character: a change of them changes the form's values. */
  effects: unknown;
  reload: () => void;
  warn: (problem: string | null) => void;
}): { form?: SheetForm; revert?: () => void; shape?: FormShapeActions; /** A held form's page is asked and not answered. */ reading: boolean; /** It was asked for and refused. */ refused: boolean } {
  const data = character.data as FifthEditionCharacterData;
  const stored = heldForm(character);
  const heldKey = stored ? `${character.id} ${stored.effectId ?? stored.creatureId}` : null;
  const joinedEpoch = useOptionalWebSocket()?.joinedEpoch;
  // The time left counts down by rounds.
  const round = useGameStore((s) => (s.combat.active ? s.combat.round : 0));
  const [held, setHeld] = useState<Held | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // One read at a time, then one for the latest state: events can come faster than answers, and every answer is newer
  // than the one shown. An answer for a form that is gone or replaced is dropped.
  const wanted = useRef<{ key: string; id: string; socket: typeof socketClient } | null>(null);
  const due = useRef(false);
  const asking = useRef(false);
  const read = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    while (due.current && wanted.current) {
      due.current = false;
      const { key, id, socket } = wanted.current;
      let page = await socket.viewForm(id);
      if (!page.ok) page = await socket.viewForm(id);
      if (wanted.current?.key !== key) continue;
      if (page.ok) setHeld({ key, page });
      else setFailed(key);
    }
    asking.current = false;
  }, []);
  useEffect(() => {
    wanted.current = socket && heldKey ? { key: heldKey, id: character.id, socket } : null;
    due.current = true;
    void read();
  }, [read, socket, character.id, heldKey, character.updatedAt, joinedEpoch, effects, round]);

  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const change = (ask: () => Promise<{ ok: true; warning?: string } | { ok: false; error: string }>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    warn(null);
    void ask().then((answer) => { const said = answer.ok ? answer.warning : answer.error; if (said) warn(said); reload(); })
      .finally(() => { running.current = false; setBusy(false); });
  };
  const options = useCallback(() => socket!.formOptions(character.id), [socket, character.id]);

  const page = held && held.key === heldKey ? held.page : null;
  // Offered without the form's page too (not read, or the creature is gone): a form always has a way out.
  const revert = canEdit && socket && stored && page?.canRevert !== false ? () => change(() => socket.revertForm(character.id)) : undefined;
  const form: SheetForm | undefined = socket && page?.view && page.form ? {
    ...page.view,
    // The server's print is the creature's own block, cut to what the form reads (rules/transform.ts formPrinted).
    printed: page.view.printed as NpcStatBlock,
    picture: page.picture,
    timeLeft: page.remainingRounds === null ? undefined : `${roundsInWords(page.remainingRounds)} left`,
    onRevert: revert,
  } : undefined;
  const shape: FormShapeActions | undefined = canEdit && socket && character.campaignId ? {
    held: !!stored,
    canEnd: !!revert,
    busy,
    unlimited: wildShapeUnlimited(data),
    options,
    take: (creatureId) => change(() => socket.startForm({ characterId: character.id, creatureId, source: { kind: 'feature' } })),
  } : undefined;
  const waiting = !!socket && !!stored && !page;
  return { form, revert, shape, reading: waiting && failed !== heldKey, refused: waiting && failed === heldKey };
}
