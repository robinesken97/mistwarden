// Added for Mistwarden on 2026-12-25.
/**
 * The cursed items of SRD 5.1, and the curse in an item's library text.
 *
 * The four items below come with their curse when the DM gives them (services/itemCurses.ts). What each curse says is read from
 * the item's own text, so a campaign's version whose DM took the curse out has none. "A creature can also voluntarily end
 * attunement ..., unless the item is cursed" (Magic Items, Attunement): all four bind the attunement. The rest is each
 * item's text:
 * - Armor of Vulnerability: "a fact that is revealed only when an identify spell is cast on the armor or you attune to it";
 *   "removing the armor fails to end the curse", so it may be taken off.
 * - Berserker Axe: "becoming attuned to it extends the curse to you".
 * - Demon Armor: "Once you don this cursed armor, you can't doff it", so it shows itself when put on.
 * - Shield of Missile Attraction: "Attuning to it curses you"; "Removing the shield fails to end the curse".
 *
 * A player reads an item's text without its curse until the item on a sheet of theirs shows it: the text would tell.
 */

import type { ItemTemplate } from '@prisma/client';
import { prisma } from '../config/database';
import type { Curse, IdentifyWay } from '../validators/itemSecrets';

const SRD_CURSES: Readonly<Record<string, Pick<Curse, 'bindsWearing' | 'revealOn'> & { identifyTells?: true }>> = {
  'armor of vulnerability': { bindsWearing: false, revealOn: 'attune', identifyTells: true },
  'berserker axe': { bindsWearing: false, revealOn: 'attune' },
  'demon armor': { bindsWearing: true, revealOn: 'equip' },
  'shield of missile attraction': { bindsWearing: false, revealOn: 'attune' },
};

/** A paragraph that opens a section by its name: "**_Curse_**. This axe ...", "***Curse.*** ...". */
const CURSE_HEADING = /^[*_]*curse[*_]*[.:][*_]*\s+/i;
const ANY_HEADING = /^(?:[*_]{2,}\S|#)/;

/** The item's text apart from its curse, and the curse without its heading: that paragraph and those after it, up to the next heading. Null for a text without one. */
function split(description: string): { rest: string; curse: string } | null {
  const paragraphs = description.split(/\r?\n[ \t]*\r?\n/);
  const from = paragraphs.findIndex((p) => CURSE_HEADING.test(p.trim()));
  if (from < 0) return null;
  const next = paragraphs.findIndex((p, i) => i > from && ANY_HEADING.test(p.trim()));
  const to = next < 0 ? paragraphs.length : next;
  return {
    rest: [...paragraphs.slice(0, from), ...paragraphs.slice(to)].join('\n\n').trim(),
    curse: paragraphs.slice(from, to).map((p) => p.trim()).join('\n\n').replace(CURSE_HEADING, ''),
  };
}

/** The curse an SRD item comes with; null for any other item, and for one whose text names no curse. */
export function srdCurse(item: Pick<ItemTemplate, 'name' | 'description'>): Curse | null {
  const known = SRD_CURSES[item.name.trim().toLowerCase()];
  const text = known && split(item.description)?.curse.slice(0, 5_000);
  return text ? { text, bindsAttunement: true, bindsWearing: known.bindsWearing, revealOn: known.revealOn } : null;
}

/** Whether identifying the item tells its curse. `name` is the row's, which may name its base too: "Armor of Vulnerability (Plate)". */
export function identifyTellsCurse(name: string, how: IdentifyWay): boolean {
  const own = name.replace(/\s*\([^()]*\)\s*$/, '').trim().toLowerCase();
  return !!SRD_CURSES[own]?.identifyTells && (how === 'spell' || how === 'attuned');
}

/** The item as a reader who is not its DM reads it: without its curse, unless an item of that kind on a sheet of theirs in the campaign (null: in none) shows it. */
export async function withoutCurseText<T extends { id: string; baseItemId: string | null; description: string | null }>(item: T, userId: string, campaignId: string | null): Promise<T> {
  const parts = item.description === null ? null : split(item.description);
  if (!parts) return item;
  const sheets = await prisma.character.findMany({ where: { userId, campaignId, gameSystem: 'FIFTH_EDITION' }, select: { data: true } });
  const ids = [item.id, item.baseItemId];
  const known = sheets.some(({ data }) => {
    const { inventory } = (data ?? {}) as { inventory?: unknown };
    return Array.isArray(inventory) && inventory.some((row: { curse?: unknown; libraryItemId?: string; libraryAppliedId?: string } | null) =>
      !!row?.curse && [row.libraryItemId, row.libraryAppliedId].some((id) => !!id && ids.includes(id)));
  });
  return known ? item : { ...item, description: parts.rest };
}
