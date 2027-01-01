import { describe, expect, it } from 'vitest';
import { attackFacts, attackRollDice } from '@/utils/sheetAttacks';
import { collectModifiers, deriveAttacks } from '@/utils/rules/effects';
import type { Effect } from '@/utils/rules/effects/model';

describe("an attack's facts", () => {
  it('says a range once: the normal and long range with the unit, in the place of the normal range', () => {
    expect(attackFacts(150, ['ammunition', 'heavy', 'range 150/600', 'two-handed'])).toEqual({ label: 'Range', distance: '150/600 ft', properties: ['ammunition', 'heavy', 'two-handed'] });
  });
  it('gives a thrown weapon its unit, keeps a single range, and reads a reach as a reach', () => {
    expect(attackFacts(5, ['finesse', 'thrown (20/60)'])).toEqual({ label: 'Reach', distance: '5 ft', properties: ['finesse', 'thrown 20/60 ft'] });
    expect(attackFacts(120, [])).toEqual({ label: 'Range', distance: '120 ft', properties: [] });
    expect(attackFacts(undefined, ['light'])).toEqual({ label: 'Range', distance: null, properties: ['light'] });
  });
});

it('dice against the creature a state names stand on the attack at that one alone', () => {
  const effect: Effect = { name: 'Test Zeal', source: { kind: 'feature', name: 'Test Zeal' }, inState: { key: 'test-zeal', foe: true }, markTargetId: 'orc', modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 6 }, when: ['vsMarked'] }] };
  const mods = collectModifiers({ sheet: {}, applied: [effect] });
  const at = (tokenId?: string) => tokenId === undefined ? undefined : { tokenId };
  expect([at('orc'), at('wolf'), at()].map((target) => attackRollDice({ range: 5, properties: [] }, mods, {}, target))).toEqual(['+1d6', '', '']);
  expect(['orc', 'wolf'].map((id) => deriveAttacks({}, mods, [], { target: { tokenId: id } })[0].toHitDice.length)).toEqual([1, 0]);
});
