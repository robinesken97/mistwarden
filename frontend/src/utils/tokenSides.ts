// Added for Mistwarden on 2026-12-26.
import type { Campaign, Token } from '@/types';
import { hiddenByInvisibility } from '@/utils/tokenMask';
import { sideKnown, sideOf, type Side } from '@/utils/rules/effects/aura';

/**
 * Whose side the tokens on this page are on, by token id, as the server judges it (backend services/sides.ts), as far as this page knows.
 * The DM's campaign says of each sheet whether it is an NPC's. A player's lists the sheets they may read, so one of those is a player's
 * character; that any other token's sheet is an NPC's they are not told, and it is left out: nobody's ally and nobody's enemy here.
 * shortcut: a sheet of the player's own that the DM marked as an NPC's counts as a character on that player's page.
 */
export function pageSides(tokens: ReadonlyArray<Token>, campaign: Pick<Campaign, 'characters'> | null | undefined, isGM: boolean): Map<string, Side> {
  const sheets = new Map((campaign?.characters ?? []).map((c) => [c.id, c.npc === true]));
  return new Map(tokens.flatMap((t) => {
    const said = sideKnown(t);
    if (said) return [[t.id, said] as const];
    const npc = t.characterId ? sheets.get(t.characterId) ?? (isGM ? true : undefined) : isGM ? false : undefined;
    const side = npc === undefined ? null : sideOf(t, { played: false, npc });
    return side ? [[t.id, side] as const] : [];
  }));
}

/**
 * Whether the light this token carries counts only for the viewers that perceive its invisible bearer (visibilityRule.ts carriedLightCounts).
 * A bearer whose side this page does not know (a character's token whose name is hidden, its player away) is here because the server sent
 * it: as an ally, or to somebody who perceives it (an object is on no side: only the latter). Its light counts as the server counted it, for whoever has it in line of sight.
 */
export const lightOfHidden = (token: Token, sides: ReadonlyMap<string, Side>): boolean => hiddenByInvisibility(token, sides) && (token.type === 'object' || sideKnown(token, sides) !== null);
