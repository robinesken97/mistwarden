/**
 * TokenRotationField
 * Which way a token faces, in Edit Token: whole degrees clockwise from the top
 * of its picture. The map's token menu turns it in steps; this box sets an
 * exact value. It saves on blur or Enter, so typing "135" is one save.
 */

import { useEffect, useState } from 'react';
import { Block, Hint } from '@/components/ui/Block';
import { facing } from '@/utils/tokenRotation';

interface TokenRotationFieldProps {
  /** The token's stored rotation. */
  value: number | undefined;
  /** The new facing, from 0 to 359, when it differs from `value`. */
  onCommit: (degrees: number) => void;
}

export default function TokenRotationField({ value, onCommit }: TokenRotationFieldProps) {
  const shown = facing(value);
  const [draft, setDraft] = useState(String(shown));
  useEffect(() => { setDraft(String(shown)); }, [shown]);

  const commit = () => {
    const typed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(typed)) { setDraft(String(shown)); return; }
    const degrees = facing(typed);
    setDraft(String(degrees));
    if (degrees !== shown) onCommit(degrees);
  };

  // The sub-header above ("Facing" in the quick editor) names the field, so no label of its own; the box is named for a screen reader.
  return (
    <Block>
      <input
        type="number"
        step={15}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        aria-label="Facing in degrees clockwise"
        className="input-field input-field-number w-full text-sm"
      />
      <Hint>
        Turns the token's picture clockwise, in degrees: 0 is as uploaded, 90 a quarter turn right. Right-click the token on the map to turn it in steps of 45.
      </Hint>
    </Block>
  );
}
