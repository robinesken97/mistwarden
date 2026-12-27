// Added for Mistwarden on 2026-12-25.
/** The token's senses, folded: a row per radius in squares, the linked sheet's values beside them, and the three switches. */

import { useEffect, useState } from 'react';
import { squaresForFeet, MAX_SIGHT_RADIUS, SENSE_ICON, useLinkedSheet } from '@/components/campaign/TokenVisionField';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { Row } from '@/components/ui/Row';
import StateIcon from '@/components/ui/StateIcon';
import { cn } from '@/utils/cn';
import { sheetSenseFeet, type TokenSense } from '@/utils/senses';
import { formSensed } from '@/utils/visibilityRule';
import type { Token, UpdateTokenRequest } from '@/types';
import FoldHead from './FoldHead';
import Switch from './Switch';
import { NUMBER_BOX } from './shared';

const SENSES: { sense: TokenSense; field: 'sightRadius' | 'blindsightRadius' | 'truesightRadius'; label: string; note: string }[] = [
  { sense: 'darkvision', field: 'sightRadius', label: 'Darkvision', note: 'How far this token makes things out with no light. Lit things are seen at any distance.' },
  { sense: 'blindsight', field: 'blindsightRadius', label: 'Blindsight', note: 'How far it senses without sight, through walls too.' },
  { sense: 'truesight', field: 'truesightRadius', label: 'Truesight', note: 'How far it sees in the dark, sees invisible things and sees through illusions.' },
];

/** A radius typed into its box: saved on blur or Enter; a box left untouched is not rounded (60 ft at 25 ft a square is 2.4). */
function RadiusBox({ label, value, onCommit }: { label: string; value: number; onCommit: (squares: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = () => {
    if (draft.trim() !== '' && Number(draft) === value) return;
    const n = Math.round(Number(draft));
    if (!Number.isFinite(n)) { setDraft(String(value)); return; }
    const squares = Math.max(0, Math.min(MAX_SIGHT_RADIUS, n));
    setDraft(String(squares));
    if (squares !== value) onCommit(squares);
  };
  return (
    <input
      type="number"
      min={0}
      max={MAX_SIGHT_RADIUS}
      step={1}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
      aria-label={`${label} in grid squares`}
      className={`${NUMBER_BOX} w-14`}
    />
  );
}

const inSquares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export default function SensesFold({ token, feetPerSquare, save }: { token: Token; feetPerSquare: number; save: (changes: UpdateTokenRequest) => void }) {
  // A linked character's sheet, for its senses beside the token's.
  const sheet = useLinkedSheet(token.characterId);
  // In a form the form's senses hold, not the token's or the sheet's own: shown and changed here (the server writes them).
  const holds = formSensed(token);
  const rows = SENSES.map((s) => {
    const value = holds[s.field] ?? 0;
    const feet = sheet === undefined || token.formSight ? undefined : sheetSenseFeet(sheet, s.sense);
    return { ...s, value, feet, squares: feet ? squaresForFeet(feet, feetPerSquare) : undefined };
  });
  const differing = rows.filter((r) => r.squares !== undefined && Math.abs(r.squares - r.value) > 1e-9);
  const summary = rows.filter((r) => r.value > 0).map((r) => `${r.label} ${inSquares(r.value)}`).join(', ');
  return (
    <FoldHead title="Senses" value={summary}>
      <div>
        <Hint className="-mt-1 text-center">In squares, {feetPerSquare} ft each.</Hint>
        <div className="mt-3">
          {rows.map((r) => (
            <Row
              key={r.sense}
              title={<><span aria-hidden="true" data-ink-gap="" className={cn('mr-1.5 inline-block', ICON_ON_CAPS_16)}><StateIcon name={SENSE_ICON[r.sense]} size={16} /></span>{r.label}</>}
              line={<>{r.note}{r.feet !== undefined && <span className="block">Sheet: {r.squares === undefined ? 'none' : inSquares(r.squares)}</span>}</>}
              trailing={<RadiusBox label={r.label} value={r.value} onCommit={(n) => save({ [r.field]: n })} />}
            />
          ))}
          {differing.length > 0 && (
            <div className="grid border-b border-hairline pt-1 pb-3">
              <Button variant="soft" onClick={() => save(Object.fromEntries(differing.map((r) => [r.field, r.squares])))}>Use the sheet’s values</Button>
            </div>
          )}
          <Switch title="Vision" hint="Off: its controller sees nothing through it. The token is still shown." checked={token.visionEnabled !== false} onChange={(on) => save({ visionEnabled: on })} />
          <Switch title="Sees invisible" hint="Invisible creatures and objects show up." checked={token.seesInvisible === true} onChange={(on) => save({ seesInvisible: on })} />
          <Switch title="Ignores magical darkness" hint="Darkvision works in Darkness spells." checked={holds.ignoresMagicalDarkness === true} onChange={(on) => save({ ignoresMagicalDarkness: on })} />
        </div>
      </div>
    </FoldHead>
  );
}
