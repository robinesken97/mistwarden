// The Sheet tab's Skills, Features, Rest and Senses (5d S2): what the old sheet did there, still done.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Sheet from '../Sheet';
import type { SheetProps } from '../types';
import { aldric, character } from './fixtures';

const choices = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('@/hooks/useCharacterChoices', () => ({ useCharacterChoices: (_id: string, _at: unknown, onChange?: unknown) => (onChange ? { list: choices.list, change: vi.fn() } : undefined) }));
vi.mock('@/hooks/useFeatureMappings', async (real) => ({ ...(await real<object>()), useFeatureOriginsQuery: () => ({ data: {} }) }));

const features = [
  { name: 'Second Wind', description: 'Catch your breath.', uses: { max: 2, used: 1, recharge: 'short' } },
  { name: 'Divine Sense', description: '', uses: { max: 4, used: 4, recharge: 'long' } },
  { name: 'Lay on Hands', description: 'A pool of healing.', pool: { max: 25, used: 5, recharge: 'long' } },
  { name: 'Metamagic', description: 'Bend a spell.' },
];
const data = {
  ...aldric,
  stats: aldric.stats,
  skills: { athletics: { proficient: true, bonus: 7 }, stealth: { proficient: true, expertise: true, bonus: 6 }, arcana: { bonus: -1 } },
  customSkills: [{ name: 'Brewing', ability: 'wisdom', proficient: true }],
  featuresAndTraits: features,
  hitDice: [{ class: 'Paladin', total: '5d10', remaining: 4 }],
  darkvisionFeet: 60,
  proficiencies: { armor: 'All armor, shields', weapons: 'Simple, martial', tools: "Thieves' tools", languages: 'Common, Dwarvish' },
};

const props = { onRoll: vi.fn(), onRest: vi.fn(), onSpendHitDie: vi.fn(), onSetFeatureUses: vi.fn(), onChoicesChanged: vi.fn() };
const show = (over: Partial<SheetProps> = props) => render(
  <QueryClientProvider client={new QueryClient()}><Sheet character={character(data)} {...over} /></QueryClientProvider>,
);
const tab = () => within(screen.getByRole('tabpanel'));
const skillRow = (name: string) => tab().getByText(name, { exact: true }).closest('[data-skill-row]') as HTMLElement;

beforeEach(() => { Object.values(props).forEach((fn) => fn.mockClear()); choices.list = []; });

describe('Skills', () => {
  it('says the proficiency, keeps the own skills and rolls on a press', () => {
    show();
    expect(within(skillRow('Athletics')).getByRole('img', { name: 'Proficient.' })).toBeTruthy();
    expect(within(skillRow('Stealth')).getByRole('img', { name: 'Expertise.' })).toBeTruthy();
    expect(within(skillRow('Arcana')).getByRole('img', { name: 'Not proficient.' })).toBeTruthy();
    expect(skillRow('Arcana').textContent).toContain('\u22121');
    expect(skillRow('Brewing').textContent).toContain('+4');
    fireEvent.click(skillRow('Athletics'));
    expect(props.onRoll).toHaveBeenCalledWith('1d20+7', 'Athletics Check');
  });
});

describe('Features', () => {
  it('spends a use, is off at none left and gives one back from the opened row', () => {
    show();
    fireEvent.click(tab().getByRole('button', { name: 'Use Second Wind' }));
    expect(props.onSetFeatureUses).toHaveBeenLastCalledWith(0, 'Second Wind', 2);
    expect(tab().getByRole('button', { name: 'Use Divine Sense' })).toHaveProperty('disabled', true);
    fireEvent.click(tab().getByRole('button', { name: /^Second Wind/ }));
    fireEvent.click(tab().getByRole('button', { name: 'Give one back' }));
    expect(props.onSetFeatureUses).toHaveBeenLastCalledWith(0, 'Second Wind', 0);
  });

  it('shows a pick that is still open', () => {
    choices.list = [{ feature: 'Metamagic', name: 'Metamagic', className: 'Sorcerer', count: 2, open: 2, picked: [], options: [] }];
    show();
    expect(tab().getByRole('button', { name: 'Choose Metamagic' })).toBeTruthy();
    expect(tab().getByText('0 of 2 chosen')).toBeTruthy();
  });
});

describe('Rest and senses', () => {
  it('spends a hit die and asks for a rest', () => {
    show();
    fireEvent.click(tab().getByRole('button', { name: 'Spend one hit die: roll 1d10+2' }));
    expect(props.onSpendHitDie).toHaveBeenCalledWith(0, { expression: '1d10+2', purpose: 'Spend a Hit Die (Paladin)' });
    fireEvent.click(tab().getByRole('button', { name: 'Short rest' }));
    fireEvent.click(tab().getByRole('button', { name: 'Long rest' }));
    expect(props.onRest.mock.calls).toEqual([['short'], ['long']]);
  });

  it('keeps darkvision and the proficiency groups', () => {
    show();
    ['Darkvision 60 ft.', 'Dwarvish', 'Simple', "Thieves' tools"].forEach((text) => expect(tab().getByText(text)).toBeTruthy());
  });
});

describe('someone who only looks', () => {
  it('reads everything and has nothing to press but the rows that open', () => {
    show({});
    const buttons = tab().queryAllByRole('button');
    expect(buttons.every((button) => button.hasAttribute('aria-expanded'))).toBe(true);
    expect(skillRow('Athletics').textContent).toContain('+7');
    expect(tab().getByText('1 of 2')).toBeTruthy();
    expect(tab().getByText('4 of 5')).toBeTruthy();
  });
});
