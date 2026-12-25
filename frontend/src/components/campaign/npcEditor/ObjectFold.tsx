// Added for Mistwarden on 2026-12-25.
/**
 * What an object is made of, folded (SRD 5.1, Objects): its substance gives its Armor Class and, with its sturdiness, the
 * hit points the table suggests. The DM's alone, never sent to a player. With no substance the object rules are off for it.
 */

import { useEffect, useId, useState } from 'react';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { Row } from '@/components/ui/Row';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import type { Token, UpdateTokenRequest } from '@/types';
import { OBJECT_ARMOR_CLASS, objectArmorClass, objectHitPoints, type ObjectSubstance, type TokenObject } from '@/utils/rules/worldRules';
import { targetContext, type ContextMap, type ContextToken } from '@/utils/rules/targetContext';
import FoldHead from './FoldHead';
import Switch from './Switch';
import { NUMBER_BOX, SELECT_BOX } from './shared';

const SUBSTANCES = Object.keys(OBJECT_ARMOR_CLASS) as ObjectSubstance[];
const named = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The numbers the DM may set, with the server's bounds (backend validators/tokens.ts TokenObjectSchema). */
const NUMBERS: Array<{ field: 'ac' | 'damageThreshold' | 'breakDc'; label: string; note: string; min: number; max: number }> = [
  { field: 'ac', label: 'Armor Class', note: 'Empty: the one of its substance.', min: 1, max: 50 },
  { field: 'damageThreshold', label: 'Damage threshold', note: 'A hit for less does nothing.', min: 0, max: 100 },
  { field: 'breakDc', label: 'Break DC', note: 'A STR check to break it, kept for you.', min: 1, max: 30 },
];

/** A number typed into its box: saved on blur or Enter, held to its bounds; emptied, it is taken off. */
function NumberBox({ label, value, placeholder, min, max, onCommit }: { label: string; value: number | undefined; placeholder?: string; min: number; max: number; onCommit: (n: number | undefined) => void }) {
  const kept = value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(kept);
  useEffect(() => { setDraft(kept); }, [kept]);
  const commit = () => {
    if (draft.trim() === kept) return;
    if (draft.trim() === '') { onCommit(undefined); return; }
    const n = Math.round(Number(draft));
    if (!Number.isFinite(n)) { setDraft(kept); return; }
    const held = Math.max(min, Math.min(max, n));
    setDraft(String(held));
    if (held !== value) onCommit(held);
  };
  return (
    <input
      type="number" min={min} max={max} step={1}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
      aria-label={label}
      className={`${NUMBER_BOX} w-14`}
    />
  );
}

export default function ObjectFold({ token, feetPerSquare, save }: { token: Token; feetPerSquare: number; save: (changes: UpdateTokenRequest) => void }) {
  const id = useId();
  const object = token.object ?? null;
  // One value taken off is left out: the server keeps no empty field.
  const change = (next: Partial<TokenObject>) => {
    if (!object) return;
    save({ object: Object.fromEntries(Object.entries({ ...object, ...next }).filter(([, v]) => v !== undefined)) as unknown as TokenObject });
  };
  const self = { ...token, statBlock: null } as unknown as ContextToken;
  const size = targetContext(self, self, { tokens: [], feetPerSquare } as unknown as ContextMap).size;
  const suggested = object && size ? objectHitPoints(size, object.sturdiness) : null;
  const summary = object ? `${named(object.substance)}, AC ${object.ac ?? objectArmorClass(object.substance)}` : 'Not set';
  return (
    <FoldHead title="Substance" value={summary}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <FieldLabel htmlFor={id}>Made of</FieldLabel>
          <Select
            id={id}
            aria-label="Made of"
            value={object?.substance ?? ''}
            onChange={(e) => {
              const substance = e.target.value as ObjectSubstance | '';
              if (substance === '') save({ object: null });
              else if (object) change({ substance });
              else save({ object: { substance, sturdiness: 'resilient' } });
            }}
            className={SELECT_BOX}
          >
            <option value="">Not set</option>
            {SUBSTANCES.map((s) => <option key={s} value={s}>{`${named(s)}, AC ${objectArmorClass(s)}`}</option>)}
          </Select>
          <Hint>Attacks then meet its Armor Class, and poison and psychic damage do nothing. Players are not told.</Hint>
        </div>
        {object && (
          <>
            <ChoiceSegments label="Sturdiness" value={object.sturdiness} options={[['fragile', 'Fragile'], ['resilient', 'Resilient']] as const} onChange={(sturdiness) => { if (sturdiness !== object.sturdiness) change({ sturdiness }); }} />
            {suggested ? (
              <div className="grid gap-3">
                <Button variant="soft" disabled={token.hp?.max === suggested.average} onClick={() => save({ hp: { current: suggested.average, max: suggested.average, temp: 0 } })}>{`Use ${suggested.average} hit points`}</Button>
                <Hint>{`${suggested.dice} by its size and sturdiness.`}</Hint>
              </div>
            ) : <Hint>An object this large has hit points by section. Set them yourself.</Hint>}
            <div className="-my-3">
              {NUMBERS.map((n) => (
                <Row
                  key={n.field}
                  title={n.label}
                  line={n.note}
                  trailing={<NumberBox label={n.label} value={object[n.field]} placeholder={n.field === 'ac' ? String(objectArmorClass(object.substance)) : undefined} min={n.min} max={n.max} onCommit={(v) => change({ [n.field]: v })} />}
                />
              ))}
              <Switch title="Areas hit it" hint="Damaging areas on the map deal it damage." checked={object.takesAreas === true} onChange={(on) => change({ takesAreas: on || undefined })} />
            </div>
          </>
        )}
      </div>
    </FoldHead>
  );
}
