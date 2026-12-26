// The one box a file is dropped on or chosen from. On touch nothing is dropped, so it only says to choose.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { useCoarsePointer } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';

interface DropZoneProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  dragging?: boolean;
  /** The chosen file's name, in place of the invitation. */
  chosen?: string;
  note: ReactNode;
}

export default function DropZone({ dragging, chosen, note, className, ...props }: DropZoneProps) {
  const touch = useCoarsePointer();
  return (
    <button
      type="button"
      className={cn(
        'flex w-full flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
        dragging ? 'border-brand bg-fill' : 'border-ink/35 hover:border-ink/60',
        className,
      )}
      {...props}
    >
      <Upload className="size-8 text-ink-muted" aria-hidden="true" />
      <span className="flex flex-col gap-1">
        <span className="font-semibold text-ink [overflow-wrap:anywhere]">{chosen ?? (touch ? 'Choose a file' : 'Drop a file here or choose one')}</span>
        <span className="text-ink-muted">{note}</span>
      </span>
    </button>
  );
}
