// ============================================
// TemporaryHpDialog
//
// Temporary HP... on a token's menu and on a character's in the roster: how
// many to grant, then the rule for a creature that already has some
// (utils/rules/hitPoints). Temporary hit points never add together, so it
// keeps the ones it has or takes the new ones, and the dialog asks which:
// whoever grants them chooses, the GM for the table. The cursor goes to
// Take M, and both choices carry the question, so a screen reader says it.
// ============================================

import { cn } from '@/utils/cn';
import { NUMBER_BOX } from './npcEditor/shared';
import { Fragment, useId, useState } from 'react';
import { Heart, ShieldPlus } from 'lucide-react';
import { Button, Field, Hint, Input, Modal } from '@/components/ui';
import { grantTemporaryHitPoints, MAX_TEMPORARY_HIT_POINTS } from '@/utils/rules/hitPoints';
import RuleText from '@/components/ui/RuleText';

interface TemporaryHpDialogProps {
  /** Who gets them, as this viewer may name them. */
  name: string;
  /** The temporary hit points they have now. */
  current: number;
  /** The game system whose rule decides a second grant. */
  system: string | null | undefined;
  /** Give them `temporary` temporary hit points in place of any they have. */
  onTake: (temporary: number) => void;
  onClose: () => void;
  /** The number typed before it opened. */
  start?: number;
}

/** A whole number of hit points a grant may give, or null. */
function grantedAmount(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  return amount >= 1 && amount <= MAX_TEMPORARY_HIT_POINTS ? amount : null;
}

export default function TemporaryHpDialog({ name, current, system, onTake, onClose, start }: TemporaryHpDialogProps) {
  const [text, setText] = useState(start ? String(start) : '');
  const [choice, setChoice] = useState<{ keep: number; take: number } | null>(null);
  const formId = useId();
  const questionId = useId();
  const granted = grantedAmount(text);

  const take = (temporary: number) => {
    onTake(temporary);
    onClose();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (granted === null) return;
    const grant = grantTemporaryHitPoints(current, granted, system);
    if (!grant) {
      onClose();
      return;
    }
    if (grant.keep === null) take(grant.take);
    else setChoice({ keep: grant.keep, take: grant.take });
  };

  // The buttons stand in the Modal's footer, outside the form: Grant is the one submit button of it (form=), so Enter in the field still grants.
  // Each step's footer is keyed apart, so Take is a new button and its autoFocus fires.
  const footer = choice ? (
    <Fragment key="choice">
      <Button type="button" variant="soft" aria-describedby={questionId} onClick={onClose}>
        {`Keep ${choice.keep}`}
      </Button>
      <Button type="button" variant="soft-accent" aria-describedby={questionId} autoFocus onClick={() => take(choice.take)}>
        {`Take ${choice.take}`}
      </Button>
    </Fragment>
  ) : (
    <Fragment key="grant">
      <Button type="button" variant="soft" onClick={onClose}>Cancel</Button>
      <Button type="submit" form={formId} variant="soft-accent" disabled={granted === null}>Grant</Button>
    </Fragment>
  );

  return (
    <Modal mid open onClose={onClose} title="Temporary Hit Points" icon={ShieldPlus} size="sm" footer={footer}>
      {choice ? (
        <Hint id={questionId} className="text-ink-secondary!">
          <RuleText text={`${name} already has ${choice.keep} temporary hit points. Temporary hit points don't add together: keep the ${choice.keep} they have, or take the ${choice.take} new ones.`} />
        </Hint>
      ) : (
        <form id={formId} onSubmit={submit}>
          <Field label={`Temporary hit points for ${name}`} icon={<Heart />} hint={current > 0 ? `They have ${current} now.` : undefined}>
            {(control) => (
              <Input
                {...control}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_TEMPORARY_HIT_POINTS}
                step={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                data-autofocus
                className={cn(NUMBER_BOX, 'w-24! self-center pointer-coarse:min-h-11')}
              />
            )}
          </Field>
        </form>
      )}
    </Modal>
  );
}
