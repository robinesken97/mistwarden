// Added for Mistwarden on 2026-12-12.
/**
 * A 5E character's death saves at the table, for the sheet's notice bar and
 * the table page's notice alike.
 *
 * - `due` is worked out from the state, not from the prompt event: the fight
 *   is on, the acting combatant is this character's token (or the order says
 *   a save is owed from a turn the GM's Next Round passed over), and the sheet
 *   is at 0 hit points, neither dead nor stable. A reload or a reconnect shows
 *   it again, since the order is asked for on every join (useInitiativeSync).
 * - `roll` has the server roll the d20 (logged as any roll), `rollByHand`
 *   sends one rolled at the table; both through `deathSave.roll`.
 * - `pending` is an open proposal to accept (suggest), else the last outcome
 *   said back: what to mark by hand (manual), or what was applied (auto).
 *   Proposals are the server's (`deathSave.proposals`, to the owner and the
 *   GM only), asked for on every join, so they show again after a reload or a
 *   restart; one is accepted through `deathSave.accept`. The sheet's own hit
 *   point change proposes through `deathSave.propose` at a joined table, and
 *   only on the page without one.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ALWAYS_SHOWN, type Shown } from '@/utils/shown';
import { closeEverywhere, useSharedClose } from '@/hooks/useSharedClose';
import type socketClient from '@/services/socket';
import { useCombatState } from '@/stores/gameStore';
import type { CharacterHpUpdatedBroadcast, DeathSaveProposalsEvent, DeathSaveResultEvent } from '@/types';
import { makesDeathSave, type DeathSaveChange, type DeathSaves } from '@/utils/rules/hitPoints';

export interface DeathSavePending {
  /** "Rolled 7: 1 failure", "Hit at 0 hit points: 1 failure". */
  text: string;
  /** Present for a proposal: applies it. */
  accept?: () => void;
  /** It was said of a character at 0 hit points or dead: gone again once the character is back. */
  down?: boolean;
  /** A proposal for a d20 rolled: what it is ("14 is a success") and what more there is to say, for a sheet's two lines. */
  title?: string;
  line?: string;
}

export interface DeathSaveTurn {
  /** It is this character's turn at 0 hit points. */
  due: boolean;
  /** The server rolls the d20; absent where no table is joined. */
  roll?: () => void;
  /** A d20 rolled by hand, 1 to 20. */
  rollByHand?: (d20: number) => void;
  pending: DeathSavePending | null;
  dismiss: () => void;
  /** A proposal the sheet's own hit point change made (suggest), accepted with `apply`; with `manual`, only said, to mark by hand. */
  proposeLocal: (change: DeathSaveChange, apply: () => void, manual?: boolean) => void;
}

/** What the outcome does to the counters, said: "1 failure", "2 failures", "1 success", "back up with 1 hit point", "counters reset". */
export function outcomeText(change: Pick<DeathSaveChange, 'reason' | 'dead' | 'stable'>): string {
  const what = (() => {
    switch (change.reason) {
      case 'nat20': return 'back up with 1 hit point';
      case 'nat1': return '2 failures';
      case 'critical': return '2 failures';
      case 'healed': return 'death saves reset';
      case 'stabilized': return 'no more death saves';
      case 'success': return '1 success';
      default: return '1 failure';
    }
  })();
  return `${what}${change.dead ? ', dead' : change.stable ? ', stable (regains 1 hit point after 1d4 hours)' : ''}`;
}

/** A rolled d20's proposal in two lines; `byHand` as the server's result said it (unknown after a reload, then left out). */
function rolledWords(d20: number, change: Pick<DeathSaveChange, 'reason' | 'dead' | 'stable'>, byHand: boolean): { title: string; line: string } {
  const what = change.reason === 'success' || change.reason === 'failure' ? `a ${change.reason}` : change.reason === 'nat20' ? 'a Natural 20' : 'two failures';
  const after = change.reason === 'nat20' ? ' Back up with 1 hit point.' : change.dead ? ' That is death.' : change.stable ? ' That makes you stable.' : '';
  return { title: `${d20} is ${what}`, line: `Death save${byHand ? ', rolled by hand' : ''}.${after}` };
}

/** What a hit point change at 0 was: "Critical hit at 0 hit points", "Hit at 0 hit points", "Healed from 0". */
const hpCause = (reason: DeathSaveChange['reason']) =>
  reason === 'critical' ? 'Critical hit at 0 hit points' : reason === 'healed' ? 'Healed from 0' : 'Hit at 0 hit points';

export function useDeathSaves({ socket, characterId, data, mayRoll }: {
  socket?: typeof socketClient | null;
  characterId: string;
  data: { hp?: { current?: number; maximum?: number }; deathSaves?: DeathSaves; exhaustionLevel?: number } | null | undefined;
  /** The owner or the GM, at a joined table. */
  mayRoll: boolean;
}): DeathSaveTurn {
  const combat = useCombatState();
  const [report, setPending] = useState<DeathSavePending | null>(null);
  const [proposals, setProposals] = useState<DeathSaveProposalsEvent['proposals']>([]);
  // Proposals dismissed here, hidden at once; the server drops them too.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  // The d20 the server last said was rolled by hand.
  const [byHand, setByHand] = useState<number | null>(null);
  useSharedClose(`deathSave:${characterId}`, () => setPending(null));
  const acting = combat.active ? combat.combatants.find((c) => c.tokenId === combat.currentTokenId) : undefined;
  // Once made this turn (the server marks it in the order), not offered again until the turn moves.
  const owed = combat.active && !!combat.deathSavesOwed?.includes(characterId);
  const due = ((!!acting && acting.characterId === characterId && !combat.deathSaveRolled) || owed) && makesDeathSave(data?.hp, data?.deathSaves, data?.exhaustionLevel);

  useEffect(() => {
    if (!socket || !characterId) return;
    const onResult = (result: DeathSaveResultEvent) => {
      if (result.characterId !== characterId) return;
      const rolled = `Rolled ${result.d20}${result.byHand ? ' by hand' : ''}`;
      setByHand(result.byHand ? result.d20 : null);
      // Suggest's proposal comes as `deathSave.proposals`.
      // A natural 20 is what brings them back, so its card stays; as the healing's own does below.
      const down = result.reason !== 'nat20' || undefined;
      if (result.mode === 'auto') setPending({ text: `${rolled}: ${outcomeText(result)}`, down });
      else if (result.mode === 'manual') setPending({ text: `${rolled}: mark ${outcomeText(result)} by hand`, down });
    };
    const onHp = (update: CharacterHpUpdatedBroadcast) => {
      if (update.characterId !== characterId || !update.deathSave || update.deathSave.d20 !== undefined) return;
      if (update.deathSave.mode === 'manual') setPending({ text: `${hpCause(update.deathSave.reason)}: mark ${outcomeText(update.deathSave)} by hand`, down: update.deathSave.reason !== 'healed' || undefined });
    };
    const onProposals = (event: DeathSaveProposalsEvent) => { if (event.characterId === characterId) setProposals(event.proposals); };
    // Asked for on every join: what is stored is what shows, after a reload or a restart too.
    const ask = () => { if (mayRoll) socket.emitDeathSaveProposalsRequest({ characterId }); };
    socket.on('deathSave.result', onResult);
    socket.on('character.hp.updated', onHp);
    socket.on('deathSave.proposals', onProposals);
    socket.on('authenticated', ask);
    ask();
    return () => {
      socket.off('deathSave.result', onResult); socket.off('character.hp.updated', onHp);
      socket.off('deathSave.proposals', onProposals); socket.off('authenticated', ask);
    };
  }, [socket, characterId, mayRoll]);

  const back = (data?.hp?.current ?? 0) > 0;
  useEffect(() => { if (back) setPending((said) => (said?.down ? null : said)); }, [back]);

  const can = mayRoll && !!socket;
  const proposeLocal = useCallback((change: DeathSaveChange, apply: () => void, manual = false) => {
    if (manual) { setPending({ text: `${hpCause(change.reason)}: mark ${outcomeText(change)} by hand` }); return; }
    // At a joined table the server keeps it, as it keeps its own; without one it lives on this page.
    if (can && (change.reason === 'damage' || change.reason === 'critical' || change.reason === 'healed')) {
      socket!.emitDeathSavePropose({ characterId, reason: change.reason });
      return;
    }
    setPending({ text: `${hpCause(change.reason)}: ${outcomeText(change)}. Apply it?`, accept: () => { setPending(null); apply(); } });
  }, [can, socket, characterId]);

  const open = proposals.find((p) => !dismissed.has(p.id));
  const pending: DeathSavePending | null = open
    ? {
      text: `${open.d20 !== undefined ? `Rolled ${open.d20}` : hpCause(open.change.reason)}: ${outcomeText(open.change)}. Apply it?`,
      accept: can ? () => socket!.emitDeathSaveAccept({ characterId, proposalId: open.id }) : undefined,
      ...(open.d20 !== undefined && rolledWords(open.d20, open.change, byHand === open.d20)),
    }
    : report;
  return {
    due,
    roll: can ? () => { setPending(null); socket!.emitDeathSaveRoll({ characterId }); } : undefined,
    rollByHand: can ? (d20) => { setPending(null); socket!.emitDeathSaveRoll({ characterId, result: d20 }); } : undefined,
    pending,
    // A proposal dismissed is declined on the server too, so it does not come back on a reload.
    dismiss: () => {
      if (!open) { closeEverywhere(`deathSave:${characterId}`); return; }
      setDismissed((was) => new Set(was).add(open.id));
      if (can) socket!.emitDeathSaveDismiss({ characterId, proposalId: open.id });
    },
    proposeLocal,
  };
}

// ── Sheets open on a character: the table's notice gives way to the sheet's own ──

const openSheets = new Map<string, number>();
const sheetListeners = new Set<() => void>();
const sheetsChanged = () => { for (const listener of sheetListeners) listener(); };

/** A sheet at the table that shows this character's death saves itself, while mounted. */
export function useSheetShowsDeathSaves(characterId: string, shows: boolean, shown: Shown = ALWAYS_SHOWN) {
  useEffect(() => {
    if (!shows) return;
    let counted = false;
    const count = (on: boolean) => {
      if (on === counted) return;
      counted = on;
      const open = (openSheets.get(characterId) ?? 0) + (on ? 1 : -1);
      if (open > 0) openSheets.set(characterId, open); else openSheets.delete(characterId);
      sheetsChanged();
    };
    count(shown.now());
    const off = shown.on(() => count(shown.now()));
    return () => { off(); count(false); };
  }, [characterId, shows, shown]);
}

/** Whether a sheet of this character shows its death saves now. */
export function useDeathSavesOnASheet(characterId: string | null | undefined): boolean {
  return useSyncExternalStore(
    (listener) => { sheetListeners.add(listener); return () => { sheetListeners.delete(listener); }; },
    () => !!characterId && openSheets.has(characterId),
  );
}
