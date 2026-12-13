// Added for Mistwarden on 2026-12-12.
/**
 * The Rules tab's automation pieces, exported so other boards can reuse them:
 * the preset control, one rule as a row (name, a "Coming" tag where nothing
 * reads the rule yet, the one-line note, the modes as segments at the right; "Always on" where there is no mode)
 * and a group of rows. They hold no state: the host saves
 * what onChange hands over.
 */

import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { RowLabel, SEG_ROW, Tag, TRACK_SEG } from '@/components/ui/SettingsBlocks';
import {
  AUTOMATION_ALWAYS, AUTOMATION_GROUPS, AUTOMATION_LIVE, AUTOMATION_PRESETS, AUTOMATION_PRESET_NOTES, AUTOMATION_PRESET_OPTIONS, deriveAutomationPreset,
} from '@/constants/automation';
import type { AutomationKey, AutomationValues } from '@/constants/automation';
import { cn } from '@/utils/cn';

const AUTOMATION_MODES = [['auto', 'Auto'], ['suggest', 'Suggest'], ['manual', 'By hand']] as const;
const DICE_OPTIONS = [['app', 'In app'], ['table', 'At the table']] as const;

/** The segments of one rule: 240 px wide from the tablet up, the row's width on a phone. */
const RULE_SEG = cn('w-full md:w-[240px] md:shrink-0', TRACK_SEG);

/** Digital, Hybrid, Table and Custom with the line that says what the preset does. Custom is only what the rows make, so a preset locks it. */
export function AutomationPresetControl({ values, onPick }: { values: AutomationValues; onPick: (next: AutomationValues) => void }) {
  const preset = deriveAutomationPreset(values);
  return (
    <div className={SEG_ROW}>
      <RowLabel label="Preset" hint={AUTOMATION_PRESET_NOTES[preset]} />
      <ChoiceSegments
        label="Preset"
        hideLabel
        value={preset}
        onChange={(p) => { if (p !== 'custom') onPick({ ...values, ...AUTOMATION_PRESETS[p] }); }}
        options={AUTOMATION_PRESET_OPTIONS}
        disabledValues={preset === 'custom' ? [] : ['custom']}
        className={cn('w-full md:w-[336px] md:shrink-0', TRACK_SEG)}
      />
    </div>
  );
}

/** One rule: its three modes, or In app and At the table for the dice. */
export function AutomationRuleRow({ ruleKey, label, note, values, onChange }: {
  ruleKey: AutomationKey; label: string; note: string; values: AutomationValues; onChange: (next: AutomationValues) => void;
}) {
  const always = AUTOMATION_ALWAYS.has(ruleKey);
  const coming = !always && !AUTOMATION_LIVE.has(ruleKey);
  return (
    <div className={SEG_ROW}>
      <RowLabel label={label} hint={note} tag={coming ? 'Coming' : undefined} />
      {always ? (
        // Nothing to choose: the table does it whatever a stored mode says (constants/automation.ts).
        <span className="self-start md:self-center"><Tag>Always on</Tag></span>
      ) : ruleKey === 'dice' ? (
        <ChoiceSegments label={label} hideLabel value={values.dice} options={DICE_OPTIONS} className={RULE_SEG} onChange={(dice) => onChange({ ...values, dice })} />
      ) : (
        // The whole map each time: the server stores what it is sent.
        <ChoiceSegments label={label} hideLabel value={values[ruleKey]} options={AUTOMATION_MODES} className={RULE_SEG} onChange={(mode) => onChange({ ...values, [ruleKey]: mode })} />
      )}
    </div>
  );
}

/** Every group of the automation, a heading over its rows. */
export function AutomationGroups({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  return (
    <>
      {AUTOMATION_GROUPS.map(({ title, rules }) => (
        <div key={title} role="group" aria-label={title}>
          <h3 className="mb-1 mt-6 font-body text-sm font-semibold text-ink-muted">{title}</h3>
          <div>
            {rules.map(({ key, label, note }) => <AutomationRuleRow key={key} ruleKey={key} label={label} note={note} values={values} onChange={onChange} />)}
          </div>
        </div>
      ))}
    </>
  );
}
