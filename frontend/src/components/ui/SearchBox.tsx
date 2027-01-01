// The app's one search field: a magnifier, 8 px of ink to the words (in rem, as the symbol grows from 1920 px on), and an
// X once something is typed.

import { startTransition, useOptimistic, useRef, type InputHTMLAttributes } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { cn } from '@/utils/cn';

interface SearchBoxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  /** On a page: the black well of every field. */
  well?: boolean;
  /** Enter acts on what is typed or listed: the list follows before the next key, not behind it. */
  sync?: boolean;
}

/** The letter stands at once; the list it filters follows in a transition, so a long one never holds the next key up. */
export function SearchBox({ value, onChange, well = false, sync = false, ...props }: SearchBoxProps) {
  const [typed, setTyped] = useOptimistic(value);
  const text = sync ? value : typed;
  const input = useRef<HTMLInputElement>(null);
  const change = (next: string) => {
    if (sync) onChange(next);
    else startTransition(() => { setTyped(next); onChange(next); });
  };
  return (
    <div className={cn('relative min-w-0 flex-1 rounded-ui', !well && 'bg-fill')}>
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-ink-muted" aria-hidden="true" />
      <Input ref={input} type="search" {...props} value={text} onChange={(e) => change(e.target.value)} className={cn('h-11 border-transparent pl-[2.15625rem] text-base [&::-webkit-search-cancel-button]:hidden', !well && 'bg-transparent', text && 'pr-11')} />
      {/* Always there: an element that comes or goes (or is disabled) makes the browser work out the styles of every row of the list again (index.css :has). */}
      <button type="button" aria-label="Clear the search" hidden={!text || props.disabled} onClick={() => { change(''); input.current?.focus(); }} className="absolute right-0 top-0 grid size-11 place-items-center rounded-[10px] text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
