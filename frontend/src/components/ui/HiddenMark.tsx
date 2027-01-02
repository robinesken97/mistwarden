import { EyeOff } from 'lucide-react';
import { cn } from '@/utils/cn';
import { ICON_ON_CAPS_18 } from './AbilityWord';

/** "Hidden", the same everywhere: the eye-off symbol and the word in muted ink, never a pill. */
export function HiddenMark({ words = 'Hidden' }: { /** From whom, where the place does not say it. */ words?: string }) {
  // The symbol stands inline, so the mark also holds as a part of a row's second line (whose parts are blocks).
  return (
    <span className={cn('text-sm whitespace-nowrap text-ink-muted [text-box:trim-both_cap_alphabetic]', words !== 'Hidden' && 'max-sm:whitespace-normal')}>
      <EyeOff className={cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18)} aria-hidden="true" />{words}
    </span>
  );
}
