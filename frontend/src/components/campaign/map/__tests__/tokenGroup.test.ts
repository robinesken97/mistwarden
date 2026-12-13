/**
 * Several selected tokens (map/tokenGroup.ts): what a box catches, and where
 * each lands when one of them is put down.
 */

import { describe, it, expect } from 'vitest';
import { TokenLayer, TokenType, type Token } from '@/types';
import { groupLanding, tokensInBox } from '../tokenGroup';

function token(id: string, x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, imageUrl: '', characterId: null, position: { x, y }, size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN, visible: true, type: TokenType.NPC, conditions: [], rotation: 0, controlledBy: null,
    metadata: {}, disposition: null, hp: null, showHpBar: false, initiative: null, ...extra,
  };
}

const MAP = { width: 10, height: 10, gridSize: 50 };

describe('map/tokenGroup', () => {
  it('catches the tokens whose centre is in the box', () => {
    const a = token('a', 0, 9);
    const b = token('b', 1, 9);
    const c = token('c', 5, 5);
    // Rows count up from the bottom: row 9 is the top 50 pixels.
    expect(tokensInBox([a, b, c], { minX: 0, minY: 0, maxX: 80, maxY: 40 }, MAP)).toEqual(['a', 'b']);
    expect(tokensInBox([a, b, c], { minX: 0, minY: 0, maxX: 30, maxY: 40 }, MAP)).toEqual(['a']);
  });

  it('moves every member by the lead\'s step', () => {
    const a = token('a', 1, 1);
    const b = token('b', 3, 2);
    const at = groupLanding([a, b], ['a', 'b'], a, { x: 4, y: 4 }, MAP, true);
    expect(at.get('a')).toEqual({ x: 4, y: 4 });
    expect(at.get('b')).toEqual({ x: 6, y: 5 });
  });

  it('lands a Tiny token on half squares and a Medium one beside it on whole squares', () => {
    const tiny = token('t', 1, 1, { size: { width: 0.5, height: 0.5 } });
    const medium = token('m', 3, 1);
    const at = groupLanding([tiny, medium], ['t', 'm'], tiny, { x: 2.5, y: 2 }, MAP, true);
    expect(at.get('t')).toEqual({ x: 2.5, y: 2 });
    expect(at.get('m')).toEqual({ x: 5, y: 2 });
  });

  it('stops the whole group at the map\'s edge, keeping its shape', () => {
    const a = token('a', 1, 1);
    const b = token('b', 3, 1);
    const at = groupLanding([a, b], ['a', 'b'], a, { x: 8, y: 1 }, MAP, true);
    expect(at.get('a')).toEqual({ x: 7, y: 1 });
    expect(at.get('b')).toEqual({ x: 9, y: 1 });
  });

  it('lands each member on whole squares when snapped, between them when placed freely', () => {
    const a = token('a', 1, 1);
    const b = token('b', 3.4, 2.6);
    expect(groupLanding([a, b], ['a', 'b'], a, { x: 2, y: 2 }, MAP, true).get('b')).toEqual({ x: 4, y: 4 });
    expect(groupLanding([a, b], ['a', 'b'], a, { x: 2, y: 2 }, MAP, false).get('b')).toEqual({ x: 4.4, y: 3.6 });
  });
});
