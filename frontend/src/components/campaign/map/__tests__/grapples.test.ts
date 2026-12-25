// Added for Mistwarden on 2026-12-25.
/** Which creatures a move takes along, and what that does to its cost. */
import { describe, it, expect } from 'vitest';
import { TokenLayer, TokenType, type CampaignMap, type Token } from '@/types';
import type { EffectView } from '@/types/effects';
import { grapplesOf, slowedGrapplers } from '../grapples';

const token = (id: string, squares = 1, extra: Partial<Token> = {}) => ({
  id, name: id, type: TokenType.NPC, layer: TokenLayer.TOKEN, characterId: null, position: { x: 0, y: 0 }, size: { width: squares, height: squares }, conditions: [], ...extra,
}) as unknown as Token;
const grapple = (id: string, extra: Partial<EffectView>, effect: object = {}) => ({
  id, pending: false, effect: { name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [], ...effect }, ...extra,
}) as unknown as EffectView;
const map = { gridType: 'square', gridSize: 50, width: 20, height: 20, feetPerSquare: 5 } as unknown as CampaignMap;

const ilse = token('ilse', 1, { characterId: 'char-ilse' });
const orc = token('orc');
const giant = token('giant', 3);
const rat = token('rat', 0.5);

describe('grapplesOf', () => {
  it('finds the creature by the token or by the character, on either side', () => {
    expect(grapplesOf(ilse, [ilse, orc], [grapple('e', { sourceCharacterId: 'char-ilse', targetTokenId: 'orc' })])).toEqual([{ effectId: 'e', token: orc }]);
    expect(grapplesOf(orc, [ilse, orc], [grapple('e', { sourceTokenId: 'orc', targetCharacterId: 'char-ilse' })])).toEqual([{ effectId: 'e', token: ilse }]);
  });

  it('takes no proposal, no grapple of another, none whose source is unknown and no other Grappled', () => {
    const others = [
      grapple('a', { sourceTokenId: 'orc', targetTokenId: 'rat', pending: true }),
      grapple('b', { sourceTokenId: 'giant', targetTokenId: 'rat' }),
      grapple('c', { targetTokenId: 'rat' }, { source: { kind: 'condition', name: 'Unknown' } }),
      grapple('d', { sourceTokenId: 'orc', targetTokenId: 'rat' }, { source: { kind: 'spell', name: 'Entangle' } }),
    ];
    expect(grapplesOf(orc, [orc, giant, rat], others)).toEqual([]);
  });

  it('names no creature this screen does not hold', () => {
    expect(grapplesOf(orc, [orc], [grapple('e', { sourceTokenId: 'orc', targetTokenId: 'hidden' })])).toEqual([]);
  });
});

describe('slowedGrapplers', () => {
  const by = (source: string, target: string) => [grapple('e', { sourceTokenId: source, targetTokenId: target })];
  it('halves the speed, unless the creature is two or more sizes smaller or stays behind', () => {
    expect([...slowedGrapplers(map, [orc, ilse], by('orc', 'ilse'), new Set())]).toEqual(['orc']);
    expect([...slowedGrapplers(map, [giant, orc], by('giant', 'orc'), new Set())]).toEqual([]);
    expect([...slowedGrapplers(map, [orc, ilse], by('orc', 'ilse'), new Set(['e']))]).toEqual([]);
    expect(slowedGrapplers(map, [orc, ilse], [], new Set()).size).toBe(0);
  });
});

describe('a second token of the same character', () => {
  const near = token('near', 1, { characterId: 'char-ilse', position: { x: 1, y: 0 } });
  const far = token('far', 1, { characterId: 'char-ilse', position: { x: 9, y: 9 } });
  const held = [grapple('e', { sourceCharacterId: 'char-ilse', targetTokenId: 'orc' })];
  const all = [near, far, orc];

  it('takes along only what stands within its own reach, as the server judges the drag', () => {
    expect(grapplesOf(near, all, held, map).map((g) => g.token.id)).toEqual(['orc']);
    expect(grapplesOf(far, all, held, map)).toEqual([]);
    expect([...slowedGrapplers(map, all, held, new Set())]).toEqual(['near']);
  });
});
