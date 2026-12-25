// Added for Mistwarden on 2026-12-25.
/**
 * Real dice (useSheetView): where the sheet has to know what was rolled, it asks for the number in this window instead of
 * rolling. `total` stands in for useSheetActions' `askTotal`, `dice` for the foretold d20s. Cancel answers null, as a
 * refused roll does, so nothing is saved.
 */

import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Dices } from 'lucide-react';
import { Button, Input, Modal } from '@/components/ui';
import DiceTerm from '@/components/ui/DiceTerm';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';

interface Question {
  title: string;
  /** What to roll; none for the foretold d20s. */
  expression?: string;
  /** How many numbers are asked. */
  count: number;
  answer: (values: number[] | null) => void;
}

/** A total is any whole number, a d20's face 1 to 20. */
const read = (text: string, face: boolean): number | null => {
  if (!/^\d{1,3}$/.test(text)) return null;
  const n = Number(text);
  return !face || (n >= 1 && n <= 20) ? n : null;
};

export function useAskRoll() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [typed, setTyped] = useState<string[]>([]);
  const open = useRef<Question | null>(null);

  const ask = useCallback((next: Omit<Question, 'answer'>) => new Promise<number[] | null>((answer) => {
    // One window: a question still open is answered with nothing.
    open.current?.answer(null);
    open.current = { ...next, answer };
    setTyped(Array<string>(next.count).fill(''));
    setQuestion(open.current);
  }), []);
  const total = useCallback((expression: string, purpose: string) =>
    ask({ title: purpose || 'Your roll', expression, count: 1 }).then((values) => values?.[0] ?? null), [ask]);
  const dice = useCallback((count: number) => ask({ title: 'Foretold rolls', count }), [ask]);

  const close = (values: number[] | null) => {
    open.current?.answer(values);
    open.current = null;
    setQuestion(null);
  };
  const face = !question?.expression;
  const values = typed.map((text) => read(text, face));
  const complete = values.every((v) => v !== null);

  const dialog: ReactNode = question && (
    <Modal open onClose={() => close(null)} title={question.title} icon={Dices} size="sm" layer="overlay"
      footer={
        <>
          <Button type="button" variant="soft" onClick={() => close(null)}>Cancel</Button>
          <Button type="button" variant="soft-accent" disabled={!complete} onClick={() => close(values as number[])}>Done</Button>
        </>
      }>
      <form data-ask-roll="" onSubmit={(e) => { e.preventDefault(); if (complete) close(values as number[]); }} className="flex flex-col items-center gap-3 text-center">
        {question.expression
          ? <p className="text-base text-ink"><DiceTerm groups={[{ expression: question.expression }]} size={20} tap={false} /></p>
          : <p className="text-base text-ink">{question.count} d20</p>}
        <p className="text-sm text-ink-muted">{question.expression ? 'Roll your dice and type the total.' : 'Roll your dice and type each d20.'}</p>
        <div className="flex justify-center gap-2">
          {/* Not `autoFocus`: the window's focus trap would take the field for the opener and move the focus to the X a frame later. */}
          {typed.map((text, i) => (
            <Input key={i} data-autofocus={i === 0 || undefined} aria-label={question.expression ? 'Total rolled' : `d20 number ${i + 1}`} inputMode="numeric" autoComplete="off" maxLength={3}
              className={cn(NUMBER_BOX, 'w-20!')} value={text} onChange={(e) => setTyped((all) => all.map((t, at) => (at === i ? e.target.value.trim() : t)))} />
          ))}
        </div>
      </form>
    </Modal>
  );

  return { total, dice, dialog };
}
