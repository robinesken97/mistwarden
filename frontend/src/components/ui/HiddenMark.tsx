import { EyeOff } from 'lucide-react';
import { cn } from '@/utils/cn';
import { ICON_ON_CAPS_18, VALUE_WORD } from './AbilityWord';

/** "Hidden", the same everywhere: the eye-off symbol and the word in a value's look, never a pill. */
export function HiddenMark() {
  // The symbol stands inline, so the mark also holds as a part of a row's second line (whose parts are blocks).
  return (
    <span className={cn('text-sm whitespace-nowrap [text-box:trim-both_cap_alphabetic]', VALUE_WORD)}>
      <EyeOff className={cn('mr-1.5 inline-block size-4.5', ICON_ON_CAPS_18)} aria-hidden="true" />Hidden
    </span>
  );
}
