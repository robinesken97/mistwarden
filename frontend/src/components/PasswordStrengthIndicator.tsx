// ============================================
// Password Strength Indicator Component
// Visual feedback for password strength
// Shows color-coded strength level with progress bar
// The sign-up page and the setup wizard both show it
// ============================================

import type { PasswordStrength } from '@/utils/validation';
import { Hint } from '@/components/ui/Block';

interface PasswordStrengthIndicatorProps {
  password: string;
  strength: PasswordStrength | null;
  /** For a password field whose aria-describedby names the indicator. */
  id?: string;
  /** Announce each change of strength to a screen reader. */
  'aria-live'?: 'polite';
}

export default function PasswordStrengthIndicator({
  password,
  strength,
  id,
  'aria-live': ariaLive,
}: PasswordStrengthIndicatorProps) {
  if (!password || !strength) {
    return null;
  }

  const tone = strength.color === 'green' ? ['text-success-ink', 'bg-success'] : strength.color === 'yellow' ? ['text-warning-ink', 'bg-warning'] : ['text-danger-ink', 'bg-danger'];
  return (
    <div id={id} className="flex flex-col gap-3" aria-live={ariaLive}>
      <Hint>
        Password strength: <b className={tone[0]}>{strength.label}</b>.
      </Hint>
      <div className="h-1 w-full rounded-full bg-fill-on">
        <div className={`h-1 rounded-full transition-all ${tone[1]}`} style={{ width: `${strength.percent}%` }}></div>
      </div>
    </div>
  );
}
