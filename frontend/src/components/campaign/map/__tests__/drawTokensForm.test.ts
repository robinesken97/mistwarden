// Added for Mistwarden on 2026-12-20.
/**
 * A character in a form (Wild Shape, Polymorph): the bar over its token and the
 * numbers in it are the form's hit points, the ones in play, with the
 * character's temporary hit points after them as anywhere else; once the form
 * ends, the character's own again (utils/characterHp.ts hpInPlay).
 */

import { describe, it, expect } from 'vitest';
import { drawTokens, DOWN_MARKER_STROKES, type TokenDrawState } from '../layers/drawTokens';
import type { Viewport } from '../layers/types';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import type { CharacterHpInfo } from '@/utils/characterHp';

/** A canvas context that records each text written, and the colour of each stroke. */
function recordingContext() {
  const texts: string[] = [];
  const strokes: string[] = [];
  const target: Record<string, unknown> = { globalAlpha: 1, strokeStyle: '', fillStyle: '' };
  const ctx = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      return (...args: unknown[]) => {
        if (prop === 'fillText') texts.push(String(args[0]));
        if (prop === 'stroke') strokes.push(String(t.strokeStyle));
        return { addColorStop: () => undefined, width: 10, actualBoundingBoxAscent: 7 };
      };
    },
    set(t, prop: string, value) { t[prop] = value; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, strokes };
}

const druid: Token = {
  id: 't1', name: 'Fern', characterId: 'char-1', imageUrl: '', position: { x: 2, y: 2 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: 'user-1', rotation: 0, conditions: [], metadata: {},
  type: TokenType.PLAYER, disposition: null, showHpBar: true, initiative: null, hp: null,
} as unknown as Token;

const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 10, mapHeight: 10 };

function draw(hp: CharacterHpInfo, isGM = false) {
  const state: TokenDrawState = {
    tokens: [druid], tokenImages: new Map(), animatingTokens: new Map(), heldAt: {}, now: 0,
    draggedToken: null, heldDrawnAt: null, hoverTokenId: null, revealedCells: null,
    isGM, gmShowSpiritTokens: true, gmViewBothPlanes: false, spiritAccentColor: '#000',
    characterHpCache: { 'char-1': hp }, isOwnToken: () => true, currentTurnTokenId: null, pulsePhase: 0.5, peekTokenId: null, selectedTokenId: null,
    symbolSprites: new Map(), classIcons: {}, nameMode: 'always', hpNumbers: true,
  };
  const { ctx, texts, strokes } = recordingContext();
  drawTokens(ctx, state, viewport);
  return Object.assign(texts, { crossed: DOWN_MARKER_STROKES.every(([colour]) => strokes.includes(colour)) });
}

describe('the bar of a character in a form', () => {
  it('writes the form\'s hit points, and the character\'s temporary ones after them', () => {
    for (const isGM of [false, true]) {
      const texts = draw({ current: 30, max: 40, temp: 3, form: { current: 7, max: 11 } }, isGM);
      expect(texts).toContain('7/11');
      expect(texts).toContain('+3');
      expect(texts).not.toContain('30/40');
    }
  });

  it('writes the character\'s own again once the form is gone', () => {
    const texts = draw({ current: 30, max: 40, temp: 0 });
    expect(texts).toContain('30/40');
    expect(texts).not.toContain('7/11');
  });

  it('is not crossed out while the form stands, though the character\'s own are at 0 (Polymorph on a creature at 0)', () => {
    expect(draw({ current: 0, max: 40, temp: 0, form: { current: 5, max: 11 } }).crossed).toBe(false);
    expect(draw({ current: 0, max: 40, temp: 0 }).crossed).toBe(true);
  });
});
