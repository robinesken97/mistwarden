// Added for Mistwarden on 2026-12-20.
// Three looks of the choice picker's hint lines under review (/dev/choices?hint=a|b|c, dev builds only); the app's own stays the line
// under the search field until Robin has chosen. In each the refusal stands where the hint does, and the list never moves for a new text.
//   a  the count as marks, the words beside them, left in the filter's row
//   b  the count right over Done, the note beside it only where it says something new
//   c  one quiet row with an icon, on the darker well

import { ArrowLeftRight, CircleAlert, CircleCheck, ListChecks } from 'lucide-react';
import { cn } from '@/utils/cn';
import { Hint } from '@/components/ui/Block';
import { chosenLine, hintLine, type HintLook, type PickerHint } from '@/components/character-sheets/fifth-edition/components/ChoicePicker';

/** The app's own hint (Hint: 14/20, capitals trimmed), so every look sets its words exactly as the line under the search field does. */
function Words({ h, text, className }: { h: PickerHint; text: string; className?: string }) {
  return <Hint id={h.id} role={h.problem ? 'alert' : undefined} className={cn('lining-nums', h.problem && 'text-danger-ink!', className)}>{text}</Hint>;
}

const marks: HintLook = (h) => ({
  lead: (
    <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
      <span role="img" aria-label={chosenLine(h)} className="flex shrink-0 gap-1.5">
        {Array.from({ length: Math.max(h.count, h.picked) }, (_, i) => <span key={i} className={cn('size-2.5 rounded-full border-2', i >= h.count ? 'border-danger-ink bg-danger-ink' : i < h.picked ? 'border-brand-ink bg-brand-ink' : 'border-ink-muted')} />)}
      </span>
      <Words h={h} text={h.problem ?? h.note ?? chosenLine(h)} className="min-w-0 flex-1" />
      {h.button && <div className="shrink-0">{h.button}</div>}
    </div>
  ),
  foot: null,
});

const footer: HintLook = (h) => ({
  // The button fills its row (a lone button at the left left half the row empty).
  summary: h.button && <div className="flex [&>*]:flex-1">{h.button}</div>,
  foot: (
    <div className="mt-3 flex shrink-0 items-end gap-3">
      <Words h={h} text={h.problem ?? h.note ?? ''} className="min-w-0 flex-1" />
      {!h.problem && <Hint className="shrink-0 font-semibold text-ink! lining-nums">{chosenLine(h)}</Hint>}
    </div>
  ),
});

const row: HintLook = (h) => {
  const Icon = h.problem ? CircleAlert : h.swapping ? ArrowLeftRight : h.picked >= h.count ? CircleCheck : ListChecks;
  return {
    summary: (
      <div className="flex min-h-15 items-center gap-3 rounded-xl bg-canvas px-3 py-2 max-sm:min-h-19">
        <Icon className={cn('size-5 shrink-0', h.problem ? 'text-danger-ink' : 'text-brand-ink')} aria-hidden="true" />
        <Words h={h} text={h.problem ?? hintLine(h)} className="min-w-0 flex-1" />
        {h.button && <div className="shrink-0">{h.button}</div>}
      </div>
    ),
    foot: null,
  };
};

export const HINT_LOOKS: Record<string, HintLook> = { a: marks, b: footer, c: row };
