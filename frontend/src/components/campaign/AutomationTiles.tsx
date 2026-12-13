// Added for Mistwarden on 2026-12-12.
/**
 * The Rules tab's automation pieces, exported so other boards can reuse them:
 * the preset control, one rule as a tile (name, note, segments, a "Coming"
 * tag where nothing reads the rule yet) and a group of tiles in 1, 2 or 3
 * columns. They hold no state: the host saves what onChange hands over.
 */

import ChoiceSegments from '@/components/ui/ChoiceSegments';
import {
  AUTOMATION_GROUPS, AUTOMATION_LIVE, AUTOMATION_PRESETS, AUTOMATION_PRESET_NOTES, AUTOMATION_PRESET_OPTIONS, deriveAutomationPreset,
} from '@/constants/automation';
import type { AutomationKey, AutomationValues } from '@/constants/automation';
import { cn } from '@/utils/cn';

const AUTOMATION_MODES = [['auto', 'Auto'], ['suggest', 'Suggest'], ['manual', 'By hand']] as const;
const DICE_OPTIONS = [['app', 'In app'], ['table', 'At the table']] as const;
const SUB_LINE = 'text-[13px] text-ink-muted';
/** The boards' darker, outlined track. */
const TILE_SEG = '[&_[role=radiogroup]]:bg-canvas [&_[role=radiogroup]]:ring-1 [&_[role=radiogroup]]:ring-inset [&_[role=radiogroup]]:ring-ink/10';

/** Digital, Hybrid, Table and Custom with the line that says what the preset does. Custom is only what the tiles make, so a preset locks it. */
export function AutomationPresetControl({ values, onPick }: { values: AutomationValues; onPick: (next: AutomationValues) => void }) {
  const preset = deriveAutomationPreset(values);
  return (
    <div className="mt-3.5">
      <div className={SUB_LINE}>Preset</div>
      <ChoiceSegments
        label="Preset"
        hideLabel
        value={preset}
        onChange={(p) => { if (p !== 'custom') onPick(AUTOMATION_PRESETS[p]); }}
        options={AUTOMATION_PRESET_OPTIONS}
        disabledValues={preset === 'custom' ? [] : ['custom']}
        className={cn('mt-2', TILE_SEG)}
      />
      <p className={cn(SUB_LINE, 'mt-2')}>{AUTOMATION_PRESET_NOTES[preset]}</p>
    </div>
  );
}

/** One rule: its three modes, or In app and At the table for the dice. */
export function AutomationRuleTile({ ruleKey, label, note, values, onChange }: {
  ruleKey: AutomationKey; label: string; note: string; values: AutomationValues; onChange: (next: AutomationValues) => void;
}) {
  const coming = !AUTOMATION_LIVE.has(ruleKey);
  return (
    <div className="relative flex flex-col rounded-xl border border-ink/10 p-3">
      <span className={cn('min-h-5 text-[1rem] font-semibold text-ink', coming && 'pr-20')}>{label}</span>
      {coming && <span className="absolute right-2.5 top-2.5 inline-flex h-5 items-center rounded-full border border-warning/50 px-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-warning-ink">Coming</span>}
      <p className={cn(SUB_LINE, 'mt-1.5 flex-1')}>{note}</p>
      {ruleKey === 'dice' ? (
        <ChoiceSegments label={label} hideLabel value={values.dice} options={DICE_OPTIONS} className={cn('mt-2.5', TILE_SEG)} onChange={(dice) => onChange({ ...values, dice })} />
      ) : (
        // The whole map each time: the server stores what it is sent.
        <ChoiceSegments label={label} hideLabel value={values[ruleKey]} options={AUTOMATION_MODES} className={cn('mt-2.5', TILE_SEG)} onChange={(mode) => onChange({ ...values, [ruleKey]: mode })} />
      )}
    </div>
  );
}

/** Every group of the automation, a heading over its tiles. */
export function AutomationGroups({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  return (
    <>
      {AUTOMATION_GROUPS.map(({ title, rules }) => (
        <div key={title} role="group" aria-label={title}>
          <h3 className="mb-2 mt-5 flex h-4 items-center text-xs font-semibold uppercase tracking-[0.1em] text-brand-ink">{title}</h3>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {rules.map(({ key, label, note }) => <AutomationRuleTile key={key} ruleKey={key} label={label} note={note} values={values} onChange={onChange} />)}
          </div>
        </div>
      ))}
    </>
  );
}
