// Added for Mistwarden on 2026-12-23.
// ============================================
// The table's notices by arrival: the newest prompt stands open, the older
// ones are one line each (ui/PromptCard). Pressing one opens it instead.
// A card that holds focus or a typed roll is left open.
// ============================================

import { createContext, useId, useLayoutEffect, useState, type RefObject } from 'react';
import { create } from 'zustand';
import { stackMoved } from './stackSettle';

/** True inside a table notice (TableNotice): only a card there folds. */
export const InTableNotice = createContext(false);

interface Order { ids: string[]; pressed: string | null }
const useOrder = create<Order>(() => ({ ids: [], pressed: null }));
// A card that comes, goes or unfolds moves the others (stackSettle).
useOrder.subscribe(stackMoved);

/** Focus inside the card, or something typed in it. */
export function holdsAnswer(card: Element): boolean {
  return card.contains(document.activeElement)
    || [...card.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox]):not([type=radio]), textarea')].some((field) => field.value !== '');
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
  const [folded, setFolded] = useState(false);
  useLayoutEffect(() => {
    setFolded(inNotice && open !== undefined && open !== id && !(card.current && holdsAnswer(card.current)));
  }, [inNotice, open, newest, id, card]);
  return { folded, unfold: () => useOrder.setState({ pressed: id }) };
}
