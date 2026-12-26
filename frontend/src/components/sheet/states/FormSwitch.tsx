// Added for Mistwarden on 2026-12-23.
/**
 * In a form (Wild Shape, Polymorph), under the type line (bogen-zustaende, "Tiergestalt"): the form's page or the
 * character's own, each with its hit points, and "You are a Brown Bear." with Revert under it on both, so that nothing
 * jumps. A form by a spell says one line instead, who cast it and when it ends, and leaves the shown page's hit points
 * to the big figure under it. Only the view changes; Revert ends the form.
 */
import type { FC, ReactNode } from 'react';
import { PawPrint } from 'lucide-react';
import { useGameStore } from '@/stores/gameStore';
import { INK } from '@/components/sheet-head/types';
import AbilityWord from '@/components/ui/AbilityWord';
import { Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import { creatureNameOf, sourceNameOf } from '@/utils/effectView';
import { hpMaxBonus } from '@/utils/rules/effects';
import { effectiveMaxHitPoints } from '@/utils/rules/hitPoints';
import { transformSpell } from '@/utils/rules/transform';
import { roundsInWords } from '@/utils/spells';
import { UNKNOWN_CREATURE } from '@/utils/tokenDisplayName';
import SheetRow, { SheetRowButton } from '../SheetRow';
import type { SheetCore } from '../model/core';
import type { SheetProps } from '../types';

const FormSwitch: FC<{ props: SheetProps; core: SheetCore; onPage: (own: boolean) => void }> = ({ props, core, onPage }) => {
  const { held, stored, onOwnPage } = core;
  const tokens = useGameStore((s) => s.tokens);
  if (!held) return null;
  const name = stored.characterName || props.character.name;
  // With the form's page given, its Revert decides: one without leaves a reader none.
  const revert = props.form ? props.form.onRevert : props.onRevertForm;
  // The own maximum as the effects give it (Aid), as on every other line of hit points.
  const own = stored.hp && `${stored.hp.current} / ${effectiveMaxHitPoints(stored.hp.maximum, hpMaxBonus(stored, core.mods.table, core.exhaustionRule))}`;
  const left = props.form?.timeLeft ?? (held.permanent ? 'Permanent' : undefined);
  // Wild Shape is left as a bonus action (SRD 5.1); another form says what it comes from.
  // The ring's mark says the bonus action; the line under the title does not repeat it.
  // A form from a sheet without its source is a Wild Shape, as the Effects tab reads it.
  const source = held.source?.name ?? 'Wild Shape';
  const wild = source === 'Wild Shape';
  const spell = held.source?.kind === 'spell' ? transformSpell(source) : null;
  const parts = [...(left ? [left] : []), ...(wild || spell ? [] : [source])];
  // Whom it comes from is named only where this member is told (the effect's row) and may use the name.
  const row = [...core.mods.applied, ...core.mods.heldBack].find((v) => v.id === held.effectId);
  const caster = row && sourceNameOf(row, props.character.id, (id) => creatureNameOf(tokens, id));
  const self = spell?.self || row?.sourceCharacterId === props.character.id;
  const ends = [`when the ${spell?.types[0] ?? 'creature'} has 0 hit points`, ...(held.permanent ? ['when it is dispelled'] : spell ? [`after ${roundsInWords(spell.rounds)}`, ...(row?.concentration ?? true ? [`with ${self ? 'your' : "the caster's"} concentration`] : [])] : [])];
  const revertButton = revert && <SheetRowButton aria-label={`Revert from ${held.name}`} onClick={revert}>Revert</SheetRowButton>;
  return (
    <div data-form-switch="" className="@container">
      {/* Without the form's numbers there is no second page to show. */}
      {props.form && (
        <div role="group" aria-label="Which sheet" className="mt-[0.5875rem] grid min-h-11 grid-cols-2 gap-0.5 rounded-[10px] bg-fill p-0.5 @max-[21rem]:grid-cols-[minmax(0,auto)_minmax(0,auto)]">
          <Page on={!onOwnPage} onClick={() => onPage(false)} name={held.name} hp={`${held.current} / ${held.maximum}`} figureBelow={!!spell && !onOwnPage}>
            <PawPrint aria-hidden="true" className={cn('size-4 shrink-0', !onOwnPage && 'text-brand-ink')} />
          </Page>
          <Page on={onOwnPage} onClick={() => onPage(true)} name={name} hp={own ?? '0 / 0'} figureBelow={!!spell && onOwnPage}>
            <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-token-player-ink text-xs font-bold text-ink">
              <span className={INK}>{[...name][0]}</span>
            </span>
          </Page>
        </div>
      )}
      {spell ? (
        <div className="mt-3 mb-[0.15625rem] flex items-center gap-3">
          <Hint className="min-w-0 flex-1">
            {source}{caster && caster !== UNKNOWN_CREATURE && ` by ${caster}`}. Ends {ends.slice(0, -1).join(', ')} or {ends[ends.length - 1]}.
          </Hint>
          {revertButton}
        </div>
      ) : (
        /* The row ends with its ring: the hit points keep their own distance. */
        <RowGroup as="div" className="mb-0.5 [&_.row]:pb-0!">
          <SheetRow symbol={<PawPrint aria-hidden="true" />} title={`You are ${/^[aeiou]/i.test(held.name) ? 'an' : 'a'} ${held.name}.`}
            parts={parts} {...(wild && { mark: 'bonus' as const })} trailing={revertButton} />
        </RowGroup>
      )}
      {onOwnPage && (
        <Hint className={spell ? 'mt-4' : 'mt-3'}>
          While you are {/^[aeiou]/i.test(held.name) ? 'an' : 'a'} {held.name}, its AC, Speed, Initiative
          {held.mind === 'form' ? ' and all six abilities' : <>, <AbilityWord ability="strength" />, <AbilityWord ability="dexterity" /> and <AbilityWord ability="constitution" /></>} count.
          {!props.form && ' Its page and hit points are at the table.'}
        </Hint>
      )}
      {/* The form's page says the reverse: which scores are the form's and which the character's own. */}
      {core.form?.mind === 'own' && (
        <Hint className={spell ? 'mt-4' : 'mt-3'}>
          <AbilityWord ability="strength" />, <AbilityWord ability="dexterity" /> and <AbilityWord ability="constitution" /> are the {held.name}&apos;s, <AbilityWord ability="intelligence" />, <AbilityWord ability="wisdom" /> and <AbilityWord ability="charisma" /> are {name}&apos;s own.
        </Hint>
      )}
    </div>
  );
};

export default FormSwitch;

function Page({ on, onClick, name, hp, figureBelow, children }: { on: boolean; onClick: () => void; name: string; hp: string; figureBelow: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${name}, ${hp} hit points`} onClick={onClick}
      className={cn('flex min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold outline-hidden focus-visible:outline-2 focus-visible:outline-brand',
        on ? 'bg-brand-ink/22 text-ink' : 'text-ink-muted hover:bg-fill-on')}>
      {children}
      <span className={cn('min-w-0 text-left [overflow-wrap:anywhere]', INK)}>{name}</span>
      {!figureBelow && <span className={cn('font-normal whitespace-nowrap', INK, !on && 'text-ink-muted')}>{hp}</span>}
    </button>
  );
}
