// Added for Mistwarden on 2026-12-25.
// A password field with its eye, for the profile page and the two-factor forms.

import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/utils/cn';
import { FIELD } from '@/components/ui/SettingsBlocks';

/** `what` names the eye: "Show current password". */
export default function PasswordInput({ what, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { what: string }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative">
      <input {...props} type={shown ? 'text' : 'password'} className={cn('input-field', FIELD, 'pr-11', className)} />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        className="touch-target absolute top-1/2 right-0 inline-flex -translate-y-1/2 items-center justify-center px-3 text-ink-muted hover:text-ink"
        aria-label={`${shown ? 'Hide' : 'Show'} ${what}`}
      >
        <Icon className="size-4.5" aria-hidden="true" />
      </button>
    </div>
  );
}
