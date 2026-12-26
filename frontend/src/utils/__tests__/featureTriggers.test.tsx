// Added for Mistwarden on 2026-12-14.
/**
 * Where the engine's new readers reach the sheet: a feature's temporary hit
 * points as a rest ends and as a Rage is put on, the sunlight switch in the
 * roll popup's Situation, and the senses a token's editor reads. Made-up
 * feature names only.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { takeRest } from '@/utils/featureUses';
import { addEffect } from '@/utils/sheetMechanics';
import { sheetSenseFeet } from '@/utils/senses';
import RollSituationRows from '@/components/character-sheets/RollSituationRows';
import type { RollSituation } from '@/utils/rules/fifthEdition';
import type { Modifier } from '@/utils/rules/effects/model';

const feature = (name: string, ...modifiers: Modifier[]) => ({ name, description: '', effects: [{ name, source: { kind: 'feature' as const, name }, modifiers }] });
const sheet = (features: unknown[], temporary = 0) => ({
  name: 'Test', classes: [{ name: 'Barbarian', level: 3 }],
  hp: { current: 20, maximum: 30, temporary },
  featuresAndTraits: features,
}) as unknown as FifthEditionCharacterData;
const one = () => 1;

describe('temporary hit points from features', () => {
  it('are taken as a rest ends, the higher counting', () => {
    const data = sheet([feature('Second Wind Ward', { kind: 'tempHp', amount: 6, on: 'rest' })], 2);
    const { sheet: after, changes } = takeRest(data, 'short', undefined, undefined, { effectClock: 'auto' }, one);
    expect(after.hp?.temporary).toBe(6);
    expect(changes).toContain('Second Wind Ward: 6 temporary hit points');
    const kept = takeRest(sheet([feature('Second Wind Ward', { kind: 'tempHp', amount: 6, on: 'rest' })], 9), 'short', undefined, undefined, { effectClock: 'auto' }, one);
    expect(kept.sheet.hp?.temporary).toBe(9);
    // A long rest ends what was held: the grant made as it ends is what remains.
    const long = takeRest(sheet([feature('Second Wind Ward', { kind: 'tempHp', amount: 6, on: 'rest' })], 9), 'long', undefined, undefined, { effectClock: 'auto' }, one);
    expect(long.sheet.hp?.temporary).toBe(6);
  });

  it('are said, not written, where the rests are by hand', () => {
    const { sheet: after, changes } = takeRest(sheet([feature('Second Wind Ward', { kind: 'tempHp', amount: 6, on: 'rest' })]), 'short', undefined, undefined, { effectClock: 'manual' }, one);
    expect(after.hp?.temporary).toBe(0);
    expect(changes).toContain('By hand: Second Wind Ward gives 6 temporary hit points');
  });

  it('are taken as a Rage is put on, once', () => {
    const data = sheet([feature('Iron Fury', { kind: 'tempHp', amount: { class: 'barbarian' }, dice: { count: 1, sides: 4 }, on: 'rageStart' })]);
    const raging = addEffect(data, { id: 'e1', name: 'Rage', until: 'manual' }, () => 2);
    expect(raging.hp?.temporary).toBe(5);
    expect(addEffect(data, { id: 'e2', name: 'Bless', until: 'manual' }, () => 2).hp?.temporary).toBe(0);
  });
});

describe('senses from features', () => {
  it('reach the token editor hint', () => {
    const data = { ...sheet([feature('Deep Sight', { kind: 'sense', sense: 'darkvision', feet: 120 })]), darkvisionFeet: 60 };
    expect(sheetSenseFeet(data, 'darkvision')).toBe(120);
  });
});

describe('the sunlight switch', () => {
  function Host() {
    const [value, setValue] = useState<RollSituation>({});
    return <><RollSituationRows value={value} onChange={setValue} frightened={false} attack={false} sunlight /><output>{(value.context ?? []).join(',')}</output></>;
  }

  it('tells the inSunlight context when switched on, and takes it back', async () => {
    render(<Host />);
    const sw = screen.getByRole('switch', { name: 'In direct sunlight' });
    await userEvent.click(sw);
    expect(screen.getByRole('status').textContent).toBe('inSunlight');
    await userEvent.click(sw);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('is not offered without a feature that waits on it', () => {
    render(<RollSituationRows value={{}} onChange={() => {}} frightened={false} attack={false} />);
    expect(screen.queryByRole('switch', { name: 'In direct sunlight' })).toBeNull();
  });
});
