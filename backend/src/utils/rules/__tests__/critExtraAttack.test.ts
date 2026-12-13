// Added for Mistwarden on 2026-12-13.
/** ATK: the critical range (Improved and Superior Critical) and the attacks of one Attack action (Extra Attack), on worked-out attack rows. */
import { collectModifiers, deriveAttacks, isCriticalHit, sheetModifiers } from '../effects';
import { modifierSchema } from '../../../validators/effects';

const scores = { strength: { score: 16 }, dexterity: { score: 14 }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 10 } };
const fighter = (level: number, features: string[] = [], inventory: unknown[] = [{ name: 'Longsword', equipped: true }]) => ({
  level, proficiencyBonus: 3, stats: scores, classes: [{ name: 'Fighter', level, subclass: 'Champion' }], featuresAndTraits: features.map((name) => ({ name })), inventory,
});
const rows = (data: Record<string, unknown>) => deriveAttacks(data, collectModifiers({ sheet: data }));

describe('critical range', () => {
  it('Champion with Improved Critical: the rows crit on 19-20', () => {
    const [row] = rows(fighter(3, ['Improved Critical']));
    expect(row.critRange).toEqual({ min: 19, from: 'Improved Critical' });
    expect(isCriticalHit(19, row.critRange)).toBe(true);
    expect(isCriticalHit(20, row.critRange)).toBe(true);
    expect(isCriticalHit(18, row.critRange)).toBe(false);
  });

  it('Superior Critical at 15: 18-20, the lowest of the two counts', () => {
    const [row] = rows(fighter(15, ['Improved Critical', 'Superior Critical']));
    expect(row.critRange).toEqual({ min: 18, from: 'Superior Critical' });
    expect(isCriticalHit(18, row.critRange)).toBe(true);
    expect(isCriticalHit(17, row.critRange)).toBe(false);
  });

  it('without a feature: no range on the row, 20 alone crits', () => {
    const [row] = rows(fighter(3));
    expect(row.critRange).toBeUndefined();
    expect(isCriticalHit(20, row.critRange)).toBe(true);
    expect(isCriticalHit(19, row.critRange)).toBe(false);
    expect(isCriticalHit(19)).toBe(false);
  });

  it('the off-hand row crits on the same range', () => {
    const data = fighter(3, ['Improved Critical'], [{ name: 'Shortsword', equipped: true }, { name: 'Scimitar', equipped: true }]);
    const weapons = rows(data).filter((r) => r.derivedFrom.inventoryIndex !== undefined);
    expect(weapons.map((r) => r.name)).toEqual(['Shortsword', 'Scimitar', 'Scimitar (Off-hand)']);
    expect(weapons.every((r) => r.critRange?.min === 19)).toBe(true);
  });
});

describe('Extra Attack', () => {
  it.each([[4, undefined], [5, 2], [10, 2], [11, 3], [19, 3], [20, 4]])('Fighter %i: %s attacks', (level, count) => {
    const [row] = rows(fighter(level));
    expect(row.attacksPerAction?.count).toBe(count);
    if (count) expect(row.attacksPerAction?.from).toBe('Extra Attack');
  });

  it.each(['Barbarian', 'Monk', 'Paladin', 'Ranger'])('%s: two from 5th level, none at 4th', (name) => {
    const at = (level: number) => ({ level, proficiencyBonus: 3, stats: scores, classes: [{ name, level }], inventory: [{ name: 'Mace', equipped: true }] });
    expect(rows(at(4))[0].attacksPerAction).toBeUndefined();
    expect(rows(at(5))[0].attacksPerAction).toEqual({ count: 2, from: 'Extra Attack' });
  });

  it('multiclass: the highest counts, they do not add up', () => {
    const data = { level: 16, proficiencyBonus: 5, stats: scores, classes: [{ name: 'Fighter', level: 11 }, { name: 'Paladin', level: 5 }], inventory: [{ name: 'Mace', equipped: true }] };
    expect(rows(data)[0].attacksPerAction?.count).toBe(3);
  });

  it('not on the off-hand row: that is a bonus action', () => {
    const data = fighter(5, [], [{ name: 'Shortsword', equipped: true }, { name: 'Scimitar', equipped: true }]);
    const [main, second, off] = rows(data);
    expect(main.attacksPerAction?.count).toBe(2);
    expect(second.attacksPerAction?.count).toBe(2);
    expect(off.properties).toContain('bonus action');
    expect(off.attacksPerAction).toBeUndefined();
  });

  it('collected for a Fighter by class level, whether listed or not', () => {
    expect(sheetModifiers(fighter(11)).filter((m) => m.modifier.kind === 'attackCount').map((m) => m.source.name)).toEqual(['Extra Attack']);
  });
});

describe('validator', () => {
  it('accepts the new kinds and refuses a bad range or an extra key', () => {
    expect(modifierSchema.safeParse({ kind: 'critRange', min: 19 }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'critRange', min: 20 }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'critRange', min: 1 }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'attackCount', count: { class: 'fighter', steps: [{ level: 5, value: 2 }] } }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'attackCount' }).success).toBe(false);
    expect(modifierSchema.safeParse({ kind: 'magicStrikes' }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'magicStrikes', extra: 1 }).success).toBe(false);
  });

  it('accepts the new sheet tags in a when', () => {
    expect(modifierSchema.safeParse({ kind: 'bonus', target: 'ac', amount: 1, when: ['wearingArmor'] }).success).toBe(true);
    expect(modifierSchema.safeParse({ kind: 'bonus', target: 'damage.melee', amount: 2, when: ['oneMeleeWeaponOnly'] }).success).toBe(true);
  });
});
