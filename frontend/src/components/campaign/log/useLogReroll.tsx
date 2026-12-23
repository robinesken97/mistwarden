// Added for Mistwarden on 2026-12-23.
// The reroll under the log's newest roll of mine (sketch leiste-neu): what LogList's `under` takes. Slice C passes useLogStream's rolls.

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useInspirationReroll } from '@/hooks/useInspirationReroll';
import { LOG_BUTTON } from './Said';
import { CAP } from './parts';

export function RerollButton({ disabled, onClick }: { disabled?: boolean; onClick?: () => void }) {
  return (
    <button type="button" className={LOG_BUTTON} disabled={disabled} onClick={onClick}>
      <Sparkles aria-hidden="true" size={16} strokeWidth={1.6} absoluteStrokeWidth />
      <span className={CAP}>Reroll with Inspiration</span>
    </button>
  );
}

type Options = Pick<Parameters<typeof useInspirationReroll>[0], 'rolls' | 'user' | 'campaign' | 'socket' | 'off'>;

/** `under` keeps its identity until the button or its error changes. A roll's entry is keyed by the roll's id. */
export function useLogReroll(options: Options) {
  // Kept with the entry the press was made under, so that it still stands there once the button has gone.
  const [error, setError] = useState<{ under: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pressed = useRef('');
  const { rollId, reroll } = useInspirationReroll({
    ...options,
    setError: (text) => setError(text === null ? null : { under: pressed.current, text }),
    setIsRolling: setBusy,
    clearPendingRoll: () => setBusy(false),
  });
  const latest = useRef(reroll);
  useLayoutEffect(() => { latest.current = reroll; });

  // shortcut: not dimmed during the server's flood cooldown (the foot's); a press then is refused and gives the inspiration back.
  return useCallback((entryKey: string) => {
    const offered = entryKey === rollId;
    const failed = error?.under === entryKey ? error.text : null;
    if (!offered && !failed) return null;
    return (
      <div className="flex w-full flex-col items-center gap-2 pt-2">
        {offered && <RerollButton disabled={busy} onClick={() => { pressed.current = entryKey; void latest.current(); }} />}
        {failed && <p role="alert" className="text-center text-sm leading-5 text-danger-ink">{failed}</p>}
      </div>
    );
  }, [rollId, busy, error]);
}
