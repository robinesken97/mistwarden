// Added for Mistwarden on 2026-12-25.
// The frame of a long editor: segments for its sections, one section at a time under them. More than five do not fit a
// finger's segments beside each other, so a touch screen or a phone's width has a select in their place.

import type { ReactNode } from 'react';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BlockStack } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { SELECT_BOX } from './npcEditor/shared';

export default function EditorSections<T extends string>({ label, sections, value, onChange, segmentsClassName, children }: {
  /** What the segments name, for screen readers. */
  label: string;
  sections: readonly (readonly [T, string])[];
  value: T;
  onChange: (section: T) => void;
  /** For a choice that needs more than one row. */
  segmentsClassName?: string;
  /** The chosen section's blocks. */
  children: ReactNode;
}) {
  const narrow = useMediaQuery('(pointer: coarse), (max-width: 639px)');
  return (
    <BlockStack>
      {narrow && sections.length > 5 ? (
        <div className="fields-mid">
          <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={SELECT_BOX}>
            {sections.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </div>
      ) : <ChoiceSegments hideLabel label={label} value={value} options={sections} onChange={onChange} className={segmentsClassName} />}
      {/* Its own stack. A first group head that stands a box or two deep counts the 24 px above it in its own 28. */}
      <BlockStack className="[&>:first-child>.group-head:first-child]:[--sub-above:1.5rem] [&>:first-child>:first-child>.group-head:first-child]:[--sub-above:1.5rem] [&>:first-child>:first-child>:first-child>.group-head:first-child]:[--sub-above:1.5rem]">{children}</BlockStack>
    </BlockStack>
  );
}
