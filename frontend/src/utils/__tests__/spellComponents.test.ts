// Added for Mistwarden on 2026-12-25 (material components). The full table is
// the backend's test of the same file; these run the browser's copy.
import { describe, expect, it } from 'vitest';
import { componentCheck, type CarriedItem } from '../rules/spellComponents';

const revivify = 'V, S, M (Diamonds worth 300gp, which the spell consumes.)';
const raiseDead = 'V, S, M (A diamond worth at least 500gp, which the spell consumes.)';
const bond = 'V, S, M (A pair of platinum rings worth at least 50gp each, which you and the target must wear for the duration.)';

describe('material components', () => {
  it('adds pieces up for a plural material and says how many are used up', () => {
    expect(componentCheck(revivify, 'costly', [{ name: 'Diamond', value: 100, quantity: 5 }], 'cleric'))
      .toEqual({ ok: true, missing: null, usedUp: true, materials: [{ name: 'Diamond', count: 3 }] });
  });

  it('wants a single named piece to cover the price alone', () => {
    expect(componentCheck(raiseDead, 'costly', [{ name: 'Diamond', value: 250, quantity: 2 }], 'cleric').ok).toBe(false);
  });

  it('wants two pieces for a pair', () => {
    expect(componentCheck(bond, 'costly', [{ name: 'Platinum ring', value: 50 }], 'cleric').ok).toBe(false);
    expect(componentCheck(bond, 'costly', [{ name: 'Platinum ring', value: 50, quantity: 2 }], 'cleric').ok).toBe(true);
  });

  it('passes over a row without a name', () => {
    expect(componentCheck(revivify, 'all', [{ value: 300 } as CarriedItem], 'cleric').ok).toBe(false);
  });
});
