// Added for Mistwarden on 2026-11-27.
/**
 * How this device draws the table: the fog's mist, the dice animation,
 * token names, whether carried lights follow a token while it is dragged,
 * whether spell areas move, how sharp large map pictures load, and the dice sound.
 * Each choice but the colour theme (ThemeChoice, the account's) stays on the device that made it (localStorage), so a slow
 * tablet can go flat while the laptop keeps the mist. The desk layout opens
 * it from the header (DisplaySettingsButton), the compact one from More.
 */

import { useEffect, useId, useRef, useState } from 'react';
import { MonitorCog, ScanEye } from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { DICE_MODES, device, type DiceMode } from '@/dice/mode';
import { diceSoundOn, setDiceSound } from '@/dice/sound';
import { optionalStorage } from '@/utils/optionalStorage';
import { DICE_MODE_KEY, diceMode, FOG_MIST_EVENT, FOG_MIST_KEY, FOG_MIST_MODES, fogMistMode, type FogMistMode } from './DiceOverlay';
import { lightsFollowDrag, setLightsFollowDrag } from './map/lightsFollow';
import { animateAreas, setAnimateAreas } from './map/areaAnimation';
import { areaShow, setAreaShow, type AreaShow } from './map/areaDisplay';
import { mapDetailLight, setMapDetailLight } from './map/mapPictureLevel';
import { hpNumbersShown, setHpNumbersShown, setTokenNameMode, tokenNameMode, TOKEN_NAME_MODES, type TokenNameMode } from './map/namePlates';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { menuMotion } from '@/components/ui/slideAway';
import { GroupHeading, RailCard, Seg } from './map/cardParts';
import ThemeChoice from './ThemeChoice';

export const DISPLAY_SETTINGS_LABEL = 'Display on this device';

const DICE_LABELS: Record<DiceMode, string> = { '3d': '3D', simple: 'Simple', off: 'Off' };
const MIST_LABELS: Record<FogMistMode, string> = { mist: 'Mist', still: 'Still mist', flat: 'Flat' };
const NAME_LABELS: Record<TokenNameMode, string> = { always: 'Always', hover: 'On tap', never: 'Never' };

/** Show on map's switches (p04, mock aura-zone 12), each with its line. */
const AREA_SWITCHES: Array<{ key: keyof AreaShow; label: string; hint: string }> = [
  { key: 'auras', label: 'Auras', hint: 'Areas around a token.' },
  { key: 'zones', label: 'Zones and spell areas', hint: 'Spirit Guardians, Fog Cloud, walls.' },
  { key: 'names', label: 'Area names', hint: 'The labels on the map.' },
  { key: 'dots', label: 'Zone dots on tokens', hint: 'Which zone a token stands in.' },
  { key: 'hits', label: 'Squares that are hit', hint: 'Marks every square an area hits.' },
];

/** The choices. Fragments for a card body's column (`data-card-body`), which spaces them. */
export function DisplaySettings() {
  const [fog, setFog] = useState(fogMistMode);
  const [dice, setDice] = useState(diceMode);
  const [names, setNames] = useState(tokenNameMode);
  const [follow, setFollow] = useState(lightsFollowDrag);
  const [hpNumbers, setHpNumbers] = useState(hpNumbersShown);
  const [animate, setAnimate] = useState(animateAreas);
  const [light, setLight] = useState(mapDetailLight);
  const [sound, setSound] = useState(diceSoundOn);
  const [shown, setShown] = useState(areaShow);
  const toggle = (label: string, hint: string, checked: boolean, onChange: (v: boolean) => void) => (
    <BlockRow key={label} label={label} hint={hint}>
      <OnOff label={label} checked={checked} onChange={onChange} />
    </BlockRow>
  );
  return (
    <>
      <GroupHeading>Theme, fog and dice</GroupHeading>
      <ThemeChoice />
      <Seg
        label="Fog"
        options={FOG_MIST_MODES.map((mode) => ({ value: mode, label: MIST_LABELS[mode] }))}
        value={fog}
        onChange={(v) => { if (!v) return; setFog(v); optionalStorage.setItem(FOG_MIST_KEY, v); window.dispatchEvent(new Event(FOG_MIST_EVENT)); }}
      />
      <Hint>Flat is plain dark fog for a slower device.</Hint>
      <Seg
        label="Dice animation"
        options={DICE_MODES.map((mode) => ({ value: mode, label: DICE_LABELS[mode] }))}
        value={dice}
        onChange={(v) => { if (!v) return; setDice(v); optionalStorage.setItem(DICE_MODE_KEY, v); }}
      />
      {dice === '3d' && device.software && <Hint>This browser draws without a graphics card, so the dice are thrown in the simple view.</Hint>}
      <BlockRows>
        {toggle('Dice sound', 'You hear the dice of every roll you see.', sound, (v) => { setSound(v); setDiceSound(v); })}
      </BlockRows>

      <GroupHeading>Tokens</GroupHeading>
      <Seg
        label="Token names"
        options={TOKEN_NAME_MODES.map((mode) => ({ value: mode, label: NAME_LABELS[mode] }))}
        value={names}
        onChange={(v) => { if (!v) return; setNames(v); setTokenNameMode(v); }}
      />
      <BlockRows>
        {toggle('HP numbers', 'Off, a bar shows how much is left.', hpNumbers, (v) => { setHpNumbers(v); setHpNumbersShown(v); })}
        {toggle('Lights follow while dragging', 'Off, the light moves on release.', follow, (v) => { setFollow(v); setLightsFollowDrag(v); })}
        {toggle('Animate spell areas', 'Off, each shows as a still picture.', animate, (v) => { setAnimate(v); setAnimateAreas(v); })}
      </BlockRows>

      <GroupHeading>Show on map</GroupHeading>
      <div role="group" aria-label="Show on map" className="flex shrink-0 flex-col">
        <BlockRows>
          {AREA_SWITCHES.map(({ key, label, hint }) => toggle(label, hint, shown[key], (v) => { setShown((was) => ({ ...was, [key]: v })); setAreaShow({ [key]: v }); }))}
        </BlockRows>
      </div>
      <Seg
        label="Large map pictures"
        options={[{ value: false, label: 'Sharp' }, { value: true, label: 'Light' }]}
        value={light}
        onChange={(v) => { if (v === null) return; setLight(v); setMapDetailLight(v); }}
      />
      <Hint>Light keeps the smaller copy, for a slow device.</Hint>
    </>
  );
}

/** The header's button for DisplaySettings, opening them in a small panel below it. */
export function DisplaySettingsButton() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Closes on a press outside it or on Escape, which hands focus back to the button.
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <Tooltip content={DISPLAY_SETTINGS_LABEL} side="bottom">
        <Button
          ref={button}
          variant="ghost"
          iconOnly
          icon={MonitorCog}
          aria-label={DISPLAY_SETTINGS_LABEL}
          data-tour="display"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => setOpen((was) => !was)}
        />
      </Tooltip>
      {/* z-80: over the button's own tooltip (z-70), which stays up while the button has focus. */}
      {open && (
        <div
          ref={menuMotion}
          id={panelId}
          data-tour="display-panel"
          role="group"
          aria-label={DISPLAY_SETTINGS_LABEL}
          className="absolute right-0 top-full z-80 mt-2 flex max-h-[calc(100dvh-var(--notice-h,0px)-5rem)] flex-col shadow-xl"
        >
          <RailCard title={DISPLAY_SETTINGS_LABEL} icon={ScanEye} onClose={() => { setOpen(false); button.current?.focus(); }}>
            <DisplaySettings />
          </RailCard>
        </div>
      )}
    </div>
  );
}
