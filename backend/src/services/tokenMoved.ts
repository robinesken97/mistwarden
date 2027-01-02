import type { ActiveEffect } from '@prisma/client';
import logger from '../utils/logger';
import type { Token } from '../websocket/shared';

export type TokenMovedEvent = {
  campaignId: string;
  mapId: string;
  tokenId: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** The feet above the ground it started from, where the move changed its height; `from` and `to` are the same square where it only rose or sank. */
  fromElevation?: number;
  /** The squares it went over, without the start: a push's or a drag's, and an acting creature's own move whose feet are counted on a square map (services/movement.ts reserveMove). */
  path?: Array<{ x: number; y: number }>;
  byUserId?: string;
  /** The mover judged this move's crossing of the fog itself, on the map as it was before the write (services/fogChange.ts afterFogEdited). */
  fogFollowed?: true;
  /** Filled with the grapples this move ended, for a mover that wants to know (services/reactions.ts). */
  grapplesEnded?: ActiveEffect[];
  /** Every token that moved in this same action (a take-along teleport, a mount and its riders), this one included. One event is sent per token, and the first listener run settles the zones for all of them. */
  group?: readonly string[];
  /** The map's tokens as the move left them, where the mover has them in hand. */
  tokens?: readonly Token[];
  /** Where each token of the group stood before, by id, where the mover's handler says it: for what is judged on the map before the move. */
  groupFrom?: ReadonlyMap<string, { x: number; y: number }>;
  /**
   * How it moved. `move` is a drop on the map, or a player's token update over REST; `put` the GM's over REST; `drop`
   * the GM's "Place anyway" past a creature's speed, which provokes no opportunity attack. `teleport` (token.teleport, services/teleport.ts) is no walk:
   * it provokes no opportunity attack and costs no movement, but every other
   * listener (a grapple ended, an area entered) takes it as a move. `push` (token.push, services/forcedMove.ts) is
   * forced movement: it provokes no opportunity attack and costs no movement, and its `path` is the squares it crossed.
   * `undo` is a move taken back or done again (services/tableUndo.ts): what depends on where it stands follows, and nothing is
   * set off or ended: no opportunity attack or reaction, no trap or trigger, no area's or aura's damage or save, no grapple out of reach.
   */
  kind: 'move' | 'drop' | 'put' | 'teleport' | 'push' | 'undo';
};

type Listener = (event: TokenMovedEvent) => void | Promise<void>;

const listeners = new Set<Listener>();

/** Register a listener; the returned function removes it again. */
export function onTokenMoved(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Run every listener for a move that is already stored. A listener's failure
 * is logged and never reaches the caller or the other listeners.
 */
export async function afterTokenMoved(event: TokenMovedEvent): Promise<void> {
  for (const listener of [...listeners]) {
    try {
      await listener(event);
    } catch (err) {
      logger.error('tokenMoved listener failed', { err, tokenId: event.tokenId, mapId: event.mapId });
    }
  }
}

/** The tokens of `after` that stand somewhere else than in `before`, at another height included, each with where it was; a token only in one list is no move. */
export function changedPositions(before: readonly Token[], after: readonly Token[]): Array<{ token: Token; from: { x: number; y: number }; fromElevation?: number }> {
  const was = new Map(before.map((t) => [t.id, t]));
  return after.flatMap((token) => {
    const old = was.get(token.id);
    if (!old) return [];
    const rose = (old.elevation ?? 0) !== (token.elevation ?? 0);
    const shifted = old.position.x !== token.position.x || old.position.y !== token.position.y;
    return shifted || rose ? [{ token, from: old.position, ...(rose && { fromElevation: old.elevation ?? 0 }) }] : [];
  });
}
