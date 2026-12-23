/**
 * ProficiencyEditor.tsx
 * Saving throws and skills of a 5E creature (Mistwarden, 2026-12-23, the approved sketch
 * `bauen/statblock-2`): a pip per save and skill (none, proficient, expertise), the number
 * worked out from ability and proficiency bonus, pressed to be typed by hand. Hover, keyboard
 * focus and a long press show what a number is made of.
 */

import { useEffect, useRef, useState } from 'react';
import { CircleCheckBig, Pencil, TriangleAlert, X } from 'lucide-react';
import { RollPartsTip } from '@/components/character-sheets/RollPartsTip';
import { workingsAttribute, type RollWorkings } from '@/components/character-sheets/RollWorkings';
import { useRollPartsTip } from '@/components/character-sheets/useRollPartsTip';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { BlockHeader } from '@/components/ui/Block';
import ProficiencyPip from '@/components/ui/ProficiencyPip';
import { Row } from '@/components/ui/Row';
import { useLongPress } from '@/hooks/useLongPress';
import type { NpcStatBlock, ProficiencyLevel } from '@/types';
import type { Ability } from '@/utils/levelUp';
import { cn } from '@/utils/cn';
import { abilityCode } from '@/utils/libraryRowMeta';
import {
  ABILITY_LABELS, MAX_BONUS_OVERRIDE, MIN_BONUS_OVERRIDE, abilityModifier, abilityTermOf, derivedBonus,
  formatModifier, skillLabel, type AbilityKey,
} from '@/utils/rules/fifthEdition';
import {
  getProficiencyBonus, hasProficiencyOverride, readSaveRows, readSkillRows, removeCustomSkill,
  setBonusOverride, setProficiencyBonusOverride, setProficiencyLevel, type ProficiencyKind, type ProficiencyRow,
} from './statBlockProficiency';

/** The proficiency bonus typed by hand. */
const MAX_PROFICIENCY_BONUS = 9;

const TRIM = '[text-box:trim-both_cap_alphabetic]';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-brand';
/** A row's mark stands left of the number's box: the ring reaches round both instead of crossing the mark. */
const FOCUS_MARKED = 'focus-visible:outline-none focus-visible:before:absolute focus-visible:before:-inset-y-px focus-visible:before:-left-3.5 focus-visible:before:-right-px focus-visible:before:rounded-lg focus-visible:before:outline-2 focus-visible:before:outline-brand';

const STATE: Record<ProficiencyLevel, string> = { none: 'not proficient', proficient: 'proficient', expertise: 'expertise', custom: 'set by hand' };
/** What a press on the pip does next: a typed number goes and the row is proficient. */
const NEXT: Record<ProficiencyLevel, ProficiencyLevel> = { none: 'proficient', proficient: 'expertise', expertise: 'none', custom: 'proficient' };

const signed = (n: number) => formatModifier(n).replace('-', '\u2212');
const short = (ability: AbilityKey) => abilityCode(ABILITY_LABELS[ability]);

interface FigureProps {
  /** What the number is ("Arcana bonus"). */
  name: string;
  value: number;
  min?: number;
  max?: number;
  /** A tile under a save, a field (the proficiency bonus), or a figure at a skill's row end. */
  variant?: 'row' | 'tile' | 'field';
  typed?: boolean;
  warn?: boolean;
  proficient?: boolean;
  onCommit: (value: number) => void;
  /** Emptied: back to the worked-out number. Absent: there is nothing to go back to. */
  onEmpty?: () => void;
  onPress?: () => void;
  className?: string;
}

/** A number shown as text and typed in its place once pressed: Enter and leaving keep it, Escape takes it back. */
function Figure({ name, value, min = MIN_BONUS_OVERRIDE, max = MAX_BONUS_OVERRIDE, variant = 'row', typed, warn, proficient, onCommit, onEmpty, onPress, className }: FigureProps) {
  const [editing, setEditing] = useState(false);
  const keep = useRef(false);
  const refocus = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const shown = signed(value);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      button.current?.focus();
      // The number was just typed: its breakdown would only cover the row above.
      onPress?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the field closes
  }, [editing]);

  // Only a changed number is written: opening and leaving a field would mark the row as typed.
  const close = ({ value: text, validity }: HTMLInputElement) => {
    setEditing(false);
    // badInput: the browser hands "" for what it cannot read ("1-"), which is not emptied.
    if (keep.current || validity.badInput || text === String(value)) return;
    if (text === '') { onEmpty?.(); return; }
    const next = Math.min(max, Math.max(min, Math.trunc(Number(text))));
    if (next !== value) onCommit(next);
  };

  const box = variant === 'tile' ? 'h-11 w-full' : variant === 'field' ? 'h-11 w-12' : 'h-10 w-12';
  const Mark = warn ? TriangleAlert : typed ? Pencil : null;
  return (
    <span className={cn('relative flex shrink-0', variant === 'tile' && 'w-full', className)}>
      {!editing ? (
        <button
          ref={button}
          type="button"
          aria-label={`${name} ${shown}${typed ? ', set by hand' : ''}`}
          onClick={() => { keep.current = false; onPress?.(); setEditing(true); }}
          className={cn(
            'relative flex cursor-pointer select-none items-center justify-center border text-base', variant !== 'field' && 'rounded-lg', box, Mark && variant === 'row' ? FOCUS_MARKED : FOCUS,
            // One class each for weight, ink, fill and border: nothing here may rely on the order in the style sheet.
            variant === 'row' && !typed && !proficient && !warn ? 'font-medium' : 'font-bold',
            warn ? 'text-warning-ink' : typed ? 'text-ink' : proficient ? 'text-brand-ink' : variant === 'row' ? 'text-ink-secondary' : 'text-ink',
            variant === 'tile' && (proficient && !typed ? 'bg-brand-ink/22' : 'bg-fill'),
            variant === 'field' ? 'rounded-[10px] border-ink/20 bg-surface-dark' : 'border-transparent')}
        >
          {Mark && <Mark aria-hidden="true" className={cn('absolute top-1/2 -mt-[7px] size-3.5', variant === 'tile' ? 'left-2' : '-left-[11px]', warn ? 'text-warning-ink' : 'text-ink-muted')} />}
          <span className={TRIM}>{shown}</span>
        </button>
      ) : (
        <input
          autoFocus
          // No inputMode: "numeric" would give an iPhone the pad without a minus.
          type="number"
          min={min}
          max={max}
          autoComplete="off"
          aria-label={name}
          defaultValue={value}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => close(e.target)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== 'Escape') return;
            // Escape takes the typing back, not the dialog round it; Enter submits no form.
            e.preventDefault();
            e.stopPropagation();
            keep.current = e.key === 'Escape';
            refocus.current = true;
            e.currentTarget.blur();
          }}
          className={cn('input-field-number rounded-lg border border-ink/20 bg-surface-dark text-center text-base font-bold text-ink', box, FOCUS)}
        />
      )}
    </span>
  );
}

interface Props {
  statBlock: NpcStatBlock;
  onChange: (statBlock: NpcStatBlock) => void;
}

export default function ProficiencyEditor({ statBlock, onChange }: Props) {
  const { tip, hideTip, show, tipProps } = useRollPartsTip();
  const root = useRef<HTMLDivElement>(null);
  // A tooltip a finger opened has no pointer leaving it: the next tap or a scroll closes it.
  const [touched, setTouched] = useState(false);
  const press = useLongPress((_, on) => { show(on as HTMLElement); setTouched(true); }, { within: '[data-roll-parts]' });
  useEffect(() => {
    if (!touched) return;
    const close = () => { setTouched(false); hideTip(); };
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', close, true);
    };
  }, [touched, hideTip]);

  const cr = statBlock.challengeRating || '0';
  const overridden = hasProficiencyOverride(statBlock);
  const pb = getProficiencyBonus(statBlock);
  const saves = readSaveRows(statBlock);
  const skills = readSkillRows(statBlock);
  const standard = skills.filter((row) => !row.isCustomSkill).sort((a, b) => a.label.localeCompare(b.label));
  const imported = skills.filter((row) => row.isCustomSkill);

  const modifierOf = (ability: AbilityKey) => abilityModifier(statBlock.abilities?.[ability] ?? 10);
  /** The number this row would have untouched. */
  const worked = (row: ProficiencyRow) => (row.ability ? derivedBonus(modifierOf(row.ability), pb, 'none') : 0);
  const rowName = (kind: ProficiencyKind, row: ProficiencyRow) =>
    kind === 'saves' && row.ability ? `${short(row.ability)} save` : row.isCustomSkill ? skillLabel(row.key) : row.label;

  const workingsOf = (kind: ProficiencyKind, row: ProficiencyRow): RollWorkings => {
    const lead = { label: rowName(kind, row), amount: row.bonus, kind: kind === 'saves' ? 'save' as const : 'skill' as const, key: row.key };
    if (row.level === 'custom') {
      const untouched = row.ability ? abilityTermOf(row.ability, worked(row)) : undefined;
      return { lead, terms: [{ label: 'Set by hand', amount: row.bonus }], notes: [], hints: [], worked: untouched };
    }
    const terms = row.ability ? [abilityTermOf(row.ability, modifierOf(row.ability))] : [];
    if (row.level !== 'none') {
      terms.push({ label: row.level === 'expertise' ? 'Expertise' : 'Proficiency', amount: derivedBonus(0, pb, row.level), kind: row.level === 'expertise' ? 'expertise' : 'proficiency' });
    }
    return { lead, terms, notes: [], hints: [] };
  };

  const pipPress = (kind: ProficiencyKind, row: ProficiencyRow) => () => {
    hideTip();
    onChange(setProficiencyLevel(statBlock, kind, row.key, NEXT[row.level]));
  };

  const figure = (kind: ProficiencyKind, row: ProficiencyRow, variant: 'row' | 'tile') => (
    <Figure
      name={`${rowName(kind, row)} bonus`}
      value={row.bonus}
      variant={variant}
      typed={row.level === 'custom'}
      warn={row.implausible}
      proficient={row.level === 'proficient' || row.level === 'expertise'}
      onPress={hideTip}
      onCommit={(bonus) => onChange(setBonusOverride(statBlock, kind, row.key, bonus))}
      // An imported skill has nothing to work out from: emptied it keeps its number, only the X removes it.
      onEmpty={row.level === 'custom' && !row.isCustomSkill ? () => onChange(setProficiencyLevel(statBlock, kind, row.key, 'none')) : undefined}
      className={variant === 'tile' ? '-mt-0.5' : undefined}
    />
  );

  const pipLevel = (row: ProficiencyRow) => (row.level === 'custom' ? 'none' : row.level);

  /** The focus goes to the next row's number, else the one before, else the editor: never to the body. */
  const remove = (key: string, x: HTMLElement) => {
    hideTip();
    const line = x.parentElement!;
    const near = line.nextElementSibling ?? line.previousElementSibling;
    (near?.querySelector('button') ?? root.current)?.focus({ preventScroll: true });
    onChange(removeCustomSkill(statBlock, key));
  };

  const skillRow = (row: ProficiencyRow) => {
    const Icon = SKILL_ICONS[row.key];
    const name = rowName('skills', row);
    return (
      <div key={row.key} data-roll-parts={workingsAttribute(workingsOf('skills', row))}
        className="flex min-h-11 select-none items-center gap-2 border-hairline [-webkit-touch-callout:none] [&:not(:first-child)]:border-t @min-[30rem]:[&:nth-child(10)]:border-t-0">
        <button type="button" aria-label={`${name}: ${STATE[row.level]}`} onClick={pipPress('skills', row)}
          className={cn('relative grid size-4 shrink-0 cursor-pointer place-items-center rounded-full after:absolute after:-inset-3.5', FOCUS)}>
          <ProficiencyPip level={pipLevel(row)} ring />
        </button>
        {Icon && <Icon aria-hidden="true" className="mr-1 size-4.5 shrink-0 text-ink-secondary" />}
        <span className={cn(TRIM, 'min-w-0 flex-1 wrap-break-word text-base leading-5')}>{name}</span>
        {figure('skills', row, 'row')}
      </div>
    );
  };

  const warnings = (kind: ProficiencyKind, rows: ProficiencyRow[]) => rows.filter((row) => row.implausible).map((row) => (
    <p key={row.key} className="flex gap-1.5 text-sm leading-5 text-warning-ink">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{`${rowName(kind, row)} ${signed(row.bonus)} is ${row.bonus > worked(row) ? 'high' : 'low'} for CR ${cr}. Empty it for ${signed(worked(row))}.`}</span>
    </p>
  ));
  const skillWarnings = warnings('skills', standard);

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="@container focus:outline-hidden"
      onPointerDown={(e) => { hideTip(); press.onPointerDown(e); }}
      onPointerMove={press.onPointerMove}
      onPointerUp={press.onPointerUp}
      onPointerCancel={press.onPointerCancel}
      onPointerOver={tipProps.onPointerOver}
      onPointerOut={(e) => { if (e.pointerType === 'mouse') tipProps.onPointerOut(e); }}
      onFocus={tipProps.onFocus}
      onBlur={tipProps.onBlur}
      onContextMenu={(e) => { press.takeContextMenu(e); }}
    >
      <BlockHeader tone="sub" className="[--sub-gap:.25rem]">Proficiency</BlockHeader>
      <Row
        lead={<span className="grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary"><CircleCheckBig aria-hidden="true" className="size-5" /></span>}
        title="Proficiency bonus"
        line={overridden ? 'Set by hand' : `From CR ${cr}`}
        trailing={
          <Figure
            name="Proficiency bonus"
            variant="field"
            value={pb}
            min={0}
            max={MAX_PROFICIENCY_BONUS}
            onPress={hideTip}
            onCommit={(bonus) => onChange(setProficiencyBonusOverride(statBlock, bonus))}
            onEmpty={overridden ? () => onChange(setProficiencyBonusOverride(statBlock, null)) : undefined}
          />
        }
      />

      <BlockHeader tone="sub" className="[--sub-gap:-.125rem]">Saving throws</BlockHeader>
      <div className="grid grid-cols-3 gap-x-2 @min-[28rem]:grid-cols-6">
        {saves.map((row) => {
          const ability = ABILITY_LABELS[row.ability as AbilityKey].toLowerCase() as Ability;
          return (
            <div key={row.key} data-roll-parts={workingsAttribute(workingsOf('saves', row))} className="flex select-none flex-col items-center [-webkit-touch-callout:none]">
              <button type="button" aria-label={`${rowName('saves', row)}: ${STATE[row.level]}`} onClick={pipPress('saves', row)}
                className={cn('flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg text-ink-secondary @min-[28rem]:gap-1', FOCUS)}>
                <ProficiencyPip level={pipLevel(row)} ring className="mr-0.5" />
                <AbilityIcon ability={ability} size={16} />
                <span className={cn(TRIM, 'text-xs font-bold tracking-[.05em]')}>{short(row.ability as AbilityKey)}</span>
              </button>
              {figure('saves', row, 'tile')}
            </div>
          );
        })}
      </div>
      {saves.some((row) => row.implausible) && <div className="mt-2">{warnings('saves', saves)}</div>}

      <BlockHeader tone="sub" className="[--sub-gap:.11rem] @min-[30rem]:[--sub-gap:.155rem]">Skills</BlockHeader>
      {/* One list; where two columns fit, its 18 skills run down nine rows each, so the lines cross both. */}
      <div className="grid grid-cols-1 gap-x-6 @min-[30rem]:grid-flow-col @min-[30rem]:grid-cols-2 @min-[30rem]:grid-rows-9">
        {standard.map(skillRow)}
      </div>
      {skillWarnings}

      {imported.length > 0 && (
        <>
          <BlockHeader tone="sub" className={cn('[--sub-gap:0rem]', skillWarnings.length > 0 && '[--grp-head:1.625rem]')}>Imported skills</BlockHeader>
          <div>
            {imported.map((row) => (
              <div key={row.key} className="flex items-center border-hairline [&:not(:first-child)]:border-t">
                <div data-roll-parts={workingsAttribute(workingsOf('skills', row))} className="flex min-h-11 flex-1 select-none items-center gap-2 [-webkit-touch-callout:none]">
                  {/* The room of the pip and the symbol, so that the name stands in the skills' column. */}
                  <span aria-hidden="true" className="w-4 shrink-0" />
                  <span aria-hidden="true" className="w-5.5 shrink-0" />
                  <span className={cn(TRIM, 'min-w-0 flex-1 wrap-break-word text-base leading-5')}>{rowName('skills', row)}</span>
                  {figure('skills', row, 'row')}
                </div>
                {/* 44 px to hit, reaching no more than 12 px past the rows: further, a narrow host scrolls sideways. */}
                <button type="button" aria-label={`Remove ${rowName('skills', row)}`} onClick={(e) => remove(row.key, e.currentTarget)}
                  className={cn('relative after:absolute after:inset-y-0 after:-left-[9px] after:-right-[3px] -mr-[9px] ml-1 grid h-11 w-8 shrink-0 cursor-pointer place-items-center rounded-[10px] text-ink-muted hover:bg-fill hover:text-ink', FOCUS)}>
                  <X aria-hidden="true" className="size-5" />
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {tip && <RollPartsTip anchor={tip.el} workings={tip.workings} />}
    </div>
  );
}
