// Added for Mistwarden on 2027-01-02.
import { BookOpen, Check } from 'lucide-react';
import { cn } from '@/utils/cn';

const RING = 'group/ring -my-0.5 grid size-11 place-items-center rounded-lg outline-hidden focus-visible:outline-2 focus-visible:outline-brand';

/** A ring that chooses; `book`: the wizard's first one. */
export function ChoiceRing({ label, on, book, onChange }: { label: string; on: boolean; book?: boolean; onChange: () => void }) {
  const Glyph = book ? BookOpen : Check;
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} title={label} onClick={onChange} className={RING}>
      <span className={cn('grid size-6 place-items-center rounded-full border-[1.5px]', on ? 'border-accent bg-accent text-accent-text' : 'border-ink/40 group-hover/ring:border-brand-ink', book && !on && 'text-ink-muted')}>
        {(on || book) && <Glyph className="size-3.5" strokeWidth={book ? 2.25 : 3} aria-hidden="true" />}
      </span>
    </button>
  );
}
