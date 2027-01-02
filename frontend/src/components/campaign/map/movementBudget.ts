// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// What the token card's movement block, the measured path and a token being
// carried read, so they never disagree: the feet a combatant has moved this
// turn and the feet it may move, both the server's (the turn economy,
// C-p07/C-p08), which holds a move to the same number. The budget is sent to
// the DM and the token's player alone; null for anyone else, and where the
// speed is not known: then only the feet moved are shown.
//
// Nothing of it while the campaign's movement rule is off
// (utils/movementCost.ts movementRule): the table moves by feel.
// ============================================

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/services/api';
import type socketClient from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { CampaignMap, Character, Token } from '@/types';
import { isHiddenCondition } from '@/utils/conditions';
import { creatureSpaces, entersSpaces, standsInTheWay } from '@/utils/moveSpaces';
import { opposed, type Side } from '@/utils/rules/effects/aura';
import { targetContext } from '@/utils/rules/targetContext';
import { type FreeGround, type WallSteps, difficultCellSet, freeGround, moveIsSlowed, type Cell, type MoveMode, type MoveRules } from '@/utils/movementCost';
import { isHexGrid } from '@/utils/tokenCentre';
import { npcSpeedOf } from '@/utils/rules/effects/npcStat';
import { collectModifiers } from '@/utils/rules/effects/evaluate';

/** The feet a combatant moved this turn and whether it took Dash; null outside an active fight or for a token not in it. */
export interface TurnMovement {
  movedFt: number;
  /** The feet it may move this turn, Dash counted; null where this viewer is not told or the speed is not known. */
  budgetFt: number | null;
  /** The walking speed, which standing up is reckoned from; null where this viewer is not told or it is not known. */
  walkFt: number | null;
  dashed: boolean;
  /** How many times (TurnEconomy.dashes). */
  dashes: number;
  /** The kind of move chosen this turn (TurnEconomy.moving), null for none. */
  moving: MoveMode | null;
  /** Surprised (CombatantEntry.surprised). */
  surprised: boolean;
  /** The turn's action and bonus action as the server marks them. */
  actionUsed: boolean;
  bonusUsed: boolean;
  /** Nonmagical difficult terrain costs it nothing more (TurnEconomy.strides). */
  strides: boolean | 'all';
  /** The kinds of it that cost it nothing more (TurnEconomy.free). */
  free: FreeGround | null;
  /** Standing up costs it 5 feet (TurnEconomy.rises). */
  rises: boolean;
  /** It moves through the space of any larger creature (TurnEconomy.nimble). */
  nimble: boolean;
}

export function useTurnMovement(tokenId: string | null | undefined): TurnMovement | null {
  // Primitives, so a resent fight that changes nothing of this token re-renders nothing.
  const movedFt = useGameStore((s) => {
    if (!tokenId || !s.combat.active) return null;
    const entry = s.combat.combatants.find((c) => c.tokenId === tokenId);
    return entry ? (entry.economy?.movementFt ?? 0) : null;
  });
  const budgetFt = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.budgetFt ?? null : null));
  const walkFt = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.walkFt ?? null : null));
  const dashed = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.dashed === true : false));
  const dashes = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.dashes ?? 1 : 1));
  const moving = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.moving ?? null : null));
  const surprised = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.surprised === true : false));
  const actionUsed = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.action === true : false));
  const bonusUsed = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.bonus === true : false));
  const strides = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.strides ?? false : false));
  const free = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.free ?? null : null));
  const rises = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.rises === true : false));
  const nimble = useGameStore((s) => (tokenId ? s.combat.combatants.find((c) => c.tokenId === tokenId)?.economy?.nimble === true : false));
  return movedFt === null ? null : { movedFt, budgetFt, walkFt, dashed, dashes, moving, surprised, actionUsed, bonusUsed, strides, free, rises, nimble };
}

/** What the measured path from a token needs (layers/drawMovePath.ts), but its end. */
export interface MovePathSource {
  from: Cell;
  rules: MoveRules;
  movedFt: number;
  budgetFt: number | null;
  /** The map's size where the feet are counted: the path is then the way the server takes (cheapestWay). Absent, the straight line. */
  map?: { width: number; height: number };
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
const NO_COSTS: ReadonlyMap<string, number> = new Map();
const NO_MAGIC = { cells: NO_CELLS, costs: NO_COSTS };
const NO_STRIDES = { strides: false, free: null };
const NO_SPACES = { slow: NO_CELLS, blocked: NO_CELLS };

/** Where a changed sheet is heard. */
type Heard = Pick<typeof socketClient, 'on' | 'off'> | null;

/**
 * Land's Stride, and a kind of difficult terrain a feature frees of, where no turn economy says it (outside a fight): read off the sheet of the token's character, the
 * server's rule in a fight (services/creatureSpeeds.ts). Who may not read the sheet gets false, the plain ruler.
 * A sheet that changes (a level-up) is taken in while the ruler stays on.
 */
function useSheetStrides(characterId: string | null | undefined, socket?: Heard): { strides: boolean; free: FreeGround | null } {
  const [strider, setStrider] = useState<{ id: string; strides: boolean; free: FreeGround | null } | null>(null);
  useEffect(() => {
    if (!characterId) return;
    let stale = false;
    const take = (character: Character) => {
      const terrain = character.gameSystem === 'FIFTH_EDITION' ? collectModifiers({ sheet: character.data }).flatMap(({ modifier }) => (modifier.kind === 'terrain' ? [modifier] : [])) : [];
      if (!stale) setStrider(terrain.length > 0 ? { id: characterId, strides: terrain.some((t) => t.ignores === 'nonmagical'), free: freeGround(terrain) } : null);
    };
    const changed = (data: { characterId?: string; character?: Character }) => { if (data.characterId === characterId && data.character?.data) take(data.character); };
    void api.getCharacter(characterId).then(({ character }) => take(character)).catch(() => undefined);
    socket?.on('character.updated', changed);
    return () => { stale = true; socket?.off('character.updated', changed); };
  }, [characterId, socket]);
  return !!characterId && strider?.id === characterId ? strider : NO_STRIDES;
}

/**
 * The measured path's token and its budget: the token on the ruler's start
 * square (the selected one first where several stand there). Null for a ruler started on an empty square, which stays the plain ruler. With the movement rule off it has no
 * budget, as out of a fight.
 */
export function useMovePath(
  map: Pick<CampaignMap, 'gridType' | 'feetPerSquare' | 'diagonalRule' | 'difficultCells' | 'width' | 'height'> & Partial<Pick<CampaignMap, 'gridSize' | 'gridOffsetX' | 'gridOffsetY'>> | null, tokens: readonly Token[], origin: Cell | null, selectedTokenId: string | null,
  /** The squares areas make difficult terrain (utils/areaGeometry.ts areaDifficultCells), counted as painted ones. */
  areaCells: ReadonlySet<string> = NO_CELLS,
  /** Whether the campaign's movement rule is on. */
  counted = true,
  /** The squares where a foot costs more (Plant Growth: utils/areaGeometry.ts areaMovementCosts), as the server counts them. */
  costly: ReadonlyMap<string, number> = NO_COSTS,
  /** The tokens whose move takes a grappled creature along at half their speed (map/grapples.ts). */
  halved: ReadonlySet<string> = NO_CELLS,
  /** What of the areas' ground a spell made: all that slows a token that `strides`, as the server counts it on its turn. */
  magic: { cells: ReadonlySet<string>; costs: ReadonlyMap<string, number> } = NO_MAGIC,
  /** For the sheet changing while the ruler stays on. */
  socket?: Heard,
  /** Whose side each creature is on, as far as this page knows (utils/tokenSides.ts), and which are down: other creatures' spaces are on the way as the server judges them. */
  creatures?: { sides: ReadonlyMap<string, Side>; isDown: (token: Token) => boolean },
  /** The walls on the way (utils/movementCost.ts wallSteps), where the server judges by them; counted with the movement rule alone. */
  walls?: WallSteps,
  /** The areas' ground without the kinds that are free to the token (utils/movementCost.ts isFreeArea), of spells' areas alone where it `strides`. */
  groundWithout?: (free: FreeGround, strides: boolean) => { cells: ReadonlySet<string>; costs: ReadonlyMap<string, number> },
): MovePathSource | null {
  const { gridType = 'square', gridSize = 0, gridOffsetX = 0, gridOffsetY = 0, width = 0, height = 0 } = map ?? {};
  // A hex map's frame: a token of any size stands on one hex of it.
  const hex = useMemo(() => (isHexGrid({ gridType }) ? { gridType, gridSize, gridOffsetX, gridOffsetY, width, height } : undefined), [gridType, gridSize, gridOffsetX, gridOffsetY, width, height]);
  const onMap = !!map;
  const token = useMemo(() => {
    if (!onMap || !origin) return null;
    const there = tokens.filter((t) => covers(hex ? { position: t.position, size: { width: 1, height: 1 } } : t, origin));
    return there.find((t) => t.id === selectedTokenId) ?? there[0] ?? null;
  }, [onMap, hex, origin, tokens, selectedTokenId]);
  const fighting = useTurnMovement(token?.id);
  const moved = counted ? fighting : null;
  const cells = map?.difficultCells;
  const sheetStrides = useSheetStrides(moved ? null : token?.characterId, socket);
  const strides = moved ? moved.strides : sheetStrides.strides;
  const freeKinds = moved ? moved.free : sheetStrides.free;
  const ofKind = useMemo(() => (freeKinds && groundWithout ? groundWithout(freeKinds, strides !== false) : null), [freeKinds, groundWithout, strides]);
  const acts = !!moved;
  const nimble = moved?.nimble === true;
  // A won overrun opens that creature's space, as the server counts it. A string, so a resent fight re-renders nothing.
  const passes = useGameStore((s) => (token ? s.combat.combatants.find((c) => c.tokenId === token.id)?.economy?.passes?.join(' ') ?? '' : ''));
  // Those the DM hides cost and block nothing: every player reads the feet.
  // shortcut: a player's page has no foe's stat block, so its size goes by its footprint; and a creature dragged along still
  // stands in the way here. The server's count is right.
  const spaces = useMemo(() => {
    if (!acts || !token || !creatures) return NO_SPACES;
    const { sides, isDown } = creatures;
    const feet = map?.feetPerSquare || 5;
    const others = standsInTheWay(token, tokens.filter((t) => t.visible !== false), (t) => t.type !== 'player' && isDown(t), feet);
    const sizeOf = (t: Token) => {
      const { size } = targetContext(token, t, { feetPerSquare: feet, tokens: [] });
      // A nimble one is a Small species on a Medium creature's token.
      return t.id === token.id && nimble && size === 'Medium' ? 'Small' : size;
    };
    return creatureSpaces(token, others, {
      isFoe: (t) => opposed(sides.get(t.id), sides.get(token.id)) && !passes.split(' ').includes(t.id), sizeOf,
      nimble, enters: entersSpaces(token.statBlock), feetPerSquare: feet, hex: !!hex,
    });
  }, [acts, token, tokens, creatures, nimble, passes, map?.feetPerSquare, hex]);
  const difficult = useMemo(() => (strides === 'all' ? NO_CELLS : strides ? (ofKind ?? magic).cells : new Set([...difficultCellSet(cells), ...(ofKind?.cells ?? areaCells), ...(freeKinds?.creatures ? [] : spaces.slow)])), [strides, magic, cells, areaCells, spaces, ofKind, freeKinds]);
  const ground = strides === 'all' ? NO_COSTS : ofKind ? ofKind.costs : strides ? magic.costs : costly;
  // Dragging a creature costs double, whatever a foot costs (SRD 5.1, Grappling), as the server counts it on the creature's turn.
  const dragging = !!moved && !!token && halved.has(token.id);
  const feetPerSquare = (map?.feetPerSquare || 5) * (dragging ? 2 : 1);
  const diagonalRule = map?.diagonalRule === 'alternating' ? 'alternating' : 'flat';
  const movedFt = moved?.movedFt ?? 0;
  const budgetFt = moved?.budgetFt ?? null;
  const x = token?.position.x;
  const y = token?.position.y;
  const size = token?.size;
  // Crawling, and climbing or swimming without the speed, cost double, as the server counts it (services/movement.ts).
  // A condition only the DM sees counts no feet.
  // shortcut: a character's climbing or swimming speed lives in its sheet's effects, which this map does not read; it counts as none here, the server's count is right.
  const statSpeed = token?.statBlock?.speed;
  const slowed = moveIsSlowed(moved?.moving, { climb: npcSpeedOf(statSpeed, 'climb'), swim: npcSpeedOf(statSpeed, 'swim') }, token?.conditions?.filter((c) => !isHiddenCondition(token, c)));
  // Who flies or moves through walls pays no corner (backend services/movement.ts). shortcut: a character's flying speed
  // and a stat block a player is not sent are not read here; the server's count is right.
  const fly = npcSpeedOf(statSpeed, 'fly') ?? 0;
  const free = moved?.moving === 'fly' || (fly > 0 && ((token?.elevation ?? 0) > 0 || /^\s*(?:0\b|fly\b)/i.test(String(statSpeed))))
    || token?.statBlock?.traits?.some((t) => /^\s*incorporeal movement\b/i.test(t.name)) === true;
  return useMemo(
    () => (x === undefined || y === undefined ? null : { from: { x, y }, rules: { feetPerSquare, diagonalRule, difficult, costly: ground, size, slowed, blocked: spaces.blocked, ...(counted && walls && !free && { walls }), ...(hex && { hex }) }, movedFt, budgetFt, ...(acts && width && height && { map: { width, height } }) }),
    [x, y, size, feetPerSquare, diagonalRule, difficult, ground, slowed, spaces, movedFt, budgetFt, acts, width, height, counted, walls, free, hex],
  );
}
