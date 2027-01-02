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

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ALWAYS_SHOWN, type Shown } from '@/utils/shown';
import { closeEverywhere, useSharedClose } from '@/hooks/useSharedClose';
import { dropConcentrationSave, endConcentration } from '@/utils/sheetMechanics';
import { collectModifiers, rollDiceExpression, rollDiceTerms } from '@/utils/rules/effects/evaluate';
import { conditionsOnRollsMode, fifthEditionSaveBreakdown, formatModifier } from '@/utils/rules/fifthEdition';
import { applyRollMode, type RollMode } from '@/utils/rollModes';
import type socketClient from '@/services/socket';
import type { ConcentrationResultEvent } from '@/types';
import type { FifthEditionCharacterData, FifthEditionConcentration } from '@/types/game-systems/fifthEdition';
import type { ConcentrationCheck } from '@/components/character-sheets/fifth-edition/sheetLive';

/** The roll of a save the server does not make (off the table, or the player's own dice): the Constitution save with the dice the effects add, in the mode the server would roll it. */
export function concentrationSaveRoll(sheet: FifthEditionCharacterData, picked: RollMode, system: string | null, table?: { automation?: unknown; rules?: unknown } | null) {
  const worked = fifthEditionSaveBreakdown(sheet, 'constitution');
  const effects = collectModifiers({ sheet });
  const dice = rollDiceExpression(rollDiceTerms(['save.con', 'save.all'], effects, sheet));
  const hindered = sheet.concentration?.pendingSaves?.find((s) => s.total === undefined)?.disadvantage === true;
  // Advantage and disadvantage at once are neither, whatever else counts.
  const straight = hindered && picked === 'advantage';
  return applyRollMode(`1d20${dice}${formatModifier(worked.total)}`, 'Constitution Save (Concentration)', straight ? 'normal' : hindered ? 'disadvantage' : picked, system,
    straight || conditionsOnRollsMode(table?.automation) !== 'auto' ? undefined : {
      kind: 'save', ability: 'constitution', conditions: sheet.conditions, exhaustion: sheet.exhaustionLevel, automation: table?.automation, rules: table?.rules,
      sheet, effects, situation: { context: ['toConcentrate'] },
    });
}

/** The sheet once such a save is judged: the oldest one owed taken off, and the concentration ended where `ends`. */
export function concentrationJudged(sheet: FifthEditionCharacterData, ends: boolean): FifthEditionCharacterData {
  const taken = dropConcentrationSave(sheet);
  return ends ? endConcentration(taken).sheet : taken;
}

/** What a concentration asks: the failed save it offers to end it for (`total`), else the oldest one owed. */
export function concentrationCheckOf(held: { spell: string; pendingSaves?: Array<{ dc?: number; damage?: number; total?: number | null }> } | null | undefined): ConcentrationCheck | null {
  const save = held?.pendingSaves?.find((s) => s.total !== undefined) ?? held?.pendingSaves?.[0];
  if (!held || !save) return null;
  const { dc, damage, total } = save;
  return { ...(dc !== undefined && { dc }), ...(damage !== undefined && { damage }), spell: held.spell, ...(total !== undefined && { result: { total, passed: false }, offer: true }) };
}

export interface ConcentrationSave {
  /** The oldest save owed, or the last one rolled with how it went; null for none. */
  check: ConcentrationCheck | null;
  /** Rolls the save owed; absent where this viewer cannot. */
  roll?: () => void;
  /** Takes the save owed off unrolled, or closes the result. */
  dismiss: () => void;
}

export function useConcentrationSave({ socket, characterId, concentration, mayRoll, ownsCharacter, shown = ALWAYS_SHOWN, mode, rollMode = 'normal', rollContext, local }: {
  socket?: typeof socketClient | null;
  characterId: string;
  concentration: FifthEditionConcentration | null | undefined;
  /** The owner or the GM. */
  mayRoll: boolean;
  /** The owner's client: the one that rolls by itself in auto mode. */
  ownsCharacter: boolean;
  /** Whether this page shows the sheet: it rolls by itself only then, and as soon as it does. */
  shown?: Shown;
  mode: 'auto' | 'suggest' | 'manual';
  rollMode?: RollMode;
  /** The token the roll is made for (the server masks or hides it as the token says), and a secret roll. */
  rollContext?: { tokenId?: string; mapId?: string; secret?: boolean };
  /** Without a joined table: rolls the save in the page's own log and saves the sheet (no `roll` where nothing can roll), or takes it off. */
  local?: { roll?: (save: { dc: number }, spell: string) => Promise<{ total: number; passed: boolean } | null>; dismiss: () => void };
}): ConcentrationSave {
  // `of`: when the concentration it was about started, so it goes once another one is held (its End would end that one).
  const [result, setResult] = useState<(ConcentrationCheck & { of?: string }) | null>(null);
  const startedAt = concentration?.startedAt;
  const lastStarted = useRef(startedAt);
  useEffect(() => { if (startedAt) lastStarted.current = startedAt; }, [startedAt]);
  // Cleared, not only hidden: it would be back once the new one ends.
  if (result?.of && startedAt && result.of !== startedAt) setResult(null);
  useSharedClose(`concentration:${characterId}`, () => setResult(null));
  const open = concentrationCheckOf(concentration);
  const offered = !!open?.result;
  const owed = concentration?.pendingSaves?.find((s) => s.total === undefined) ?? null;
  const spell = concentration?.spell ?? '';
  const table = !!socket && mayRoll;
  const dc = owed?.dc;

  useEffect(() => {
    if (!socket) return;
    const said = (event: ConcentrationResultEvent) => {
      if (event.characterId !== characterId) return;
      // A failure left to somebody to end stands on the sheet (`concentrationCheckOf`), not only on this page.
      if (!event.passed && event.ended === false) { setResult(null); return; }
      setResult({ dc: event.dc, damage: event.damage, spell: event.spell, result: { total: event.total, passed: event.passed }, of: lastStarted.current });
    };
    socket.on('concentration.result', said);
    return () => { socket.off('concentration.result', said); };
  }, [socket, characterId]);

  const ask = () => { socket?.emitConcentrationRoll({ characterId, mode: rollMode, ...rollContext }); };
  const roll = table
    ? () => { setResult(null); ask(); }
    : local?.roll && mayRoll && owed && dc !== undefined // without its DC only the server can judge it
      ? () => { void local.roll!({ dc }, spell).then((rolled) => { if (rolled) setResult({ ...owed, spell, result: rolled, of: startedAt }); }); }
      : undefined;

  // Auto: the owner's page rolls it as soon as it shows it, once for each save owed, also when the table comes or goes meanwhile: the
  // other side may have it already. Two saves can look the same (a hidden one has no numbers), so a page that asked the table asks it
  // again for each read of the sheet that owes one. Asking too often is harmless: the server takes the save off as it rolls, and a
  // request that finds none does nothing, so the result shown stays.
  const owedKey = owed ? `${concentration?.pendingSaves?.length}:${owed.dc}:${owed.damage}` : null;
  const asked = useRef<{ key: string; read: unknown } | null>(null); // `read`: the sheet's concentration the table was asked for, null for a roll of the page's own
  const rollOwed = useEffectEvent(() => {
    if (!owedKey) { asked.current = null; return; }
    const last = asked.current;
    if (mode !== 'auto' || !ownsCharacter || !shown.now() || !roll) return;
    if (last?.key === owedKey && !(table && last.read && last.read !== concentration)) return;
    asked.current = { key: owedKey, read: table ? concentration : null };
    if (table) ask(); else roll();
  });
  // Once for each read or save owed.
  useEffect(() => { rollOwed(); }, [owedKey, concentration, table, mode, ownsCharacter]);
  useEffect(() => shown.on(() => rollOwed()), [shown]);

  return {
    check: open ?? result,
    roll: owed && !offered ? roll : undefined,
    dismiss: () => {
      if (!open) { closeEverywhere(`concentration:${characterId}`); return; }
      if (table) socket!.emitConcentrationDismiss({ characterId, ...(offered && { offer: true as const }) });
      else if (mayRoll) local?.dismiss();
    },
  };
}
