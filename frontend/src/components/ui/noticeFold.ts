// Added for Mistwarden on 2026-12-23.
// ============================================
// The table's notices by arrival: the newest prompt stands open, the older
// ones are one line each (ui/PromptCard). Pressing one opens it instead.
// A card that holds focus or a typed roll is left open.
// While a stat block or the dock's sheet is held in front (opened over the
// cards, or typed in as one arrived), every card is one line.
// ============================================

import { createContext, useId, useLayoutEffect, useState, type RefObject } from 'react';
import { create } from 'zustand';
import { stackMoved } from './stackSettle';

/** True inside a table notice (TableNotice): only a card there folds. */
export const InTableNotice = createContext(false);

/** What stands in front of the waiting cards (`data-holds` on its element). */
export type Held = 'block' | 'sheet' | null;

interface Order { ids: string[]; pressed: string | null; held: Held }
const useOrder = create<Order>(() => ({ ids: [], pressed: null, held: null }));
// A card that comes, goes or unfolds moves the others (stackSettle).
useOrder.subscribe(stackMoved);

export const useHeld = () => useOrder((s) => s.held);
export const holdNotices = (held: Held) => useOrder.setState({ held });

const typed = (el: Element) => [...el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox]):not([type=radio]), textarea')].some((field) => field.value !== '');

/** Focus inside the card, or something typed in it. */
export const holdsAnswer = (card: Element): boolean => card.contains(document.activeElement) || typed(card);

/**
 * The `data-holds` element somebody is typing in: a focused field, or a figure
 * typed into a stat block, which folding would lose (a sheet keeps its own).
 */
export function typingIn(): HTMLElement | null {
  const field = document.activeElement?.closest('input:not([type=checkbox]):not([type=radio]), textarea, select');
  return field?.closest<HTMLElement>('[data-holds]')
    ?? [...document.querySelectorAll<HTMLElement>('[data-holds="block"]')].find(typed)
    ?? null;
}

/** Whether `card` is drawn as its one line, and what opens it. */
export function useNoticeFold(inNotice: boolean, card: RefObject<HTMLElement | null>) {
  const id = useId();
  useLayoutEffect(() => {
    if (!inNotice) return;
    // A new question opens, whatever was pressed open before it.
    useOrder.setState((s) => ({ ids: [...s.ids, id], pressed: null }));
    return () => useOrder.setState((s) => ({ ids: s.ids.filter((x) => x !== id), pressed: s.pressed === id ? null : s.pressed }));
  }, [inNotice, id]);
  const newest = useOrder((s) => s.ids[s.ids.length - 1]);
  const open = useOrder((s) => s.pressed ?? s.ids[s.ids.length - 1]);
  const held = useHeld();
  const [folded, setFolded] = useState(false);
  useLayoutEffect(() => {
    setFolded(inNotice && open !== undefined && (held !== null || open !== id) && !(card.current && holdsAnswer(card.current)));
  }, [inNotice, open, newest, held, id, card]);
  return { folded, unfold: () => useOrder.setState({ pressed: id, held: null }) };
}
