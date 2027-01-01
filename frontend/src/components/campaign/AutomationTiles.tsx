// Added for Mistwarden on 2026-12-12.
/**
 * The Rules tab's automation pieces, exported so other boards can reuse them:
 * the preset control, one rule as a row (name, the one-line note, the modes as segments at the right; "Always on" where there is no mode)
 * and a group of rows. They hold no state: the host saves
 * what onChange hands over.
 */

import { Fragment } from 'react';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { RowGroup } from '@/components/ui/Row';
import { BLOCK_ROW, RowLabel, SEG } from '@/components/ui/SettingsBlocks';
import {
  AUTOMATION_ALWAYS, AUTOMATION_GROUPS, AUTOMATION_PRESETS, AUTOMATION_PRESET_NOTES, AUTOMATION_PRESET_OPTIONS, AUTOMATION_TWO_STATE, PLAYER_RESULTS_OPTIONS, REACTION_TIMEOUT_OPTIONS, deriveAutomationPreset,
} from '@/constants/automation';
import type { AutomationKey, AutomationValues } from '@/constants/automation';

export const AUTOMATION_MODES = [['auto', 'Auto'], ['suggest', 'Suggest'], ['manual', 'By hand']] as const;
const TWO_STATE_MODES = AUTOMATION_MODES.filter(([mode]) => mode !== 'suggest');
export const DICE_OPTIONS = [['app', 'In app'], ['table', 'At the table']] as const;


/** Digital, Hybrid, Table and Custom with the line that says what the preset does. Custom is only what the rows make, so a preset locks it. */
export function AutomationPresetControl({ values, onPick }: { values: AutomationValues; onPick: (next: AutomationValues) => void }) {
  const preset = deriveAutomationPreset(values);
  return (
    <div className={BLOCK_ROW}>
      <RowLabel label="Preset" hint={AUTOMATION_PRESET_NOTES[preset]} />
      <ChoiceSegments
        label="Preset"
        hideLabel
        value={preset}
        onChange={(p) => { if (p !== 'custom') onPick({ ...values, ...AUTOMATION_PRESETS[p] }); }}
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
      <RowLabel label="Time to react" hint="How long a reaction card waits. With a limit it counts down and running out means Skip. The DM can resolve any open reaction. The presets leave it as set." />
      <ChoiceSegments label="Time to react" hideLabel value={values.reactionTimeout} options={REACTION_TIMEOUT_OPTIONS} className={SEG}
        onChange={(reactionTimeout) => onChange({ ...values, reactionTimeout })} />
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

/** Every group of the automation, a section header (16/600, round 7) over its rows; the time to react after Opportunity attacks, the player results after Effects on others. */
export function AutomationGroups({ values, onChange }: { values: AutomationValues; onChange: (next: AutomationValues) => void }) {
  return (
    <>
      {AUTOMATION_GROUPS.map(({ title, rules }) => (
        <RowGroup key={title} as="div" headAs="h4" title={title} role="group" aria-label={title}>
          {rules.map(({ key, label, note }) => (
            <Fragment key={key}>
              <AutomationRuleRow ruleKey={key} label={label} note={note} values={values} onChange={onChange} />
              {key === 'opportunityAttacks' && <ReactionTimeoutRow values={values} onChange={onChange} />}
              {key === 'effects' && <PlayerResultsRow values={values} onChange={onChange} />}
            </Fragment>
          ))}
        </RowGroup>
      ))}
    </>
  );
}
