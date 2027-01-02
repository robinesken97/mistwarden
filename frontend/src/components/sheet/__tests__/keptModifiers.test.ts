// Added for Mistwarden on 2027-01-02.
/** A sheet on the screen has its modifiers worked out once, and an edited one its own. */

import { describe, expect, it } from 'vitest';
import { fifthEditionArmorClass, fifthEditionSkillBreakdown } from '@/utils/rules/fifthEdition';
import { collectModifiers, keepSheetModifiers, sheetModifiers, switchableStates } from '@/utils/rules/effects/evaluate';

const ring = (over: object = {}) => ({ name: 'Ring of Protection', kind: 'ring', quantity: 1, equipped: true, attuned: true, ...over });
const sheet = (inventory: object[]) => ({ stats: { dexterity: { score: 14 } }, class: 'Rogue', level: 3, inventory });

describe('keepSheetModifiers', () => {
  it('gives what is worked out anew, and each caller a list of its own', () => {
    const data = sheet([ring()]);
    const fresh = collectModifiers({ sheet: data });
    expect(fresh.length).toBeGreaterThan(0);
    keepSheetModifiers(data);
    const first = sheetModifiers(data);
    expect(first).toEqual(fresh);
    first.length = 0;
    expect(sheetModifiers(data)).toEqual(fresh);
    expect(sheetModifiers(data)[0]).toBe(sheetModifiers(data)[0]);
  });

  it('is right after an edit: the changed sheet is another one', () => {
    const before = sheet([ring()]);
    keepSheetModifiers(before);
    const ac = fifthEditionArmorClass(before).computed!.total;
    const after = { ...before, inventory: [ring({ equipped: false, attuned: false })] };
    keepSheetModifiers(after);
    expect(fifthEditionArmorClass(after).computed!.total).toBe(ac - 1);
    expect(fifthEditionArmorClass(before).computed!.total).toBe(ac);
    expect(fifthEditionSkillBreakdown(after, 'stealth')).toEqual(fifthEditionSkillBreakdown({ ...after }, 'stealth'));
  });

  it('works out every time for a sheet nobody said stays', () => {
    const data = sheet([ring()]);
    const first = sheetModifiers(data).length;
    data.inventory = [];
    expect(sheetModifiers(data).length).toBeLessThan(first);
  });

  it('has the states a sheet can switch on once too, and an edited sheet has its own', () => {
    const barbarian = (used: number) => ({ stats: {}, class: 'Barbarian', level: 3, inventory: [], features: [{ name: 'Rage', uses: { max: 3, used } }] });
    const data = barbarian(0);
    const fresh = switchableStates(data);
    expect(fresh.map((s) => s.name)).toContain('Rage');
    keepSheetModifiers(data);
    const first = switchableStates(data);
    expect(first).toEqual(fresh);
    first.length = 0;
    expect(switchableStates(data)).toEqual(fresh);
    expect(switchableStates(data)[0]).toBe(switchableStates(data)[0]);

    const fighter = { ...data, class: 'Fighter', features: [] };
    keepSheetModifiers(fighter);
    expect(switchableStates(fighter).map((s) => s.name)).not.toContain('Rage');
  });
});
