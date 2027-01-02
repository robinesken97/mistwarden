/**
 * A token that is down is drawn crossed out: for a player from the `down`
 * the server sends in place of hit points kept from them, for the GM from
 * the hit points themselves. A token still standing is not.
 */

import { describe, it, expect, vi } from 'vitest';
import { drawTokens, DOWN_MARKER_STROKES, DOWNED_TOKEN_ALPHA, HIDDEN_TOKEN_ALPHA, type TokenDrawState } from '../layers/drawTokens';
import { TARGET_DIM_ALPHA } from '../layers/drawTargets';
import type { Viewport } from '../layers/types';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';

const badgeAlphas = vi.hoisted(() => [] as number[]);
vi.mock('../stateBadges', async (real) => ({ ...(await real<object>()), drawStateBadge: (ctx: CanvasRenderingContext2D) => { badgeAlphas.push(ctx.globalAlpha); } }));

/** A canvas context that records each stroke with its colour, and each fill with its alpha. */
function recordingContext() {
  const strokes: string[] = [];
  const fillAlphas: number[] = [];
  const target: Record<string, unknown> = { globalAlpha: 1, strokeStyle: '' };
  const stack: number[] = [];
  const ctx = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      return () => {
        if (prop === 'save') stack.push(t.globalAlpha as number);
        if (prop === 'restore') t.globalAlpha = stack.pop() ?? 1;
        if (prop === 'stroke') strokes.push(String(t.strokeStyle));
        if (prop === 'fillText') fillAlphas.push(t.globalAlpha as number);
        return { addColorStop: () => undefined, width: 10 };
      };
    },
    set(t, prop: string, value) { t[prop] = value; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes, fillAlphas };
}

const ogre = (fields: Partial<Token>): Token => ({
  id: 't1', name: 'Marsh Ogre', characterId: null, imageUrl: '', position: { x: 2, y: 2 }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {},
  type: TokenType.NPC, disposition: null, showHpBar: false, initiative: null, ...fields,
} as unknown as Token);

const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 10, mapHeight: 10 };

function draw(token: Token, isGM: boolean, more: Partial<TokenDrawState> = {}) {
  const state: TokenDrawState = {
    tokens: [token], tokenImages: new Map(), animatingTokens: new Map(), heldAt: {}, now: 0,
    draggedToken: null, heldDrawnAt: null, hoverTokenId: null, revealedCells: null,
    isGM, gmShowSpiritTokens: true, gmViewBothPlanes: false, spiritAccentColor: '#000',
    characterHpCache: {}, isOwnToken: () => false, currentTurnTokenId: null, pulsePhase: 0.5, peekTokenId: null, selectedTokenId: null,
    symbolSprites: new Map(), classIcons: {}, nameMode: 'never', hpNumbers: false, ...more,
  };
  const { ctx, strokes, fillAlphas } = recordingContext();
  drawTokens(ctx, state, viewport);
  return { crossed: DOWN_MARKER_STROKES.every(([colour]) => strokes.includes(colour)), letterAlpha: fillAlphas[0] };
}

describe('the down marker', () => {
  it('crosses out and fades a token a player is sent as down, with no hit points', () => {
    const drawn = draw(ogre({ down: true }), false);
    expect(drawn.crossed).toBe(true);
    expect(drawn.letterAlpha).toBeCloseTo(DOWNED_TOKEN_ALPHA);
  });

  it('crosses out a token the DM sees at 0 hit points, with no flag', () => {
    expect(draw(ogre({ hp: { current: 0, max: 20, temp: 0 } }), true).crossed).toBe(true);
  });

  it('leaves a token still standing alone, for the DM and a player', () => {
    expect(draw(ogre({ hp: { current: 5, max: 20, temp: 0 } }), true).crossed).toBe(false);
    expect(draw(ogre({}), false).crossed).toBe(false);
  });
});

describe('an invisible creature', () => {
  it('is drawn faded for a player (an ally they still see), at full strength for the DM', () => {
    const ally = ogre({ conditions: ['Invisible'], controlledBy: 'user-b' });
    expect(draw(ally, false).letterAlpha).toBeCloseTo(HIDDEN_TOKEN_ALPHA);
    expect(draw(ally, true).letterAlpha).toBeCloseTo(1);
    expect(draw(ogre({}), false).letterAlpha).toBeCloseTo(1);
  });
});

describe('a creature no target of the choice', () => {
  it('has its condition badges dimmed with it', () => {
    const poisoned = ogre({ conditions: ['Poisoned'] });
    const alphas = (mark?: 'dim' | 'can') => {
      badgeAlphas.length = 0;
      draw(poisoned, true, mark && { targets: { marks: new Map([['t1', mark]]), barred: new Map() } as unknown as TokenDrawState['targets'] });
      return [...new Set(badgeAlphas)];
    };
    expect([alphas(), alphas('can'), alphas('dim')]).toEqual([[1], [1], [TARGET_DIM_ALPHA]]);
  });
});
