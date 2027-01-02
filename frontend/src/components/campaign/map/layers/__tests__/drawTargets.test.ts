// Added for Mistwarden on 2026-12-25.
import { describe, expect, it } from 'vitest';
import type { TargetChoice } from '@/stores/targetStore';
import type { Token } from '@/types';
import { targetLook } from '../drawTargets';

const at = (id: string, x: number) => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 } }) as unknown as Token;
const map = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5 } as never;
const choice = (more: Partial<TargetChoice>) => ({ actorTokenId: 'pc', need: { kind: 'one' }, reachFt: { near: 5 }, self: false, ...more }) as TargetChoice;
const pc = at('pc', 0), near = at('near', 1), far = at('far', 5);
const look = (more: Partial<TargetChoice>, picked: string[] = [], drawn = [far, pc, near]) => targetLook(choice(more), picked, drawn, pc, map);

describe('what the map marks for a choice', () => {
  it('orders by reach, then distance; what is out of it is dimmed, the actor left as it is', () => {
    expect([...look({})!.marks]).toEqual([['near', 'can'], ['far', 'dim']]);
    // A ranged attack reaches as far as its long range.
    expect(look({ reachFt: { near: 5, far: 60 } })!.marks.get('far')).toBe('can');
    expect(look({ reachFt: null })!.marks.get('far')).toBe('can');
  });

  it('shades for one target with a reach, whoever stands in it', () => {
    expect(look({})!.shade).toBe(true);
    expect(look({}, [], [pc])!.shade).toBe(true);
    expect(look({ reachFt: null })!.shade).toBe(false);
    expect(look({ need: { kind: 'several', max: 3 } })!.shade).toBe(false);
  });

  it('dims who a feature is not for, and says why; a side this page does not know is left as it is', () => {
    const party = { ...at('ally', 1), type: 'player', disposition: 'friendly' } as unknown as Token, foe = { ...at('foe', 1), type: 'enemy', disposition: 'hostile' } as unknown as Token;
    const hero = { ...pc, type: 'player', disposition: 'friendly' } as unknown as Token;
    const of = (side: 'ally' | 'foe') => targetLook(choice({ side, self: true }), [], [hero, party, foe], hero, map)!;
    expect([...of('ally').marks]).toEqual([['pc', 'can'], ['ally', 'can'], ['foe', 'dim']]);
    expect([...of('ally').barred]).toEqual([['foe', 'Not an ally']]);
    expect([...of('foe').barred]).toEqual([['ally', 'Not an enemy']]);
  });

  it('marks what is picked, the own token where it may be, and counts rays', () => {
    const bless = look({ need: { kind: 'several', max: 3 }, self: true }, ['pc', 'far'])!;
    expect(bless.marks.get('pc')).toBe('picked');
    expect(bless.marks.get('far')).toBe('picked');
    expect(bless.rays).toBeNull();
    expect(look({ need: { kind: 'rays', count: 3 } }, ['near', 'near', 'far'])!.rays).toEqual(new Map([['near', 2], ['far', 1]]));
    expect(look({ need: { kind: 'area', area: { shape: 'sphere', sizeFt: 20 } } })).toBeNull();
  });
});
