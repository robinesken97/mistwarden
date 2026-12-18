import logger from '../utils/logger';
import type { Token } from '../websocket/shared';

export type TokenMovedEvent = {
  campaignId: string;
  mapId: string;
  tokenId: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  path?: Array<{ x: number; y: number }>;
  byUserId?: string;
  /** Every token that moved in this same action (a take-along teleport, a mount and its riders), this one included. One event is sent per token, and the first listener run settles the zones for all of them. */
  group?: readonly string[];
  /**
   * How it moved. `move` is a drop on the map, or a player's token update over REST; `put` the GM's over REST; `drop`
   * the GM's "Place anyway" past a creature's speed, which provokes no opportunity attack. `teleport` (token.teleport, services/teleport.ts) is no walk:
   * it provokes no opportunity attack and costs no movement, but every other
   * listener (a grapple ended, an area entered) takes it as a move. `push` (token.push, services/forcedMove.ts) is
   * forced movement: it provokes no opportunity attack and costs no movement, and its `path` is the squares it crossed.
   */
  kind: 'move' | 'drop' | 'put' | 'teleport' | 'push';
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

/** The tokens of `after` that stand somewhere else than in `before`, each with where it was; a token only in one list is no move. */
export function changedPositions(before: readonly Token[], after: readonly Token[]): Array<{ token: Token; from: { x: number; y: number } }> {
  const was = new Map(before.map((t) => [t.id, t.position]));
  return after.flatMap((token) => {
    const from = was.get(token.id);
    return from && (from.x !== token.position.x || from.y !== token.position.y) ? [{ token, from }] : [];
  });
}
