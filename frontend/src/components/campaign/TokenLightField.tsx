/**
 * TokenLightField
 * The light a token carries (a torch, a lantern), wherever the GM edits a
 * token: the Token Manager when placing, the Quick Editor afterwards. Lit at
 * the token's centre, it moves with the token. The presets and colours are
 * the Lights panel's, so a carried torch is the torch placed on the map.
 *
 * Every change is one save: the switch, a preset and a colour at once, a
 * radius on blur or Enter, so typing "12" is not one save per digit.
 */

import { useEffect, useId, useState, type ReactNode } from 'react';
import { Lightbulb, Palette, Sun, SunMedium } from 'lucide-react';
import type { CarriedLight } from '@/types/walls';
import { LIGHT_COLOR_PRESETS, MIN_DIM_SQUARES, lightPresets } from './GmLightControls';
import { flickers } from './map/layers/fireGlow';
import { presetNameOf } from './map/mapControlItems';
import { NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import { Hint } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';

export const MAX_RADIUS = 100;

interface TokenLightFieldProps {
  value: CarriedLight | null | undefined;
  onChange: (light: CarriedLight | null) => void;
  /** The map's scale, which the presets follow. */
  feetPerSquare: number;
}

/** A token that carries none yet: the Torch, warm, not lit. */
export function unlit(feetPerSquare: number): CarriedLight {
  const presets = lightPresets(feetPerSquare);
  const torch = presets.find((p) => p.label === 'Torch') ?? presets[0];
  return { brightRadius: torch.bright, dimRadius: torch.dim, color: LIGHT_COLOR_PRESETS[0].value, enabled: false };
}

/** Radii the server takes: dim at least bright and at least half a square, both at most MAX_RADIUS. */
export function fitted(light: CarriedLight): CarriedLight {
  const bright = Math.max(0, Math.min(MAX_RADIUS, light.brightRadius));
  const dim = Math.max(bright, MIN_DIM_SQUARES, Math.min(MAX_RADIUS, light.dimRadius));
  return { ...light, brightRadius: bright, dimRadius: dim };
}

/** The same light on a map of another scale: as many feet as before. */
export const lightAtScale = (light: CarriedLight, from: number, to: number): CarriedLight =>
  fitted({ ...light, brightRadius: (light.brightRadius * from) / to, dimRadius: (light.dimRadius * from) / to });

function RadiusField({ icon, label, name, value, onCommit }: { icon: ReactNode; label: string; name: string; value: number; onCommit: (n: number) => void }) {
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
      <FieldLabel htmlFor={id} icon={icon}>{label}</FieldLabel>
      <input
        id={id}
        type="number" min={0} max={MAX_RADIUS} step={0.5}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        aria-label={`${name} light radius in grid squares`}
        className={`${NUMBER_BOX} w-full`}
      />
    </div>
  );
}

/** What a lit token's light is set with: the source, its two radii, its colour. */
export function LightFields({ light, change, feetPerSquare }: { light: CarriedLight; change: (next: Partial<CarriedLight>) => void; feetPerSquare: number }) {
  const presets = lightPresets(feetPerSquare);
  const preset = presetNameOf(presets, light.brightRadius, light.dimRadius);
  return (
    <>
      <div className="flex flex-col gap-3">
        <FieldLabel as="div" icon={<Lightbulb />}>Light source</FieldLabel>
        <Select
          aria-label="Light source"
          value={preset}
          onChange={(e) => { const p = presets.find((x) => x.label === e.target.value); if (p) change({ brightRadius: p.bright, dimRadius: p.dim }); }}
          className={SELECT_BOX}
        >
          {presets.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}
          {preset === 'Custom' && <option value="Custom">Custom</option>}
        </Select>
      </div>
      <div className="field-row grid grid-cols-2 gap-2">
        <RadiusField icon={<Sun />} label="Bright, in squares" name="Bright" value={light.brightRadius} onCommit={(n) => change({ brightRadius: n })} />
        <RadiusField icon={<SunMedium />} label="Dim, in squares" name="Dim" value={light.dimRadius} onCommit={(n) => change({ dimRadius: n })} />
      </div>
      <div className="flex flex-col gap-2">
        <FieldLabel as="div" icon={<Palette />}>Light color</FieldLabel>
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
        <Hint className="in-[.fields-mid]:text-center">Lit at the token and moves with it. Players see by it only while they can see the token.</Hint>
      </div>
    </>
  );
}

export default function TokenLightField({ value, onChange, feetPerSquare }: TokenLightFieldProps) {
  const lit = value?.enabled === true;
  const light: CarriedLight = value ?? unlit(feetPerSquare);
  const change = (next: Partial<CarriedLight>) => onChange(fitted({ ...light, ...next }));

  return (
    <div className="mb-u24 flex flex-col gap-6">
      <SettingsRow bare className="min-h-0!" label="Carries a light" hint="A torch or lamp that moves with it.">
        <OnOff label="Carries a light" checked={lit} onChange={(on) => change({ enabled: on })} />
      </SettingsRow>
      {lit && <LightFields light={light} change={change} feetPerSquare={feetPerSquare} />}
      {lit && (
        <SettingsRow bare className="min-h-0!" label="Flicker" hint="The glow moves like a flame.">
          <OnOff label="Flicker" checked={flickers(light)} onChange={(flicker) => change({ flicker })} />
        </SettingsRow>
      )}
    </div>
  );
}
