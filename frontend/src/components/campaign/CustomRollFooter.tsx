import { useState, KeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { BlockHeader } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

interface CustomRollFooterProps {
  /**
   * Called with a validated expression and the label to file the roll under.
   *
   * The caller decides *who* the roll is for — a token's name, a character's —
   * so this stays the same control in both pickers.
   */
  onRoll: (expression: string, purpose: string) => void;
  /** Kept for the pickers that pass it: the boxes and Roll are 44 px tall on every layout now. */
  compact?: boolean;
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

  // A block of its own under a hairline: 16 px of ink under the line, its parts 12 px apart (ui rules, Tokens).
  return (
    <div className="shrink-0 border-t border-ink/12 px-4 py-4 flex flex-col gap-3">
      <BlockHeader as="div" tone="sub">Custom roll</BlockHeader>
      <div className="flex gap-u8">
        <Input
          type="text"
          value={expression}
          onChange={(e) => { setExpression(e.target.value); setError(null); }}
          onKeyDown={onEnter}
          placeholder="e.g. 2d6+3"
          className="h-11 min-w-0 flex-1 px-3 font-mono text-base"
        />
        <Button type="button" variant="soft" icon={Plus} onClick={submit} title="Roll" className="shrink-0">
          Roll
        </Button>
      </div>
      <Input
        type="text"
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={onEnter}
        placeholder="Label (optional, e.g. Fireball Damage)"
        className="h-11 px-3 text-base"
      />
      {error && <div className="text-sm leading-5 text-danger-ink">{error}</div>}
    </div>
  );
}
