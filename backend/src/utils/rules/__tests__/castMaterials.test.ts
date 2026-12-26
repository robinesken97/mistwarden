// Added for Mistwarden on 2026-12-25.
/** The material components of a cast, read off the sheet (effects/castMaterials.ts): which rows are taken, and what is said is missing. */
import { castMaterials, withoutMaterials } from '../effects/castMaterials';

const sheet = (inventory: unknown[], over: object = {}) => ({ class: 'Cleric', level: 5, classes: [{ name: 'Cleric', level: 5 }], spellcasting: { class: 'Cleric', ability: 'wisdom' }, inventory, ...over });
const MEND = { components: 'V, S, M (a blue opal worth 300 gp, which the spell consumes)' };
const HUM = { components: 'V, S, M (a tuning fork)' };
const spell = { name: 'Opal Mending' };

describe('castMaterials', () => {
  it('asks nothing where the rule is off or no component line is known', () => {
    expect(castMaterials(sheet([]), spell, MEND, 'off')).toEqual({ missing: null, takes: [] });
    for (const row of [null, undefined, {}, { components: null }, { components: 'V, S' }]) expect(castMaterials(sheet([]), spell, row, 'all')).toEqual({ missing: null, takes: [] });
  });

  it('takes the row that is worth the price, where another has the same name', () => {
    const rows = [{ name: 'Rope' }, { name: 'Blue opal', value: 10 }, { name: 'Blue opal (large)', value: 300, quantity: 2 }];
    const { missing, takes } = castMaterials(sheet(rows), spell, MEND, 'costly');
    expect([missing, takes]).toEqual([null, [{ index: 2, count: 1 }]]);
    expect(withoutMaterials(sheet(rows), takes).inventory).toEqual([rows[0], rows[1], { ...rows[2], quantity: 1 }]);
  });

  it('says what is missing by the text of the spell, never by an item', () => {
    expect(castMaterials(sheet([{ name: 'Blue opal', value: 10 }]), spell, MEND, 'costly').missing).toBe('Missing material component: a blue opal worth 300 gp, which the spell consumes (300 gp not covered)');
    expect(castMaterials(sheet([]), spell, HUM, 'all').missing).toBe('Missing material component: a tuning fork (a component pouch or a focus would do)');
    expect(castMaterials(sheet([]), spell, HUM, 'costly').missing).toBeNull();
  });

  it('takes a pouch, or the focus of the class the spell is cast as, for a material without a price', () => {
    const both = { classes: [{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 2 }] };
    expect(castMaterials(sheet([{ name: 'Component pouch' }]), spell, HUM, 'all').missing).toBeNull();
    expect(castMaterials(sheet([{ name: 'Holy symbol' }]), spell, HUM, 'all').missing).toBeNull();
    expect(castMaterials(sheet([{ name: 'Holy symbol' }], both), { ...spell, class: 'Wizard' }, HUM, 'all').missing).not.toBeNull();
    expect(castMaterials(sheet([{ name: 'Holy symbol' }], both), { ...spell, class: 'Cleric' }, HUM, 'all').missing).toBeNull();
  });

  it('asks an Archdruid for no material without a price in a druid spell, and for any other as ever', () => {
    const druid = (level: number, more: object[] = []) => sheet([], { class: 'Druid', classes: [{ name: 'Druid', level }, ...more], spellcasting: { class: 'Druid', ability: 'wisdom' } });
    expect(castMaterials(druid(20), spell, HUM, 'all').missing).toBeNull();
    expect(castMaterials(druid(20), spell, MEND, 'all').missing).toContain('blue opal');
    expect(castMaterials(druid(19), spell, HUM, 'all').missing).toContain('a tuning fork');
    expect(castMaterials(druid(20, [{ name: 'Wizard', level: 1 }]), { ...spell, class: 'Wizard' }, HUM, 'all').missing).toContain('a tuning fork');
  });

  it('reads the line of the sheet\'s own spell before the library\'s', () => {
    expect(castMaterials(sheet([]), { ...spell, components: 'V' }, MEND, 'all').missing).toBeNull();
    expect(castMaterials(sheet([]), { ...spell, components: HUM.components }, null, 'all').missing).toContain('a tuning fork');
  });

  it('keeps each stored attack with its own row when one is used up', () => {
    const now = { ...sheet([{ name: 'Blue opal', value: 300 }, { name: 'Mace' }]), attacks: [{ name: 'Mace', derivedFrom: { inventoryIndex: 1 } }] };
    expect(withoutMaterials(now, castMaterials(now, spell, MEND, 'costly').takes)).toMatchObject({ inventory: [{ name: 'Mace' }], attacks: [{ derivedFrom: { inventoryIndex: 0 } }] });
  });
});
