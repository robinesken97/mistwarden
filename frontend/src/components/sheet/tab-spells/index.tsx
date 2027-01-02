// Added for Mistwarden on 2026-12-23.
/** The Spells tab: the figures, the action filter, a group per level with its slots, and what the old spell block could do. */

import { Fragment, useCallback, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, MoreHorizontal, ShieldCheck, X } from 'lucide-react';
import { useLibraryReadable, useLinkedSpells } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { SPELL_SLOTS_MAX } from '@/constants/sheetLimits';
import { ArmorNoCasting, castBlockOf, castingTimeOf, spellCost } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import { hasDarts } from '@/utils/combatRequests';
import { useSpellAim } from '@/components/sheet/target/useSpellAim';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import type { TabProps } from '@/components/sheet/types';
import TurnSymbol from '@/components/sheet-head/TurnSymbol';
import { Block, BlockHeader, Button, DieIcon, Hint, Select } from '@/components/ui';
import Tooltip from '@/components/ui/Tooltip';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { SEGMENT_BUTTON, SEGMENT_LABEL, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { RowGroup } from '@/components/ui/Row';
import { SearchBox } from '@/components/ui/SearchBox';
import StateIcon from '@/components/ui/StateIcon';
import { useCampaignSpellsQuery } from '@/hooks/queries';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { classSpells, openSpells } from '@/utils/rules/classSpells';
import { listed } from '@/utils/listed';
import { prepareListSpells } from '@/utils/sheetSpells';
import { levelsUpTo, spellSourceName, takeAway } from '@/utils/spellTask';
import type { Ability } from '@/utils/levelUp';
import { abilityCode } from '@/utils/libraryRowMeta';
import { breakdownText } from '@/utils/breakdownText';
import { OriginGlyph } from '@/components/campaign/OptionIcon';
import { sheetSpellAbility, castingClasses } from '@/utils/rules/spellAbility';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { cn } from '@/utils/cn';
import {
  fifthEditionPreparedMax, fifthEditionSpellAttackBonus, fifthEditionSpellAttackBreakdown, fifthEditionSpellSaveDC, fifthEditionSpellSaveDCBreakdown, hasSpellcasting, spellcastingAbilityKey,
} from '@/utils/rules/fifthEdition';
import { rageCastingHint } from '@/utils/rules/effects/turn';
import { arcaneRecovery, levelName, type SlotPool } from '@/utils/sheetMechanics';
import { classSymbol } from '@/utils/libraryRowContent';
import { TAB_AWAY_SELECTOR, useTabFoot } from '../SheetFrame';
import Later from '@/components/ui/Later';
import { AddSpellRow, AddSpellWindow, openPicks, SpellPickRow, SpellPickWindow, WholeListRow } from './AddSpell';
import ClassHead, { ClassMark, OPEN_CLASSES_MAX, workings } from './ClassHead';
import { RollPartsTip } from '@/components/character-sheets/RollPartsTip';
import { workingsAttribute } from '@/components/character-sheets/RollWorkings';
import { usePartsTipByHand } from '@/components/character-sheets/useRollPartsTip';
import SpellLine, { ringOf, SpellSymbol } from './SpellLine';
import { UsePips } from '@/components/character-sheets/fifth-edition/components/FeatureUses';
import { classCasts, classRoom, classTerms, concentratesOnRow, rowClassOf, isLocked, isPreparable, isUnprepared, levelGroups, linkRows, prepareState, spellKey, spellsRows, withLists, type SlotPoolCount, type SpellFilter, type SpellsRow } from './model';

/** The symbols' widths by their ink, so the gap to the word is the same for all three. */
const SYMBOL_INK = { action: 'w-[.8333rem]', bonus: 'w-[.9167rem]', reaction: 'w-[.7031rem]' };
const FILTERS = [['all', 'All'], ['action', 'Action'], ['bonus', 'Bonus'], ['reaction', 'Reaction']] as const;
const EXTRA_FILTERS = [['ritual', 'Ritual'], ['concentration', 'Concentration']] as const;
/** The "..." menu's way to the whole list. */
const WHOLE = 'whole';
const TRIM = '[text-box:trim-both_cap_alphabetic]';
const OVER_MAX = `Over your maximum. Fine if your ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]} allows it.`;

function Figure({ label, icon, value, onClick, parts, rollParts }: { label: string; icon: React.ReactNode; value: React.ReactNode; onClick?: () => void; parts?: string; rollParts?: string }) {
  const Tag = onClick ? 'button' : 'div';
  const figure = (
    <Tag {...(onClick && { type: 'button' as const, onClick })} data-figure={label} data-roll-parts={rollParts}
      className={cn('flex min-w-0 flex-col items-center gap-1', onClick && 'min-h-11 rounded-lg hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand')}>
      <span className="flex h-5 items-center gap-1.5 text-2xl leading-5 font-bold whitespace-nowrap text-ink">{value}</span>
      <span className="flex h-5 items-center gap-1 text-sm whitespace-nowrap text-ink-muted [&>svg]:size-3.5">{icon}<span className={TRIM}>{label}</span></span>
    </Tag>
  );
  // A press or the pointer shows what the figure is made of, as the old block's tiles spelled out. Below: above is the tab bar.
  return parts ? <Tooltip content={parts} tap side="bottom" className="flex justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-brand">{figure}</Tooltip> : figure;
}

/** A head's slots: a dot each (pressed, it spends or frees one by hand), then how many are left.
 *  `multi` (several casting classes): the pact pool carries the Warlock's symbol; two pools stand 6 px tight with a hairline between. */
export function Slots({ level, pools, onMark, multi = false }: { level: number; pools: SlotPoolCount[]; onMark?: (pool: SlotPool, spend: boolean) => void; multi?: boolean }) {
  const two = multi && pools.length > 1;
  const Wrap = two ? 'span' : Fragment;
  return (
    <Wrap {...(two && { className: 'inline-flex items-center gap-1.5' })}>
      {pools.map(({ pool, total, left }, i) => {
        const name = pool === 'pact' ? 'Pact' : levelName(level);
        // Too many for dots: a stepper keeps the control.
        if (total > SPELL_SLOTS_MAX && onMark) {
          return (
            <span key={pool} data-slots={pool}>
              <UsePips name={name} noun="slot" uses={{ max: total, used: total - left, recharge: 'none' }} onSet={(used) => onMark(pool, used > total - left)} />
            </span>
          );
        }
        const count = `${left} of ${total}`;
        const dots = total <= SPELL_SLOTS_MAX && (
          <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-[2.125rem]">
              {Array.from({ length: total }, (_, i) => {
                const full = i < left;
                const dot = cn('block size-2.5 rounded-full', full ? 'bg-brand' : 'shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-ink)_30%,transparent)]');
                return onMark ? (
                  <button key={i} type="button" onClick={() => onMark(pool, full)}
                    aria-label={`${name} slot ${i + 1} of ${total}, ${full ? 'left: mark it used' : 'used: free it'}`}
                    className={cn(dot, 'relative after:absolute after:-inset-x-[3px] after:-inset-y-[1.0625rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand')} />
                ) : <span key={i} aria-hidden="true" className={dot} />;
              })}
          </span>
        );
        return (
          <Fragment key={pool}>
            {i > 0 && two && <span aria-hidden="true" className="h-[1cap] w-px bg-hairline" />}
            <span data-slots={pool} className={cn('inline-flex items-center', two ? 'gap-1.5' : 'gap-2')}>
              {/* Under 350 px two pools drop their counts before the head wraps: the dots' tooltip says them. */}
              {dots && two ? <Tooltip content={count} className="items-center">{dots}</Tooltip> : dots}
              <span className={cn(TRIM, 'text-base font-normal whitespace-nowrap text-ink-muted tabular-nums', two && '@max-[21.875rem]:sr-only')}>{count}{pool === 'pact' && !multi ? ' pact' : ''}</span>
              {pool === 'pact' && multi && (
                <Tooltip content="Spell slots (Pact Magic)" className="size-4.5">
                  <ClassMark name="Warlock" className="size-4.5" />
                  <span className="sr-only">pact</span>
                </Tooltip>
              )}
            </span>
          </Fragment>
        );
      })}
    </Wrap>
  );
}

/**
 * The closing buttons, in `foot`. Outside the tab they must leave with it: the tab stays mounted, hidden, while another is
 * shown. Asked here and not in the tab, which would draw all its rows each time it comes or goes.
 */
function WhileShown({ root, foot, children }: { root: HTMLElement | null; foot: HTMLElement | null; children: ReactNode }) {
  const hidden = useSyncExternalStore(
    useCallback((changed: () => void) => {
      const observer = new MutationObserver(changed);
      if (root?.parentElement) observer.observe(root.parentElement, { attributes: true, attributeFilter: ['hidden', 'data-tab-away'] });
      return () => observer.disconnect();
    }, [root]),
    () => !!root?.closest(TAB_AWAY_SELECTOR),
  );
  if (hidden) return null;
  return foot ? createPortal(children, foot) : children;
}

export default function SpellsTab({ data, live, core, roll, openRow, props }: TabProps) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [filter, setFilter] = useState<SpellFilter>('all');
  /** Prepare mode's choices by spell (spellKey); null outside it. Nothing is saved before Done. */
  const [draft, setDraft] = useState<ReadonlyMap<string, boolean> | null>(null);
  const [recover, setRecover] = useState<SlotPool[]>([]);
  const [adding, setAdding] = useState(false);
  /** The feature's pick whose window is open, by its key (rules/effects/innate.ts). */
  const [picking, setPicking] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const { tip, props: tipProps } = usePartsTipByHand();
  const castBlockId = useId();
  const formNoteId = useId();
  const campaignId = props.character.campaignId ?? null;
  const { linked } = useLinkedSpells(campaignId, linkRows(data));
  const edition = props.rollRules?.edition;

  const rows = spellsRows(data, linked, core.mods.rolled);
  const casts = hasSpellcasting(data);
  const limit = fifthEditionPreparedMax(data, edition);
  const prepares = casts && limit.prepares;
  const preparing = !!draft && !!live && prepares;
  // A class that prepares from its whole list (Cleric, Druid, Paladin) needs no row for what it does not prepare: the tab shows what is ready,
  // the list is one press away. Only where the library can be read and names spells for the class, and for whoever may change the sheet.
  const ways = useMemo(() => classSpells(data, { edition }), [data, edition]);
  const fromList = useLibraryReadable(campaignId) && prepares && live?.changeSpells ? ways.filter((c) => c.way === 'list' && c.highest > 0) : [];
  const library = useCampaignSpellsQuery(fromList.length ? campaignId : null, fromList.length > 0);
  const named = useMemo(() => new Set(library.data?.flatMap((s) => s.classes ?? []).map((c) => c.toLowerCase())), [library.data]);
  const whole = library.isPending ? fromList : fromList.filter((c) => named.has(c.name.toLowerCase()));
  const wholeTitle = whole.length ? `All ${listed(whole.map((c) => c.name))} spells` : '';
  const mappings = useFeatureMappingsQuery().data;
  const openLists = preparing && whole.length > 0;
  const lists = useMemo(() => (openLists && library.data ? openSpells(data, library.data, { edition, mappings }).classes.filter((c) => c.way === 'list' && c.listed) : []), [openLists, data, library.data, edition, mappings]);
  const preparable = withLists(prepares ? rows.filter((row) => isPreparable(data, row, edition)) : [], lists);
  const state = prepareState(data.spellcasting?.spells ?? [], preparable, draft ?? new Map(), limit.max);
  const filtered = preparing ? 'all' : filter;
  const hasCosts = rows.some((row) => spellCost(castingTimeOf(row)));
  const extras = EXTRA_FILTERS.filter(([key]) => rows.some((row) => row.spell[key]));
  const castBlock = castBlockOf(data, live, castBlockId, core.castOutOfUse?.off ? { id: formNoteId } : undefined);
  const mods = core.mods.rolled;
  const aim = useSpellAim(props, core);
  const saveDC = fifthEditionSpellSaveDC(data);
  const attackBonus = fifthEditionSpellAttackBonus(data);
  const ability = spellcastingAbilityKey(data.spellcasting?.ability) as Ability | null | undefined;
  const recovery = arcaneRecovery(data);
  const rage = rageCastingHint(data, core.mods.applied.filter((v) => !v.pending).map((v) => v.effect));
  const held = data.concentration ?? null;
  const heldElsewhere = held && !rows.some((row) => concentratesOnRow(held, row)) ? held : null;
  // Two or more casting classes: the head, the rows and preparing go class by class. A typed maximum stays one for all.
  const casting = classCasts(data, edition);
  const multi = casting.length > 0;
  const classOf = (row: SpellsRow) => (multi ? rowClassOf(data, row, casting) : undefined);
  const room = multi && limit.mode === 'computed' ? classRoom(data, [...rows, ...preparable.filter((row) => row.index < 0)], preparable, draft ?? new Map(), casting) : null;
  const maxOf = (name: string | undefined) => casting.find((c) => c.name === name)?.prepared?.total;
  const complete = room ? room.open.length === 0 : state.complete;
  // Class by class, one's surplus fills no other's room: the button must not read "14 of 14" and still be open.
  const filled = room ? casting.reduce((sum, c) => sum + Math.min(room.counts.get(c.name) ?? 0, c.prepared?.total ?? 0), 0) : state.count;
  const over = prepares && (room
    ? casting.some((c) => (room.counts.get(c.name) ?? 0) > (c.prepared?.total ?? Infinity))
    : limit.max !== undefined && state.count > limit.max);
  const tooMany = (count: number, max: number, why = '') => `${count} of ${max} prepared. ${why} ${takeAway(count - max)}`;
  const whyOf = (name: string | undefined, max: number) => ways.find((c) => c.name === name && c.max === max)?.why.spells;
  /** In prepare mode, what is over the maximum with its reason. Never a stop. */
  const overNote = !over ? '' : room
    ? casting.filter((c) => (room.counts.get(c.name) ?? 0) > (c.prepared?.total ?? Infinity)).map((c) => tooMany(room.counts.get(c.name)!, c.prepared!.total, whyOf(c.name, c.prepared!.total))).join(' ')
    : tooMany(state.count, limit.max!, multi ? '' : whyOf(ways[0]?.name, limit.max!));
  // The hint of prepare mode: each class that prepares; from four classes on only those with room.
  const asked = casting.length > OPEN_CLASSES_MAX ? room?.open : casting.filter((c) => c.prepared);
  /** The class a row is cast with, and its own ability where that is not what the head shows. */
  const castWith = (row: SpellsRow) => {
    const cls = classOf(row);
    const own = casting.find((c) => c.name === cls)?.ability;
    const shown = own ? [own] : multi ? casting.map((c) => c.ability) : [sheetSpellAbility(data)].flatMap((a) => a ?? []);
    const ability = shown.some((a) => a !== row.spell.ability) ? row.spell.ability : undefined;
    return cls || ability ? { cls, ability } : undefined;
  };
  // From three casting classes the "..." also keeps one class's spells.
  const classes = casting.length > 2 ? casting.map((c) => c.name) : [];
  const byClass = !preparing && classes.includes(classFilter) ? classFilter : '';
  /** Without a filter and under each: what is ready. The spells a list class does not prepare stand in its whole list. */
  const ready = whole.length ? rows.filter((row) => !isUnprepared(data, row, prepares, edition) || concentratesOnRow(held, row)
    || (multi && !whole.some((c) => c.name === classOf(row)))) : rows;
  /** "Prepared" in place of "All", where nothing unprepared is left among them (a wizard's book is). */
  const onlyReady = whole.length > 0 && !ready.some((row) => isUnprepared(data, row, prepares, edition) && !concentratesOnRow(held, row));
  const wanted = search.trim().toLowerCase();
  const groups = preparing
    ? levelGroups(undefined, lists.length && wanted ? preparable.filter((row) => row.spell.name.toLowerCase().includes(wanted)) : preparable, 'all')
    : levelGroups(data.spellcasting, byClass ? ready.filter((row) => classOf(row) === byClass || concentratesOnRow(held, row)) : ready, filtered, held)
      .filter((group) => !byClass || group.rows.length);
  const extra = extras.some(([value]) => value === filter) ? filter : '';
  // What the "..." has checked; with classes it is two choices in one menu, so it is a `multiple` select.
  const marked = [extra, `class:${byClass}`].filter(Boolean);
  const openPreparing = () => { setSearch(''); setDraft(new Map()); root?.scrollIntoView?.(); };
  const mark = (next: string[]) => {
    const value = next.find((v) => !marked.includes(v)) ?? marked.find((v) => !next.includes(v))!;
    const on = next.includes(value);
    if (value === WHOLE) openPreparing();
    else if (value.startsWith('class:')) setClassFilter(on ? value.slice(6) : '');
    else setFilter(on ? value as SpellFilter : 'all');
  };
  // A single casting class: what the prepared figure is made of, on hover or a long press (a press prepares).
  const only = multi ? undefined : castingClasses(data)[0]?.name;
  const preparedBy = only && limit.mode === 'computed' && limit.computed
    ? workingsAttribute(workings(`${only} prepared`, String(limit.max), classTerms(limit.computed, only)))
    : undefined;

  // The closing buttons stand under the scrolling list, not in it.
  const foot = useTabFoot(root);

  const close = (save: boolean) => {
    if (save) {
      for (const { index, name, on } of state.changes) live?.setPrepared(index, name, on);
      // Last, and one change: it takes rows away, and the places above are those of the sheet as it stands.
      if (state.listChanges.length) live?.changeSpells?.((stored) => lists.reduce((sheet, cls) => prepareListSpells(sheet, cls, state.listChanges.filter((c) => c.cls === cls), mappings), stored));
    }
    setDraft(null);
  };

  // Only under the whole list: under a filter the new spell might not show.
  const add = !preparing && filtered === 'all' && live?.changeSpells ? (
    <>
      {openPicks(data).map((of) => <SpellPickRow key={of.key} of={of} onPress={() => setPicking(of.key)} />)}
      {whole.length > 0 && <WholeListRow title={wholeTitle} onPress={openPreparing} />}
      {!byClass && <AddSpellRow sheet={data} onPress={() => setAdding(true)} />}
    </>
  ) : null;

  // Each row's place in the whole list, for the ones off the screen to come after the first (Later). Not in one column, where a jump to a
  // block further down needs the heights above it.
  const placeOf = new Map(groups.flatMap((group) => group.rows).map((row, i) => [row, i]));
  const line = (row: SpellsRow) => {
    const key = row.innate ? `${row.spell.name} (${row.innate.source})` : `${row.spell.name}#${row.slotsBy ?? ''}${row.index}${row.index < 0 && row.list ? row.spell.class : ''}`;
    return (
      <Later key={key} index={props.column ? 0 : placeOf.get(row) ?? 0}><SpellLine rowKey={key} aim={preparing || (props.realDice && !(row.linked?.attackType || (row.linked && hasDarts(row.linked)))) ? null : aim} row={row} sheet={data} live={live} mods={mods} castBlock={castBlock} campaignId={campaignId}
        unprepared={!row.innate && isUnprepared(data, row, prepares, edition)} castWith={castWith(row)} open={openRow.key === key} onToggle={() => openRow.toggle(key)} onRepick={setPicking}
        onRollAttack={props.onRoll && !props.realDice ? roll.rollSpellAttack : undefined} onRollDamage={props.onRoll && !props.realDice ? roll.roll : undefined}
        prepare={preparing ? {
          on: isLocked(row) || (draft.get(spellKey(row.spell)) ?? !!row.spell.prepared),
          locked: isLocked(row),
          source: row.list && spellSourceName(row.list.spell),
          set: (on) => setDraft((now) => now && new Map(now).set(spellKey(row.spell), on)),
        } : undefined} /></Later>
    );
  };

  const pick = (pool: SlotPool) => recovery?.spent.find((s) => s.pool === pool)?.level ?? 0;
  const picked = recover.reduce<number>((sum, pool) => sum + pick(pool), 0);

  // With a row per class above, the note only says what the row cannot.
  const note = [
    room ? (asked?.length ? '' : 'Every class has its spells.')
      : lists.length === 1 ? `Choose ${limit.max ?? 'yours'} from all ${lists[0].name} spells of ${levelsUpTo(lists[0].highest)}.`
      : limit.max === undefined ? 'Choose your prepared spells.' : `Choose ${limit.max} ${limit.max === 1 ? 'spell' : 'spells'}.`,
    lists.length ? 'Press a circle again to take a spell back.' : '',
    preparable.some(isLocked) ? 'Always prepared spells are locked.' : '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={setRoot} data-spells-tab="" className="scroll-mt-16">
      {core.castOutOfUse && <div id={formNoteId} className="mt-4">{core.castOutOfUse.note}</div>}
      {castBlock && castBlock.id !== formNoteId && <div className="mt-4"><ArmorNoCasting block={castBlock} /></div>}
      {rage && rows.length > 0 && <Hint role="status" className="mt-4">{rage}.</Hint>}

      {/* 26 px: the figures' own line box then puts 28 px of ink under the tabs, as drawn. */}
      {casts && !preparing && multi && (
        <ClassHead data={data} casts={casting} counts={room?.counts ?? new Map()} total={state.count} max={limit.max} computed={limit.mode === 'computed'} prepares={prepares}
          onPrepare={live ? openPreparing : undefined} />
      )}
      {casts && !preparing && !multi && (
        // Three figures: the middle one on the row's middle, the other two flush.
        <div className={cn('mt-[1.625rem] grid auto-cols-fr grid-flow-col', !(ability && prepares) && ability && '[&>:first-child]:justify-start [&>:first-child>*]:items-start [&>:last-child]:items-end')} {...tipProps}>
          <Figure label="Save DC" icon={<ShieldCheck aria-hidden="true" />} value={saveDC ?? '-'} parts={breakdownText(fifthEditionSpellSaveDCBreakdown(data), 'score')} />
          <Figure label="Attack" icon={<DieIcon face={20} size={14} className="text-ink-muted" />} value={attackBonus >= 0 ? `+${attackBonus}` : attackBonus} parts={breakdownText(fifthEditionSpellAttackBreakdown(data))} />
          {ability && (
            <Figure label="Ability" value={<><AbilityIcon ability={ability} size={18} className="ink-gap" /><span className={TRIM}>{abilityCode(ability)}</span></>}
              icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>} />
          )}
          {prepares && (
            <Figure label="Prepared" rollParts={preparedBy} icon={<BookOpen aria-hidden="true" />} onClick={live ? openPreparing : undefined}
              value={<span className={cn(TRIM, over && 'text-warning-ink')}>{limit.max === undefined ? state.count : `${state.count}/${limit.max}`}</span>} />
          )}
        </div>
      )}
      {over && !preparing && <p data-over-max="" role="status" className="mt-4 text-sm text-warning-ink">{OVER_MAX}</p>}

      {/* Trimmed to the baseline: the head below then stands 28 px of ink under it, as drawn (bogen-offen 4-zauber). */}
      {preparing && room && !!asked?.length && (
        // 26 px: the parts' own -4 px margin and the symbol's air then make 24 px of ink under the tab bar.
        <div data-class-room="" role="status" className="parts-line mt-[1.625rem] text-sm">
          <span className="library-row-parts">
            {asked.map(({ name }) => <span key={name}><OriginGlyph kind="class" name={name}>{`${name} ${room.counts.get(name) ?? 0} of ${maxOf(name)}`}</OriginGlyph></span>)}
          </span>
        </div>
      )}
      {preparing && note && <p className={cn(room && !asked?.length ? 'mt-5' : 'mt-4', 'text-sm text-ink-muted [text-box:trim-end_cap_alphabetic]')}>{note}</p>}

      {lists.length > 0 && <div className="mt-4 flex"><SearchBox value={search} onChange={setSearch} placeholder="Search" aria-label="Search spells" /></div>}

      {tip && !preparing && <RollPartsTip anchor={tip.el} workings={tip.workings} />}

      {(hasCosts || extras.length > 0 || classes.length > 0 || whole.length > 0) && !preparing && (
        <div data-spells-filter="" className="@container mt-4 flex items-center gap-2">
          {/* A 360 px phone has 16 px type and no room for the segment symbols beside the "...": the words stay. */}
          <div role="group" aria-label="Show spells" className={cn('flex min-w-0 flex-1', SEGMENT_TRACK)}>
            {FILTERS.map(([value, all]) => [value, value === 'all' && onlyReady ? 'Prepared' : all] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
                className={cn(SEGMENT_BUTTON, 'flex-auto gap-1.5! px-1!', filter === value ? cn(SEGMENT_ON, 'px-2!', 'bg-brand-ink/22! [&_svg]:text-brand-ink') : SEGMENT_OFF)}>
                {value !== 'all' && <span className={cn('flex shrink-0 justify-center @max-[21.5rem]:hidden', SYMBOL_INK[value])}><TurnSymbol slot={value} size={16} /></span>}
                <span className={SEGMENT_LABEL}>{label}</span>
              </button>
            ))}
          </div>
          {/* Ritual and Concentration have no segment: the "..." holds them, and picking the chosen one again clears it. */}
          {(extras.length > 0 || classes.length > 0 || whole.length > 0) && (
            <Select asButton aria-label={byClass ? `More spell filters: ${byClass}` : 'More spell filters'} multiple={classes.length > 0}
              value={classes.length ? marked : extra} onPick={(v) => (v === WHOLE ? openPreparing() : setFilter(filter === v ? 'all' : v as SpellFilter))}
              // With classes the menu takes several; Ritual and Concentration still close it, as with one class.
              closeOn={(v) => !v.startsWith('class:')}
              onChange={(e) => { if (classes.length) mark(Array.from(e.target.selectedOptions, (o) => o.value)); }}
              optionIcon={(v) => (v.startsWith('class:') && v.length > 6 ? <ClassMark name={v.slice(6)} className="size-4.5 shrink-0" /> : null)}
              display={<MoreHorizontal aria-hidden="true" className={cn('size-5', (extra || byClass) && 'text-brand-ink')} />}
              className="w-11! flex-none px-0!">
              {extras.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              {whole.length > 0 && <option value={WHOLE}>{wholeTitle}</option>}
              {classes.length > 0 && (
                <optgroup label="Class">
                  <option value="class:">All classes</option>
                  {classes.map((name) => <option key={name} value={`class:${name}`}>{name}</option>)}
                </optgroup>
              )}
            </Select>
          )}
        </div>
      )}

      {byClass && (
        <div data-only-class="" className="mt-3 flex items-center justify-center gap-1.5 text-sm text-ink-secondary">
          <ClassMark name={byClass} className="size-4.5 shrink-0" />
          <span className={TRIM}>Only {byClass}</span>
          <button type="button" aria-label="Show all classes" onClick={() => setClassFilter('')}
            className="relative grid size-6 place-items-center rounded-md text-ink-muted hover:bg-fill after:absolute after:-inset-2.5 focus-visible:outline-2 focus-visible:outline-brand">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}

      {groups.map((group, k) => (
        <RowGroup key={group.title} as="div" className={multi && group.pools.length > 1 ? '@container' : undefined}>
          <BlockHeader tone="sub" className={multi && group.pools.length > 1 ? '[&_.group-word]:gap-x-1.5' : undefined} end={!preparing && group.pools.length ? <Slots level={group.level} pools={group.pools} onMark={live?.markSlot} multi={multi} /> : undefined}>
            {group.title}
          </BlockHeader>
          {group.rows.map(line)}
          {k === groups.length - 1 && add}
        </RowGroup>
      ))}
      {/* 28 px of ink under the head numbers (their line box has 4 of them), 24 to the add row (its air has 12). */}
      {groups.length === 0 && (preparing ? !!wanted : !heldElsewhere) && (
        <p className="mt-6 text-center text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{rows.length ? 'No spell matches.' : 'No spells recorded.'}</p>
      )}
      {groups.length === 0 && add && <div className="mt-3">{add}</div>}

      {!preparing && heldElsewhere && (
        <RowGroup as="div">
          {/* 4 px of box: the symbol's own 1.5 px of air makes it 6 px of ink to the word. */}
          <BlockHeader tone="sub" className="[&_h3]:gap-1.5" icon={<StateIcon name="concentrating" size={18} className="text-spirit-ink" />}>Concentration</BlockHeader>
          <SheetRow symbol={<SpellSymbol row={{ spell: { name: heldElsewhere.spell, level: 0, prepared: true, ritual: false, concentration: true }, linked: null, index: -1 }} />} tone={ringOf({ name: heldElsewhere.spell })} title={heldElsewhere.spell}
            parts={heldElsewhere.duration ? [heldElsewhere.duration.replace(/^concentration,?\s*/i, '').replace(/^u/, 'U')] : []}
            trailing={live && <SheetRowButton aria-label={`End concentration on ${heldElsewhere.spell}`} onClick={live.endConcentration}>End</SheetRowButton>} />
        </RowGroup>
      )}

      {!preparing && recovery && filtered === 'all' && (
        <RowGroup as="div">
          <BlockHeader tone="sub">Recovery</BlockHeader>
          <SheetRow symbol={<span aria-hidden="true" className="size-5 bg-current [mask-size:contain]" style={{ maskImage: `url("${classSymbol({ name: recovery.name === 'Natural Recovery' ? 'Druid' : 'Wizard' }).src}")` }} />} title={recovery.name}
            parts={[`Up to ${recovery.budget} slot levels`, ...(recovery.used ? ['Used until a long rest'] : [])]} dim={recovery.used}
            open={openRow.key === recovery.name} onToggle={() => openRow.toggle(recovery.name)}
            details={live && !recovery.used && recovery.spent.length > 0 ? {
              actions: (
                <Block data-recover-picker="">
                  {/* The opened row already leaves 16 px above its actions: the head adds the rest of its 28. */}
                  <BlockHeader tone="sub" as="h4" className="[--sub-above:1rem]" count={`${picked} of ${recovery.budget}`}>Slot levels</BlockHeader>
                  <div className="flex flex-wrap gap-2">
                    {recovery.spent.map(({ pool, level, expended }) => {
                      const count = recover.filter((p) => p === pool).length;
                      return (
                        <SheetRowButton key={pool} className="w-auto! px-3!" disabled={count >= expended || picked + level > recovery.budget}
                          aria-label={`Recover a ${pool === 'pact' ? `pact slot (level ${level})` : `level ${level} slot`}, ${count} of ${expended} spent chosen`}
                          onClick={() => setRecover([...recover, pool])}>
                          {pool === 'pact' ? 'Pact' : levelName(level)} {count}/{expended}
                        </SheetRowButton>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <SheetRowButton className="w-auto! flex-1" disabled={!recover.length} onClick={() => setRecover([])}>Clear</SheetRowButton>
                    <SheetRowButton className="w-auto! flex-1" disabled={!recover.length} onClick={() => { live.recoverSlots(recover); setRecover([]); openRow.toggle(recovery.name); }}>Recover</SheetRowButton>
                  </div>
                </Block>
              ),
            } : undefined} />
        </RowGroup>
      )}

      {adding && live?.changeSpells && <AddSpellWindow sheet={data} campaignId={campaignId} changeSpells={live.changeSpells} onClose={() => setAdding(false)} />}
      {picking && live?.changeSpells && <SpellPickWindow sheet={data} pickKey={picking} campaignId={campaignId} changeSpells={live.changeSpells} onClose={() => setPicking(null)} />}

      {preparing && (
        <WhileShown root={root} foot={foot}>
          <div data-prepare-bar="" className="sticky bottom-0 z-20 flex-none border-t border-hairline bg-fill p-4">
            {overNote && <p data-over-max="" role="status" className="mb-3 text-sm text-warning-ink">{overNote}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="soft" className="bg-fill-on!" onClick={() => close(false)}>Cancel</Button>
              <Button type="button" variant={complete ? 'primary' : 'soft'} className={complete ? undefined : 'bg-fill-on!'} onClick={() => close(true)}>
                {/* The rules allow fewer than the maximum, so a swap at 6 of 8 saves too. */}
                {complete ? 'Done' : `Save ${filled} of ${limit.max}`}
              </Button>
            </div>
          </div>
        </WhileShown>
      )}
    </div>
  );
}
