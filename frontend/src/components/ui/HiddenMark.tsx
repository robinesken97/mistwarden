import { EyeOff } from 'lucide-react';

/** "Hidden", the same everywhere: the eye-off symbol and the word in muted ink, never a pill. */
export function HiddenMark() {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap text-ink-muted">
      <EyeOff className="-my-1 size-4.5 shrink-0" aria-hidden="true" />
      <span className="[text-box:trim-both_cap_alphabetic]">Hidden</span>
    </span>
  );
}
