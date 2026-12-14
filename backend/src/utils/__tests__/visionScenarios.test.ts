/**
 * The shared vision scenarios, run against the server's token filter.
 *
 * The same file runs in the frontend suite against the rule and the mask.
 * A scenario added to one copy fails the parity test until it is added to
 * the other, and a scenario the two packages answer differently fails here
 * or there. That is what keeps "what is sent" and "what is drawn" the same.
 */

import { readFileSync } from 'fs';
import path from 'path';
import { filterTokensByLighting, filterTokensByRole } from '../spirit-layer';
import type { Token } from '../../websocket/shared';
import type { CarriedLight } from '../../types/walls';
import type { GridFrame } from '../tokenCentre';

interface ScenarioToken {
  id: string; x: number; y: number; controlledBy?: string; sightRadius?: number;
  blindsightRadius?: number; truesightRadius?: number; seesInvisible?: boolean; conditions?: string[];
  disposition?: string; type?: string;
  size?: { width: number; height: number }; visible?: boolean; light?: CarriedLight;
}
interface Scenario {
  name: string;
  globalIllumination: boolean;
  walls: Array<{ id: string; x1: number; y1: number; x2: number; y2: number; type: string }>;
  lights: Array<{ id: string; x: number; y: number; brightRadius: number; dimRadius: number; enabled: boolean }>;
  tokens: ScenarioToken[];
  expectVisible: string[];
  /** The grid type and offset this scenario's map has instead of the fixture's. */
  grid?: Partial<GridFrame>;
}
interface Fixture { map: GridFrame; viewer: string; scenarios: Scenario[] }

const fixture = JSON.parse(readFileSync(path.resolve(__dirname, '../__fixtures__/vision-scenarios.json'), 'utf8')) as Fixture;

function toToken(t: ScenarioToken): Token {
  return {
    id: t.id, name: t.id, imageUrl: '', position: { x: t.x, y: t.y },
    size: t.size ?? { width: 1, height: 1 }, layer: 'token', visible: t.visible ?? true,
    controlledBy: t.controlledBy ?? null, rotation: 0, conditions: t.conditions ?? [], metadata: {},
    sightRadius: t.sightRadius ?? 0, light: t.light ?? null,
    blindsightRadius: t.blindsightRadius, truesightRadius: t.truesightRadius, seesInvisible: t.seesInvisible,
    disposition: t.disposition ?? null, type: t.type ?? 'npc',
  } as unknown as Token;
}

describe('vision scenarios (server: which tokens are sent)', () => {
  it.each(fixture.scenarios.map((s) => [s.name, s] as const))('%s', (_name, s) => {
    const map: GridFrame = { ...fixture.map, ...s.grid };
    // As the map fetch does: the role filter first (a hidden token), then sight.
    const forRole = filterTokensByRole(s.tokens.map(toToken), 'PLAYER', false, fixture.viewer);
    const sent = filterTokensByLighting(
      forRole, fixture.viewer, s.walls, map, true, s.lights, s.globalIllumination
    );
    expect(sent.map((t) => t.id).sort()).toEqual([...s.expectVisible].sort());
  });
});
