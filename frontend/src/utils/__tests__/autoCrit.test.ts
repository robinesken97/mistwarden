// Added for Mistwarden on 2026-12-14.
/** SRD 5.1, Conditions: a hit on a paralyzed or unconscious creature from within 5 feet is a critical hit. */
import { describe, expect, it } from 'vitest';
import { autoCritReason, type ContextToken } from '../rules/targetContext';
import { tableAutoCrit, type CritTable } from '../rules/attackAutomation';

const tok = (id: string, x: number, extra: Partial<ContextToken> = {}): ContextToken => ({
  id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token' as ContextToken['layer'], ...extra,
});
const table = (target: ContextToken, extra: Partial<CritTable> = {}): CritTable => ({
  tokens: [tok('me', 0, { characterId: 'hero' }), target],
  selectedTokenId: target.id,
  effects: [],
  map: { feetPerSquare: 5, diagonalRule: 'flat' },
  ...extra,
});

describe('autoCritReason', () => {
  it('paralyzed or unconscious, within 5 ft, a melee attack', () => {
    expect(autoCritReason({ conditions: ['Paralyzed'], distanceFt: 5 }, true)).toBe('Target paralyzed within 5 ft');
    expect(autoCritReason({ conditions: ['unconscious'], distanceFt: 0 }, true)).toBe('Target unconscious within 5 ft');
  });

  it('none farther away, at range, for another condition or an unknown distance', () => {
    expect(autoCritReason({ conditions: ['Paralyzed'], distanceFt: 10 }, true)).toBeNull();
    expect(autoCritReason({ conditions: ['Paralyzed'], distanceFt: 5 }, false)).toBeNull();
    expect(autoCritReason({ conditions: ['Stunned', 'Prone'], distanceFt: 5 }, true)).toBeNull();
    expect(autoCritReason({ conditions: ['Unconscious'], distanceFt: null }, true)).toBeNull();
  });
});

describe('tableAutoCrit', () => {
  it('reads the selected token beside the character', () => {
    expect(tableAutoCrit(table(tok('foe', 1, { conditions: ['Unconscious'] })), 'hero', true)).toBe('Target unconscious within 5 ft');
  });

  it('a condition an effect gives counts (Hold Person)', () => {
    const foe = tok('foe', 1);
    const effects = [{ targetTokenId: 'foe', effect: { name: 'Hold Person', source: { kind: 'spell' as const, name: 'Hold Person' }, modifiers: [{ kind: 'condition' as const, condition: 'paralyzed' as const }] } }];
    expect(tableAutoCrit(table(foe, { effects }), 'hero', true)).toBe('Target paralyzed within 5 ft');
  });

  it('a DM-only condition is not counted', () => {
    const foe = tok('foe', 1, { conditions: ['Paralyzed'], hiddenConditions: ['Paralyzed'] });
    expect(tableAutoCrit(table(foe), 'hero', true)).toBeNull();
  });

  it('nothing without a selection, a map, the character\'s token, or two squares away', () => {
    const foe = tok('foe', 1, { conditions: ['Paralyzed'] });
    expect(tableAutoCrit(table(foe, { selectedTokenId: null }), 'hero', true)).toBeNull();
    expect(tableAutoCrit(table(foe, { map: null }), 'hero', true)).toBeNull();
    expect(tableAutoCrit(table(foe), 'someone-else', true)).toBeNull();
    expect(tableAutoCrit(table(tok('foe', 2, { conditions: ['Paralyzed'] })), 'hero', true)).toBeNull();
  });
});
