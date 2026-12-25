// Added for Mistwarden on 2026-12-25.
/**
 * A score an item in use raises (Gauntlets of Ogre Power, Amulet of Health) wherever the sheet shows or computes from it: the tile
 * and the check on both sheets, the roll picker, the carrying capacity, the Hit Die, the paper and the form. A form keeps its own.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withForm, type SheetForm } from '@/components/character-sheets/fifth-edition/sheetForm';
import { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import { PrintSheet } from '@/components/character-sheets/fifth-edition/print/PrintSheet';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { getCharacterRolls } from '@/utils/characterRolls';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { fifthEditionSaveBreakdown } from '@/utils/rules/fifthEdition';
import { formView } from '@/utils/rules/transform';
import { sheetFormValues } from '@/utils/sheetForm/sheetFormFields';
import Sheet from '../Sheet';
import { sheetCore } from '../model/core';
import { headModel } from '../model/head';
import { hitDiceViews } from '../tab-sheet/rest/model';
import { aldric, character } from './fixtures';

const worn = { equipped: true, requiresAttunement: true, attuned: true };
const GAUNTLETS = { name: 'Gauntlets of Ogre Power', ...worn };
const AMULET = { name: 'Amulet of Health', ...worn };
const sheet = (inventory: object[]) => ({
  ...aldric, inventory, conditions: [], hitDice: [{ class: 'Paladin', die: 'd10', maximum: 5, remaining: 5 }],
  stats: { ...aldric.stats, strength: { score: 10, modifier: 0 }, constitution: { score: 14, modifier: 2 } },
}) as unknown as FifthEditionCharacterData;
const inClient = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>;

afterEach(cleanup);

describe.each([
  ['worn and attuned', GAUNTLETS, 19, '+4', 285],
  ['taken off', { ...GAUNTLETS, equipped: false }, 10, '+0', 150],
  ['not attuned', { ...GAUNTLETS, attuned: false }, 10, '+0', 150],
  ['switched off', { ...GAUNTLETS, effectsOff: true }, 10, '+0', 150],
] as const)('Strength 10 with the Gauntlets %s', (_how, row, score, modifier, capacity) => {
  const data = sheet([row, { name: 'Rope', weight: 5 }]);

  it('the tile and the check of the sheet', () => {
    const props = { character: character(data), onRoll: vi.fn(), movementCounted: false, gameSystem: 'FIFTH_EDITION' as const, characterName: 'Aldric' };
    const strength = headModel(sheetCore(props, []), props).abilities[0];
    expect(strength).toMatchObject({ score, modifier, check: { expression: `1d20${modifier}` } });
  });

  it('the old view, its tile and its capacity', () => {
    render(inClient(<FifthEditionCharacterView character={character(data)} />));
    expect(document.body.textContent).toContain(`STR${score} (${modifier})`);
    expect(screen.getByRole('heading', { name: /^Inventory/, level: 3 }).textContent).toContain(`/ ${capacity} lb`);
  });

  it('the capacity of the Inventory tab', () => {
    render(inClient(<Sheet character={character(data)} trackEncumbrance />));
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    expect(screen.getByRole('tabpanel').textContent).toContain(`/ ${capacity} lb`);
  });

  it('the roll picker, the paper and the filled form', () => {
    expect(getCharacterRolls('FIFTH_EDITION', data as never).abilities[0]).toMatchObject({ label: `STR ${modifier}`, expression: `1d20${modifier}` });
    const { container } = render(inClient(<PrintSheet character={character(data)} />));
    expect(container.querySelector('.pp-ability')!.textContent).toContain(`STR${score}${modifier}`);
    const { text } = sheetFormValues(data);
    expect([text.STR, text.STRmod]).toEqual([String(score), modifier]);
  });
});

it('the Hit Die adds the Constitution the server rolls it with', () => {
  for (const [row, expression] of [[AMULET, 'd10+4'], [{ ...AMULET, equipped: false }, 'd10+2']] as const) {
    expect(hitDiceViews(sheet([row]))[0].expression).toBe(expression);
    expect(getCharacterRolls('FIFTH_EDITION', sheet([row]) as never).hitDice[0].expression).toBe(expression);
  }
});

it('a form keeps its own scores: what is worn merges with it or falls', () => {
  const statBlock = { ac: 11, abilities: { str: 15, dex: 8, con: 14, int: 2, wis: 12, cha: 7 }, skills: {}, savingThrows: {} };
  const own = { ...sheet([GAUNTLETS, { name: 'Ioun Stone of Agility', ...worn }]), hp: { ...aldric.hp, form: { name: 'Bear', current: 9, maximum: 9, mind: 'own', creature: { statBlock } } } } as unknown as FifthEditionCharacterData;
  const view = { ...formView(own, { name: 'Bear', statBlock }, { mind: 'own', keepsProficiencies: true }, 3), attacks: [], keepsProficiencies: true } as unknown as SheetForm;
  const data = withForm(own, view);
  expect(fifthEditionSaveBreakdown(data, 'strength', []).total).toBe(2);
  expect(getCharacterRolls('FIFTH_EDITION', data as never).abilities[0].expression).toBe('1d20+2');
  expect(fifthEditionInitiativeModifier(data, [])).toBe(-1);
});
