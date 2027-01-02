// ============================================
// Token hit testing and square occupancy.
// Pure: no React, no canvas, no component closures. Decides which token a
// click acts on, and which tokens stand in the way of a move.
// ============================================

import type { Token } from '@/types';
import { TokenLayer } from '@/types';
import { hpInPlay, type CharacterHpInfo } from '@/utils/characterHp';
import { underPaintedFog } from '@/utils/tokenFog';
import { gridFrame } from './layers/types';
import { hexDistance, isHexGrid, shiftCell, type GridFrame } from '@/utils/tokenCentre';
import { coupledIds } from './mounts';

/**
 * Whether a grid cell, or a point in grid squares (map/coords.ts
 * mapPxToGridPoint), falls inside a token's footprint: a token between
 * squares is hit anywhere on its box, and a whole-square one exactly where
 * its cells are. On a hex map a token stands on one hex and is drawn `size`
 * hexes across around it, so it covers the hexes within half that of its own.
 */
export function tokenCoversCell(token: Token, gridX: number, gridY: number, grid?: GridFrame): boolean {
  if (grid && isHexGrid(grid)) {
    const reach = Math.max(0, Math.floor((Math.max(token.size.width, token.size.height) - 1) / 2));
    return hexDistance(token.position, { x: gridX, y: gridY }, grid) <= reach;
  }
  return (
    gridX >= token.position.x &&
    gridX < token.position.x + token.size.width &&
    gridY >= token.position.y &&
    gridY < token.position.y + token.size.height
  );
}

/**
 * The hit points a token actually shows.
 *
 * A token bound to a character follows that character's sheet; the `hp` stored
 * on the token is a copy taken when it was placed and goes stale the moment the
 * sheet is edited. Unbound tokens — creature-library NPCs, objects — carry
 * their own and have no sheet to follow.
 */
export function effectiveTokenHp(
  token: Token,
  characterHpCache: Record<string, CharacterHpInfo>
): CharacterHpInfo | null {
  if (token.characterId) return characterHpCache[token.characterId] ?? token.hp ?? null;
  return token.hp ?? null;
}

/**
 * Whether a token is down — at zero hit points.
 *
 * A token tracking no hit points at all is never down. Most scenery and objects
 * have none, and counting those as bodies would let anyone stand on a closed
 * door. A player not sent a creature's hit points is sent `down` instead.
 */
export function isTokenDowned(
  token: Token,
  characterHpCache: Record<string, CharacterHpInfo>
): boolean {
  const hp = effectiveTokenHp(token, characterHpCache);
  // In a form the form's hit points are the ones in play (a Polymorph may be cast on a creature at 0).
  return hp !== null ? hpInPlay(hp).current <= 0 : token.down === true;
}

/**
 * What a viewer is allowed to see of the map.
 *
 * `revealedCells`: the open squares of the player the DM previews; null for
 * no cover, on a player's own page always.
 */
export interface TokenVisibility {
  isGM: boolean;
  revealedCells: Set<number> | null;
  /** Players always see their own tokens; you know where you are. */
  isOwnToken: (token: Token) => boolean;
  /** GM-only view preference: spirit-layer tokens hidden from the canvas. */
  gmShowSpiritTokens: boolean;
  mapWidth: number;
  mapHeight: number;
  /** The map's grid; absent means squares from the corner. */
  grid?: GridFrame;
}

/**
 * Whether this viewer can see a token at all.
 *
 * Written out here because the draw loop and the hover panel both need it and
 * used to disagree. Drawing skipped fogged tokens; hit testing did not, so the
 * lower-left panel happily named a creature standing in unrevealed dark that
 * the player could not see and had been given no other hint about. A player is
 * not sent a token under the painted fog, as one the GM hides, so the cover
 * here is for the DM's Player Preview, whose page holds every token.
 *
 * Deliberately excludes the dragged-token skip: that is a drawing concern (it
 * is drawn as a ghost instead), and a dragged token must stay hit-testable.
 */
export function isTokenVisibleTo(token: Token, view: TokenVisibility): boolean {
  // The server filters these out for players already; this is the safeguard.
  if (!token.visible && !view.isGM) return false;

  if (view.isGM) {
    if (!view.gmShowSpiritTokens && token.layer === TokenLayer.SPIRIT) return false;
    return true;
  }

  // The players know where they are: the party's marker stays, also on the ground of a place still hidden.
  if (view.revealedCells && !token.party && !view.isOwnToken(token)) {
    const { revealedCells } = view;
    if (underPaintedFog(token, view.grid ?? gridFrame({ width: view.mapWidth, height: view.mapHeight }), (cell) => revealedCells.has(cell))) return false;
  }

  return true;
}

/**
 * The hit points a viewer is allowed to see on a token.
 *
 * A bound token follows its character sheet, as far as this viewer is sent
 * its hit points: the server decides that (backend services/sheetHp.ts), so a
 * sheet whose numbers they may not read is simply not in the cache. An NPC's
 * own hit points are the GM's to reveal, so they show only when the GM has
 * turned the bar on — or to the GM themselves.
 */
export function visibleTokenHp(
  token: Token,
  characterHpCache: Record<string, CharacterHpInfo>,
  isGM: boolean
): CharacterHpInfo | null {
  // The sheet, when it is loaded. The cache holds only what the server sends
  // this viewer: every member a player character's, the GM and owner any, and
  // anyone else an NPC sheet's only where a token bound to it has its bar on or
  // is theirs (a bar turned off sends null, which drops the entry).
  const fromSheet = token.characterId ? characterHpCache[token.characterId] : undefined;
  if (fromSheet) return fromSheet;

  // Falling back to the token's own copy does NOT skip the gate. It briefly
  // did: a bound token whose character was not in the cache — the window before
  // the roster fetch returns, or a character no member holds — returned
  // `token.hp` outright, showing hit points a GM had chosen to keep hidden.
  if (!token.hp || token.hp.max <= 0) return null;
  return isGM || token.showHpBar ? token.hp : null;
}

/**
 * The token a click at this cell should act on: the topmost drawn there.
 *
 * Array order is z-order, so this walks backwards. `view` filters to what the
 * caller can actually see; omit it only where visibility has already been
 * decided.
 */
export function pickTokenAt(
  tokens: readonly Token[],
  gridX: number,
  gridY: number,
  view?: TokenVisibility
): Token | null {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];
    if (view ? !isTokenVisibleTo(token, view) : !token.visible) continue;
    if (tokenCoversCell(token, gridX, gridY, view?.grid)) return token;
  }
  return null;
}

/**
 * The topmost token at this cell that `canMove` accepts.
 *
 * Taking the topmost token outright is what lost players their tokens: an NPC
 * standing on the same square is drawn later, so the hit test returned the NPC,
 * the caller's permission check rejected it, and the click did nothing — while
 * the player's own token sat underneath, unreachable and hidden. Looking past
 * what the caller cannot move means your own token is always still yours to
 * pick up, whatever is standing on it.
 */
export function pickMovableTokenAt(
  tokens: readonly Token[],
  gridX: number,
  gridY: number,
  canMove: (token: Token) => boolean,
  view?: TokenVisibility
): Token | null {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i];
    if (view ? !isTokenVisibleTo(token, view) : !token.visible) continue;
    if (tokenCoversCell(token, gridX, gridY, view?.grid) && canMove(token)) return token;
  }
  return null;
}

/** Whether two footprints overlap on any cell. */
function footprintsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * Tokens standing where `moving` is trying to end up.
 *
 * The rules are blunt about this (SRD 5.1, "Moving Around Other
 * Creatures"): "Whether a creature is a friend or an enemy, you can't willingly
 * end your move in its space." A token at zero hit points is treated as no
 * longer holding its space, so a body can be stood on — that part is a house
 * choice rather than something the rules spell out.
 *
 * Only the same layer counts: a spirit-realm token does not block a token on
 * the material one. Hidden tokens are skipped as well, and deliberately so —
 * this runs on the client, where a player has never been sent them. Enforcing
 * the same rule on the server would turn a refused move into a way to probe for
 * invisible creatures, which is exactly the kind of leak the server-side token
 * filter exists to prevent.
 */
export function blockingTokensAt(
  tokens: readonly Token[],
  moving: Token,
  target: { x: number; y: number },
  characterHpCache: Record<string, CharacterHpInfo>,
  grid?: GridFrame
): Token[] {
  // A rider and its mount move as one: neither blocks the other, and each
  // must find room where the move puts it.
  const group = new Set(coupledIds(tokens, moving.id));
  if (grid && isHexGrid(grid)) {
    // A hex holds one creature: each of the group lands on the hex the
    // move's step on the lattice takes it to.
    const landing = [moving, ...tokens.filter((t) => group.has(t.id) && t.id !== moving.id)]
      .map((t) => shiftCell(t.position, moving.position, target, grid));
    return tokens.filter((token) => {
      if (token.id === moving.id || group.has(token.id)) return false;
      if (!token.visible || token.layer !== moving.layer || isTokenDowned(token, characterHpCache)) return false;
      return landing.some((at) => tokenCoversCell(token, at.x, at.y, grid));
    });
  }
  const dx = target.x - moving.position.x;
  const dy = target.y - moving.position.y;
  const footprints = [moving, ...tokens.filter((t) => group.has(t.id) && t.id !== moving.id)].map((t) => ({
    x: t.position.x + dx,
    y: t.position.y + dy,
    width: t.size.width,
    height: t.size.height,
  }));

  return tokens.filter((token) => {
    if (token.id === moving.id || group.has(token.id)) return false;
    if (!token.visible) return false;
    if (token.layer !== moving.layer) return false;
    if (isTokenDowned(token, characterHpCache)) return false;
    const there = { x: token.position.x, y: token.position.y, width: token.size.width, height: token.size.height };
    return footprints.some((footprint) => footprintsOverlap(footprint, there));
  });
}
