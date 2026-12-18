// Added for Mistwarden on 2026-12-18.
// ============================================
// Step 6 of /dev/target-pick: the cast and the saves it asked for as log
// entries, in the two forms Robin approved on 16.12.:
//   narrow = the Dice tab, "Fassung 3" (name + SAVE + symbol and ability in one line, the consequence beside the dice
//            where it fits, else on a line of its own),
//   wide   = the sheet's protocol (picture 57): ring and text 264 px | dice | consequence | outcome | symbol and sum,
//            a short hairline between the columns that hold something, the same x in every entry.
// Neither form is built in the app yet (DiceResult has no consequence column): this is an ARRANGEMENT of the app's
// own parts (the row classes, RIGHT_COLUMN, TotalLine, TOTAL, the damage and state symbols, the dice boxes of
// DiceResult) after the spec, fed by a CombatEvent. The consequence symbols are placeholders (parts.tsx).
// ============================================

import type { ReactNode } from 'react';
import { Dices, WandSparkles } from 'lucide-react';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import StateIcon from '@/components/ui/StateIcon';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { What } from '@/components/ui/FeedLine';
import { TOTAL, TotalLine, RIGHT_COLUMN, KIND_INK } from '@/components/campaign/DiceResult';
import type { CombatConsequence, CombatEvent, CombatTarget } from '@/utils/rules/effects/combatEvent';
import type { DamageType } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import { CAP, ConsequenceMark } from './parts';
import { FACTS, SPELLS, type SpellKey } from './data';

export type LogForm = 'narrow' | 'wide';
/** The list switches by its own width, never by the viewport (spec 15.12.): the wide form from 56 rem of list, the Dice tab's form under it. */
export function AutoLog({ event, spell }: { event: CombatEvent; spell: SpellKey }) {
  return (
    <div className="@container">
      <div className="@min-[56rem]:hidden"><LogList event={event} spell={spell} form="narrow" /></div>
      <div className="hidden @min-[56rem]:block"><LogList event={event} spell={spell} form="wide" /></div>
    </div>
  );
}

const ABILITY_NAME = { dex: 'dexterity', wis: 'wisdom' } as const;
const ABILITY_SHORT = { dex: 'DEX', wis: 'WIS' } as const;
const LEVEL_WORD = ['', '1st', '2nd', '3rd', '4th'];

/** The dice boxes of DiceResult (a rolled number in a 24 px box), after its class string. */
function DieBox({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-ink/20 bg-fill px-1.5 font-mono text-sm lining-nums text-ink">{children}</span>;
}

/** "DC 15 [symbol] DEX": 14 px, the symbol and word on the baseline, as the spec says. */
function AbilityWord({ ability }: { ability: 'dex' | 'wis' }) {
  return (
    <span className="inline-flex items-center gap-u4 whitespace-nowrap">
      <AbilityIcon ability={ABILITY_NAME[ability]} size={14} className="-my-px shrink-0 text-ink-secondary" />
      <span className={cn('text-sm leading-5 font-bold uppercase tracking-[.05em] text-ink-secondary', CAP)}>{ABILITY_SHORT[ability]}</span>
    </span>
  );
}

// 14 px beside the 16 px name (rules 3: the middle of the capitals is shared; the fonts differ by 0.7 px in the checker's two passes, not nudged).
const KIND_WORD = cn('text-sm leading-5 font-bold uppercase tracking-[.05em] whitespace-nowrap', CAP);

/** What followed for a target: the damage it took (symbol, number, the marks of half and its defense), or a condition. */
function Consequences({ target }: { target: CombatTarget }) {
  const items: ReactNode[] = [];
  const hit = target.damage;
  if (hit) {
    items.push(
      <span key="damage" className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="damage">
        <DamageTypeIcon type={'fire' as DamageType} size={16} />
        <span className={cn('text-base leading-5 font-bold lining-nums tabular-nums text-ink', CAP)}>{hit.amount}</span>
        {hit.half && <ConsequenceMark kind="half" />}
        {hit.defenses.map((level) => level !== 'both' && <ConsequenceMark key={level} kind={level} />)}
      </span>,
    );
  }
  for (const c of target.consequences ?? []) items.push(<ConsequenceItem key={c.kind} c={c} />);
  return <>{items}</>;
}

function ConsequenceItem({ c }: { c: CombatConsequence }) {
  if (c.kind !== 'condition') return null;
  return (
    <span className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="condition">
      <StateIcon name={c.condition} size={16} className="text-warning-ink" />
      <span className={cn('text-base leading-5 font-bold capitalize text-ink', CAP)}>{c.condition}</span>
    </span>
  );
}

const hasConsequence = (t: CombatTarget) => !!t.damage || !!t.consequences?.length;

/** The outcome word (Fail, Success): bold in the kind's colour. */
function Outcome({ outcome }: { outcome: 'success' | 'fail' | 'hit' | 'miss' | null | undefined }) {
  if (!outcome) return null;
  const good = outcome === 'success';
  return <span data-outcome={outcome} className={cn('text-base leading-5 font-bold capitalize', good ? 'text-success-ink' : 'text-danger-ink', CAP)}>{outcome}</span>;
}

const RING = (children: ReactNode) => (
  <span aria-hidden="true" className="row-ring">
    <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">{children}</span>
  </span>
);

const COLUMNS = '[--roll-total:2ch] [--roll-slot:1]';
/** One width for each column of the wide form, the same x in every entry: ring + text, dice (the rest), consequence, outcome, symbol + sum. */
const WIDE_GRID = 'minmax(0,16.5rem) minmax(9rem,1fr) 8.5rem 5rem 5.5rem';
/** A column's short hairline at its left, 16 px of air on both sides (the grid's gap is the right one). */
const SEP = 'self-stretch border-l border-ink/12 pl-4';

interface CastProps { spell: SpellKey; event: CombatEvent; form: LogForm; /** The DC as this viewer is sent it; absent where it is withheld. */ dc?: number | null }

export function CastEntry({ spell, event, form, dc: given }: CastProps) {
  const s = SPELLS[spell];
  const dc = given === undefined ? s.dc : given;
  const total = event.damage?.total;
  const dice = s.damage?.dice ?? [];
  const wide = form === 'wide';
  const lines = (
    <>
      <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">Maren</span></span></div>
      <div className={cn('row-line [overflow-wrap:anywhere]', 'text-base')}>
        casts <WandSparkles aria-hidden="true" strokeWidth={1.6} className="mr-1 inline-block size-4 [vertical-align:calc(.35em-7px)] text-ink" />
        <What>{s.name}</What> <span>({LEVEL_WORD[s.slot]} level)</span>
      </div>
      <div className="row-line text-sm"><span className="inline-flex items-center gap-u8">{dc !== null && <>DC {dc}{' '}</>}<AbilityWord ability={s.ability as 'dex' | 'wis'} /></span></div>
    </>
  );
  const dicebox = (
    <div className="flex flex-wrap items-center gap-u4">
      {dice.map((d, i) => <DieBox key={i}>{d}</DieBox>)}
      {dice.length === 0 && <span className="text-sm text-ink-muted">No damage rolled</span>}
    </div>
  );
  const formula = s.damage && (
    <span className={cn('inline-flex items-center gap-u4 text-sm leading-5 text-ink-muted lining-nums', CAP)}>
      {s.damage.expression}<DamageTypeIcon type={s.damage.type} size={14} />
    </span>
  );
  const right = (
    <span className="row-trail">
      <span className={RIGHT_COLUMN}>{total !== undefined ? <TotalLine type={s.damage?.type}><span className={TOTAL}>{total}</span></TotalLine> : <TotalLine><span className={TOTAL}>{'\u2013'}</span></TotalLine>}</span>
    </span>
  );
  if (wide) {
    return (
      <li data-log-entry="cast" className={cn('row row-lead', COLUMNS)} style={{ gridTemplateColumns: `var(--row-ring) ${WIDE_GRID}`, columnGap: '1rem' }}>
        {RING(<WandSparkles className="size-5 text-brand-ink" aria-hidden="true" />)}
        <div className="row-text">{lines}</div>
        <div className={cn(SEP, 'flex flex-col justify-center gap-(--row-l2)')}>{dicebox}{formula}</div>
        <div aria-hidden="true" />
        <div aria-hidden="true" />
        <div className={cn(SEP, 'flex items-center justify-center')}><span className={RIGHT_COLUMN}>{total !== undefined ? <TotalLine type={s.damage?.type}><span className={TOTAL}>{total}</span></TotalLine> : <TotalLine><span className={TOTAL}>{'\u2013'}</span></TotalLine>}</span></div>
      </li>
    );
  }
  return (
    <li data-log-entry="cast" className={cn('row row-lead', COLUMNS)}>
      {RING(<WandSparkles className="size-5 text-brand-ink" aria-hidden="true" />)}
      <div className="row-text">
        {lines}
        <div className="mt-(--row-l2) flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">{dicebox}{formula}</div>
      </div>
      {right}
    </li>
  );
}

/** One target's save, from the stored event. */
export function SaveEntry({ spell, target, form }: { spell: SpellKey; target: CombatTarget; form: LogForm }) {
  const s = SPELLS[spell];
  const id = target.creature.tokenId;
  const bonus = s.ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus;
  const roll = target.roll!;
  const wide = form === 'wide';
  const ability = s.ability as 'dex' | 'wis';
  const name = <span className={CAP}><span className="font-semibold text-brand-ink">{target.creature.name}</span></span>;
  const dice = (
    <div className="flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">
      <span className="inline-flex items-center gap-u4"><DieBox>{roll.face}</DieBox></span>
      <span className={cn('text-sm leading-5 text-ink-muted lining-nums', CAP)}>1d20 {bonus < 0 ? `-${-bonus}` : `+${bonus}`}</span>
    </div>
  );
  const sum = <span className={RIGHT_COLUMN}><TotalLine><span className={TOTAL}>{roll.total}</span></TotalLine></span>;
  const ring = RING(<Dices className="size-5 text-accent-ink" aria-hidden="true" />);
  if (wide) {
    return (
      <li data-log-entry="save" data-target={id} className={cn('row row-lead', COLUMNS)} style={{ gridTemplateColumns: `var(--row-ring) ${WIDE_GRID}`, columnGap: '1rem' }}>
        {ring}
        <div className="row-text">
          <div className="row-title flex items-start gap-2 text-base">{name}</div>
          <div className="row-line flex items-center gap-u8 text-base">
            <span className={cn(KIND_WORD, KIND_INK.save?.text)}>Save</span><AbilityWord ability={ability} />
          </div>
          <div className="row-line text-base">vs. DC {s.dc}</div>
        </div>
        <div className={cn(SEP, 'flex items-center')}>{dice}</div>
        {hasConsequence(target) ? <div className={cn(SEP, 'flex flex-col justify-center gap-(--row-l2)')}><Consequences target={target} /></div> : <div aria-hidden="true" />}
        <div className={cn(SEP, 'flex items-center')}><Outcome outcome={target.outcome} /></div>
        <div className={cn(SEP, 'flex items-center justify-center')}>{sum}</div>
      </li>
    );
  }
  return (
    <li data-log-entry="save" data-target={id} className={cn('row row-lead', COLUMNS)}>
      {ring}
      <div className="row-text">
        <div className="row-title flex flex-wrap items-center gap-x-u8 text-base">
          {name}
          <span className={cn(KIND_WORD, KIND_INK.save?.text)}>Save</span><AbilityWord ability={ability} />
        </div>
        {/* The dice and the consequence beside them where they fit, else the consequence on a line of its own. */}
        {/* The dice boxes hang over the words' 12 px (6 px each side of the capitals), as the log's rule says. */}
        <div className="mt-[calc(var(--row-l2)-.375rem)] -mb-1.5 flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">
          {dice}
          {hasConsequence(target) && <span className="flex items-center gap-u12"><Consequences target={target} /></span>}
        </div>
      </div>
      <span className="row-trail">
        {/* Beside the total from 384 px of list; under it on a narrower list (the iPad's Dice tab is 351). */}
        <span className="flex items-center gap-u12 @max-[24rem]:flex-col @max-[24rem]:items-end @max-[24rem]:gap-(--row-l2)">
          <Outcome outcome={target.outcome} />
          {sum}
        </span>
      </span>
    </li>
  );
}

/** The entries of a cast in order: the cast, then a save per target. `damageType` names the symbol (the fixture has one type). */
export function LogList({ event, spell, form }: { event: CombatEvent; spell: SpellKey; form: LogForm }) {
  return (
    <ul className={cn('row-list', form === 'narrow' && '@container')} aria-label={`Rolls of ${event.spell?.name}`}>
      <CastEntry spell={spell} event={event} form={form} />
      {event.targets.map((t) => <SaveEntry key={t.creature.tokenId} spell={spell} target={t} form={form} />)}
    </ul>
  );
}

