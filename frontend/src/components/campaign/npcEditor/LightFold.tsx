// Added for Mistwarden on 2026-12-25.
/**
 * The light a token carries and the way it faces, folded. The presets, colours and bounds are TokenLightField's (the
 * Token Manager's), drawn as the sketch draws them: a select, two boxes, swatches.
 */

import { useEffect, useId, useState } from 'react';
import { LIGHT_COLOR_PRESETS, LIGHT_PRESETS } from '@/components/campaign/GmLightControls';
import { presetNameOf } from '@/components/campaign/map/mapControlItems';
import { fitted, MAX_RADIUS, UNLIT } from '@/components/campaign/TokenLightField';
import TokenRotationField from '@/components/campaign/TokenRotationField';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import { facing } from '@/utils/tokenRotation';
import type { CarriedLight } from '@/types/walls';
import type { Token, UpdateTokenRequest } from '@/types';
import FoldHead from './FoldHead';
import Switch from './Switch';
import { NUMBER_BOX, SELECT_BOX } from './shared';

function RadiusField({ label, name, value, onCommit }: { label: string; name: string; value: number; onCommit: (n: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(n)) { setDraft(String(value)); return; }
    if (n !== value) onCommit(n);
  };
  return (
    <div className="flex flex-col gap-3">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <input
        id={id}
        type="number" min={0} max={MAX_RADIUS} step={0.5}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        aria-label={`${name} light radius in grid squares`}
        className={`${NUMBER_BOX} w-22`}
      />
    </div>
  );
}

export default function LightFold({ token, save }: { token: Token; save: (changes: UpdateTokenRequest) => void }) {
  const lit = token.light?.enabled === true;
  const light: CarriedLight = token.light ?? UNLIT;
  const change = (next: Partial<CarriedLight>) => save({ light: fitted({ ...light, ...next }) });
  const preset = presetNameOf(LIGHT_PRESETS, light.brightRadius, light.dimRadius);
  const turned = facing(token.rotation);
  const summary = [lit ? preset === 'Custom' ? 'Custom light' : preset : 'No light', turned !== 0 && `facing ${turned}`].filter(Boolean).join(', ');
  const lightNote = <Hint>Lit at the token and moves with it. Players see by it only while they can see the token.</Hint>;
  return (
    <FoldHead title="Light and facing" value={summary}>
      {/* The switch row brings its own 12 px of air, which this column hides from the head (the sketch: 16 to the row). */}
      <div className="-mt-3 flex flex-col gap-6">
        <div className={cn(lit && '-mb-2')}>
          <Switch title="Carries a light" hint="A torch or lamp that moves with it." checked={lit} onChange={(on) => change({ enabled: on })} />
        </div>
        {lit && (
          <>
            <div className="flex flex-col gap-3">
              <FieldLabel as="div">Light source</FieldLabel>
              <Select
                aria-label="Light source"
                value={preset}
                onChange={(e) => { const p = LIGHT_PRESETS.find((x) => x.label === e.target.value); if (p) change({ brightRadius: p.bright, dimRadius: p.dim }); }}
                className={SELECT_BOX}
              >
                {LIGHT_PRESETS.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}
                {preset === 'Custom' && <option value="Custom">Custom</option>}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <RadiusField label="Bright, in squares" name="Bright" value={light.brightRadius} onCommit={(n) => change({ brightRadius: n })} />
              <RadiusField label="Dim, in squares" name="Dim" value={light.dimRadius} onCommit={(n) => change({ dimRadius: n })} />
            </div>
            <div className="flex flex-col gap-2">
              <FieldLabel as="div">Light color</FieldLabel>
              <div role="group" aria-label="Light color" className="flex h-11 items-center justify-between px-1">
                {LIGHT_COLOR_PRESETS.map((c) => (
                  <button
                    key={c.value} type="button"
                    aria-label={c.label}
                    aria-pressed={light.color === c.value}
                    title={`${c.label}.`}
                    onClick={() => change({ color: c.value })}
                    className={cn('hit-44 size-7 rounded-full', light.color === c.value && 'shadow-[0_0_0_2px_var(--color-surface),0_0_0_4px_var(--color-ink)]')}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
              {lightNote}
            </div>
          </>
        )}
        {!lit && lightNote}
        <TokenRotationField value={token.rotation} onCommit={(rotation) => save({ rotation })} />
      </div>
    </FoldHead>
  );
}
