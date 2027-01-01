// Added for Mistwarden on 2027-01-01.
// ============================================
// The top bar's weather (DM only, in TimeOfDayMenu's card): the scene on the DM's screen has it, so each row saves with that scene
// (stores/weatherStore). Wind and density are numbers from 0 to 1 in three steps here. Edit takes up the map's tool for
// the areas no weather falls inside (map/tools/useShelterTool.ts).
// ============================================

import { useState } from 'react';
import { CircleArrowUp } from 'lucide-react';
import { Button, Select } from '@/components/ui';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Row, RowGroup } from '@/components/ui/Row';
import { SettingsSegRow } from '@/components/ui/SettingsBlocks';
import { saveSceneWeather, useWeatherStore } from '@/stores/weatherStore';
import { apiErrorMessage } from '@/utils/errors';
import { hasWeather, type Weather } from '@/utils/weather';
import { WEATHER_OPTIONS } from './AtmosphereMoods';
import { EDIT_SHELTERS_EVENT } from './map/tools/useShelterTool';

/** Where to, in degrees clockwise from the map's top: north is up. */
const DIRECTIONS = [
  'To the north', 'To the north-east', 'To the east', 'To the south-east', 'To the south', 'To the south-west', 'To the west', 'To the north-west',
].map((name, i) => [String(i * 45), name] as const);

// shortcut: a ghost Select (40 px, touch 44) would set a one-line row's height, leaving 18 px of ink to the hairline and 30
// from the group's note instead of 12 and 24. Fixed for these two rows only; in Row's CSS once every select row wants it.
const SELECT_ROW = 'min-h-0!';
const SELECT_IN_ROW = '-my-4!';

const STEPS = ['0', '0.5', '1'] as const;
/** The step nearest a number the API set between two. */
const nearest = (value: number) => STEPS[Math.round(value * 2)];

export default function AtmosphereWeather({ campaignId, onEditShelters }: { campaignId: string; onEditShelters: () => void }) {
  const scene = useWeatherStore((s) => s.scene);
  const [error, setError] = useState<string | null>(null);
  const weather = scene?.weather;
  const change = (patch: Partial<Weather>) => {
    if (!weather) return;
    setError(null);
    saveSceneWeather(campaignId, { weather: { ...weather, ...patch } })
      .catch((err: unknown) => setError(apiErrorMessage(err) || 'Could not save the weather.'));
  };
  const off = !weather || !hasWeather(weather);
  const why = off ? 'Choose a kind first.' : undefined;
  const steps = (key: 'wind' | 'density', label: string, names: readonly [string, string, string]) => (
    <SettingsSegRow label={label} hint={why}>
      <ChoiceSegments
        label={label}
        hideLabel
        disabled={off}
        value={weather ? nearest(weather[key]) : null}
        onChange={(v) => change({ [key]: Number(v) })}
        options={STEPS.map((v, i) => [v, names[i]] as const)}
      />
    </SettingsSegRow>
  );
  return (
    <RowGroup title="Weather" className="[&_.group-note]:text-center" note="Kept with this scene. Players see the same.">
      <Row
        title="Kind"
        line={scene ? undefined : 'Open a scene first.'}
        className={SELECT_ROW}
        trailing={(
          <Select className={SELECT_IN_ROW} aria-label="Weather" disabled={!scene} value={off ? '' : weather.kind} onChange={(e) => change({ kind: (e.target.value || 'none') as Weather['kind'] })}>
            {WEATHER_OPTIONS}
          </Select>
        )}
      />
      {steps('wind', 'Wind', ['Calm', 'Breezy', 'Gale'])}
      <Row
        title="Direction"
        line={why}
        className={SELECT_ROW}
        trailing={(
          <Select
            className={SELECT_IN_ROW}
            aria-label="Direction"
            disabled={off}
            value={String((Math.round((weather?.direction ?? 180) / 45) * 45) % 360)}
            optionIcon={(deg) => <CircleArrowUp aria-hidden="true" className="size-4 shrink-0" style={{ rotate: `${deg}deg` }} />}
            onChange={(e) => change({ direction: Number(e.target.value) })}
          >
            {DIRECTIONS.map(([deg, name]) => <option key={deg} value={deg}>{name}</option>)}
          </Select>
        )}
      />
      {steps('density', 'Density', ['Light', 'Medium', 'Heavy'])}
      <Row
        title={<>Sheltered areas <span className="font-normal text-ink-muted">{scene?.sheltered.length ?? 0}</span></>}
        line="No weather falls inside them."
        trailing={(
          <Button variant="soft" disabled={!scene} onClick={() => { onEditShelters(); window.dispatchEvent(new Event(EDIT_SHELTERS_EVENT)); }}>Edit</Button>
        )}
      />
      {error && <p role="alert" className="mt-3 text-sm text-danger-ink">{error}</p>}
    </RowGroup>
  );
}
