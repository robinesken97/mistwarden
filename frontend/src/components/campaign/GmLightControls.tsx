/**
 * GmLightControls
 * GM tools' Lights tab.
 * Supports placing lights with pre-configured defaults (including 5E presets),
 * selecting/editing/moving properties, toggling, and deleting.
 *
 * Light model: each source has a brightRadius (full visibility) and dimRadius
 * (lightly obscured / reduced glow). This matches 5E, Fantasy d20, and most
 * TTRPG light mechanics.
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import type { LightSource } from '@/types/walls';
import { GEAR_LIGHTS, lightSquares } from '@/utils/rules/gearRules';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import SceneLighting, { type SceneLightingProps } from './map/SceneLighting';
import { ButtonRow, CardButton, CardMore, CardSelect, ColourGrid, GroupHeading, Seg, Slider, type SegOption } from './map/cardParts';
import { presetNameOf } from './map/mapControlItems';
import { flickers } from './map/layers/fireGlow';

export type LightToolMode = 'light-place' | 'light-select' | null;

/** Defaults used when placing a new light — exposed to parent via onDefaultsChange. */
export interface LightPlacementDefaults {
  brightRadius: number;
  dimRadius: number;
  color: string;
}

const DEFAULT_PLACEMENT: LightPlacementDefaults = {
  brightRadius: 4,
  dimRadius: 8,
  color: '#ffcc66',
};

/** The SRD 5.1 lights of rules/gearRules.ts, and a campfire, which is no SRD gear. */
const PRESETS_IN_FEET = [
  { label: 'Candle',    of: GEAR_LIGHTS.candle },
  { label: 'Torch',     of: GEAR_LIGHTS.torch },
  { label: 'Lamp',      of: GEAR_LIGHTS.lamp },
  { label: 'Lantern',   of: GEAR_LIGHTS.hoodedLantern },
  { label: 'Lantern, hooded', of: GEAR_LIGHTS.hoodedLantern.hoodDown },
  { label: 'Campfire',  of: { brightFt: 40, dimFt: 40 } },
];

/** What the server takes of a light's radii, in squares (backend validators/walls.ts). */
const MAX_LIGHT_SQUARES = 100;
export const MIN_DIM_SQUARES = 0.5;

/** The presets on a map of this scale: radii in its grid squares, `dim` the whole radius. */
export const lightPresets = (feetPerSquare = 5): Array<{ label: string; bright: number; dim: number }> => PRESETS_IN_FEET.map(({ label, of }) => {
  const { bright, dim } = lightSquares(of, feetPerSquare > 0 ? feetPerSquare : 5);
  return { label, bright: Math.min(MAX_LIGHT_SQUARES, bright), dim: Math.min(MAX_LIGHT_SQUARES, Math.max(MIN_DIM_SQUARES, dim)) };
});

/** Preset glow colors for the palette. */
export const LIGHT_COLOR_PRESETS = [
  { label: 'Warm Amber', value: '#ffcc66' },
  { label: 'Candlelight', value: '#ff9933' },
  { label: 'Daylight', value: '#ffffee' },
  { label: 'Cool Blue', value: '#66aaff' },
  { label: 'Eerie Green', value: '#66ff99' },
  { label: 'Arcane Purple', value: '#cc66ff' },
  { label: 'Firelight', value: '#ff6633' },
  { label: 'Moonlight', value: '#aabbdd' },
];

const MODES: SegOption<Exclude<LightToolMode, null>>[] = [
  { value: 'light-place', label: 'Place' },
  { value: 'light-select', label: 'Select' },
];
/** The presets, and three more that fill the grid's second row. */
export const LIGHT_SWATCHES = [
  ...LIGHT_COLOR_PRESETS.map((c) => ({ name: c.label, value: c.value })),
  { name: 'Blood Red', value: '#ff4444' },
  { name: 'Deep Blue', value: '#3366ff' },
  { name: 'Rose', value: '#ff99cc' },
];

interface GmLightControlsProps {
  lightMode: LightToolMode;
  onLightModeChange: (mode: LightToolMode) => void;
  lightCount: number;
  onClearAll: () => void;
  selectedLight?: LightSource | null;
  onSelectedLightChange?: (light: LightSource) => void;
  onDeleteSelected?: () => void;
  /** The scene's lighting switches, over the tool. Absent: none. */
  lighting?: SceneLightingProps;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Called when placement defaults change so parent can use them for new lights. */
  onDefaultsChange?: (defaults: LightPlacementDefaults) => void;
  /** Current placement defaults (parent is source of truth). */
  placementDefaults?: LightPlacementDefaults;
  /** The map's scale, which the presets follow. */
  feetPerSquare?: number;
}

/**
 * Debounce helper: returns a stable callback that only fires `fn` after
 * `delay` ms of inactivity. Used to throttle socket emissions during slider drags.
 */
 
function useDebouncedCallback<T extends (...args: never[]) => unknown>(
  fn: T,
  delay: number
): T {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
   
  const fnRef = useRef<T>(fn);
  fnRef.current = fn;

  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

   
  return useCallback((...args: never[]) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => fnRef.current(...args), delay);
  }, [delay]) as T;
}

export default function GmLightControls({
  lightMode,
  onLightModeChange,
  lightCount,
  onClearAll,
  selectedLight = null,
  onSelectedLightChange,
  onDeleteSelected,
  lighting,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onDefaultsChange,
  placementDefaults = DEFAULT_PLACEMENT,
  feetPerSquare = 5,
}: GmLightControlsProps) {
  /** The last light a slider sent. */
  const sent = useRef<LightSource | null>(null);
  // Debounced version of onSelectedLightChange for slider drags — prevents
  // raycasting on every input tick (fixes the freezing issue).
  const debouncedSelectedChange = useDebouncedCallback(
    (light: LightSource) => {
      sent.current = light;
      onSelectedLightChange?.(light);
    },
    80
  );

  // Local transient state for slider drags so the UI feels responsive
  // even though socket emission is debounced.
  const [localBright, setLocalBright] = useState<number | null>(null);
  const [localDim, setLocalDim] = useState<number | null>(null);


  // The sliders' own values hold until what they sent has come back; another light, or other radii from elsewhere (an
  // undo, another page, the map's new scale), take their place.
  useEffect(() => {
    if (sent.current && selectedLight && sent.current.id === selectedLight.id
      && sent.current.brightRadius === selectedLight.brightRadius && sent.current.dimRadius === selectedLight.dimRadius) return;
    setLocalBright(null);
    setLocalDim(null);
  }, [selectedLight]);

  const updateSelected = (changes: Partial<LightSource>) => {
    if (!selectedLight || !onSelectedLightChange) return;
    onSelectedLightChange({ ...selectedLight, ...changes });
  };

  /** Slider-specific update: sets local state immediately, debounces socket emit. */
  const updateSelectedSlider = (changes: Partial<LightSource>) => {
    if (!selectedLight) return;
    if ('brightRadius' in changes) setLocalBright(changes.brightRadius!);
    if ('dimRadius' in changes) setLocalDim(changes.dimRadius!);
    debouncedSelectedChange({ ...selectedLight, ...changes } as LightSource);
  };

  const updateDefaults = (changes: Partial<LightPlacementDefaults>) => {
    onDefaultsChange?.({ ...placementDefaults, ...changes });
  };

  // Determine which values to show in the editor panel:
  // - If a light is selected in select mode, show that light's properties
  // - If in place mode (or select with no selection), show placement defaults
  const isEditing = selectedLight && lightMode === 'light-select';
  const displayBright = isEditing
    ? (localBright ?? selectedLight.brightRadius)
    : placementDefaults.brightRadius;
  const displayDim = isEditing
    ? (localDim ?? selectedLight.dimRadius)
    : placementDefaults.dimRadius;
  const displayColor = isEditing ? selectedLight.color : placementDefaults.color;

  const presets = lightPresets(feetPerSquare);
  const applyPreset = (label: string) => {
    const p = presets.find((x) => x.label === label);
    if (!p) return;
    if (isEditing) updateSelected({ brightRadius: p.bright, dimRadius: p.dim });
    else updateDefaults({ brightRadius: p.bright, dimRadius: p.dim });
  };
  const preset = presetNameOf(presets, displayBright, displayDim);
  const setColour = (color: string) => (isEditing ? updateSelected({ color }) : updateDefaults({ color }));

  return (
    <>
      {lighting && <SceneLighting {...lighting} />}
      <Seg label="Mode" options={MODES} value={lightMode} onChange={onLightModeChange} deselect />
      {lightMode && (
        <Hint>{lightMode === 'light-place' ? 'Tap the map to place a light.' : 'Tap a light to change it, drag it to move it.'}</Hint>
      )}

      {/* The light's settings: the chosen one's in Select, the next one's in Place. */}
      {lightMode && (<>
        {isEditing && <GroupHeading>This light</GroupHeading>}
        <BlockRows>
          {isEditing && (
            <BlockRow label="Lit" hint="Off, it sheds no light.">
              <OnOff label="Lit" checked={selectedLight.enabled} onChange={(enabled) => updateSelected({ enabled })} />
            </BlockRow>
          )}
          {isEditing && (
            <BlockRow label="Flicker" hint="The glow moves like a flame.">
              <OnOff label="Flicker" checked={flickers(selectedLight)} onChange={(flicker) => updateSelected({ flicker })} />
            </BlockRow>
          )}
          <CardSelect label="Preset" title="Candle, Torch, Lamp, Lantern (also hooded), Campfire or Custom." value={preset} onChange={applyPreset}>
            {presets.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}
            {preset === 'Custom' && <option value="Custom">Custom</option>}
          </CardSelect>
        </BlockRows>
        <Slider
          label="Bright light"
          valueText={`${+displayBright.toFixed(1)} sq`}
          min={0}
          max={50}
          step={0.5}
          value={displayBright}
          onChange={(v) => {
            // Dim stays at least as far as bright.
            if (isEditing) updateSelectedSlider({ brightRadius: v, dimRadius: Math.max(v, localDim ?? selectedLight.dimRadius) });
            else updateDefaults({ brightRadius: v, dimRadius: Math.max(v, placementDefaults.dimRadius) });
          }}
        />
        <Slider
          label="Dim light"
          valueText={`${+displayDim.toFixed(1)} sq`}
          min={0.5}
          max={50}
          step={0.5}
          value={displayDim}
          onChange={(v) => {
            // Bright stays at most as far as dim.
            if (isEditing) updateSelectedSlider({ dimRadius: v, brightRadius: Math.min(v, localBright ?? selectedLight.brightRadius) });
            else updateDefaults({ dimRadius: v, brightRadius: Math.min(v, placementDefaults.brightRadius) });
          }}
        />
        <ColourGrid label="Color" swatches={LIGHT_SWATCHES} value={displayColor} onChange={setColour} />
      </>)}

      {isEditing && <ButtonRow><CardButton onClick={() => onDeleteSelected?.()} danger>Delete light</CardButton></ButtonRow>}

      <ButtonRow more={<CardMore actions={lightCount > 0 ? [{ id: 'clear', label: `Clear all (${lightCount})`, ask: 'Press again to clear all lights.', run: onClearAll }] : []} />}>
        {(onUndo || onRedo) && (<>
          <CardButton onClick={() => onUndo?.()} disabled={!canUndo} title="Undo the last light change.">Undo</CardButton>
          <CardButton onClick={() => onRedo?.()} disabled={!canRedo} title="Redo the light change.">Redo</CardButton>
        </>)}
      </ButtonRow>
    </>
  );
}
