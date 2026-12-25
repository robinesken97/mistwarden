// Added for Mistwarden on 2026-12-12.
/**
 * A 5E character's concentration saves owed, for the sheet, the play page and
 * the table page alike.
 *
 * - The save to make is read off the sheet (`concentration.pendingSaves`, the
 *   server's note of damage taken while concentrating), not from an event,
 *   so it shows wherever the character is open, after a reload too, until it
 *   is rolled or dismissed.
 * - At a joined table the server rolls it (`concentration.roll`, logged) and
 *   takes it off; `concentration.result` says how it went, to the owner and
 *   the GM. Without one (a sheet outside a campaign) the page rolls it in its
 *   own log and saves the change itself.
 * - The campaign's `auto` mode rolls it for the owner as soon as a page of
 *   theirs shows it (the server makes the roll once, however many pages ask),
 *   and ends the concentration on a failure. `suggest` and `manual` prompt,
 *   and a failure offers End concentration.
 */

import { useEffect, useRef, useState } from 'react';
import { closeEverywhere, useSharedClose } from '@/hooks/useSharedClose';
import type socketClient from '@/services/socket';
import type { ConcentrationResultEvent } from '@/types';
import type { FifthEditionConcentration } from '@/types/game-systems/fifthEdition';
import type { ConcentrationCheck } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { RollMode } from '@/utils/rollModes';

export interface ConcentrationSave {
  /** The oldest save owed, or the last one rolled with how it went; null for none. */
  check: ConcentrationCheck | null;
  /** Rolls the save owed; absent where this viewer cannot. */
  roll?: () => void;
  /** Takes the save owed off unrolled, or closes the result. */
  dismiss: () => void;
}

export function useConcentrationSave({ socket, characterId, concentration, mayRoll, ownsCharacter, mode, rollMode = 'normal', rollContext, local }: {
  socket?: typeof socketClient | null;
  characterId: string;
  concentration: FifthEditionConcentration | null | undefined;
  /** The owner or the GM. */
  mayRoll: boolean;
  /** The owner's client: the one that rolls by itself in auto mode. */
  ownsCharacter: boolean;
  mode: 'auto' | 'suggest' | 'manual';
  rollMode?: RollMode;
  /** The token the roll is made for (the server masks or hides it as the token says), and a secret roll. */
  rollContext?: { tokenId?: string; mapId?: string; secret?: boolean };
  /** Without a joined table: rolls the save in the page's own log and saves the sheet (no `roll` where nothing can roll), or takes it off. */
  local?: { roll?: (save: { dc: number }, spell: string) => Promise<{ total: number; passed: boolean } | null>; dismiss: () => void };
}): ConcentrationSave {
  const [result, setResult] = useState<ConcentrationCheck | null>(null);
  useSharedClose(`concentration:${characterId}`, () => setResult(null));
  const owed = concentration?.pendingSaves?.[0] ?? null;
  const spell = concentration?.spell ?? '';
  const table = !!socket && mayRoll;
  const dc = owed?.dc;

  useEffect(() => {
    if (!socket) return;
    const said = (event: ConcentrationResultEvent) => {
      if (event.characterId !== characterId) return;
      setResult({ dc: event.dc, damage: event.damage, spell: event.spell, result: { total: event.total, passed: event.passed } });
    };
    socket.on('concentration.result', said);
    return () => { socket.off('concentration.result', said); };
  }, [socket, characterId]);

  const ask = () => { socket?.emitConcentrationRoll({ characterId, mode: rollMode, ...rollContext }); };
  const roll = table
    ? () => { setResult(null); ask(); }
    : local?.roll && mayRoll && owed && dc !== undefined // without its DC only the server can judge it
      ? () => { void local.roll!({ dc }, spell).then((rolled) => { if (rolled) setResult({ ...owed, spell, result: rolled }); }); }
      : undefined;

  // Auto: the owner's page rolls it as soon as it shows it, once for each save owed, also when the table comes or goes meanwhile: the
  // other side may have it already. Two saves can look the same (a hidden one has no numbers), so a page that asked the table asks it
  // again for each read of the sheet that owes one. Asking too often is harmless: the server takes the save off as it rolls, and a
  // request that finds none does nothing, so the result shown stays.
  const owedKey = owed ? `${concentration?.pendingSaves?.length}:${owed.dc}:${owed.damage}` : null;
  const asked = useRef<{ key: string; read: unknown } | null>(null); // `read`: the sheet's concentration the table was asked for, null for a roll of the page's own
  useEffect(() => {
    if (!owedKey) { asked.current = null; return; }
    const last = asked.current;
    if (mode !== 'auto' || !ownsCharacter || !roll) return;
    if (last?.key === owedKey && !(table && last.read && last.read !== concentration)) return;
    asked.current = { key: owedKey, read: table ? concentration : null };
    if (table) ask(); else roll();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each read or save owed
  }, [owedKey, concentration, table, mode, ownsCharacter]);

  return {
    check: owed ? { ...owed, spell } : result,
    roll: owed ? roll : undefined,
    dismiss: () => {
      if (!owed) { closeEverywhere(`concentration:${characterId}`); return; }
      if (table) socket!.emitConcentrationDismiss({ characterId });
      else if (mayRoll) local?.dismiss();
    },
  };
}
