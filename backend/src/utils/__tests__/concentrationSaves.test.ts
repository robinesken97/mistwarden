// Added for Mistwarden on 2026-12-12.
import { concentrationSaveDc, withConcentrationSave, withoutConcentration } from '../concentrationSaves';

const sheet = (current: number, temporary = 0, concentration: unknown = { spell: 'Bless' }, maximum = 20) => ({ hp: { current, maximum, temporary }, concentration });

describe('concentration saves owed', () => {
  it('is DC 10 or half the damage, whichever is higher', () => {
    expect(concentrationSaveDc(4)).toBe(10);
    expect(concentrationSaveDc(21)).toBe(10);
    expect(concentrationSaveDc(22)).toBe(11);
  });

  it('owes one for hit points lost while concentrating, temporary ones counted, oldest first', () => {
    const once = withConcentrationSave(sheet(20, 5), sheet(12, 0));
    expect(once.concentration).toEqual({ spell: 'Bless', pendingSaves: [{ dc: 10, damage: 13 }] });
    const twice = withConcentrationSave(once, { ...once, hp: { current: 0, maximum: 20, temporary: 0 } });
    expect((twice.concentration as { pendingSaves: unknown[] }).pendingSaves).toEqual([{ dc: 10, damage: 13 }, { dc: 10, damage: 12 }]);
  });

  it('owes none for healing, a lowered maximum, no concentration, or one started in the same change', () => {
    const heal = sheet(15);
    expect(withConcentrationSave(sheet(10), heal)).toBe(heal);
    const lowered = sheet(10, 0, { spell: 'Bless' }, 10);
    expect(withConcentrationSave(sheet(20), lowered)).toBe(lowered);
    const none = sheet(5, 0, null);
    expect(withConcentrationSave(sheet(20, 0, null), none)).toBe(none);
    const started = sheet(5);
    expect(withConcentrationSave(sheet(20, 0, null), started)).toBe(started);
  });

  it('ends concentration with the effects that hang on it', () => {
    const ended = withoutConcentration({ concentration: { spell: 'Bless' }, activeEffects: [{ name: 'Bless', until: 'concentration' }, { name: 'Potion', until: 'long' }] });
    expect(ended).toEqual({ concentration: null, activeEffects: [{ name: 'Potion', until: 'long' }] });
  });
});
