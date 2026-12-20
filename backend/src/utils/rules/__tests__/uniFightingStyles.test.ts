// Added for Mistwarden on 2026-12-13.
/** UNI: Fighting Styles (Archery, Defense, Dueling), Divine Health and Ki-Empowered Strikes, each as a labelled term or source. */
import { collectModifiers, conditionImmunities, damageAfterDefenses, deriveAttacks, sheetModifiers, sheetTags, weaponHitTraits, type Effect } from '../effects';
import { fifthEditionArmorClassBreakdown } from '../fifthEdition';

const scores = { strength: { score: 16 }, dexterity: { score: 14 }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 14 }, charisma: { score: 10 } };
const sheet = (features: string[], inventory: unknown[], extra: Record<string, unknown> = {}) => ({
  level: 5, proficiencyBonus: 3, stats: scores, featuresAndTraits: features.map((name) => ({ name })), inventory, ...extra,
});
const on = (name: string, more: Record<string, unknown> = {}) => ({ name, equipped: true, ...more });
const chain = on('Chain Mail', { armor: { kind: 'heavy', base: 16 } });
const shield = on('Shield', { armor: { kind: 'shield', base: 2 } });
const rows = (data: Record<string, unknown>) => deriveAttacks(data, collectModifiers({ sheet: data }));

describe('sheet tags', () => {
  it('wearingArmor: body armor, not a shield alone', () => {
    expect(sheetTags(sheet([], [chain])).wearingArmor).toBe(true);
    expect(sheetTags(sheet([], [shield])).wearingArmor).toBe(false);
    expect(sheetTags(sheet([], [])).wearingArmor).toBe(false);
  });

  it('oneMeleeWeaponOnly: one one-handed melee weapon and no other weapon', () => {
    const tag = (inventory: unknown[]) => sheetTags(sheet([], inventory)).oneMeleeWeaponOnly;
    expect(tag([on('Longsword'), shield])).toBe(true);
    expect(tag([on('Longsword'), on('Dagger')])).toBe(false);
    expect(tag([on('Longsword'), on('Shortbow')])).toBe(false);
    expect(tag([on('Greatsword')])).toBe(false);
    expect(tag([on('Longbow')])).toBe(false);
    expect(tag([{ name: 'Dagger', quantity: 2, hand: 'each', equipped: true }])).toBe(false);
    expect(tag([on('Longsword'), { name: 'Dagger', equipped: false }])).toBe(true);
    expect(tag([])).toBe(false);
  });
});

describe('Fighting Style: Archery', () => {
  it('+2 to hit with a ranged weapon, labelled; nothing in melee', () => {
    const data = sheet(['Fighting Style: Archery'], [on('Longbow'), on('Longsword')]);
    const [bow, sword] = rows(data);
    expect(bow.toHit.terms).toContainEqual(expect.objectContaining({ label: 'Archery', amount: 2 }));
    expect(bow.attackBonus).toBe(2 + 3 + 2);
    expect(sword.toHit.terms.map((t) => t.label)).not.toContain('Archery');
  });
});

describe('Fighting Style: Defense', () => {
  it('+1 AC while wearing armor, labelled', () => {
    const b = fifthEditionArmorClassBreakdown(sheet(['Fighting Style: Defense'], [chain]));
    expect(b.terms).toContainEqual(expect.objectContaining({ label: 'Defense', amount: 1 }));
    expect(b.total).toBe(17);
  });

  it('nothing without armor, nor with a shield alone', () => {
    expect(fifthEditionArmorClassBreakdown(sheet(['Defense'], [])).terms.map((t) => t.label)).not.toContain('Defense');
    expect(fifthEditionArmorClassBreakdown(sheet(['Defense'], [shield])).terms.map((t) => t.label)).not.toContain('Defense');
  });
});

describe('Fighting Style: Dueling', () => {
  it('+2 damage with one melee weapon and a shield, labelled', () => {
    const [row] = rows(sheet(['Fighting Style: Dueling'], [on('Longsword'), shield]));
    expect(row.damage.terms).toContainEqual(expect.objectContaining({ label: 'Dueling', amount: 2 }));
    expect(row.damageRoll).toBe('1d8+5');
  });

  it('nothing with a second weapon, a two-handed one or at range', () => {
    const labels = (inventory: unknown[]) => rows(sheet(['Dueling'], inventory)).flatMap((r) => r.damage.terms.map((t) => t.label));
    expect(labels([on('Longsword'), on('Dagger')])).not.toContain('Dueling');
    expect(labels([on('Greatsword')])).not.toContain('Dueling');
    expect(labels([on('Longbow')])).not.toContain('Dueling');
  });
});

describe('Divine Health', () => {
  const paladin = (level: number) => sheet([], [], { level, classes: [{ name: 'Paladin', level }] });
  it('immune to disease from 3rd level, labelled', () => {
    expect(conditionImmunities(sheetModifiers(paladin(3)))).toEqual([{ condition: 'disease', sources: ['Divine Health'] }]);
    expect(conditionImmunities(sheetModifiers(paladin(2)))).toEqual([]);
  });

  it('lists each condition once, with every source', () => {
    const applied: Effect[] = [{ name: 'Heroes Feast', source: { kind: 'spell', name: "Heroes' Feast" }, modifiers: [{ kind: 'conditionImmunity', conditions: ['Disease', 'frightened'] }] }];
    expect(conditionImmunities(collectModifiers({ sheet: paladin(3), applied }))).toEqual([
      { condition: 'disease', sources: ['Divine Health', "Heroes' Feast"] },
      { condition: 'frightened', sources: ["Heroes' Feast"] },
    ]);
  });
});

describe('Ki-Empowered Strikes', () => {
  const monk = (level: number) => sheet([], [], { level, classes: [{ name: 'Monk', level }] });
  const unarmed = (level: number) => rows(monk(level)).find((r) => r.name === 'Unarmed Strike')!;
  const stoneskin: Effect = { name: 'Stoneskin', source: { kind: 'spell', name: 'Stoneskin' }, modifiers: [{ kind: 'resist', damage: ['bludgeoning'], level: 'resistance', nonmagical: true }] };
  const target = collectModifiers({ sheet: {}, applied: [stoneskin] });

  it('from 6th level the unarmed strike is magical, labelled, and gets through a nonmagical resistance', () => {
    const row = unarmed(6);
    expect(row.properties).toContain('magical (Ki-Empowered Strikes)');
    const hit = weaponHitTraits(row.name, row.properties);
    expect(hit.magical).toBe(true);
    expect(damageAfterDefenses(10, 'bludgeoning', hit, target)).toEqual({ amount: 10, level: null, sources: [], bypassed: { by: 'magical', sources: ['Stoneskin'] } });
  });

  it('at 5th level it is not, and the resistance holds', () => {
    const row = unarmed(5);
    expect(row.properties).not.toContain('magical (Ki-Empowered Strikes)');
    expect(damageAfterDefenses(10, 'bludgeoning', weaponHitTraits(row.name, row.properties), target)).toMatchObject({ amount: 5, level: 'resistance', sources: ['Stoneskin'] });
  });

  it('a weapon row does not become magical', () => {
    const row = rows({ ...monk(6), inventory: [on('Quarterstaff')] }).find((r) => r.name === 'Quarterstaff')!;
    expect(row.properties.some((p) => p.startsWith('magical'))).toBe(false);
  });
});
