import { useState, KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { BlockHeader } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';

interface CustomRollFooterProps {
  /**
   * Called with a validated expression and the label to file the roll under.
   *
   * The caller decides *who* the roll is for — a token's name, a character's —
   * so this stays the same control in both pickers.
   */
  onRoll: (expression: string, purpose: string) => void;
}

/**
 * A free-form roll, pinned below whatever list a picker is showing.
 *
 * Not everything a table rolls comes off a sheet or a stat block: a falling
 * rock, a GM's improvised save, a homebrew effect. The creature picker had
 * this and the character picker did not, so a player's only route was the
 * dice panel on another tab — which files the roll under their own name
 * rather than their character's.
 */
/** The sections over the footer: their last 16 px fade out and count to the 28 px over its head. */
/** The pickers' roll mode select: its chevron's ink ends where the rows' switches do. */
export const MODE_SELECT = 'w-auto -mr-[calc(.5rem+var(--chevron-ink-in,0px))]';

export const PICKER_SCROLL = 'flex-1 min-h-0 overflow-y-auto pb-4 scroll-pb-4 [mask-image:linear-gradient(black_calc(100%_-_1rem),transparent)] [@media(max-height:1000px)]:flex-none [@media(max-height:1000px)]:overflow-visible [@media(max-height:1000px)]:[mask-image:none]';

/** Holds the list and the footer: in a low window they scroll as one, since a pinned footer would leave the list half a group head. */
export const PICKER_BODY = 'flex min-h-0 flex-1 flex-col [@media(max-height:1000px)]:overflow-y-auto [@media(max-height:1000px)]:[mask-image:linear-gradient(black_calc(100%_-_1rem),transparent)]';

export default function CustomRollFooter({ onRoll }: CustomRollFooterProps) {
  const [expression, setExpression] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const expr = expression.trim();
    if (!expr) { setError('Enter a dice expression'); return; }
    const problem = diceExpressionProblem(expr);
    if (problem) { setError(problem); return; }
    onRoll(expr, label.trim() || 'Custom Roll');
  };

  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    // Enter while an input method is composing confirms the candidate.
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit();
  };

  // A group of its own, on the text line of the sections above (px-4), its parts 12 px apart. No line of its own over the head:
  // the sections fade out above it (PICKER_SCROLL).
  return (
    <div className="fields-mid flex shrink-0 flex-col gap-3 px-4 pb-4">
      <BlockHeader as="div" tone="sub" className="[--sub-above:1rem] [--sub-has:.75rem]">Custom roll</BlockHeader>
      <Field label="Dice">
        {(control) => (
          <div className="flex gap-u8">
            <Input
              {...control}
              type="text"
              value={expression}
              onChange={(e) => { setExpression(e.target.value); setError(null); }}
              onKeyDown={onEnter}
              placeholder="e.g. 2d6+3"
              className="h-11 min-w-0 flex-1 px-3 text-center font-mono text-base"
            />
            <Button type="button" variant="soft" icon={Plus} onClick={submit} title="Roll" className="shrink-0">
              Roll
            </Button>
          </div>
        )}
      </Field>
      <Field label="Label" className="mt-3">
        {(control) => <Input {...control} type="text" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter} placeholder="Optional" className="h-11 px-3 text-center text-base" />}
      </Field>
      {error && <div className="text-sm leading-5 text-danger-ink">{error}</div>}
    </div>
  );
}
