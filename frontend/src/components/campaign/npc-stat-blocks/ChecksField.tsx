// Added for Mistwarden on 2026-12-25.
// A stat block's list (damage types, conditions, senses) as the app's menu with check marks. A stored entry the menu
// does not know stays as a row of its own; "Other" opens the whole text to type.

import { useState, type ReactNode } from 'react';
import { Select } from '@/components/ui/Select';
import { EditorField } from '@/components/campaign/EditorWindow';
import { FIELD_BOX, NUMBER_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { cn } from '@/utils/cn';
import { distanceOf, holds, readChecks, withDistance, writeChecks } from './checks';

export interface CheckWord {
  word: string;
  label: string;
  icon?: ReactNode;
}

const OTHER = '__other__';

export default function ChecksField({ label, value, onChange, words, maxLength, distance, bare }: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  words: CheckWord[];
  maxLength: number;
  /** Senses: a checked word has its distance in a box under the menu. */
  distance?: boolean;
  /** The group head above already names it: no label of its own. */
  bare?: boolean;
}) {
  // 'entered': Enter closed the text box, and the menu's button takes the focus back.
  const [mode, setMode] = useState<'menu' | 'typing' | 'entered'>('menu');
  const entries = readChecks(value, distance);
  const known = words.map((w) => ({ ...w, value: entries.find((entry) => holds(entry, w.word, distance)) ?? w.word }));
  const own = entries.filter((entry) => !known.some((w) => w.value === entry));
  const wordOf = (entry: string) => known.find((w) => w.value === entry);

  const field = (control: ReactNode) => (bare ? control : <EditorField label={label}>{control}</EditorField>);

  if (mode === 'typing') {
    return field(
        <input type="text" autoFocus aria-label={label} value={value ?? ''} maxLength={maxLength} className={cn(FIELD_BOX, 'w-full')}
          onChange={(e) => onChange(e.target.value || undefined)}
          onBlur={() => setMode((now) => (now === 'typing' ? 'menu' : now))}
          // The editor may stand in a form: Enter closes the box and sends nothing.
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setMode('entered'); } }} />,
    );
  }

  return (
    <>
      {field(
        <Select multiple aria-label={label} value={entries} autoFocus={mode === 'entered'} className={cn(SELECT_BOX, 'h-auto! min-h-11 py-3! text-left')}
          menuLook={{ search: { label: `Search ${label.toLowerCase()}`, air: 12 } }}
          // A row without a symbol keeps its place, so all words stand in one column.
          // Closed, one entry's symbol is the select's own (at its left edge); of several, `display` names each with its symbol.
          optionIcon={(v, closed) => (v === OTHER || !words.some((w) => w.icon) || (closed && entries.length > 1) ? null : closed ? <span className="contents [&>*]:size-3.5">{wordOf(v)?.icon}</span> : wordOf(v)?.icon ?? <span aria-hidden="true" className="size-4 shrink-0" />)}
          display={
            <span className={cn('flex flex-wrap items-center gap-y-2 [.fields-mid_&]:justify-center', words.some((w) => w.icon) ? 'gap-x-3' : 'gap-x-1')}>
              {entries.length === 0 && <span className="text-ink-muted [text-box:trim-both_cap_alphabetic]">None</span>}
              {entries.map((entry, i) => (
                <span key={i} className="flex min-w-0 items-center gap-1.5">
                  {entries.length > 1 && wordOf(entry)?.icon}
                  <span className="min-w-0 [text-box:trim-both_cap_alphabetic]">{wordOf(entry)?.label ?? entry}{!wordOf(entry)?.icon && i < entries.length - 1 && ','}</span>
                </span>
              ))}
            </span>
          }
          onChange={(e) => {
            const chosen = Array.from(e.target.selectedOptions, (o) => o.value);
            if (chosen.includes(OTHER)) { setMode('typing'); return; }
            onChange(writeChecks([...entries.filter((entry) => chosen.includes(entry)), ...chosen.filter((entry) => !entries.includes(entry))]));
          }}
        >
          {known.map((w) => <option key={w.word} value={w.value}>{w.label}</option>)}
          {own.map((entry, i) => <option key={i} value={entry}>{entry}</option>)}
          <option value={OTHER} data-rule="">Other</option>
        </Select>,
      )}
      {/* Two boxes to a row; an odd last one takes the whole row. */}
      {distance && entries.some(wordOf) && (
        <div className="field-row grid grid-cols-2 gap-x-2 gap-y-6 [&>:last-child:nth-child(odd)]:col-span-2">
          {entries.flatMap((entry) => wordOf(entry) ?? []).map((w) => (
            <EditorField key={w.word} label={`${w.label} (ft.)`}>
              <input type="number" min={0} aria-label={`${w.label} distance in feet`} value={distanceOf(w.value)} className={cn(NUMBER_BOX, 'w-full')}
                onChange={(e) => onChange(writeChecks(entries.map((entry) => (entry === w.value ? withDistance(entry, e.target.value) : entry))))} />
            </EditorField>
          ))}
        </div>
      )}
    </>
  );
}
