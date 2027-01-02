// Added for Mistwarden on 2027-01-02.
/**
 * The cover a siege weapon gives who stands in its space (`siege.cover`: a tower, the roof of a ram): one that stands, that the
 * DM shows, on the same plane, and only against who is not in it too. One hidden from players gives none: a bonus nobody can
 * explain would tell of it.
 */

import type { Token } from '../websocket/shared';
import { siegeOf } from './rules/siegeWeapons';

/** Whether a token stands in the weapon's space, or rides it. */
export const insideWeapon = (token: Token, tower: Token): boolean => {
  if (token.mountedOn === tower.id) return true;
  const x = token.position.x + token.size.width / 2;
  const y = token.position.y + token.size.height / 2;
  return x > tower.position.x && x < tower.position.x + tower.size.width && y > tower.position.y && y < tower.position.y + tower.size.height;
};

/** `within`: whether what comes at it comes from inside that weapon; null where nobody knows from where. */
export function siegeCover(tokens: readonly Token[], token: Token, within: ((weapon: Token) => boolean) | null): 'half' | 'threeQuarters' | null {
  if (siegeOf(token)) return null;
  const levels = tokens.flatMap((t) => {
    const cover = siegeOf(t)?.cover;
    const stands = t.id !== token.id && t.visible !== false && !t.obscured && (t.layer ?? 'token') === (token.layer ?? 'token') && (!t.hp || t.hp.current > 0);
    return cover && stands && insideWeapon(token, t) && !within?.(t) ? [cover] : [];
  });
  return levels.includes('threeQuarters') ? 'threeQuarters' : levels[0] ?? null;
}
