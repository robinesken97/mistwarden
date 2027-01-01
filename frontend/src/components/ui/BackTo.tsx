// Added for Mistwarden on 2027-01-01.
/** The way back from a value changed by hand: the circle arrow and "Back to" with the value it brings. Shown by its caller only while the value differs. */

import { RotateCcw } from 'lucide-react';
import Button from './Button';
import { cn } from '@/utils/cn';

export default function BackTo({ to, onClick, label, className }: {
  /** The value as the field shows it. */
  to: string | number;
  onClick: () => void;
  /** What it is the value of, heard after it, where several stand on one screen. */
  label?: string;
  className?: string;
}) {
  return (
    <Button type="button" variant="soft" icon={RotateCcw} onClick={onClick} aria-label={label && `Back to ${to}, ${label}`}
      // A long name wraps inside the button: it is as wide as its field at most.
      className={cn('h-auto! min-h-11 max-w-full self-center px-3! text-left py-2 whitespace-normal! [&>svg]:shrink-0', className)}>
      {`Back to ${to}`}
    </Button>
  );
}
