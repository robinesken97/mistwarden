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

/** The pickers' roll mode select: its chevron's ink ends where the rows' switches do. */
export const MODE_SELECT = 'w-auto -mr-[calc(.5rem+var(--chevron-ink-in,0px))]';

/**
 * A roll's row; in the compact layout's sheet, 44 px tall or more. Its hover fill is drawn inside it, so that it stays 8 px
 * clear of the group head over the first row.
 */
export const rollRow = (compact: boolean) =>
  `w-full flex items-center gap-2 px-4 py-1.5 text-base text-ink text-left relative isolate after:absolute after:inset-x-2 after:-z-10 after:rounded-lg after:transition-colors hover:after:bg-fill ${compact ? 'min-h-11 after:inset-y-2' : 'after:inset-y-[.3125rem]'}`;

/** The rows of one group: a hairline between each two, on the text's lines. */
export const ROLL_ROWS = '[&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:inset-x-4 [&>*+*]:before:top-0 [&>*+*]:before:border-t [&>*+*]:before:border-hairline';

/** The sections over the footer: their last 16 px fade out and count to the 28 px over its head. */
/** Under the Roll mode select, whose 44 px leave their own air: the first group head stands 28 px of ink under its words. */
export const AFTER_MODE = '[&>:first-child]:[--sub-above:1.125rem] [&>:first-child>:not(:first-child)]:[--sub-above:0rem]';
export const PICKER_SCROLL = 'flex-1 min-h-0 overflow-y-auto pb-4 scroll-pb-4 [mask-image:linear-gradient(black_calc(100%_-_1rem),transparent)]';

/**
 * A free-form roll, pinned below whatever list a picker is showing.
 *
 * Not everything a table rolls comes off a sheet or a stat block: a falling
 * rock, a GM's improvised save, a homebrew effect. The creature picker had
 * this and the character picker did not, so a player's only route was the
 * dice panel on another tab — which files the roll under their own name
 * rather than their character's.
 */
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

  // A group of its own, on the text line of the sections above (px-4), its parts 12 px apart. The line over it ends the list,
  // so that no group head scrolled out of the list stands on this one.
  return (
    <div className="fields-mid flex shrink-0 flex-col gap-3 border-t border-hairline px-4 pb-4">
      <BlockHeader as="div" tone="sub" className="[--sub-above:.75rem] [--sub-has:.75rem]">Custom roll</BlockHeader>
      {/* One low row, so that it stays pinned and leaves the list its room on a phone. */}
      <div className="flex items-end gap-u8">
        <Field label="Dice" className="min-w-0 flex-1">
          {(control) => (
            <Input
              {...control}
              type="text"
              value={expression}
              onChange={(e) => { setExpression(e.target.value); setError(null); }}
              onKeyDown={onEnter}
              placeholder="e.g. 2d6+3"
              className="h-11 px-1 text-center font-mono text-base placeholder:font-sans"
            />
          )}
        </Field>
        <Field label="Label" className="min-w-0 flex-1">
          {(control) => <Input {...control} type="text" value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter} placeholder="Optional" className="h-11 px-1 text-center text-base" />}
        </Field>
        <Button type="button" variant="soft" icon={Plus} onClick={submit} title="Roll" className="shrink-0">
          Roll
        </Button>
      </div>
      {error && <div className="text-sm leading-5 text-danger-ink">{error}</div>}
    </div>
  );
}
