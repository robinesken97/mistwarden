// Added for Mistwarden on 2027-01-01.
/** Injury poisons: what an item is one by, what its text gives, and what it puts on a weapon (effects/poisons.ts, itemUse.ts, utils/poisonText.ts). */
import { POISONS } from '../../afflictions';
import { readInjuryPoison } from '../../poisonText';
import { effectSchema } from '../../../validators/effects';
import { collectTriggers } from '../effects/evaluate';
import { poisonEffect } from '../effects/poisons';
import { coatEffect, poisonOf, usedGearOf } from '../itemUse';

describe('injury poisons', () => {
  it('of the SRD say what the affliction list says of them', () => {
    for (const p of POISONS.filter((x) => x.type === 'injury')) {
      const trigger = poisonOf({ name: p.name })!.trigger!;
      expect(trigger.save).toEqual({ ability: 'con', dc: p.dc, ...(p.damage?.half && { half: true }) });
      expect(trigger.action).toEqual(p.damage ? { damage: { count: p.damage.count, sides: p.damage.sides }, type: 'poison' } : { modifiers: p.conditions.map((condition) => ({ kind: 'condition', condition })) });
      expect([trigger.failedBy5, trigger.duration]).toEqual([p.failedByFive, p.duration]);
    }
  });

  it('are the SRD\'s by name, any other by its own effect, and the stored ones pass the check', () => {
    expect(['Basic poison (vial)', 'Poison, basic (vial)', 'Wyvern Poison', 'Malice', 'Longsword'].map((name) => usedGearOf({ name }))).toEqual(['poison', 'poison', 'poison', null, null]);
    const own = poisonEffect('Test Sap', { dc: 12, damage: { count: 1, sides: 6 }, conditions: ['poisoned'], rounds: 10, again: true, failedBy5: 'paralyzed', minutes: 5, pieces: 2 });
    expect(effectSchema.parse(own)).toEqual(own);
    expect(usedGearOf({ name: 'Test Sap', effects: [own] })).toBe('poison');
    expect(usedGearOf({ name: 'Test Sap', effects: [{ ...own, off: true }] })).toBeNull();
    const coat = coatEffect({ name: 'Test Sap', effects: [own] }, { name: 'Arrows', quantity: 20 }, undefined);
    expect(coat).toMatchObject({ ok: true, effect: { name: 'Test Sap: 2 of Arrows', duration: { rounds: 50 }, trigger: { weapon: 'Arrows', uses: 2 } } });
    expect(effectSchema.safeParse((coat as { effect: unknown }).effect).success).toBe(true);
    expect(coat).not.toHaveProperty('effect.trigger.coats');
  });

  it('do nothing from the inventory: only once they are on a weapon', () => {
    expect(collectTriggers({ sheet: { inventory: [{ name: 'Serpent Venom', equipped: true }] } }, 'hit')).toEqual([]);
  });

  it('are refused by the check where their parts do not fit', () => {
    const { trigger, ...effect } = poisonEffect('Test Sap', { dc: 12, damage: { count: 1, sides: 6 }, conditions: ['poisoned'] });
    const { save: _save, ...unsaved } = trigger!;
    expect(effectSchema.safeParse({ ...effect, trigger: unsaved }).success).toBe(false);
    expect(effectSchema.safeParse({ ...effect, trigger: { ...trigger, on: 'natural1' } }).success).toBe(false);
  });

  it('are read off a text that prints one, and off no other', () => {
    const read = (text: string) => readInjuryPoison('Test Sap', text)?.trigger;
    expect(read('This injury poison is thick. A creature subjected to it must make a **DC 14 Constitution saving throw**, taking 14 (4d6) poison damage on a failed save, or half as much damage on a successful one.'))
      .toMatchObject({ save: { ability: 'con', dc: 14, half: true }, action: { damage: { count: 4, sides: 6 }, type: 'poison' }, coats: { pieces: 1 } });
    expect(read('Poison (injury). The target must succeed on a DC 13 Constitution saving throw or be poisoned for 1 minute. It can repeat the saving throw at the end of each of its turns. If the save fails by 5 or more, it is also paralyzed while poisoned in this way.'))
      .toMatchObject({ save: { dc: 13 }, action: { modifiers: [{ condition: 'poisoned' }] }, duration: { rounds: 10 }, hooks: [{ at: 'turnEnd' }], failedBy5: 'paralyzed' });
    expect(read('Poison (ingested). DC 13 Constitution saving throw or be poisoned for 1 hour.')).toBeUndefined();
    expect(read('An injury poison of unknown strength.')).toBeUndefined();
  });
});
