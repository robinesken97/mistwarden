/**
 * TokenRotationField
 * Which way a token faces, in Edit Token: whole degrees clockwise from the top
 * of its picture. The map's token menu turns it in steps; this box sets an
 * exact value. It saves on blur or Enter, so typing "135" is one save.
 */

import { useEffect, useId, useState } from 'react';
import { Block, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from './npcEditor/shared';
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
  const id = useId();
  useEffect(() => { setDraft(String(shown)); }, [shown]);

  const commit = () => {
    const typed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(typed)) { setDraft(String(shown)); return; }
    const degrees = facing(typed);
    setDraft(String(degrees));
    if (degrees !== shown) onCommit(degrees);
  };

  return (
    <Block>
      <FieldLabel htmlFor={id}>Facing, in degrees</FieldLabel>
      <input
        id={id}
        type="number"
        step={15}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        aria-label="Facing in degrees clockwise"
        className={`${NUMBER_BOX} w-22`}
      />
      <Hint>Turns the picture clockwise: 90 is a quarter turn right. Rotate, in the token’s menu on the map, turns it in steps of 45.</Hint>
    </Block>
  );
}
