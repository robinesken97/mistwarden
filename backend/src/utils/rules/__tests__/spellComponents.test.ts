// Added for Mistwarden on 2026-12-25 (material components).
import fs from 'fs';
import path from 'path';
import { componentCheck, materialOf, type CarriedItem } from '../spellComponents';

const root = path.resolve(__dirname, '../../../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const line = (material: string) => `V, S, M (${material})`;

// Component lines of priced SRD 5.1 spells, typed by hand from the text of
// api.open5e.com (document wotc-srd); the source's missing spaces are kept.
const PRICED: [string, string, number[], boolean][] = [
  ['Arcane Lock', 'Gold dust worth at least 25gp, which the spell consumes.', [2500], true],
  ['Arcane Sword', 'A miniature platinum sword with a grip and pommel of copper and zinc, worth 250 gp.', [25000], false],
  ['Astral Projection', 'For each creature you affect with this spell, you must provide one jacinth worth at least 1,000gp and one ornately carved bar of silver worth at least 100gp, all of which the spell consumes.', [100000, 10000], true],
  ['Clone', 'A diamond worth at least 1,000 gp and at least 1 cubic inch of flesh of the creature that is to be cloned, which the spell consumes, and a vessel worth at least 2,000 gp that has a sealable lid.', [100000, 200000], true],
  ['Find Familiar', '10 gp worth of charcoal, incense, and herbs that must be consumed by fire in a brass brazier', [1000], true],
  ['Greater Restoration', 'Diamond dust worth at least 100gp, which the spell consumes.', [10000], true],
  ['Identify', 'A pearl worth at least 100gp and an owl feather.', [10000], false],
  ['Raise Dead', 'A diamond worth at least 500gp, which the spell consumes.', [50000], true],
  ['Revivify', 'Diamonds worth 300gp, which the spell consumes.', [30000], true],
  ['Stoneskin', 'Diamond dust worth 100 gp, which the spell consumes.', [10000], true],
  ['True Resurrection', 'A sprinkle of holy water and diamonds worth at least 25,000gp, which the spell consumes.', [2500000], true],
  ['Warding Bond', 'A pair of platinum rings worth at least 50gp each, which you and the target must wear for the duration.', [5000, 5000], false],
];

describe('materialOf', () => {
  it.each(PRICED)('reads %s', (_name, text, pricesCp, consumed) => {
    expect(materialOf(line(text))).toEqual({ text, costCp: pricesCp.reduce((a, b) => a + b, 0), pricesCp, addsUp: expect.any(Array), consumed });
  });

  it('reads an unpriced material, and M alone', () => {
    // Written from memory.
    expect(materialOf('V, S, M (a tiny ball of bat guano and sulfur)')).toEqual({ text: 'a tiny ball of bat guano and sulfur', costCp: null, pricesCp: [], addsUp: [], consumed: false });
    expect(materialOf('V, S, M')).toEqual({ text: '', costCp: null, pricesCp: [], addsUp: [], consumed: false });
  });

  it('finds none where the line names no M', () => {
    for (const none of ['V, S', 'V', '', undefined, null]) expect(materialOf(none)).toBeNull();
  });
});

const item = (name: string, value?: number, quantity?: number): CarriedItem => ({ name, ...(value !== undefined && { value }), ...(quantity !== undefined && { quantity }) });
const identify = line('A pearl worth at least 100gp and an owl feather.');
const revivify = line('Diamonds worth 300gp, which the spell consumes.');
const clone = line(PRICED[3][1]);
const guano = line('a tiny ball of bat guano and sulfur');
// The text of Protection from Evil and Good: consumed, no price.
const protection = line('Holy water or powdered silver and iron, which the spell consumes.');

describe('componentCheck', () => {
  it('asks for nothing when off', () => {
    expect(componentCheck(revivify, 'off', [], 'cleric')).toEqual({ ok: true, missing: null, usedUp: false, materials: [] });
  });

  it('asks for nothing of a spell without data', () => {
    for (const mode of ['off', 'costly', 'all'] as const) {
      for (const data of [undefined, null, '', 'V, S']) expect(componentCheck(data, mode, undefined, 'wizard').ok).toBe(true);
    }
  });

  describe.each(['costly', 'all'] as const)('a priced material, mode %s', (mode) => {
    it('has to be carried: a pouch or focus never replaces it', () => {
      expect(componentCheck(identify, mode, [item('Component pouch', 25), item('Orb', 20)], 'wizard'))
        .toEqual({ ok: false, missing: { text: 'A pearl worth at least 100gp and an owl feather.', costCp: 10000, pouchOrFocus: false }, usedUp: false, materials: [] });
      expect(componentCheck(identify, mode, [item('Pearl', 100)], 'wizard')).toEqual({ ok: true, missing: null, usedUp: false, materials: [{ name: 'Pearl', count: 1 }] });
    });

    it('has to be worth the price, a single named piece alone, and be there', () => {
      for (const inventory of [[item('Pearl')], [item('Pearl', 99.99)], [item('Pearl', 100, 0)], [item('Pearl', 50, 3)], [item('Ruby', 500)]]) {
        expect(componentCheck(identify, mode, inventory, 'wizard').ok).toBe(false);
      }
    });

    it('is used up where the spell consumes it', () => {
      expect(componentCheck(revivify, mode, [item('Diamond (300 gp)', 300)], 'cleric')).toEqual({ ok: true, missing: null, usedUp: true, materials: [{ name: 'Diamond (300 gp)', count: 1 }] });
      expect(componentCheck(revivify, mode, [], 'cleric').ok).toBe(false);
    });

    it('takes a piece for each price named', () => {
      expect(componentCheck(clone, mode, [item('Diamond', 2000)], 'wizard').missing?.costCp).toBe(100000);
      expect(componentCheck(clone, mode, [item('Diamond', 1000), item('Vessel', 2000)], 'wizard').materials)
        .toEqual([{ name: 'Vessel', count: 1 }, { name: 'Diamond', count: 1 }]);
    });
  });

  it('asks for a consumed material without a price in both modes, and no pouch replaces it', () => {
    for (const mode of ['costly', 'all'] as const) {
      expect(componentCheck(protection, mode, [item('Component pouch')], 'wizard').missing).toMatchObject({ costCp: null, pouchOrFocus: false });
      expect(componentCheck(protection, mode, [item('Holy water (flask)')], 'wizard')).toMatchObject({ ok: true, usedUp: true });
    }
  });

  it('leaves an unpriced material alone when costly', () => {
    expect(componentCheck(guano, 'costly', [], 'wizard').ok).toBe(true);
  });

  describe('an unpriced material, mode all', () => {
    const ok = (inventory: CarriedItem[], className: string) => componentCheck(guano, 'all', inventory, className).ok;

    it('says a pouch or focus would do', () => {
      expect(componentCheck(guano, 'all', [], 'wizard').missing).toEqual({ text: 'a tiny ball of bat guano and sulfur', costCp: null, pouchOrFocus: true });
    });

    it('takes a component pouch from any class, or the material itself', () => {
      for (const className of ['wizard', 'ranger', 'fighter', '']) {
        expect(ok([item('Component pouch')], className)).toBe(true);
        expect(ok([item('Bat guano')], className)).toBe(true);
      }
      expect(ok([item('Pouch')], 'wizard')).toBe(false);
    });

    it.each([
      ['Sorcerer', 'Crystal'], ['warlock', 'Rod'], ['wizard', 'Arcane Focus (Orb)'], ['druid', 'Sprig of mistletoe'], ['druid', 'Yew wand'],
      ['cleric', 'Amulet'], ['paladin', 'Holy Symbol'], ['bard', 'Lute'],
    ])('lets a %s use %s', (className, focus) => {
      expect(ok([item(focus)], className)).toBe(true);
    });

    it.each([
      ['druid', 'Crystal'], ['wizard', 'Amulet'], ['cleric', 'Lute'], ['bard', 'Wand'], ['ranger', 'Wooden staff'], ['fighter', 'Orb'], ['wizard', 'Staff of Power'],
    ])('does not let a %s use %s', (className, focus) => {
      expect(ok([item(focus)], className)).toBe(false);
    });
  });
});

describe('several pieces for one price', () => {
  // Where the text speaks of an amount: typed by hand from the SRD 5.1 text, items named to match.
  it.each<[string, string, string, number]>([
    ['plural diamonds', 'Diamonds worth 300gp, which the spell consumes.', 'Diamond', 30000],
    ['dust', 'Diamond dust worth 100 gp, which the spell consumes.', 'Diamond dust', 10000],
    ['powder', 'The powder of a crushed black pearl worth at least 500 gp.', 'Black pearl', 50000],
    ['powdered', 'A sprinkling of holy water, rare incense, and powdered ruby worth at least 1,000 gp.', 'Ruby', 100000],
    ['together worth', 'Incense and a sacrificial offering appropriate to your religion, together worth at least 25gp, which the spell consumes.', 'Incense', 2500],
    ['total value', 'Mercury, phosphorus, and powdered diamond and opal with a total value of at least 1,000 gp, which the spell consumes.', 'Opal', 100000],
    ['a list of plurals', 'Herbs, oils, and incense worth at least 1,000 gp, which the spell consumes.', 'Incense', 100000],
    ['an amount "worth of"', '10 gp worth of charcoal, incense, and herbs that must be consumed by fire in a brass brazier', 'Charcoal', 1000],
  ])('add up: %s', (_why, text, name, costCp) => {
    const half = costCp / 200;
    expect(componentCheck(line(text), 'costly', [item(name, half, 2)], 'cleric')).toMatchObject({ ok: true, materials: [{ name, count: 2 }] });
    expect(componentCheck(line(text), 'costly', [item(name, half)], 'cleric').missing?.costCp).toBe(costCp / 2);
  });

  it.each([
    'A diamond worth at least 500gp, which the spell consumes.',
    'A gem-encrusted bowl worth at least 1,000gp, which the spell consumes.',
    'A statuette of yourself carved from ivory and decorated with gems worth at least 1,500 gp.',
    'A small replica of you made from materials worth at least 5 gp.',
    'A focus worth at least 100gp, either a jeweled horn for hearing or a glass eye for seeing.',
  ])('do not add up for one named piece: %s', (text) => {
    const inventory = ['Diamond', 'Bowl', 'Gem', 'Material', 'Focus'].map((name) => item(name, 4, 1000));
    expect(componentCheck(line(text), 'costly', inventory, 'wizard').ok).toBe(false);
  });

  it('uses up the fewest pieces that reach the price', () => {
    const inventory = [item('Diamond', 50, 10), item('Diamonds (large)', 200), item('Diamond (flawed)', 100, 2)];
    expect(componentCheck(revivify, 'costly', inventory, 'cleric').materials)
      .toEqual([{ name: 'Diamonds (large)', count: 1 }, { name: 'Diamond (flawed)', count: 1 }]);
    expect(componentCheck(revivify, 'costly', [item('Diamond', 100, 5000)], 'cleric').materials).toEqual([{ name: 'Diamond', count: 3 }]);
    expect(componentCheck(revivify, 'costly', [item('Diamond', 1000), item('Diamond (small)', 300)], 'cleric').materials)
      .toEqual([{ name: 'Diamond (small)', count: 1 }]);
  });
});

describe('a pair', () => {
  const bond = line('A pair of platinum rings worth at least 50gp each, which you and the target must wear for the duration.');

  it('is two pieces, each worth the price', () => {
    for (const inventory of [[item('Platinum ring', 50)], [item('Platinum ring', 100)], [item('Platinum ring', 50), item('Platinum rings', 49)]]) {
      expect(componentCheck(bond, 'costly', inventory, 'cleric').ok).toBe(false);
    }
    expect(componentCheck(bond, 'costly', [item('Platinum ring', 50, 2)], 'cleric').materials).toEqual([{ name: 'Platinum ring', count: 2 }]);
  });
});

describe('an inventory row without a name', () => {
  it('counts for nothing and throws nothing', () => {
    const rows = [{ value: 500 }, { name: undefined }, item('Pearl', 100)] as CarriedItem[];
    for (const data of [identify, guano, protection]) expect(() => componentCheck(data, 'all', rows, 'wizard')).not.toThrow();
    expect(componentCheck(identify, 'all', rows, 'wizard').ok).toBe(true);
    expect(componentCheck(guano, 'all', [{ quantity: 1 }] as CarriedItem[], 'wizard').ok).toBe(false);
  });
});

describe('the two copies', () => {
  it('are byte for byte the same', () => {
    expect(read('frontend/src/utils/rules/spellComponents.ts')).toBe(read('backend/src/utils/rules/spellComponents.ts'));
  });
});
