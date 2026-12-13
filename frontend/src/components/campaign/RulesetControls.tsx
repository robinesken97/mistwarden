// Added for Mistwarden on 2026-12-11.
/**
 * The ruleset picker (2014, 2024, Custom) and the rule parameter rows, shared
 * by the create dialog and the Rules tab. The picker shows what the values
 * make (derivePreset); picking a preset is the caller's to save.
 */

import CheckChip from '@/components/ui/CheckChip';
import ChoiceSegments, { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { RULE_CHOICES, RULE_SWITCHES, withDefaults, type Ruleset } from '@/constants/ruleset';
import { ROW, SEG_44, SEG_ROW, SUB_LINE, TRACK_SEG } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import type { RuleParams } from '@/types/librarySources';

const OPTIONS: ReadonlyArray<readonly [Ruleset, string]> = [['2014', '2014 rules'], ['2024', '2024 rules'], ['custom', 'Custom']];

interface RulesetSegmentsProps {
  value: Ruleset;
  onPick: (next: Ruleset) => void;
  /** Where Custom cannot be picked, as in the Rules tab: it is what the rows below make, not a choice. */
  customLocked?: boolean;
  /** Keeps 2024 off, with the id of the hint that says why. */
  disabled2024?: boolean;
  /** Classes for the track, for the host's own look. */
  className?: string;
  describedBy?: string;
}

export function RulesetSegments({ value, onPick, customLocked, disabled2024, className, describedBy }: RulesetSegmentsProps) {
  const locked = (v: Ruleset) => (!!customLocked && v === 'custom' && value !== 'custom') || (!!disabled2024 && v === '2024');
  const enabled = OPTIONS.filter(([v]) => !locked(v)).map(([v]) => v);
  return (
    <div
      role="radiogroup"
      aria-label="Ruleset"
      aria-describedby={describedBy}
      className={cn('grid grid-cols-3', SEGMENT_TRACK, className)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = enabled[(enabled.indexOf(value) + step + enabled.length) % enabled.length];
        onPick(next);
        e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[OPTIONS.findIndex(([v]) => v === next)]?.focus();
      }}
    >
      {OPTIONS.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={v === value}
          tabIndex={v === value ? 0 : -1}
          disabled={locked(v)}
          aria-describedby={disabled2024 && v === '2024' ? 'rules-2024-hint' : undefined}
          onClick={() => onPick(v)}
          className={cn(SEGMENT_BUTTON, 'min-h-10 text-[15px]', v === value ? SEGMENT_ON : SEGMENT_OFF)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const SEG = cn('w-full md:w-[240px] md:shrink-0', SEG_44, TRACK_SEG);

/** The same badge the automation rows carry: nothing at the table reads these parameters yet. */
const Label = ({ title, note }: { title: string; note: string }) => (
  <span className="flex flex-col gap-1">
    <span className="flex flex-wrap items-center gap-2">
      {title}
      <span className="inline-flex h-[22px] items-center rounded-full border border-warning/50 px-2.5 text-[12.5px] font-semibold text-warning-ink">With the rules build</span>
    </span>
    <span className={SUB_LINE}>{note}</span>
  </span>
);

interface RuleRowsProps {
  rules?: Partial<RuleParams>;
  onChange: (patch: Partial<RuleParams>) => void;
  disabled?: boolean;
  /** Always one column, the control under its label, for the create dialog. */
  stacked?: boolean;
  /** Two columns from 1280 px, filled column by column. */
  columns?: boolean;
}

/** The six rule parameters as rows: three segmented choices, three On/Off pills. */
export function RuleParameterRows({ rules, onChange, disabled, stacked, columns }: RuleRowsProps) {
  const value = withDefaults(rules);
  const segRow = stacked ? 'flex flex-col gap-2.5 border-t border-ink/10 py-3 text-[15px] text-ink' : SEG_ROW;
  return (
    <div className={cn(columns && 'grid grid-flow-col grid-rows-[repeat(6,auto)] gap-x-8 xl:grid-rows-[repeat(3,auto)] xl:[&>:nth-child(4)]:border-t-0')}>
      {RULE_CHOICES.map(({ key, label, note, options }) => (
        <div key={key} className={segRow}>
          <Label title={label} note={note} />
          <ChoiceSegments
            label={label}
            hideLabel
            value={value[key]}
            onChange={(v) => onChange({ [key]: v })}
            options={options as readonly (readonly [RuleParams[typeof key], string])[]}
            disabled={disabled}
            className={stacked ? 'w-full [&_[role=radiogroup]]:bg-canvas [&_[role=radiogroup]]:ring-1 [&_[role=radiogroup]]:ring-inset [&_[role=radiogroup]]:ring-ink/10' : SEG}
          />
        </div>
      ))}
      {RULE_SWITCHES.map(({ key, label, note }) => (
        <div key={key} className={ROW}>
          <Label title={label} note={note} />
          <CheckChip aria-label={label} checked={value[key]} disabled={disabled} onChange={(e) => onChange({ [key]: e.target.checked })} className="min-h-11! w-20">
            {value[key] ? 'On' : 'Off'}
          </CheckChip>
        </div>
      ))}
    </div>
  );
}
