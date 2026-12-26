// The hit points of the Party roster and the token editor: one framed control,
// [ − | 12 +5 / 12 | + ], the middle a field to type the hit points over. The figure's order is the approved one,
// "38 +5 / 44" (the owner 20.12.): the temporary points in the info blue straight after the current ones.

import { useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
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
   * Given, Damage, Heal and Set stand under the field, and only they apply a typed number: neither Enter nor leaving the field does,
   * since a bare "8" could mean any of the three. Not given, the field commits on Enter and on leaving it, as for a token, whose
   * damage has a type and its resistances in `HitPointsControl` right under it.
   */
  onAmount?: (amount: number) => void;
  className?: string;
}

const STEP =
  'touch-target flex shrink-0 items-center justify-center text-ink transition-colors ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/**
 * Without `onAmount`: Enter or leaving the field sets the typed number (0 to the maximum),
 * Escape keeps the hit points. Only a whole number: a phone's number pad has
 * no minus key, so − and + beside it do the steps. While the field has the
 * focus, an update from the table does not overwrite what is typed.
 */
export default function HpStepper({ current, max, temp, label, onSet, onStep, onAmount, className }: HpStepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const keep = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const typed = draft ?? '';
  // With the buttons, a typed number stands alone in the field: "8 / 31" would read as the new hit points.
  const alone = Boolean(onAmount) && typed !== '';
  const number = typed === '' ? null : Number.parseInt(typed, 10);
  const set = () => { if (number !== null && Math.min(max, number) !== current) onSet(Math.min(max, number)); };
  const leave = () => {
    // With the buttons a number waits in the field until one of them is pressed.
    if (onAmount && !keep.current && typed !== '') return;
    setDraft(null);
    if (!onAmount && !keep.current) set();
    keep.current = false;
  };
  const apply = (how: () => void) => () => { how(); setDraft(document.activeElement === field.current ? '' : null); };
  // With the buttons a press beside the field leaves the focus, and a finger's keyboard, where it is.
  const hold = onAmount ? { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() } : {};
  const shown = draft ?? String(current);
  const stepper = (
    <div
      className={cn(
        'flex h-9 pointer-coarse:h-11 w-full min-w-0 items-stretch overflow-hidden rounded-[10px] border border-ink/15 bg-ink/5',
        'transition-colors focus-within:border-brand',
        className,
      )}
    >
      <button type="button" onClick={() => onStep(-1)} title="−1 HP" aria-label={`One hit point less for ${label}`} {...hold}
        className={cn(STEP, 'w-11 border-r border-hairline hover:bg-danger/10 hover:text-danger-ink')}>
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <label className={'flex min-w-0 flex-1 cursor-text items-center justify-center gap-1 text-sm tabular-nums whitespace-nowrap'}>
        <input
          ref={field}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="done"
          aria-label={`Hit points of ${label}, out of ${max}`}
          value={shown}
          // Empty on focus, the current value as placeholder: WebKit puts a tap's caret inside a selected value.
          placeholder={String(current)}
          onFocus={() => setDraft((held) => (onAmount ? held : null) ?? '')}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
          onBlur={leave}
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
      <button type="button" onClick={() => onStep(1)} title="+1 HP" aria-label={`One hit point more for ${label}`} {...hold}
        className={cn(STEP, 'w-11 border-l border-hairline hover:bg-success/10 hover:text-success-ink')}>
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
  if (!onAmount) return stepper;
  const BUTTONS: Array<[string, boolean, () => void]> = [
    ['Damage', !number, () => onAmount(-number!)],
    ['Heal', !number, () => onAmount(number!)],
    ['Set', number === null || Math.min(max, number) === current, set],
  ];
  return (
    <div className="flex flex-col gap-2">
      {stepper}
      <div className="grid grid-cols-3 gap-2">
        {BUTTONS.map(([word, off, how]) => (
          <Button key={word} type="button" variant="soft" disabled={off} className="px-0" onClick={apply(how)} {...hold} aria-label={`${word} ${typed ? `${typed}, ` : ''}${label}`}>
            {word}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** The hit points as a row's figure: "38 / 44" with the current ones strong, the temporary ones in the info blue under it (sketch tisch-panels/1-party). Read by a screen reader as one sentence. */
export function HpFigure({ hp, className }: { hp: { current: number; max: number; temp: number }; className?: string }) {
  return (
    <span
      role="img"
      aria-label={`Hit points ${hp.current}${hp.temp > 0 ? `, ${hp.temp} temporary` : ''}, of ${hp.max}`}
      className={cn('flex flex-col items-center gap-2 whitespace-nowrap', className)}
    >
      <span className="flex items-baseline gap-1">
        <span className="text-2xl/6 font-bold text-ink [text-box:trim-both_cap_alphabetic]">{hp.current}</span>
        <span className="text-base/5 font-medium text-ink-muted [text-box:trim-both_cap_alphabetic]">/ {hp.max}</span>
      </span>
      {hp.temp > 0 && <span className="text-base/5 font-bold text-info-ink [text-box:trim-both_cap_alphabetic]">+{hp.temp}</span>}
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
