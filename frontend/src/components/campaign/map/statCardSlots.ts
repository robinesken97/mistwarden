// ============================================
// The GM's open stat block cards (StatBlockCards.tsx), by token, and the
// rules for how many stay open. The map, its token card and the Initiative
// panel open them, so they are kept here rather than in either.
//
// The cards stand side by side left of the rail, the oldest at the left.
// There are as many slots as the room beside the rail allows (MapCanvas: 2
// where the map is 800 px wide or more, else 1; a phone's one sheet):
// - a new block takes a free slot, else replaces the unpinned card, else
//   (both pinned) the older one, in its place;
// - with one slot there is no Pin, and the new block replaces the card;
// - when the slots shrink, the unpinned card closes first, else the older.
// ============================================

import { create } from 'zustand';

export interface StatCard {
  tokenId: string;
  pinned: boolean;
  /** When it opened, for which is the older. */
  opened: number;
}

let clock = 0;

/** The cards once `tokenId`'s block is opened into `slots` slots. */
export function openCard(cards: StatCard[], tokenId: string, slots: number): StatCard[] {
  if (cards.some((c) => c.tokenId === tokenId)) return cards;
  const card = { tokenId, pinned: false, opened: ++clock };
  if (cards.length < slots) return [...cards, card];
  const unpinned = slots > 1 ? cards.findIndex((c) => !c.pinned) : -1;
  const at = unpinned >= 0 ? unpinned : olderIndex(cards);
  return cards.map((c, i) => (i === at ? card : c));
}

/** The cards that stay when there are only `slots` slots. */
export function fitCards(cards: StatCard[], slots: number): StatCard[] {
  let left = cards;
  while (left.length > Math.max(slots, 0)) {
    const unpinned = left.findIndex((c) => !c.pinned);
    const at = unpinned >= 0 ? unpinned : olderIndex(left);
    left = left.filter((_, i) => i !== at);
  }
  return left;
}

function olderIndex(cards: StatCard[]): number {
  return cards.reduce((oldest, c, i) => (c.opened < cards[oldest].opened ? i : oldest), 0);
}

interface StatBlockCardsState {
  cards: StatCard[];
  slots: number;
  /** A phone: the token last pressed, shown by its small head alone until a press on that opens the whole. No card, so the table makes no room for one. */
  head: string | null;
  /** The next head takes the last one's place, and an open block's: a phone shows one creature at a time. */
  showHead: (tokenId: string | null) => void;
  open: (tokenId: string) => void;
  close: (tokenId: string) => void;
  togglePin: (tokenId: string) => void;
  setSlots: (slots: number) => void;
}

export const useStatBlockCards = create<StatBlockCardsState>((set) => ({
  cards: [],
  slots: 1,
  head: null,
  showHead: (tokenId) => set(tokenId ? { head: tokenId, cards: [] } : { head: null }),
  open: (tokenId) => set((s) => ({ cards: openCard(s.cards, tokenId, s.slots), head: null })),
  close: (tokenId) => set((s) => ({ cards: s.cards.filter((c) => c.tokenId !== tokenId) })),
  togglePin: (tokenId) => set((s) => ({ cards: s.cards.map((c) => (c.tokenId === tokenId ? { ...c, pinned: !c.pinned } : c)) })),
  setSlots: (slots) => set((s) => (s.slots === slots ? s : { slots, cards: fitCards(s.cards, slots) })),
}));

/** How far a span has to move to lie inside [min, max] again; its start wins where it is longer. */
export function shiftInto(start: number, end: number, min: number, max: number): number {
  return Math.max(min - start, Math.min(0, max - end));
}
