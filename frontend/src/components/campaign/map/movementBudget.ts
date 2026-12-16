// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// What the token card's movement block and the measured path both read, so
// the two never disagree: the feet a combatant has moved this turn and
// whether it took Dash (the server's turn economy, C-p07/C-p08), and its
// walking speed (the budget is the speed, doubled by Dash:
// utils/movementCost.ts movementBudgetFt).
//
// The speed is the character sheet's (every member may read a campaign's
// characters), or a creature's stat block "30 ft., fly 60 ft." walking
// speed. Unknown (another game system, or a stat block this viewer is not
// sent) is null: then only the feet moved are shown, with no budget.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/services/api';
import { useGameStore } from '@/stores/gameStore';
import type { CampaignMap, Token } from '@/types';
import { difficultCellSet, movementBudgetFt, moveIsSlowed, type Cell, type MoveRules } from '@/utils/movementCost';
import { conditionSpeed, fifthEditionSpeed } from '@/utils/rules/fifthEdition';
import { npcSpeedOf, npcWalkSpeed } from '@/utils/rules/effects/npcStat';

const positive = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);

/** A sheet's walking speed in feet: 5E as the sheet shows it (worked out, or typed), Fantasy d20 its land speed; null for anything else. */
export function sheetSpeed(gameSystem: string | null | undefined, data: unknown): number | null {
  const sheet = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  // shortcut: the sheet's own speed, without the table's effects (Haste, Slow, Longstrider) or the campaign's exhaustion rule; pass the token's effects and the rule to fifthEditionSpeed when the budget must follow them.
  if (gameSystem === 'FIFTH_EDITION') return positive(fifthEditionSpeed(data).value ?? sheet.speed);
  if (gameSystem === 'FANTASY_D20') return positive((sheet.speed as { land?: unknown } | undefined)?.land);
  return null;
}

// shortcut: a sheet's speed is read at most once a minute per character (and again each round), so a speed changed on the sheet shows a little late; a live sheet event would make it exact.
const FRESH_MS = 60_000;
const asked = new Map<string, { at: number; speed: Promise<number | null> }>();
function characterSpeed(id: string): Promise<number | null> {
  const hit = asked.get(id);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.speed;
  const speed = api.getCharacter(id).then(({ character }) => sheetSpeed(character.gameSystem, character.data), () => null);
  asked.set(id, { at: Date.now(), speed });
  return speed;
}

/** The token's walking speed in feet, or null where it is not known; 0 while it is grappled or restrained. `ask: false` reads nothing (a token out of the fight). */
export function useTokenSpeed(token: Pick<Token, 'characterId' | 'statBlock' | 'conditions'> | null | undefined, ask = true): number | null {
  const characterId = ask ? (token?.characterId ?? null) : null;
  const round = useGameStore((s) => s.combat.round);
  const [read, setRead] = useState<{ id: string; speed: number | null } | null>(null);
  useEffect(() => {
    if (!characterId) return;
    let live = true;
    void characterSpeed(characterId).then((speed) => { if (live) setRead({ id: characterId, speed }); });
    return () => { live = false; };
  }, [characterId, round]);
  if (!ask || !token) return null;
  const speed = token.characterId ? (read?.id === token.characterId ? read.speed : null) : npcWalkSpeed(token.statBlock?.speed);
  // A character's conditions follow onto its tokens, so the token's say it for both.
  return speed === null ? null : conditionSpeed(speed, token.conditions);
}

/** The feet a combatant moved this turn and whether it took Dash; null outside an active fight or for a token not in it. */
export interface TurnMovement {
  movedFt: number;
  dashed: boolean;
  /** Climbing or swimming this turn (TurnEconomy.moving), null walking. */
  moving: 'climb' | 'swim' | null;
  /** Surprised (CombatantEntry.surprised). */
  surprised: boolean;
  /** The turn's action and bonus action as the server marks them. */
  actionUsed: boolean;
  bonusUsed: boolean;
}

export function useTurnMovement(tokenId: string | null | undefined): TurnMovement | null {
  // Primitives, so a resent fight that changes nothing of this token re-renders nothing.
  const movedFt = useGameStore((s) => {
    if (!tokenId || !s.combat.active) return null;
    const entry = s.combat.combatants.find((c) => c.tokenId === tokenId);
    return entry ? (entry.economy?.movementFt ?? 0) : null;
  });
  const dashed = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.dashed === true : false));
  const moving = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.moving ?? null : null));
  const surprised = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.surprised === true : false));
  const actionUsed = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.action === true : false));
  const bonusUsed = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.bonus === true : false));
  return movedFt === null ? null : { movedFt, dashed, moving, surprised, actionUsed, bonusUsed };
}

/** What the measured path from a token needs (layers/drawMovePath.ts), but its end. */
export interface MovePathSource {
  from: Cell;
  rules: MoveRules;
  movedFt: number;
  budgetFt: number | null;
}

/** Whether `cell` is one of the token's squares. */
const covers = (t: Pick<Token, 'position' | 'size'>, cell: Cell) => {
  const x = Math.round(cell.x);
  const y = Math.round(cell.y);
  const left = Math.round(t.position.x);
  const bottom = Math.round(t.position.y);
  return x >= left && x < left + Math.max(1, Math.ceil(t.size?.width ?? 1)) && y >= bottom && y < bottom + Math.max(1, Math.ceil(t.size?.height ?? 1));
};

const NO_CELLS: ReadonlySet<string> = new Set();

/**
 * The measured path's token and its budget: the token on the ruler's start
 * square (the selected one first where several stand there), on a square
 * grid. Null for a ruler started on an empty square, which stays the plain ruler.
 */
export function useMovePath(
  map: Pick<CampaignMap, 'gridType' | 'feetPerSquare' | 'diagonalRule' | 'difficultCells'> | null, tokens: readonly Token[], origin: Cell | null, selectedTokenId: string | null,
  /** The squares areas make difficult terrain (utils/areaGeometry.ts areaDifficultCells), counted as painted ones. */
  areaCells: ReadonlySet<string> = NO_CELLS,
): MovePathSource | null {
  const square = !!map && (map.gridType ?? 'square') === 'square';
  const token = useMemo(() => {
    if (!square || !origin) return null;
    const there = tokens.filter((t) => covers(t, origin));
    return there.find((t) => t.id === selectedTokenId) ?? there[0] ?? null;
  }, [square, origin, tokens, selectedTokenId]);
  const moved = useTurnMovement(token?.id);
  const speed = useTokenSpeed(token, moved !== null);
  const cells = map?.difficultCells;
  const difficult = useMemo(() => new Set([...difficultCellSet(cells), ...areaCells]), [cells, areaCells]);
  const feetPerSquare = map?.feetPerSquare || 5;
  const diagonalRule = map?.diagonalRule === 'alternating' ? 'alternating' : 'flat';
  const movedFt = moved?.movedFt ?? 0;
  const budgetFt = moved && speed !== null ? movementBudgetFt(speed, moved) : null;
  const x = token?.position.x;
  const y = token?.position.y;
  const size = token?.size;
  // Climbing or swimming without the speed costs double, as the server counts it (services/movement.ts).
  // shortcut: a character's climbing or swimming speed lives in its sheet's effects, which this map does not read; it counts as none here, the server's count is right.
  const statSpeed = token?.statBlock?.speed;
  const slowed = moveIsSlowed(moved?.moving, { climb: npcSpeedOf(statSpeed, 'climb'), swim: npcSpeedOf(statSpeed, 'swim') });
  return useMemo(
    () => (x === undefined || y === undefined ? null : { from: { x, y }, rules: { feetPerSquare, diagonalRule, difficult, size, slowed }, movedFt, budgetFt }),
    [x, y, size, feetPerSquare, diagonalRule, difficult, slowed, movedFt, budgetFt],
  );
}
