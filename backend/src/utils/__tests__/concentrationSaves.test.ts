// Added for Mistwarden on 2026-12-12.
import { concentrationSaveDc, saveTaken, sheetHidingSaves, sheetKeepingHiddenSaves, sheetWithoutHiddenSaves, withConcentrationSave, withoutConcentration } from '../concentrationSaves';
import { getCharacterTemplate } from '../character-templates';
import { validateCharacterData } from '../../validators/game-systems';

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
    const twice = withConcentrationSave(once, { ...once, hp: { current: 1, maximum: 20, temporary: 0 } });
    expect((twice.concentration as { pendingSaves: unknown[] }).pendingSaves).toEqual([{ dc: 10, damage: 13 }, { dc: 10, damage: 11 }]);
    // At 0 hit points nothing is left to save: the open ones go too. A form still standing is not 0.
    const down = withConcentrationSave(twice, { ...twice, hp: { current: 0, maximum: 20, temporary: 0 } });
    expect((down.concentration as { pendingSaves: unknown[] }).pendingSaves).toEqual([]);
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

  describe('hidden ones', () => {
    const owing = (...pendingSaves: unknown[]) => ({ concentration: { spell: 'Bless', pendingSaves } });
    const [open, first, second] = [{ dc: 10, damage: 4 }, { dc: 40, damage: 80, hidden: true }, { dc: 60, damage: 120, hidden: true }];
    const bare = { hidden: true };

    it('go out without their numbers, the others as they are', () => {
      expect(sheetHidingSaves(owing(open, first))).toEqual(owing(open, bare));
      const none = { concentration: null };
      expect(sheetHidingSaves(none)).toBe(none);
    });

    it('come back with the stored numbers, matched from the newest, and a made-up one is dropped', () => {
      const stored = owing(first, open, second);
      expect(sheetKeepingHiddenSaves(sheetHidingSaves(stored), stored)).toEqual(stored);
      expect(sheetKeepingHiddenSaves(owing(open, bare), stored)).toEqual(owing(open, second));
      expect(sheetKeepingHiddenSaves(owing(bare, bare), owing(second))).toEqual(owing(second));
      expect(sheetKeepingHiddenSaves(owing(bare), {})).toEqual(owing());
    });

    it('stay behind when the sheet leaves its table', () => {
      expect(sheetWithoutHiddenSaves(owing(first, open))).toEqual(owing(open));
    });

    it('are no reason to refuse a sheet sent anywhere else', () => {
      const sheetOf = (...pendingSaves: unknown[]) => ({ ...getCharacterTemplate('FIFTH_EDITION', 'blank').data as object, ...owing(...pendingSaves) });
      expect(validateCharacterData('FIFTH_EDITION', sheetOf(open, bare))).toMatchObject({ success: true, data: owing(open) });
      expect(validateCharacterData('FIFTH_EDITION', sheetOf(first))).toMatchObject({ success: true, data: owing(first) });
      expect(validateCharacterData('FIFTH_EDITION', sheetOf({ damage: 4 }))).toMatchObject({ success: false });
    });
  });

  it('offers a failed one without its numbers to a player, and takes it last to roll and first to keep', () => {
    const offered = { dc: 40, damage: 80, total: 3, hidden: true as const };
    const owed = { dc: 10, damage: 4 };
    const held = { spell: 'Bless', pendingSaves: [offered, owed] };
    expect(sheetHidingSaves({ concentration: held }).concentration.pendingSaves).toEqual([{ hidden: true, total: 3 }, owed]);
    expect(saveTaken(held)).toEqual({ save: owed, held: { spell: 'Bless', pendingSaves: [offered] } });
    expect(saveTaken(held, undefined, true)).toEqual({ save: offered, held: { spell: 'Bless', pendingSaves: [owed] } });
    expect(saveTaken({ pendingSaves: [offered] })).toBeNull();
  });
});

