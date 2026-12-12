// Added for Mistwarden on 2026-12-12.
/** A sheet saved before Armor Class and speed could follow the sheet: a tap, a rest or a level-up save adds none of the new fields and leaves both numbers as stored. */
import { describe, it, expect } from 'vitest';
import legacy from '@/components/character-sheets/__tests__/storedSheets/minimal/5e.json';
import { fifthEditionArmorClass, fifthEditionSpeed } from '../rules/fifthEdition';
import { settleDerivedStats, toggleDeathSave, toggleEquip, toggleCondition } from '../sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { sheetFormValues } from '../sheetForm/sheetFormFields';

const NEW_FIELDS = ['acMode', 'speedMode', 'baseSpeed'];
const sheet = (over: Record<string, unknown> = {}) => ({ ...structuredClone(legacy), ...over }) as unknown as FifthEditionCharacterData;

describe('a sheet saved before the modes existed', () => {
  it('has none of the new fields to begin with', () => {
    for (const key of NEW_FIELDS) expect(legacy).not.toHaveProperty(key);
  });

  it.each([
    ['a death save pip', (s: FifthEditionCharacterData) => toggleDeathSave(s, 'successes', 0)],
    ['a condition', (s: FifthEditionCharacterData) => toggleCondition(s, 'Prone')],
  ])('is saved after %s with no new field and the same Armor Class and speed', (_name, tap) => {
    const before = sheet();
    const after = settleDerivedStats(tap(before));
    for (const key of NEW_FIELDS) expect(after).not.toHaveProperty(key);
    expect(after.armorClass).toBe(before.armorClass);
    expect(after.speed).toBe(before.speed);
    expect(after).toEqual(tap(before));
  });

  it('keeps a stored number, and no armor row, whatever is equipped', () => {
    const before = sheet({ armorClass: 16, speed: 25, inventory: [{ name: 'Mithral Armor', equippable: true, equipped: false, notes: 'AC 16' }] });
    const after = settleDerivedStats(toggleEquip(before, 0));
    expect(after).toEqual(toggleEquip(before, 0));
    expect(after).not.toHaveProperty('armor');
    expect(after.inventory?.[0]).not.toHaveProperty('armor');
    expect(fifthEditionArmorClass(after)).toMatchObject({ value: 16, mode: 'manual', incomplete: true });
    expect(fifthEditionSpeed(after)).toMatchObject({ value: 25, mode: 'manual', computed: null });
  });
});

describe('what a sheet saved before the modes existed prints and fills', () => {
  it('shows the stored Armor Class and speed in the PDF form, whatever is worn', () => {
    const data = sheet({ armorClass: 74, speed: 76, inventory: [{ name: 'Plate', equipped: true, armor: { kind: 'heavy', base: 18 } }] });
    const { text } = sheetFormValues(data);
    expect(text.AC).toBe('74');
    expect(text.Speed).toBe('76 ft');
  });
});
