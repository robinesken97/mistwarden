// Added for Mistwarden on 2026-12-11.
/**
 * The ruleset picker (2014, 2024, Custom) and the rule parameter rows, shared
 * by the create dialog and the Rules tab. The picker shows what the values
 * make (derivePreset); picking a preset is the caller's to save.
 */

import ChoiceSegments, { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { RULE_CHOICES, RULE_SWITCHES, withDefaults, type Ruleset } from '@/constants/ruleset';
import { BLOCK_ROW, OnOff, ROW, RowLabel, SEG_ROW, TRACK_SEG } from '@/components/ui/SettingsBlocks';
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
          className={cn(SEGMENT_BUTTON, v === value ? SEGMENT_ON : SEGMENT_OFF)}
        >
          <span className="[text-box:trim-both_cap_alphabetic]">{text}</span>
        </button>
      ))}
    </div>
  );
}

const SEG = cn('w-full md:w-[240px] md:shrink-0', TRACK_SEG);

interface RuleRowsProps {
  rules?: Partial<RuleParams>;
  onChange: (patch: Partial<RuleParams>) => void;
  disabled?: boolean;
  /** Always one column, the control under its label, for the create dialog. */
  stacked?: boolean;
}

/** The six rule parameters as rows: three segmented choices, three switches. */
export function RuleParameterRows({ rules, onChange, disabled, stacked }: RuleRowsProps) {
  const value = withDefaults(rules);
  // The row primitive's stacked form (the control under its label at every width), or under it on a phone only.
  const segRow = stacked ? BLOCK_ROW : SEG_ROW;
  return (
    <div>
      {RULE_CHOICES.map(({ key, label, note, options }) => (
        <div key={key} className={segRow}>
          <RowLabel label={label} hint={note} tag="With the rules build" />
          <ChoiceSegments
            label={label}
            hideLabel
            value={value[key]}
            onChange={(v) => onChange({ [key]: v })}
            options={options as readonly (readonly [RuleParams[typeof key], string])[]}
            disabled={disabled}
            className={stacked ? cn('w-full', TRACK_SEG) : SEG}
          />
        </div>
      ))}
      {RULE_SWITCHES.map(({ key, label, note }) => (
        <div key={key} className={ROW}>
          <RowLabel label={label} hint={note} tag="With the rules build" />
          <OnOff label={label} checked={value[key]} disabled={disabled} onChange={(on) => onChange({ [key]: on })} />
        </div>
      ))}
    </div>
  );
}
