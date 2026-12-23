// Added for Mistwarden on 2026-12-23.
/**
 * In a form (Wild Shape, Polymorph), under the type line (bogen-zustaende, "Tiergestalt"): the form's page or the
 * character's own, each with its hit points, and "You are a Brown Bear." with Revert under it on both, so that nothing
 * jumps. Only the view changes; Revert ends the form.
 */
import type { FC, ReactNode } from 'react';
import { PawPrint } from 'lucide-react';
import { INK } from '@/components/sheet-head/types';
import { RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';

const FormSwitch: FC<{ props: SheetProps; core: SheetCore; onPage: (own: boolean) => void }> = ({ props, core, onPage }) => {
  const { held, stored, onOwnPage } = core;
  if (!held) return null;
  const name = stored.characterName || props.character.name;
  const revert = props.form?.onRevert ?? props.onRevertForm;
  const left = props.form?.timeLeft ?? (held.permanent ? 'Permanent' : undefined);
  // Wild Shape is left as a bonus action (SRD 5.1); another form says what it comes from.
  const way = held.source.name === 'Wild Shape' ? 'Bonus action' : held.source.name;
  return (
    <div data-form-switch="">
      {/* Without the form's numbers there is no second page to show. */}
      {props.form && (
        <div role="group" aria-label="Which sheet" className="mt-[0.5875rem] grid h-11 grid-cols-2 gap-0.5 rounded-[10px] bg-fill p-0.5">
          <Page on={!onOwnPage} onClick={() => onPage(false)} name={held.name} hp={`${held.current} / ${held.maximum}`}>
            <PawPrint aria-hidden="true" className={cn('size-4 shrink-0', !onOwnPage && 'text-brand-ink')} />
          </Page>
          <Page on={onOwnPage} onClick={() => onPage(true)} name={name} hp={`${stored.hp?.current ?? 0} / ${stored.hp?.maximum ?? 0}`}>
            <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-token-player text-xs font-bold text-ink">
              <span className={INK}>{[...name][0]}</span>
            </span>
          </Page>
        </div>
      )}
      <RowGroup as="div" className="mt-3">
        <SheetRow symbol={<PawPrint aria-hidden="true" />} tone="plain" title={`You are ${/^[aeiou]/i.test(held.name) ? 'an' : 'a'} ${held.name}.`}
          parts={left ? [left, way] : [way]}
          trailing={revert && <SheetRowButton aria-label={`Revert from ${held.name}`} onClick={revert}>Revert</SheetRowButton>} />
      </RowGroup>
    </div>
  );
};

export default FormSwitch;

function Page({ on, onClick, name, hp, children }: { on: boolean; onClick: () => void; name: string; hp: string; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${name}, ${hp} hit points`} onClick={onClick}
      className={cn('flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold outline-hidden focus-visible:outline-2 focus-visible:outline-brand',
        on ? 'bg-brand-ink/22 text-ink' : 'text-ink-muted hover:bg-fill-on')}>
      {children}
      <span className={cn('truncate', INK)}>{name}</span>
      <span className={cn('font-normal whitespace-nowrap', INK, !on && 'text-ink-muted')}>{hp}</span>
    </button>
  );
}
