// Added for Mistwarden on 2026-12-25.
/** A net is thrown once with the Attack action, whatever Extra Attack gives (SRD 5.1, "Special Weapons"). */
import { attackActionCount } from '../combatCosts';

describe('attacks of the Attack action by weapon', () => {
  const fighter = { class: 'Fighter', level: 5, featuresAndTraits: [{ name: 'Extra Attack' }], inventory: [{ name: 'Net', equipped: true }, { name: 'Longsword', equipped: true }] };

  it('gives a fighter of level 5 two with a longsword and one with a net', async () => {
    expect(await attackActionCount(fighter, [], 'Longsword')).toBe(2);
    expect(await attackActionCount(fighter, [], 'Net')).toBe(1);
  });
});
