// Added for Mistwarden on 2026-12-25.
/** A row whose name starts an action instead of opening it: holding it, a right click or Shift+Enter opens the details. */

import { type KeyboardEvent, type MouseEvent } from 'react';
import { useLongPress } from '@/hooks/useLongPress';

export function useHoldToOpen(toggle: () => void, active: boolean) {
  const hold = useLongPress(toggle, { within: 'button[aria-expanded]' });
  const onContextMenu = (e: MouseEvent) => {
    if (hold.takeContextMenu(e) || !(e.target as Element).closest('button[aria-expanded]')) return;
    e.preventDefault();
    toggle();
  };
  // A Mac has no key for the context menu.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !e.shiftKey || !(e.target as Element).closest('button[aria-expanded]')) return;
    e.preventDefault();
    toggle();
  };
  return active
    ? { onPointerDown: hold.onPointerDown, onPointerMove: hold.onPointerMove, onPointerUp: hold.onPointerUp, onPointerCancel: hold.onPointerCancel, onContextMenu, onKeyDown }
    : {};
}
