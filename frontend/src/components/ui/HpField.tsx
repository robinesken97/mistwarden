// The hit points of the Party roster and the token editor: one framed control,
// [ − | 12 +5 / 12 | + ], the middle a field to type the hit points over. The figure's order is the approved one,
// "38 +5 / 44" (the owner 20.12.): the temporary points in the info blue straight after the current ones.

import { useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/utils/cn';
import { hpBarSpans } from '@/utils/hpBar';
import { TEMP_HP_FILL } from '@/utils/tokenColours';

interface HpStepperProps {
  current: number;
  max: number;
  temp: number;
  /** Whose hit points: names the field and the buttons for a screen reader. */
  label: string;
  /** A typed number: what the hit points are. */
  onSet: (value: number) => void;
  /** −1 (damage) or +1 (healing). */
  onStep: (delta: -1 | 1) => void;
  /**
   * Any amount, signed: −8 is 8 damage, +5 is 5 healing (the server takes temporary points first and stops healing at the maximum).
   * Given, the field takes a sign ("-8", "−8", "+5"), and a number typed without one, then − or +, is that amount of damage or healing
   * instead of one step. Not given, the field is digits only and − and + step one point, as they do for a token, whose damage
   * has a type and its resistances in `HitPointsControl` right under it.
   */
  onAmount?: (amount: number) => void;
  className?: string;
}

const STEP =
  'touch-target flex shrink-0 items-center justify-center text-ink transition-colors ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/**
 * Enter or leaving the field sets the typed number (0 to the maximum),
 * Escape keeps the hit points. Only a whole number: a phone's number pad has
 * no minus key, so − and + beside it do the steps. While the field has the
 * focus, an update from the table does not overwrite what is typed.
 */
export default function HpStepper({ current, max, temp, label, onSet, onStep, onAmount, className }: HpStepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const keep = useRef(false);
  // A press on − or + has begun: the field's blur that comes first must not commit what is typed, the press applies it.
  const pressing = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const typed = draft ?? '';
  // With `onAmount`, typed text stands alone in the field: a typed "+5" would read as the temporary points beside it.
  const alone = Boolean(onAmount) && typed !== '';
  const signed = /^[+\-−]\d+$/.test(typed);
  /** The typed text as an amount (−8 damage, +5 healing), or null when it is no amount. */
  const amountOf = (sign: 1 | -1): number | null => {
    if (!onAmount || !/^[+\-−]?\d+$/.test(typed)) return null;
    const magnitude = Number.parseInt(typed.replace(/^[+\-−]/, ''), 10);
    const amount = signed ? (typed[0] === '+' ? magnitude : -magnitude) : sign * magnitude;
    return amount === 0 ? null : amount;
  };
  const commit = () => {
    if (pressing.current) return;
    setDraft(null);
    if (keep.current || draft === null || draft === '') { keep.current = false; return; }
    if (signed) {
      const amount = amountOf(1);
      if (amount !== null) onAmount?.(amount);
      return;
    }
    const value = Math.min(max, Math.max(0, Number.parseInt(draft, 10)));
    if (Number.isFinite(value) && value !== current) onSet(value);
  };
  const press = (sign: 1 | -1) => {
    pressing.current = false;
    if (!onAmount || typed === '') { onStep(sign === 1 ? 1 : -1); return; }
    // A number is typed: it is the amount, in the button's direction when it has no sign of its own. A lone sign or a 0 does nothing.
    setDraft(document.activeElement === field.current ? '' : null);
    const amount = amountOf(sign);
    if (amount !== null) onAmount(amount);
  };
  // With `onAmount` a press keeps the field's focus (no blur first), and holds the commit back as a finger's tap may blur anyway.
  const hold = onAmount ? {
    onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
    onPointerDown: () => { pressing.current = true; },
    // The click clears it; a press let go off the button has no click.
    onPointerUp: () => { setTimeout(() => { pressing.current = false; }, 500); },
    onPointerCancel: () => { pressing.current = false; },
  } : {};
  const shown = draft ?? String(current);
  return (
    <div
      className={cn(
        'flex h-9 pointer-coarse:h-11 w-full items-stretch overflow-hidden rounded-[10px] border border-ink/15 bg-ink/5',
        'transition-colors focus-within:border-brand',
        className,
      )}
    >
      <button type="button" onClick={() => press(-1)} title="−1 HP" aria-label={`One hit point less for ${label}`} {...hold}
        className={cn(STEP, 'w-11 border-r border-ink/15 hover:bg-danger/10 hover:text-danger-ink')}>
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <label title={onAmount ? '20 sets, -8 damages, +5 heals' : undefined} className={'flex min-w-0 flex-1 cursor-text items-center justify-center gap-1 text-sm tabular-nums whitespace-nowrap'}>
        <input
          ref={field}
          type="text"
          inputMode="numeric"
          pattern={onAmount ? '[+\\-−]?[0-9]*' : '[0-9]*'}
          enterKeyHint="done"
          aria-label={`Hit points of ${label}, out of ${max}${onAmount ? ': 20 sets, -8 damages, +5 heals' : ''}`}
          value={shown}
          // Empty on focus, the current value as placeholder: WebKit puts a tap's caret inside a selected value.
          placeholder={String(current)}
          onFocus={() => setDraft('')}
          onChange={(e) => {
            const sign = onAmount ? (/^\s*([+\-−])/.exec(e.target.value)?.[1] ?? '') : '';
            setDraft(sign + e.target.value.replace(/[^0-9]/g, '').slice(0, 5));
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') { keep.current = true; e.currentTarget.blur(); }
          }}
          style={{ width: `${Math.max(1, (shown || String(current)).length) + 0.5}ch` }}
          // 16 px on a finger's screen, so focusing it does not zoom the page.
          className="min-w-0 bg-transparent p-0 text-right font-semibold text-ink outline-none placeholder:text-ink-muted pointer-coarse:text-base"
        />
        {temp > 0 && !alone && <span className="text-info-ink">+{temp}</span>}
        {!alone && <span className="text-ink-muted">/ {max}</span>}
      </label>
      <button type="button" onClick={() => press(1)} title="+1 HP" aria-label={`One hit point more for ${label}`} {...hold}
        className={cn(STEP, 'w-11 border-l border-ink/15 hover:bg-success/10 hover:text-success-ink')}>
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The hit points as a figure, "38 +5 / 44": the current ones strong, the temporary ones in the info blue, the maximum muted; one line, never wrapped. Read by a screen reader as one sentence. */
export function HpFigure({ hp, className }: { hp: { current: number; max: number; temp: number }; className?: string }) {
  return (
    <span
      role="img"
      aria-label={`Hit points ${hp.current}${hp.temp > 0 ? `, ${hp.temp} temporary` : ''}, of ${hp.max}`}
      className={cn('whitespace-nowrap tabular-nums', className)}
    >
      <span className="font-semibold text-ink">{hp.current}</span>
      {hp.temp > 0 && <span className="text-info-ink"> +{hp.temp}</span>}
      <span className="text-ink-muted"> / {hp.max}</span>
    </span>
  );
}

/** The bar over it: one track, the hit points from the left in `fill`, the temporary ones straight after. */
export function HpBar({ hp, fill, className }: { hp: { current: number; max: number; temp: number }; fill: string; className?: string }) {
  const span = hpBarSpans(hp);
  return (
    <div className={cn('flex w-full overflow-hidden rounded-full bg-ink/25', className)} aria-hidden="true">
      <div className="h-full transition-all duration-200" style={{ width: `${span.hp * 100}%`, backgroundColor: fill }} />
      {span.temp > 0 && <div className="h-full transition-all duration-200" style={{ width: `${span.temp * 100}%`, backgroundColor: TEMP_HP_FILL }} />}
    </div>
  );
}
