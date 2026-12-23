// Added for Mistwarden on 2026-12-23.
/** The two rows that add something: a condition from the list, and an effect named by hand (F/ActiveEffects AddEffect, copied). */

import { useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import type { HandEffectUntil } from '@/utils/sheetMechanics';
import { conditionKey, FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';

const UNTIL: ReadonlyArray<readonly [HandEffectUntil, string]> = [['short', 'Short rest'], ['long', 'Long rest'], ['manual', 'Until ended']];

/** A dashed ring with a plus beside the words (bogen-final .addrow). */
function AddLine({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-h-10 items-center gap-3 text-sm font-semibold text-ink-secondary">
      <span className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-ink/22"><Plus aria-hidden="true" className="size-5" /></span>
      <span className="[text-box:trim-both_cap_alphabetic]">{children}</span>
    </span>
  );
}

/** A menu of the conditions with a check by each one held; a press puts it on or takes it off. */
export function AddCondition({ held, onToggle }: { held: readonly string[]; onToggle: (name: string) => void }) {
  const has = new Set(held.map(conditionKey));
  const value = FIFTH_EDITION_CONDITIONS.filter((name) => has.has(conditionKey(name)));
  return (
    <div data-row-item="">
      <div>
        <Select row multiple aria-label="Add condition" className="[&>svg]:hidden" value={value} display={<AddLine>Add condition</AddLine>}
          onChange={(e) => {
            const chosen = new Set(Array.from(e.target.selectedOptions, (o) => o.value));
            for (const name of FIFTH_EDITION_CONDITIONS) if (chosen.has(name) !== has.has(conditionKey(name))) onToggle(name);
          }}>
          {FIFTH_EDITION_CONDITIONS.map((name) => <option key={name} value={name}>{name}</option>)}
        </Select>
      </div>
    </div>
  );
}

export function AddEffect({ onAdd }: { onAdd: (name: string, until: HandEffectUntil) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [until, setUntil] = useState<HandEffectUntil>('long');
  const [error, setError] = useState('');
  const close = () => { setOpen(false); setName(''); setUntil('long'); setError(''); };
  const add = () => {
    if (!name.trim()) return setError('Give the effect a name.');
    onAdd(name, until);
    close();
  };
  return (
    <div data-row-item="" data-add-effect="">
      <div>
        {!open ? (
          <button type="button" className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:outline-brand" onClick={() => setOpen(true)}>
            <AddLine>Add effect</AddLine>
          </button>
        ) : (
          <div className="flex flex-col gap-3 py-3">
            <Input autoFocus aria-label="Effect name" placeholder="Mage Armor" maxLength={200} value={name}
              onChange={(e) => { setName(e.target.value); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { e.stopPropagation(); close(); } }} />
            <ChoiceSegments label="Lasts until" hideLabel value={until} onChange={(v) => setUntil(v as HandEffectUntil)} options={UNTIL.map(([v, l]) => [v, l])} />
            {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="soft" onClick={close}>Cancel</Button>
              <Button type="button" variant="soft-accent" onClick={add}>Add</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
