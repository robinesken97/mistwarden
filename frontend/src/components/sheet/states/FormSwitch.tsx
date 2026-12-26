// Added for Mistwarden on 2026-12-23.
/**
 * In a form (Wild Shape, Polymorph), under the type line (bogen-zustaende, "Tiergestalt"): the form's page or the
 * character's own, each with its hit points, and "You are a Brown Bear." with Revert under it on both, so that nothing
 * jumps. A form by a spell says one line instead, who cast it and when it ends, and leaves the shown page's hit points
 * to the big figure under it. Only the view changes; Revert ends the form.
 */
import { useLayoutEffect, useRef, type FC, type ReactNode } from 'react';
import { Hourglass, PawPrint } from 'lucide-react';
import { InlineGlyph } from '@/components/campaign/OptionIcon';
import { facts } from '@/components/common/rowParts';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import RuleText from '@/components/ui/RuleText';
import { CastSymbol } from '@/components/ui/SpellAndLevel';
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
  const revertButton = revert && <SheetRowButton aria-label={`Revert from ${held.name}`} onClick={revert}>Revert</SheetRowButton>;
  return (
    <div data-form-switch="" className="@container">
      {/* Without the form's numbers there is no second page to show. */}
      {props.form && (
        <FormPages onOwnPage={onOwnPage} onPage={onPage} className="mt-[0.5875rem]"
          form={{ name: held.name, hp: `${held.current} / ${held.maximum}` }} own={{ name, hp: own ?? '0 / 0' }} />
      )}
      {spell ? (
        <div className="mt-3 mb-[0.15625rem] flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <FormState source={source} caster={caster} self={self} timeLeft={held.permanent ? undefined : props.form?.timeLeft} permanent={held.permanent} concentration={row?.concentration} />
          </div>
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

type FormStateProps = { source: string; caster?: string; self?: boolean; timeLeft?: string; permanent?: boolean; concentration?: boolean; /** The form's name, where no switch above says it. */ form?: string };

/** What ends a spell's form, as a sentence. */
export function formEnds({ source, self, permanent, concentration = true }: FormStateProps): string {
  const spell = transformSpell(source);
  const ends = [`when the ${spell?.types[0] ?? 'creature'} has 0 hit points`, ...(permanent ? ['when it is dispelled'] : spell ? [`after ${roundsInWords(spell.rounds)}`, ...(concentration ? [`with ${self ? 'your' : "the caster's"} concentration`] : [])] : [])];
  return `Ends ${ends.length > 1 ? `${ends.slice(0, -1).join(', ')} or ${ends[ends.length - 1]}` : ends[0]}.`;
}

/** A spell's form: who cast it and the time left as parts, what ends it (its concentration too) as the sentence under them. */
export function FormState(props: FormStateProps) {
  const { source, caster, timeLeft, form } = props;
  const by = caster && caster !== UNKNOWN_CREATURE ? ` by ${caster}` : '';
  return (
    <>
      <p className="parts-line text-sm text-ink-muted">
        {facts(
          form && <InlineGlyph icon={PawPrint}>{form}</InlineGlyph>,
          <><CastSymbol name={source} className={cn('mr-1 inline-block size-4.5 text-ink-muted', ICON_ON_CAPS_18)} />{`${source}${by}`}</>,
          timeLeft && <InlineGlyph icon={Hourglass}>{timeLeft}</InlineGlyph>,
        )}
      </p>
      <Hint className="mt-3"><RuleText text={formEnds(props)} /></Hint>
    </>
  );
}

type FormPage = { name: string; hp: string };

/** The two-part switch "form | own": only the view changes. */
export function FormPages({ form, own, ring, onOwnPage, onPage, className }: { form: FormPage; own: FormPage; /** A creature's own token ring; a character's is the player ring with its initial. */ ring?: ReactNode; onOwnPage: boolean; onPage: (own: boolean) => void; className?: string }) {
  const group = useStackedPages();
  return (
    <div ref={group} role="group" aria-label="Which sheet" className={cn('group/pages grid min-h-11 grid-cols-[repeat(2,minmax(min-content,1fr))] gap-0.5 rounded-[10px] bg-fill p-0.5', className)}>
      <Page on={!onOwnPage} onClick={() => onPage(false)} {...form} wide>
        <PawPrint aria-hidden="true" className={cn('size-4 shrink-0', !onOwnPage && 'text-brand-ink')} />
      </Page>
      <Page on={onOwnPage} onClick={() => onPage(true)} {...own}>
        {ring ?? <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-token-player-ink text-xs font-bold text-ink">
          <span className={INK}>{[...own.name][0]}</span>
        </span>}
      </Page>
    </div>
  );
}

/** Both halves in the same form: symbol, name and points in one line where both halves hold it, else both with the points under the name. */
function useStackedPages() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      delete el.dataset.stacked;
      const half = (el.clientWidth - 6) / 2;
      const over = [...el.children].some((page) => {
        const [symbol, words] = page.children as unknown as HTMLElement[];
        words.style.width = 'max-content';
        const needed = symbol.getBoundingClientRect().width + 6 + words.offsetWidth + 16;
        words.style.width = '';
        return needed > half;
      });
      if (over) el.dataset.stacked = '';
    };
    // A frame later: the fit changes the watched box's own height.
    let frame = 0;
    const watch = new ResizeObserver(() => { frame = requestAnimationFrame(fit); });
    watch.observe(el);
    return () => { cancelAnimationFrame(frame); watch.disconnect(); };
  });
  return ref;
}

/** Narrows wrapped text to its longest line, so the symbol beside it and the words stand centred as one pair (CSS keeps the box at its full width). */
function useLongestLine() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.parentElement || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      el.style.width = '';
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = [...range.getClientRects()];
      if (lines.length > 1) el.style.width = `${Math.ceil(Math.max(...lines.map((r) => r.width)))}px`;
    };
    let frame = 0;
    const watch = new ResizeObserver(() => { frame = requestAnimationFrame(fit); });
    watch.observe(el.parentElement);
    return () => { cancelAnimationFrame(frame); watch.disconnect(); };
  });
  return ref;
}

/** The form's name stays whole. */
function Page({ on, onClick, name, hp, wide, children }: FormPage & { on: boolean; onClick: () => void; wide?: boolean; children: ReactNode }) {
  const words = useLongestLine();
  return (
    <button type="button" aria-pressed={on} aria-label={`${name}, ${hp} hit points`} onClick={onClick}
      className={cn('flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm/4 font-semibold outline-hidden focus-visible:outline-2 focus-visible:outline-brand',
        on ? 'bg-brand-ink/22 text-ink' : 'text-ink-muted hover:bg-fill-on')}>
      {children}
      <span className="flex items-center gap-1.5 group-data-stacked/pages:flex-col group-data-stacked/pages:items-start">
        <span ref={words} className={cn('text-left [overflow-wrap:anywhere]', wide ? 'w-max max-w-44' : 'py-px', INK)}>{name}</span>
        <span className={cn('font-normal whitespace-nowrap', INK, !on && 'text-ink-muted')}>{hp}</span>
      </span>
    </button>
  );
}
