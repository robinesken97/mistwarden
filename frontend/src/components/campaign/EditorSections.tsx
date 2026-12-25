// Added for Mistwarden on 2026-12-25.
// The frame of a long editor: segments for its sections, one section at a time under them.

import type { ReactNode } from 'react';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BlockStack } from '@/components/ui/Block';

export default function EditorSections<T extends string>({ label, sections, value, onChange, children }: {
  /** What the segments name, for screen readers. */
  label: string;
  sections: readonly (readonly [T, string])[];
  value: T;
  onChange: (section: T) => void;
  /** The chosen section's blocks. */
  children: ReactNode;
}) {
  return (
    <BlockStack>
      <ChoiceSegments hideLabel label={label} value={value} options={sections} onChange={onChange} />
      {/* Its own stack: the first group head stands 24 px under the segments, as under any block. */}
      <BlockStack>{children}</BlockStack>
    </BlockStack>
  );
}
