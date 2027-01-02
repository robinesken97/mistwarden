// Added for Mistwarden on 2026-12-12.
/**
 * The Rules tab's automation pieces, exported so other boards can reuse them:
 * the preset control and one rule as a row (name, the one-line note, the modes as segments under it; "Always on" where there is no mode).
 * They hold no state: the host saves what onPick and onChange hand over.
 */

import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BLOCK_ROW, RowLabel, SEG } from '@/components/ui/SettingsBlocks';
import {
  AUTOMATION_ALWAYS, AUTOMATION_DEFAULTS, AUTOMATION_PRESET_NOTES, AUTOMATION_PRESET_OPTIONS, AUTOMATION_TWO_STATE, PLAYER_RESULTS_OPTIONS, REACTION_TIMEOUT_OPTIONS, deriveAutomationPreset,
} from '@/constants/automation';
import type { AutomationKey, AutomationPreset, AutomationValues } from '@/constants/automation';

export const AUTOMATION_MODES = [['auto', 'Auto'], ['suggest', 'Suggest'], ['manual', 'By hand']] as const;
const TWO_STATE_MODES = AUTOMATION_MODES.filter(([mode]) => mode !== 'suggest');
const ENCOUNTER_OPTIONS = [['suggest', 'Suggest'], ['off', 'Off']] as const;
export const DICE_OPTIONS = [['app', 'In app'], ['table', 'At the table']] as const;


/** Nothing has been chosen yet: what a new campaign starts with matches no preset, but is no mix of the DM's own either. */
const untouched = (values: AutomationValues) => (Object.keys(AUTOMATION_DEFAULTS) as Array<keyof AutomationValues>)
  .every((k) => k === 'reactionTimeout' || k === 'playerResults' || values[k] === AUTOMATION_DEFAULTS[k]);

/** Digital, Hybrid, Table and Custom with the line that says what the preset does. Custom is only what the rows make, so a preset locks it. */
export function AutomationPresetControl({ values, onPick }: { values: AutomationValues; onPick: (preset: Exclude<AutomationPreset, 'custom'>) => void }) {
  const preset = deriveAutomationPreset(values);
  return (
    <div className={BLOCK_ROW}>
      <RowLabel label="How you play" hint={untouched(values) ? 'What a new campaign starts with. Pick what fits your table: Digital, Hybrid or Table.' : AUTOMATION_PRESET_NOTES[preset]} />
      <ChoiceSegments
        label="How you play"
        hideLabel
        value={preset}
        onChange={(p) => { if (p !== 'custom' && p !== preset) onPick(p); }}
        options={AUTOMATION_PRESET_OPTIONS}
        disabledValues={preset === 'custom' ? [] : ['custom']}
        className={SEG}
      />
    </div>
  );
}

/** One rule: its three modes (two where Suggest has no meaning), or In app and At the table for the dice. */
export function AutomationRuleRow({ ruleKey, label, note, values, onChange }: {
  ruleKey: AutomationKey; label: string; note: string; values: AutomationValues; onChange: (next: AutomationValues) => void;
}) {
  const always = AUTOMATION_ALWAYS.has(ruleKey);
  return (
    <div className={BLOCK_ROW}>
      {/* Nothing to choose where it is always on: the table does it whatever a stored mode says (constants/automation.ts), so the word starts the second line. */}
      <RowLabel label={label} hint={note} tag={always ? 'Always on' : undefined} />
      {always ? null : ruleKey === 'dice' ? (
        <ChoiceSegments label={label} hideLabel value={values.dice} options={DICE_OPTIONS} className={SEG} onChange={(dice) => onChange({ ...values, dice })} />
      ) : (
        // The whole map each time: the server stores what it is sent.
        <ChoiceSegments label={label} hideLabel value={values[ruleKey]} options={AUTOMATION_TWO_STATE.has(ruleKey) ? TWO_STATE_MODES : AUTOMATION_MODES} className={SEG} onChange={(mode) => onChange({ ...values, [ruleKey]: mode })} />
      )}
    </div>
  );
}

/** How long a reaction card waits (act mock 18): no limit, 30 s or 1 min. No preset changes it. */
export function ReactionTimeoutRow({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  return (
    <div className={BLOCK_ROW}>
      <RowLabel label="Time to react" hint="How long a reaction card waits. With a limit it counts down and running out means Skip. The DM can resolve any open reaction. Choosing a preset does not change this." />
      <ChoiceSegments label="Time to react" hideLabel value={values.reactionTimeout} options={REACTION_TIMEOUT_OPTIONS} className={SEG}
        onChange={(reactionTimeout) => onChange({ ...values, reactionTimeout })} />
    </div>
  );
}

/** Whether the DM is told of hostile creatures and characters that come into each other's sight. 5E campaigns alone; no preset changes it. */
export function EncountersRow({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  return (
    <div className={BLOCK_ROW}>
      <RowLabel label="Encounters" hint={`${values.encounters === 'off' ? 'No message when hostile creatures and characters come into sight.' : 'Tells you when hostile creatures and characters come into sight, and prepares combat.'} Choosing a preset does not change this.`} />
      <ChoiceSegments label="Encounters" hideLabel value={values.encounters ?? 'suggest'} options={ENCOUNTER_OPTIONS} className={SEG}
        onChange={(encounters) => onChange({ ...values, encounters })} />
    </div>
  );
}

/** Whether the DM is told that hostile creatures are near before anybody sees them. Off with the row above. */
export function EncountersNearRow({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  const off = values.encounters === 'off';
  return (
    <div className={BLOCK_ROW}>
      <RowLabel label="Creatures near" hint={off ? 'Needs Encounters on Suggest.' : values.encountersNear === 'off' ? 'No message when creatures are near.' : 'Tells you before anyone is in sight, and asks whether the party sneaks.'} />
      <ChoiceSegments label="Creatures near" hideLabel value={off ? 'off' : values.encountersNear ?? 'suggest'} options={ENCOUNTER_OPTIONS} disabled={off} className={SEG}
        onChange={(encountersNear) => onChange({ ...values, encountersNear })} />
    </div>
  );
}

/** When a player's attack or spell takes effect: with the DM's Apply, or at once where the server decided it. No preset changes it. */
export function PlayerResultsRow({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  return (
    <div className={BLOCK_ROW}>
      <RowLabel label="Player results" hint={values.playerResults === 'apply' ? 'What the app cannot decide waits for the DM.' : 'The DM applies every attack and spell.'} />
      <ChoiceSegments label="Player results" hideLabel value={values.playerResults} options={PLAYER_RESULTS_OPTIONS} className={SEG}
        onChange={(playerResults) => onChange({ ...values, playerResults })} />
    </div>
  );
}
