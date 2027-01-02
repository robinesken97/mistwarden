// ============================================
// useUnsaved: one answer for every window that holds typed text
//
// Cancel, the X, Escape, the browser's Back, a reload and the page's own ways out all ask the same question while `changed`
// (useLeaveGuard holds the last three). Put `dialog` inside the window's Modal and give its ways out `close`.
// A window that has saved goes on calling its own onClose, which asks nothing.
// ============================================

import { useRef, useState, type ComponentProps } from 'react';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { UnsavedDialog } from './ConfirmDialog';

type Words = Omit<ComponentProps<typeof UnsavedDialog>, 'isOpen' | 'onConfirm' | 'onCancel'>;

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
