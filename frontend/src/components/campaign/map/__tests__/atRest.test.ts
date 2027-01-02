/** A player's page at rest has its top layer drawn ten times a second for the mist: what it asks again is answered by what it was told. */

import { describe, it, expect, vi } from 'vitest';
import type { LightSource, WallSegment } from '@/types/walls';
import type { Token } from '@/types';
import { recordingContext } from '@/test/recordingCanvas';
import { drawWalls, type WallsDrawState } from '../layers/drawWalls';
import type { Viewport } from '../layers/types';
import { sightRule } from '../mapCallbacks';
import { createVisionCache } from '../vision';

const view = (over: Partial<Viewport> = {}): Viewport => ({ zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 20, mapHeight: 20, ...over });
const token = (id: string, x: number, over: object = {}): Token => ({ id, position: { x, y: 10 }, size: { width: 1, height: 1 }, metadata: {}, conditions: [], ...over }) as unknown as Token;
const wall: WallSegment = { id: 'w', x1: 500, y1: 0, x2: 500, y2: 1000, type: 'wall' };
const lamp: LightSource = { id: 'l', x: 300, y: 450, brightRadius: 3, dimRadius: 6, color: '#aabbdd', enabled: true };
const rule = (tokens: Token[], over: Partial<Parameters<typeof sightRule>[0]> = {}) => sightRule({
  visionCacheRef: { current: createVisionCache() }, lightSources: [lamp], spellLights: [], wallSegments: [wall], globalLightNow: false, isGM: false, tokens, sides: new Map(), previewedPlane: null, darknessFn: undefined, darkness: [], fog: [], ...over,
} as Parameters<typeof sightRule>[0]);

describe('the rule of sight', () => {
  const hero = token('hero', 4);

  it('answers the same question with the same answer, wherever the view stands', () => {
    const ask = rule([hero]);
    const first = ask([hero], view());
    expect(ask([hero], view({ zoom: 3, panOffset: { x: -90, y: 12 } }))).toBe(first);
  });

  it.each<[string, (ask: ReturnType<typeof rule>) => unknown]>([
    ['a token moved', (ask) => ask([{ ...hero, position: { x: 5, y: 10 } } as Token], view())],
    ['another token besides', (ask) => ask([hero, token('ally', 8)], view())],
    ['no token', (ask) => ask([], view())],
    ['the lights of all', (ask) => ask([hero], view(), null, true)],
    ['a token held in a hand', (ask) => ask([hero], view(), new Map([['hero', { x: 6, y: 10 }]]))],
    ['another square size', (ask) => ask([hero], view({ gridSize: 60 }))],
    ['a larger map', (ask) => ask([hero], view({ mapWidth: 30 }))],
    ['another offset of the grid', (ask) => ask([hero], view({ gridOffsetX: 10 }))],
    ['a hex grid', (ask) => ask([hero], view({ gridType: 'hexFlat' }))],
    ['a picture of another size', (ask) => ask([hero], view({ pictureWidth: 700, pictureHeight: 900 }))],
  ])('works it out anew for %s, as where it was never asked before', (_, other) => {
    const ask = rule([hero]);
    const first = ask([hero], view());
    const next = other(ask) as typeof first;
    expect(next).not.toBe(first);
    const fresh = other(rule([hero])) as typeof first;
    expect({ vision: next.vision, lights: next.enabledLights }).toEqual({ vision: fresh.vision, lights: fresh.enabledLights });
    // What a hand holds is never what the next question is answered with.
    expect(ask([hero], view()).vision).toEqual(first.vision);
  });
});

describe('the doors a player is shown', () => {
  const door: WallSegment = { id: 'd', x1: 200, y1: 400, x2: 200, y2: 450, type: 'door-closed' };
  const state = (canSee: WallsDrawState['canSee'], walls = [door]): WallsDrawState => ({
    wallSegments: walls, isGM: false, wallColor: '#ffffff', hoveredWallId: null, selectedWallIds: new Set(), hoveredDoorId: null, showEndpoints: false, showMarkers: false, dragEndpoint: null, selectedEndpoint: null, lightingEnabled: true, canSee,
  });
  const drawn = (s: WallsDrawState) => { const { ctx, calls } = recordingContext(document.createElement('canvas')); drawWalls(ctx, s, view()); return calls.filter((c) => c.method === 'stroke').length > 0; };

  it('are asked of a rule once, and of another rule or for a changed door again', () => {
    const sees = vi.fn(() => true);
    expect([drawn(state(sees)), drawn(state(sees)), drawn(state(sees))]).toEqual([true, true, true]);
    expect(sees).toHaveBeenCalledTimes(1);
    const blind = vi.fn(() => false);
    expect([drawn(state(blind)), drawn(state(blind))]).toEqual([false, false]);
    expect(drawn(state(sees))).toBe(true);
    drawn(state(sees, [{ ...door, x1: 300, x2: 300 }]));
    expect(sees).toHaveBeenCalledTimes(2);
    expect(sees).toHaveBeenLastCalledWith(300, 425);
  });
});
