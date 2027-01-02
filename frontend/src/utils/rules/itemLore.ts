// Added for Mistwarden on 2027-01-02. Duplicated directory: see effects/model.ts.
/**
 * Sentient items (SRD 5.1, Sentient Magic Items): the scores, senses, languages, purpose and nature of an item with a mind, and the
 * contest with its owner when it is thwarted.
 *
 * The DM keeps the whole mind; an inventory row shows what its owner knows of it (`mind`), field by field. The server writes
 * that (backend services/itemLore.ts), and a player's save keeps it as stored (`withStoredLore`), as it does the properties of an
 * artifact the row shows (`artifact`, effects/artifacts.ts).
 */

import { ABILITY_LABELS } from './fifthEdition';
import { itemKey } from './itemUse';

export const MIND_ABILITIES = ['int', 'wis', 'cha'] as const;
export type MindAbility = (typeof MIND_ABILITIES)[number];
/** How it makes itself understood: by feelings, aloud, or in the mind of who carries it. */
export const MIND_VOICES = ['empathy', 'speech', 'telepathy'] as const;
/** What it perceives, each out to a range in feet. */
export const MIND_SENSES = ['hearing', 'vision', 'darkvision', 'blindsight'] as const;

export interface ItemMind {
  scores?: Record<MindAbility, number>;
  voice?: (typeof MIND_VOICES)[number];
  senses?: Partial<Record<(typeof MIND_SENSES)[number], number>>;
  languages?: string[];
  alignment?: string;
  /** Its character, habits and history, in the DM's words. */
  nature?: string;
  purpose?: string;
}
/** The DM's own: with whether it has tried to take control since the last dawn. */
export interface KeptMind extends ItemMind { controlUsed?: true }

/** What a row may show of a mind. */
export const MIND_FIELDS = ['scores', 'voice', 'senses', 'languages', 'alignment', 'nature', 'purpose'] as const;
export type MindField = (typeof MIND_FIELDS)[number];

/** The fields of a mind that are shown and that it has; undefined where that is none. */
export function shownMind(mind: ItemMind | undefined, fields: readonly MindField[]): ItemMind | undefined {
  const shown = Object.fromEntries(MIND_FIELDS.filter((f) => fields.includes(f) && mind?.[f] !== undefined).map((f) => [f, mind![f]]));
  return Object.keys(shown).length > 0 ? (shown as ItemMind) : undefined;
}

/** The modifier of one of its scores; 10 where the DM gave none. */
export const mindModifier = (mind: ItemMind, ability: MindAbility): number => Math.floor(((mind.scores?.[ability] ?? 10) - 10) / 2);

/** The DC of the Charisma save against its control: 12 + its Charisma modifier. */
export const controlDc = (mind: ItemMind): number => 12 + mindModifier(mind, 'cha');

/** Who wins the contest of Charisma checks; on a tie things stay as they were. */
export const contestWinner = (item: number, owner: number): 'item' | 'owner' | 'tie' => (item > owner ? 'item' : owner > item ? 'owner' : 'tie');

/** What an item that won may ask for. The DM may ask for something else. */
export const MIND_DEMANDS = {
  carried: 'It wants to be carried or worn at all times.',
  discard: 'It wants its owner to get rid of what it finds repugnant.',
  purpose: 'It wants its owner to follow its purpose and nothing else.',
  handOver: 'It wants to be handed to somebody else.',
} as const;
export type MindDemand = keyof typeof MIND_DEMANDS;

/** "Intelligence 14, Wisdom 10, Charisma 16", for a line of text. */
export const mindScoresText = (scores: Record<MindAbility, number>): string => MIND_ABILITIES.map((a) => `${ABILITY_LABELS[a]} ${scores[a]}`).join(', ');

/** The fields of a row that are the DM's to write. */
export const LORE_FIELDS = ['mind', 'artifact'] as const;
type Row = Record<string, unknown>;
const rec = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
const keyOf = (row: unknown): string | null => { const { name, libraryItemId } = rec(row); return typeof name === 'string' ? itemKey(name, libraryItemId) : null; };
/** The lore a row shows. */
export const loreOn = (row: unknown): Row => Object.fromEntries(LORE_FIELDS.filter((f) => rec(row)[f] !== undefined).map((f) => [f, rec(row)[f]]));

/**
 * The rows of a player's save with the lore the stored rows show, whatever the save says of it. Rows have no id: a row takes that
 * of a stored row of the same item, first one that says the same, then by its place among them. One put in by the player has none.
 */
export function withStoredLore<T>(before: unknown, after: readonly T[]): T[] {
  const had = (Array.isArray(before) ? before : []).map((row: unknown) => ({ key: keyOf(row), lore: loreOn(row), taken: false }));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const found = new Map<number, Row>();
  for (const exact of [true, false]) {
    after.forEach((row, i) => {
      const key = keyOf(row);
      const from = key === null || found.has(i) ? undefined : had.find((h) => !h.taken && h.key === key && (!exact || same(h.lore, loreOn(row))));
      if (!from) return;
      from.taken = true;
      found.set(i, from.lore);
    });
  }
  return after.map((row, i) => {
    const lore = found.get(i) ?? {};
    if (same(lore, loreOn(row))) return row;
    return { ...Object.fromEntries(Object.entries(rec(row)).filter(([f]) => !(LORE_FIELDS as readonly string[]).includes(f))), ...lore } as T;
  });
}
