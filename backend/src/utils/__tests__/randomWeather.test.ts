// Added for Mistwarden on 2027-01-02.
/** Random weather (utils/randomWeather.ts): whole tables, a proposal the scene takes as it is, and the DM's own conditions kept. */
import { SceneConditionsSchema } from '../../validators/maps';
import { CLIMATES, rollWeather, SEASONS, weatherTables } from '../randomWeather';
import { WeatherSchema } from '../weather';

/** The d20s given, one after the other, then the wind's direction. */
const dice = (...faces: number[]) => { const left = faces.map((f) => (f - 1) / 20); return () => left.shift() ?? 0; };

describe('random weather', () => {
  it('has a table for every climate and season that covers a d20 once', () => {
    for (const climate of CLIMATES) {
      expect(weatherTables[climate]).toHaveLength(SEASONS.length);
      for (const zone of weatherTables[climate]) {
        for (const table of [zone.sky, zone.wind, zone.temperature]) {
          const ends = table.map(([upTo]) => upTo);
          expect(ends).toEqual([...new Set(ends)].sort((a, b) => a - b));
          expect(ends.at(-1)).toBe(20);
        }
      }
    }
  });

  it('proposes what the scene takes as it is, whatever comes up', () => {
    for (const climate of CLIMATES) for (const season of SEASONS) for (let face = 1; face <= 20; face++) {
      const rolled = rollWeather(climate, season, null, dice(face, face, face));
      expect(WeatherSchema.safeParse(rolled.weather).success).toBe(true);
      expect(SceneConditionsSchema.safeParse(rolled.sceneConditions).success).toBe(true);
    }
  });

  it('says what it is and what it does to rolls', () => {
    const rolled = rollWeather('arctic', 'Winter', null, dice(20, 20, 1));
    expect(rolled).toMatchObject({ dice: { sky: 20, wind: 20, temperature: 1 }, words: 'Heavy snow, strong wind, freezing cold', weather: { kind: 'snow', density: 1, wind: 0.9 } });
    expect(rolled.sceneConditions.map((c) => [c.label, c.effects])).toEqual([['Heavy snow', ['sightPerceptionDisadvantage']], ['Strong wind', ['strongWind']], ['Extreme cold', ['extremeCold']]]);
    expect(rollWeather('temperate', 'Summer', null, dice(1, 1, 1))).toMatchObject({ words: 'Clear sky, no wind, mild', weather: { kind: 'none', wind: 0 }, sceneConditions: [] });
  });

  it('takes the place of the weather rolled before and keeps the DM\'s own conditions', () => {
    const own = { id: 'mine', label: 'Thin air', shown: false, effects: ['highAltitude' as const] };
    const first = rollWeather('arctic', 'Winter', [own], dice(20, 20, 1)).sceneConditions;
    expect(first.map((c) => c.label)).toEqual(['Thin air', 'Heavy snow', 'Strong wind', 'Extreme cold']);
    expect(rollWeather('arctic', 'Winter', first, dice(1, 1, 20)).sceneConditions).toEqual([own]);
  });

  it('says what a full list has no room for', () => {
    const full = Array.from({ length: 4 }, (_, i) => ({ id: `own-${i}`, label: `Own ${i}`, shown: true, effects: [] }));
    const rolled = rollWeather('arctic', 'Winter', full, dice(20, 20, 1));
    expect(rolled.sceneConditions).toHaveLength(5);
    expect(rolled.leftOut).toEqual(['Strong wind', 'Extreme cold']);
  });
});
