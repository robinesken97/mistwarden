// Added for Mistwarden on 2026-12-23.
/** The two rows that add something: a condition from the list, and an effect named by hand (F/ActiveEffects AddEffect, copied). */

import { useState, type ReactNode } from 'react';
import { Plus, type LucideIcon } from 'lucide-react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Field from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { nameOption } from '@/components/ui/nameSymbol';
import type { HandEffectUntil } from '@/utils/sheetMechanics';
import { conditionKey, FIFTH_EDITION_CONDITIONS } from '@/utils/conditions';
import LastingChangeDialog, { type LastingChangeDialogProps } from '@/components/campaign/LastingChangeDialog';

const UNTIL: ReadonlyArray<readonly [HandEffectUntil, string]> = [['short', 'Short rest'], ['long', 'Long rest'], ['manual', 'Until ended']];
// Exhaustion is a level, set in its own row.
const ADDABLE = FIFTH_EDITION_CONDITIONS.filter((name) => conditionKey(name) !== 'exhausted');

/** A dashed ring with a plus beside the words (bogen-final .addrow). */
export function AddLine({ icon: Icon = Plus, children }: { icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className="flex min-h-10 items-center gap-3 text-sm font-semibold text-ink-secondary">
      <span className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-ink/22"><Icon aria-hidden="true" className="size-5" /></span>
      <span className="[text-box:trim-both_cap_alphabetic]">{children}</span>
    </span>
  );
}

/** A menu of the conditions with a check by each one held; a press puts it on or takes it off. */
export function AddCondition({ held, onToggle, keep }: { held: readonly string[]; onToggle: (name: string) => void; /** A held one the menu cannot take off. */ keep?: string }) {
  const has = new Set(held.map(conditionKey));
  const value = ADDABLE.filter((name) => has.has(conditionKey(name)));
  return (
    <div data-row-item="" data-add="">
      <div>
        <Select row multiple aria-label="Add condition" className="[&>svg]:hidden" value={value} display={<AddLine>Add condition</AddLine>} optionIcon={nameOption()}
          onChange={(e) => {
            const chosen = new Set(Array.from(e.target.selectedOptions, (o) => o.value));
            for (const name of ADDABLE) if (chosen.has(name) !== has.has(conditionKey(name))) onToggle(name);
          }}>
          {ADDABLE.map((name) => <option key={name} value={name} disabled={name === keep && has.has(conditionKey(name))}>{name}</option>)}
        </Select>
      </div>
    </div>
  );
}

/** The DM's lasting change, in its own window. */
export function AddLasting(target: Omit<LastingChangeDialogProps, 'onClose'>) {
  const [open, setOpen] = useState(false);
  return (
    <div data-row-item="" data-add="">
      <div>
        <button type="button" aria-haspopup="dialog" className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:outline-brand" onClick={() => setOpen(true)}>
          <AddLine>Lasting change</AddLine>
        </button>
      </div>
      {open && <LastingChangeDialog {...target} onClose={() => setOpen(false)} />}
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
    <div data-row-item="" data-add="" data-add-effect="">
      <div>
        {!open ? (
          <button type="button" className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:outline-brand" onClick={() => setOpen(true)}>
            <AddLine>Add effect</AddLine>
          </button>
        ) : (
          // Fields as in every dialog: a label over each, 24 px between them and 16 above the buttons, which fill the narrow panel.
          <div className="fields-mid flex flex-col gap-6 py-3">
            <Field label="Name" error={error || undefined}>
              {(field) => (
                <Input {...field} autoFocus placeholder="Mage Armor" maxLength={200} value={name}
                  onChange={(e) => { setName(e.target.value); setError(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { e.stopPropagation(); close(); } }} />
              )}
            </Field>
            <ChoiceSegments label="Lasts until" className="[&_[role=radio]]:h-11" value={until} onChange={(v) => setUntil(v as HandEffectUntil)} options={UNTIL.map(([v, l]) => [v, l])} />
            <div className="-mt-2 flex gap-2 *:flex-1">
              <Button type="button" variant="soft" onClick={close}>Cancel</Button>
              <Button type="button" variant="soft-accent" onClick={add}>Add</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
