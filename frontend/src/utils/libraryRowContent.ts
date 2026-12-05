// Added for Mistwarden on 2026-12-05.
// ============================================
// What a Library row (components/campaign/LibraryRow.tsx) shows on each tab:
// the source pill, line 2's bold value and facts, and the symbol with its
// ring. Creatures: CR | size and type. Spells: level | school | range.
// Items: kind | rarity. Tokens: plane | who controls it, hidden.
// ============================================

import type { CreatureTemplate, NpcStatBlock } from '@/types';
import type { ItemSummary } from '@/types/items';
import type { SpellSummary } from '@/types/spells';
import { levelInWords, spellScope } from '@/utils/spells';

/** The source pill: a book's tag in capitals; the campaign's own entry (`own`) has none, its label is for screen readers. */
export interface RowSource {
  label: string;
  own: boolean;
}

/** Line 2: the bold value, then the facts; an empty string leaves its cell empty. */
export interface RowLine {
  value: string;
  facts: string[];
}

const IMPORTED = 'custom:';
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tagOf = (source: string) => source.slice(IMPORTED.length).toUpperCase();

export function creatureSource(c: Pick<CreatureTemplate, 'source' | 'campaignId'>): RowSource {
  if (c.campaignId !== null) return { label: 'Campaign', own: true };
  if (c.source === 'srd') return { label: 'SRD', own: false };
  return { label: c.source?.startsWith(IMPORTED) ? tagOf(c.source) : 'Server', own: false };
}

export function spellSource(s: Pick<SpellSummary, 'source' | 'campaignId'>): RowSource {
  const scope = spellScope(s);
  if (scope === 'campaign') return { label: 'Campaign', own: true };
  return { label: scope === 'srd' ? 'SRD' : scope === 'imported' ? tagOf(s.source) : 'Server', own: false };
}

/** An item: the campaign's own, the campaign's version of a server item (Changed), or the server's. */
export function itemSource(i: Pick<ItemSummary, 'source' | 'campaignId' | 'baseItemId'>): RowSource {
  if (i.campaignId !== null) return { label: i.baseItemId ? 'Changed' : 'Campaign', own: true };
  return { label: i.source.startsWith(IMPORTED) ? tagOf(i.source) : 'Server', own: false };
}

/** "Medium humanoid (goblinoid)" is "Medium humanoid". */
export const withoutParenthesis = (text: string) => text.replace(/\s*\([^)]*\)/g, '').trim();

/** CR (none for a system without ratings: `rated` false) | size and type. */
export function creatureLine(c: Pick<CreatureTemplate, 'challengeRating' | 'creatureType' | 'statBlock'>, rated = true): RowLine {
  const type = (c.statBlock as NpcStatBlock | null)?.creatureType ?? c.creatureType ?? '';
  return { value: rated && c.challengeRating ? `CR ${c.challengeRating}` : '', facts: [withoutParenthesis(type)] };
}

/** A spell's range in brief: "Self (15-foot cone)" is Self, "150 feet" is 150 ft; anything else as written. */
export function rangeInBrief(range: string | null | undefined): string {
  const text = (range ?? '').trim();
  if (/^self\b/i.test(text)) return 'Self';
  if (/^touch\b/i.test(text)) return 'Touch';
  const feet = /^(\d[\d,]*)\s*(?:feet|foot|ft\.?)$/i.exec(text);
  return feet ? `${feet[1]} ft` : capital(text);
}

export function spellLine(s: Pick<SpellSummary, 'level' | 'school' | 'range'>): RowLine {
  return { value: levelInWords(s.level), facts: [capital(s.school ?? ''), rangeInBrief(s.range)] };
}

/** Kind | rarity, whether the campaign changed it (it has no pill to say so) and whether players may see it. */
export function itemLine(i: Pick<ItemSummary, 'kind' | 'rarity' | 'hidden' | 'campaignId' | 'baseItemId'>): RowLine {
  const changed = i.campaignId !== null && i.baseItemId !== null;
  return { value: capital(i.kind), facts: [capital([i.rarity, changed && 'changed here', i.hidden && 'hidden'].filter(Boolean).join(', '))] };
}

/** Material or Spirit | who controls it ("Player: Ana"), and Hidden. */
export function tokenLine(spirit: boolean, controller: { kind: string; name?: string | null }, visible: boolean): RowLine {
  const who = controller.kind === 'player' ? `Player: ${controller.name}`
    : controller.kind === 'not a player' ? `${controller.name ?? 'Former member'}, not a player` : '';
  return { value: spirit ? 'Spirit' : 'Material', facts: [capital([who, !visible && 'hidden'].filter(Boolean).join(', '))] };
}

// ── Symbols: game-icons.net, CC BY 3.0 (THIRD_PARTY_CREDITS.md) ──

const ICON_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/library-icons/*.svg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.svg'.length), url as string]),
);

const GREY = '#8d8b96';
const SCHOOL_RINGS: Record<string, string> = {
  abjuration: '#8fd0e8', conjuration: '#5b9be0', divination: '#d9b44a', enchantment: '#d97ab8',
  evocation: '#e8774a', illusion: '#a99be0', necromancy: '#8fbf5a', transmutation: '#c9a05a',
};
const RARITY_RINGS: Record<string, string> = {
  uncommon: '#5bbf7a', rare: '#4f8fe0', 'very rare': '#a66be0', legendary: '#e8954a', artifact: '#e05a4f',
};

/** A spell's symbol and ring by its school; sparkles in grey without one. */
export function spellSymbol(school: string | null | undefined): { src: string; ring: string } {
  const key = (school ?? '').trim().toLowerCase();
  return { src: ICON_URLS[`spell-${key}`] ?? ICON_URLS.spell, ring: SCHOOL_RINGS[key] ?? GREY };
}

/** An item's symbol by its kind (a bag for any other), its ring by its rarity (grey for common and mundane). */
export function itemSymbol(kind: string, rarity: string | null): { src: string; ring: string } {
  return { src: ICON_URLS[`item-${kind}`] ?? ICON_URLS.item, ring: RARITY_RINGS[rarity ?? ''] ?? GREY };
}
