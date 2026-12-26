// Added for Mistwarden on 2026-12-25.
// ============================================
// Which creatures a token grapples, for taking them along when it moves
// (`token.move.end` `drag`, backend services/drag.ts), and whether they halve
// its speed. Read from the table's effects as this viewer is sent them, so a
// player's page never names a grapple only the DM knows of. The server judges
// the drag again. Pure: no React, no store.
// ============================================

import { TokenType, type CampaignMap, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { targetContext, tokenDistanceFt, type ContextMap, type ContextToken, type CreatureSize } from '@/utils/rules/targetContext';

/** The most creatures one move takes along (backend validators/movement.ts DragSchema). */
const DRAGGED_MAX = 8;
const SIZE_ORDER: readonly CreatureSize[] = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];

export interface Grapple { effectId: string; token: Token }

/** A stat block's reach in feet, the longest "reach N ft." in it, else 5: what a grapple holds by (backend reactions.ts reachFt). */
export function reachFt(token: Pick<Token, 'statBlock'>): number {
  const text = token.statBlock ? JSON.stringify({ ...token.statBlock, description: undefined }) : '';
  return Math.max(5, ...[...text.matchAll(/reach (\d+) ?(?:ft|feet)/gi)].map((m) => Number(m[1])));
}

/**
 * The creatures `grappler` holds: a row a won contest left (backend reactions.ts grappleRows), by the token or its character.
 * A character with several tokens on the map holds with the one it stands beside, so for those `map` sorts by reach.
 */
export function grapplesOf(grappler: Pick<Token, 'id' | 'characterId'>, tokens: readonly Token[], effects: readonly EffectView[], map?: CampaignMap | null): Grapple[] {
  const own = map && grappler.characterId && tokens.filter((t) => t.characterId === grappler.characterId).length > 1
    ? tokens.find((t) => t.id === grappler.id) : undefined;
  const inReach = (t: Token) => !own || tokenDistanceFt(own, t, { ...map!, tokens: [], feetPerSquare: map!.feetPerSquare || 5 } as unknown as ContextMap) <= reachFt(own);
  return effects.flatMap((e) => {
    const { name, source } = e.effect;
    if (e.pending || name !== 'Grappled' || source.kind !== 'condition' || source.name !== 'Grapple') return [];
    if (e.sourceTokenId !== grappler.id && !(e.sourceCharacterId && e.sourceCharacterId === grappler.characterId)) return [];
    return tokens
      .filter((t) => t.id !== grappler.id && t.type !== TokenType.OBJECT && (t.id === e.targetTokenId || (!!e.targetCharacterId && t.characterId === e.targetCharacterId)) && inReach(t))
      .map((token) => ({ effectId: e.id, token }));
  }).slice(0, DRAGGED_MAX);
}

/**
 * Whether taking these along halves the grappler's speed (SRD 5.1, Grappling): one that is not two or more sizes smaller
 * does, and so does one whose size nothing tells.
 */
// shortcut: a Small species is only in the sheet, which this map does not read; such a creature counts by its footprint here, the server's count is right.
export function halvesSpeed(grappler: Token, held: readonly Token[], map: ContextMap): boolean {
  const sizeOf = (token: Token, other: Token) => targetContext(other as unknown as ContextToken, token as unknown as ContextToken, map).size;
  return held.some((t) => {
    const [own, theirs] = [sizeOf(grappler, t), sizeOf(t, grappler)];
    return !own || !theirs || SIZE_ORDER.indexOf(own) - SIZE_ORDER.indexOf(theirs) < 2;
  });
}

/** The ids of the tokens whose moves drag a creature at half their speed; `left` holds the grapples (effect ids) whose creature stays behind. */
export function slowedGrapplers(map: CampaignMap | null, tokens: readonly Token[], effects: readonly EffectView[], left: ReadonlySet<string>): ReadonlySet<string> {
  const held = effects.filter((e) => e.effect.name === 'Grappled' && !left.has(e.id));
  if (!map || held.length === 0) return new Set();
  const context = { ...map, tokens, feetPerSquare: map.feetPerSquare || 5 } as unknown as ContextMap;
  return new Set(tokens.filter((t) => halvesSpeed(t, grapplesOf(t, tokens, held, map).map((g) => g.token), context)).map((t) => t.id));
}
