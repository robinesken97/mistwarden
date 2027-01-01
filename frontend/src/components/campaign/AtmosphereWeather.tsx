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
import { saveSceneWeather, useWeatherStore } from '@/stores/weatherStore';
import { apiErrorMessage } from '@/utils/errors';
import { hasWeather, type Weather } from '@/utils/weather';
import { WEATHER_OPTIONS } from './AtmosphereMoods';
import { EDIT_SHELTERS_EVENT } from './map/tools/useShelterTool';

/** Where to, in degrees clockwise from the map's top: north is up. */
const DIRECTIONS = [
  ['To the north', 'N'], ['To the north-east', 'NE'], ['To the east', 'E'], ['To the south-east', 'SE'],
  ['To the south', 'S'], ['To the south-west', 'SW'], ['To the west', 'W'], ['To the north-west', 'NW'],
].map(([name, short], i) => [String(i * 45), name, short] as const);

// shortcut: a ghost Select (40 px, touch 44) would set a one-line row's height, leaving 18 px of ink to the hairline and 30
// from the group's note instead of 12 and 24. Fixed for these two rows only; in Row's CSS once every select row wants it.
const SELECT_ROW = 'min-h-0!';
// Its chevron stands on the line of the other rows' (OpenRow ROW_CHEVRON).
const SELECT_IN_ROW = '-my-4! -mr-2.5 w-max';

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
    saveSceneWeather(campaignId, { weather: patch })
      .catch((err: unknown) => setError(apiErrorMessage(err) || 'Could not save the weather.'));
  };
  const off = !weather || !hasWeather(weather);
  const steps = (key: 'wind' | 'density', label: string, names: readonly [string, string, string]) => (
    <Row
      title={label}
      trailing={(
        <ChoiceSegments
          label={label}
          hideLabel
          fit
          disabled={off}
          value={weather ? nearest(weather[key]) : null}
          onChange={(v) => change({ [key]: Number(v) })}
          options={STEPS.map((v, i) => [v, names[i]] as const)}
        />
      )}
    />
  );
  return (
    <RowGroup title="Weather" className="@container -mb-u12 [&_.group-note]:text-center" note={!scene ? 'Open a scene first.' : off ? 'Choose a kind first.' : 'Kept with this scene. Players see the same.'}>
      {/* On a 360 px phone the letters stand without the arrow. In the wide card its chevrons stand under those of Pass time and Edit times of day (VibeTracker). */}
      <div data-row="" className="row-pair [--pair:minmax(0,1fr)_max-content] @min-[26rem]:[--pair:minmax(0,1fr)_10.875rem]">
        <Row
          title="Kind"
          className={SELECT_ROW}
          trailing={(
            <Select className={SELECT_IN_ROW} aria-label="Weather" disabled={!scene} value={off ? '' : weather.kind} onChange={(e) => change({ kind: (e.target.value || 'none') as Weather['kind'] })}>
              {WEATHER_OPTIONS}
            </Select>
          )}
        />
        <Row
          title="Direction"
          className={SELECT_ROW}
          trailing={(
            <Select
              className={SELECT_IN_ROW}
              aria-label="Direction"
              disabled={off}
              value={String((Math.round((weather?.direction ?? 180) / 45) * 45) % 360)}
              optionIcon={(deg) => <CircleArrowUp aria-hidden="true" className="size-4 shrink-0 @max-[21rem]:hidden" style={{ rotate: `${deg}deg` }} />}
              onChange={(e) => change({ direction: Number(e.target.value) })}
            >
              {DIRECTIONS.map(([deg, name, short]) => <option key={deg} value={deg} data-short={short}>{name}</option>)}
            </Select>
          )}
        />
      </div>
      <div data-row="" className="row-pair row-pair-wide row-pair-segments">
        {steps('wind', 'Wind', ['Calm', 'Breezy', 'Gale'])}
        {steps('density', 'Density', ['Light', 'Medium', 'Heavy'])}
      </div>
      <Row
        title={<>Sheltered areas <span className="font-normal text-ink-muted">{scene?.sheltered.length ?? 0}</span></>}
        line="No weather falls inside them."
        trailing={(
          <Button variant="soft" disabled={!scene} onClick={() => { onEditShelters(); window.dispatchEvent(new Event(EDIT_SHELTERS_EVENT)); }}>Edit</Button>
        )}
      />
      {error && <p role="alert" className="mb-u12 text-sm text-danger-ink">{error}</p>}
    </RowGroup>
  );
}
