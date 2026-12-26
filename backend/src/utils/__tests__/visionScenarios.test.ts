/**
 * The shared vision scenarios, run against the server's token filter.
 *
 * The same file runs in the frontend suite against the rule and the mask.
 * A scenario added to one copy fails the parity test until it is added to
 * the other, and a scenario the two packages answer differently fails here
 * or there. That is what keeps "what is sent" and "what is drawn" the same.
 */

import type { Side } from '../rules/effects/aura';
import { readFileSync } from 'fs';
import path from 'path';
import { NO_COVER, filterTokensByLighting, filterTokensByRole } from '../spirit-layer';
import type { Token } from '../../websocket/shared';
import type { CarriedLight } from '../../types/walls';
import type { GridFrame } from '../tokenCentre';
import { areaLights, darknessOutlines, fogAreas, type AreaFrame } from '../areaGeometry';

interface ScenarioToken {
  id: string; x: number; y: number; controlledBy?: string; sightRadius?: number;
  blindsightRadius?: number; truesightRadius?: number; seesInvisible?: boolean; ignoresMagicalDarkness?: boolean; conditions?: string[];
  disposition?: string; type?: string;
  size?: { width: number; height: number }; visible?: boolean; light?: CarriedLight;
}
interface Scenario {
  sides?: Record<string, string>;
  name: string;
  globalIllumination: boolean;
  walls: Array<{ id: string; x1: number; y1: number; x2: number; y2: number; type: string }>;
  lights: Array<{ id: string; x: number; y: number; brightRadius: number; dimRadius: number; enabled: boolean }>;
  tokens: ScenarioToken[];
  expectVisible: string[];
  /** The grid type and offset this scenario's map has instead of the fixture's. */
  grid?: Partial<GridFrame>;
  /** Spell areas on the map: magical darkness, fog, and the lights areas shed (areaGeometry.ts). */
  areas?: Array<{ id: string; shape: string; anchorX: number; anchorY: number; angle: number; sizeFt: number; widthFt: number | null; exact: boolean; effect: string; audience: string; kind: string }>;
}
interface Fixture { map: GridFrame; viewer: string; scenarios: Scenario[] }

const fixture = JSON.parse(readFileSync(path.resolve(__dirname, '../__fixtures__/vision-scenarios.json'), 'utf8')) as Fixture;

function toToken(t: ScenarioToken): Token {
  return {
    id: t.id, name: t.id, imageUrl: '', position: { x: t.x, y: t.y },
    size: t.size ?? { width: 1, height: 1 }, layer: 'token', visible: t.visible ?? true,
    controlledBy: t.controlledBy ?? null, rotation: 0, conditions: t.conditions ?? [], metadata: {},
    sightRadius: t.sightRadius ?? 0, light: t.light ?? null,
    blindsightRadius: t.blindsightRadius, truesightRadius: t.truesightRadius, seesInvisible: t.seesInvisible, ignoresMagicalDarkness: t.ignoresMagicalDarkness,
    disposition: t.disposition ?? null, type: t.type ?? 'npc',
  } as unknown as Token;
}

/** The sides told besides the tokens (services/sides.ts sidesForSight). */
const sidesIn = (s: { sides?: Record<string, string> }) => new Map(Object.entries(s.sides ?? {}) as Array<[string, Side]>);

describe('vision scenarios (server: which tokens are sent)', () => {
  it.each(fixture.scenarios.map((s) => [s.name, s] as const))('%s', (_name, s) => {
    const map: GridFrame = { ...fixture.map, ...s.grid };
    // As the map fetch does: the role filter first (a hidden token), then sight.
    const forRole = filterTokensByRole(NO_COVER, s.tokens.map(toToken), 'PLAYER', false, fixture.viewer, undefined, sidesIn(s));
    // The areas as services/areaZones.ts withMagicalDarkness reads them off the map.
    const frame: AreaFrame = { ...map, feetPerSquare: 5, coneRule: 'width-equals-distance' };
    const sight = s.areas ? { ...map, magicalDarkness: darknessOutlines(s.areas, frame), heavilyObscured: fogAreas(s.areas, frame), areaLights: areaLights(s.areas, frame) } : map;
    const sent = filterTokensByLighting(
      forRole, fixture.viewer, s.walls, sight, true, s.lights, s.globalIllumination
    );
    expect(sent.map((t) => t.id).sort()).toEqual([...s.expectVisible].sort());
  });
});
