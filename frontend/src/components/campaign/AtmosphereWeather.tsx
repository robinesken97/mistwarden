// Added for Mistwarden on 2027-01-01.
// ============================================
// The top bar's weather (DM only, in TimeOfDayMenu's card): the scene on the DM's screen has it, so each row saves with that scene
// (stores/weatherStore). Wind and density are numbers from 0 to 1 in three steps here. Sheltered areas takes up the map's tool for
// the areas no weather falls inside (map/tools/useShelterTool.ts); its row also carries, once per scene, the offer to keep the
// rooms dry that it rains into (map/weather/useRainOffer.ts).
// ============================================

import { useEffect, useRef, useState } from 'react';
import { Ban, CircleArrowUp } from 'lucide-react';
import { holdEarlyPress, useJustShownOn } from '@/components/character-sheets/fifth-edition/components/justShown';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import OpenRow, { ROW_CHEVRON_FLUSH } from '@/components/common/OpenRow';
import { Select } from '@/components/ui';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Row, RowGroup } from '@/components/ui/Row';
import { saveSceneWeather, useWeatherStore } from '@/stores/weatherStore';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { hasWeather, WEATHER_KINDS, WEATHER_LABELS, type Weather } from '@/utils/weather';
import { WEATHER_ICONS } from './AtmosphereMoods';
import { ButtonRow, CardButton } from './map/cardParts';
import { EDIT_SHELTERS_EVENT } from './map/tools/useShelterTool';
import { useRainOffer } from './map/weather/useRainOffer';
import { CAP, CARD_SEGMENTS, CHOSEN, SEGMENTS } from './panelList';

/** Where to, in degrees clockwise from the map's top: north is up. */
const DIRECTIONS = [
  ['To the north', 'N'], ['To the north-east', 'NE'], ['To the east', 'E'], ['To the south-east', 'SE'],
  ['To the south', 'S'], ['To the south-west', 'SW'], ['To the west', 'W'], ['To the north-west', 'NW'],
].map(([name, short], i) => [String(i * 45), name, `To ${short}`] as const);

// Its chevron's ink ends on its half's right edge.
const SELECT_IN_ROW = '-mr-[calc(.5rem+var(--chevron-ink-in))] w-max';

/** The kinds as tiles, None first: three to a row, each as wide as the next. In a column the symbols share one line and the words begin on one: each word's box is as wide as the column's widest (its other two words, drawn hidden). */
const KIND_LIST = [['none', 'None', Ban] as const, ...WEATHER_KINDS.map((kind) => [kind, WEATHER_LABELS[kind], WEATHER_ICONS[kind]] as const)];
const KINDS = KIND_LIST.map(([kind, name, Icon], i) => {
  const [above, below] = KIND_LIST.filter((_, j) => j !== i && j % 3 === i % 3).map(([, other]) => other);
  return [kind, (
    <span className="flex items-center justify-center gap-1.5">
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span data-above={above} data-below={below} className="grid text-left before:invisible before:h-0 before:content-[attr(data-above)] after:invisible after:h-0 after:content-[attr(data-below)]"><span className={CAP}>{name}</span></span>
    </span>
  )] as const;
});
const KIND_LOOK = Object.fromEntries(KINDS.map(([kind]) => [kind, CHOSEN]));

const STEPS = ['0', '0.5', '1'] as const;
/** The step nearest a number the API set between two. */
const nearest = (value: number) => STEPS[Math.round(value * 2)];

/** `open`: whether the card shows; a phone's sheet stays mounted when it is closed. */
export default function AtmosphereWeather({ campaignId, open, onEditShelters }: { campaignId: string; open: boolean; onEditShelters: () => void }) {
  const scene = useWeatherStore((s) => s.scene);
  const chosen = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const weather = scene?.weather;
  const change = (patch: Partial<Weather>) => {
    if (!weather) return;
    if (patch.kind) chosen.current = true;
    setError(null);
    saveSceneWeather(campaignId, { weather: patch })
      .catch((err: unknown) => setError(apiErrorMessage(err) || 'Could not save the weather.'));
  };
  const rows = useRef<HTMLDivElement>(null);
  const offer = useRainOffer(rows, open, campaignId, (err) => setError(apiErrorMessage(err) || 'Could not save the sheltered areas.'));
  // The buttons change under the finger: a double tap is one press.
  useJustShownOn(offer?.undo ? 'dry' : offer && 'asks');
  const still = useReducedMotion();
  const asks = !!offer?.keep;
  // Most screens end above the offer: it comes into sight under the weather just chosen, not on opening the card.
  useEffect(() => {
    if (asks && chosen.current) rows.current?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [asks, still]);
  const off = !weather || !hasWeather(weather);
  const leave = () => {
    rows.current?.querySelector<HTMLElement>('[aria-label="Edit sheltered areas"]')?.focus();
    offer?.leave?.();
  };
  const toward = DIRECTIONS[Math.round((weather?.direction ?? 0) / 45) % 8];
  const steps = (key: 'wind' | 'density', label: string, names: readonly [string, string, string]) => (
    <Row
      title={label}
      trailing={(
        <ChoiceSegments
          label={label}
          hideLabel
          // Equal thirds, so both tracks have their segments at the same places.
          className="[&_[role=radio]]:px-0"
          value={weather ? nearest(weather[key]) : null}
          onChange={(v) => change({ [key]: Number(v) })}
          options={STEPS.map((v, i) => [v, names[i]] as const)}
        />
      )}
    />
  );
  return (
    <RowGroup title="Weather of this scene" className="-mb-u12 @container [&_.group-note]:text-center" note={!scene && 'Open a scene first.'}>
      <ChoiceSegments
        label="Weather"
        hideLabel
        className={cn(SEGMENTS, CARD_SEGMENTS, '[&>[role=radiogroup]]:grid-flow-row [&>[role=radiogroup]]:grid-cols-3 [&_[aria-checked=true]_svg]:text-brand-ink')}
        disabled={!scene}
        value={off ? 'none' : weather.kind}
        options={KINDS}
        chosenClass={KIND_LOOK}
        onChange={(kind) => change({ kind })}
      />
      <div className="row-list-ruled mt-4">
        {!off && (
          <div data-row="" className="row-pair row-pair-segments">
            {steps('wind', 'Wind', ['Calm', 'Breezy', 'Gale'])}
            {steps('density', 'Density', ['Low', 'Mid', 'High'])}
          </div>
        )}
        {/* Half the card's width is too narrow for the areas' note, so it goes where the pair is side by side. One line in a row's 44 px has 4 px more under it. */}
        <div ref={rows} data-row="" onClickCapture={holdEarlyPress} className={cn(!off && !offer && 'row-pair @min-[26rem]:-mb-1 @min-[26rem]:[&_.row-line]:hidden')}>
          {!off && (
            <Row
              title="Direction"
              trailing={(
                <Select
                  className={SELECT_IN_ROW}
                  aria-label="Direction"
                  value={toward[0]}
                  // The whole words where the row has the card's width to itself, the letters in half of it.
                  display={offer ? toward[1] : <><span className="@min-[26rem]:hidden">{toward[1]}</span><span className="@max-[26rem]:hidden">{toward[2]}</span></>}
                  // 6 px from the circle to the words, over the select's own gap.
                  optionIcon={(deg, closed) => <CircleArrowUp aria-hidden="true" className={cn('size-4 shrink-0', closed && '-mr-[calc(.125rem+1rem*2/24)]')} style={{ rotate: `${deg}deg` }} />}
                  onChange={(e) => change({ direction: Number(e.target.value) })}
                >
                  {DIRECTIONS.map(([deg, name]) => <option key={deg} value={deg}>{name}</option>)}
                </Select>
              )}
            />
          )}
          <OpenRow
            title={<>Sheltered areas <span className="font-normal text-ink-muted">{scene?.sheltered.length ?? 0}</span></>}
            line={offer ? <span role="status">{offer.text}</span> : 'No weather falls inside them.'}
            label="Edit sheltered areas"
            disabled={!scene}
            trailing={ROW_CHEVRON_FLUSH}
            onOpen={() => { onEditShelters(); window.dispatchEvent(new Event(EDIT_SHELTERS_EVENT)); }}
          />
          {offer && (
            <div className="pb-u12">
              <ButtonRow>
                {offer.leave && <CardButton onClick={leave}>{offer.leaveLabel}</CardButton>}
                {/* One button, so that the keyboard stays on it. */}
                <CardButton key="keep" onClick={offer.undo ?? offer.keep!}>{offer.undo ? 'Undo' : 'Keep them dry'}</CardButton>
              </ButtonRow>
            </div>
          )}
        </div>
      </div>
      {error && <p role="alert" className="mb-u12 text-sm text-danger-ink">{error}</p>}
    </RowGroup>
  );
}
