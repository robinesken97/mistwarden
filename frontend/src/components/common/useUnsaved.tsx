// ============================================
// useUnsaved: one answer for every window that holds typed text
//
// Cancel, the X, Escape, the browser's Back, a reload and the page's own ways out all ask the same question while `changed`
// (useLeaveGuard holds the last three). Put `dialog` inside the window's Modal and give its ways out `close`.
// A window that has saved goes on calling its own onClose, which asks nothing.
// ============================================

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { UnsavedDialog } from './ConfirmDialog';

type Words = Omit<ComponentProps<typeof UnsavedDialog>, 'isOpen' | 'onConfirm' | 'onCancel'>;

/** What is written in, rich text too. */
const TYPED_IN = 'input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]';

export function useUnsaved(
  /** Something would be lost. A window that stays mounted while closed adds its `isOpen`. */
  changed: boolean,
  /** Close the window, its text with it. */
  discard: () => void,
  /** `busy`: a save runs, so every way out waits. */
  { busy = false, ...words }: Words & { busy?: boolean } = {},
) {
  /** What a yes does; null while nothing is asked. */
  const [asking, setAsking] = useState<(() => void) | null>(null);
  const leaving = useRef<((leave: boolean) => void) | null>(null);

  /** The field typed in last: Keep editing goes back to it, not to the Cancel that asked. */
  const field = useRef<HTMLElement | null>(null);
  const keeping = useRef(false);
  useEffect(() => {
    if (!changed) return undefined;
    const note = () => { if (document.activeElement?.matches(TYPED_IN)) field.current = document.activeElement as HTMLElement; };
    note();
    document.addEventListener('focusin', note);
    return () => document.removeEventListener('focusin', note);
  }, [changed]);
  // After the question's focus trap has given the focus back to what it was opened from.
  useEffect(() => {
    if (asking || !keeping.current) return;
    keeping.current = false;
    if (field.current?.isConnected) field.current.focus();
  }, [asking]);

  const ask = (then: () => void) => {
    if (busy) return;
    if (changed) setAsking(() => then);
    else then();
  };

  useLeaveGuard(changed, () => new Promise<boolean>((resolve) => {
    if (busy) { resolve(false); return; }
    leaving.current = resolve;
    setAsking(() => discard);
  }), { holdBack: true });

  const answer = (leave: boolean) => {
    const then = asking;
    keeping.current = !leave;
    setAsking(null);
    const fromPage = leaving.current;
    leaving.current = null;
    fromPage?.(leave);
    if (!leave || !then) return;
    // The guard hears the yes before the window goes: once it is gone nothing would leave the page.
    if (fromPage) queueMicrotask(then);
    else then();
  };

  return {
    /** The window's way out: asks first while something would be lost. */
    close: () => ask(discard),
    /** Another way out of the text, such as only its editing. */
    ask,
    asking: asking !== null,
    dialog: <UnsavedDialog {...words} isOpen={asking !== null} onConfirm={() => answer(true)} onCancel={() => answer(false)} />,
  };
}
