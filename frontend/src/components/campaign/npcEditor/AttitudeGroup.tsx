// Added for Mistwarden on 2027-01-01.
/** The DM's note of how an NPC takes to the party, with what a Charisma check can get from it then. Never sent to players. */

import Field from '@/components/ui/Field';
import { Select } from '@/components/ui/Input';
import { SELECT_BOX } from './shared';
import type { TokenAttitude, TokenDisposition } from '@/types';

/** By attitude, what the creature does at a DC of 0, 10 and 20. */
export const CONVERSATION_DCS: Readonly<Record<TokenAttitude, ReadonlyArray<readonly [number, string]>>> = {
  friendly: [[0, 'Does what is asked where it costs and risks nothing.'], [10, 'Takes a small risk or gives something up.'], [20, 'Takes a great risk or gives up much.']],
  indifferent: [[0, 'Neither helps nor harms.'], [10, 'Does what is asked where it costs and risks nothing.'], [20, 'Takes a small risk or gives something up.']],
  hostile: [[0, 'Works against the party, even at some risk.'], [10, 'Neither helps nor harms.'], [20, 'Does what is asked where it costs and risks nothing.']],
};

const WORDS: Readonly<Record<TokenAttitude, string>> = { friendly: 'Friendly', indifferent: 'Indifferent', hostile: 'Hostile' };

export default function AttitudeGroup({ value, disposition, onChange }: { value: TokenAttitude | null; disposition: TokenDisposition | null; onChange: (attitude: TokenAttitude | null) => void }) {
  // Left as it is, the attitude is the disposition's.
  const own = disposition === 'neutral' ? 'indifferent' : disposition;
  const attitude = value ?? own;
  return (
    <div className="flex flex-col gap-3">
      <Field label="Attitude in conversation">
        {(control) => (
          <Select {...control} className={SELECT_BOX} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as TokenAttitude | null)}>
            <option value="">{own ? `As its disposition (${WORDS[own].toLowerCase()})` : 'Not set'}</option>
            {Object.entries(WORDS).map(([key, word]) => <option key={key} value={key}>{word}</option>)}
          </Select>
        )}
      </Field>
      {attitude && (
        <dl aria-label="Conversation DCs" className="flex flex-col gap-2 text-sm leading-5">
          {CONVERSATION_DCS[attitude].map(([dc, does]) => (
            <div key={dc} className="flex gap-3">
              <dt className="w-12 shrink-0 font-bold text-ink tabular-nums">DC {dc}</dt>
              <dd className="text-ink-secondary">{does}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
