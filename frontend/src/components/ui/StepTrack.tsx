// Added for Mistwarden on 2026-12-25.
/**
 * The one step display of a flow with steps: a segment per step over the free width, the open step's name and number on
 * top (sketch nacht/skizzen/bauen/quelle/schritte.js). A step already done is a button that goes back to it, where the flow can jump back (onBack).
 */
import { cn } from '@/utils/cn';

const BAR = "relative h-11 after:absolute after:inset-x-0.5 after:bottom-2 after:h-1.5 after:rounded-[3px] after:content-['']";

export default function StepTrack({ labels, name, current, onBack, disabled, className }: {
  labels: string[];
  /** Shown before the number in place of the open step's label (a tour's own name). */
  name?: string;
  /** Index of the open step; every step before it is done. */
  current: number;
  onBack?: (index: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={`Step ${current + 1} of ${labels.length}`} className={cn('relative -mx-0.5 grid h-11 min-w-0 auto-cols-fr grid-flow-col', className)}>
      {labels.map((label, i) => i < current && onBack
        ? <button key={label} type="button" disabled={disabled} aria-label={`Back to ${label}`} title={`${label}.`} onClick={() => onBack(i)} className={cn(BAR, 'cursor-pointer rounded-sm after:bg-brand/45 hover:after:bg-brand/75 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default')} />
        : <span key={label} aria-hidden="true" className={cn(BAR, i === current ? 'after:bg-brand' : i < current ? 'after:bg-brand/45' : 'after:bg-fill-on')} />)}
      <p className="hint pointer-events-none absolute inset-x-0 top-2 text-center text-sm whitespace-nowrap text-ink-muted">
        <span className="font-semibold text-ink">{name ?? labels[current]}</span>
        <span className="ml-1.5">{current + 1} of {labels.length}</span>
      </p>
    </div>
  );
}
