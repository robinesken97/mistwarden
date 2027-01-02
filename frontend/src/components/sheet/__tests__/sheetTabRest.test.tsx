// The Sheet tab's Skills, Features, Rest and Senses (5d S2): what the old sheet did there, still done.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '@/services/api';
import { CampaignRole, GameSystem } from '@/types';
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
const show = (over: Partial<SheetProps> = props, sheet: object = data) => render(
  <QueryClientProvider client={new QueryClient()}><Sheet character={character(sheet)} {...over} /></QueryClientProvider>,
);
/** The sheet with these features only, and the pool controls a campaign gives. */
const withPools = (list: object[], featurePools: object, more: object = {}) =>
  show({ ...props, live: { featurePools } as never }, { ...data, featuresAndTraits: list, ...more });
const tab = () => within(screen.getByRole('tabpanel'));
const skillRow = (name: string) => tab().getByText(name, { selector: '[data-skill-row] span' }).closest('[data-skill-row]') as HTMLElement;

beforeEach(() => { Object.values(props).forEach((fn) => fn.mockClear()); choices.list = []; });

describe('Skills', () => {
  it('says the proficiency, keeps the own skills and rolls on a press', () => {
    show();
    expect(within(skillRow('Athletics')).getByRole('img', { name: 'Proficient.' })).toBeTruthy();
    expect(within(skillRow('Stealth')).getByRole('img', { name: 'Expertise.' })).toBeTruthy();
    expect(within(skillRow('Arcana')).getByRole('img', { name: 'Not proficient.' })).toBeTruthy();
    expect(skillRow('Arcana').textContent).toContain('\u22121');
    expect(skillRow('Brewing').textContent).toContain('+4');
    // A skill of the player's own shows the class's symbol.
    expect(skillRow('Brewing').querySelector('[data-symbol]')).toBeTruthy();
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

  it('says what a feature gives where the rules know it', () => {
    show(props, { ...data, featuresAndTraits: [{ name: 'Divine Health' }, { name: 'Extra Attack' }] });
    expect(tab().getByText('Immune to disease')).toBeTruthy();
    expect(tab().getByText('2 attacks per action')).toBeTruthy();
  });

  it('shows a pick that is still open', () => {
    choices.list = [{ feature: 'Metamagic', name: 'Metamagic', className: 'Sorcerer', count: 2, open: 2, picked: [], options: [] }];
    show();
    expect(tab().getByRole('button', { name: 'Choose Metamagic' })).toBeTruthy();
    expect(tab().getByText('0 of 2 chosen')).toBeTruthy();
  });
});

describe('the controls of a feature', () => {
  const pools = (more: object = {}) => ({ shift: vi.fn().mockResolvedValue(true), convert: vi.fn(), ...more });

  it('gives a die to another character', async () => {
    vi.spyOn(api, 'getCampaignCharacters').mockResolvedValue({ roster: [{ userId: 'u2', userName: 'B', userAvatar: null, role: CampaignRole.PLAYER, joinedAt: '', characters: [{ id: 'them', name: 'Brom', tokenImageUrl: null, gameSystem: GameSystem.FIFTH_EDITION, userId: 'u2', hp: null }] }] });
    const send = vi.fn().mockResolvedValue(null);
    withPools([{ name: 'Bardic Inspiration', grant: { die: 6 }, uses: { max: 3, used: 1, recharge: 'long' } }], pools({ give: { campaignId: 'c1', selfId: 'me', send } }));
    await userEvent.click(tab().getByRole('button', { name: 'Give Bardic Inspiration' }));
    await userEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: /Brom/ }));
    expect(send).toHaveBeenCalledWith(0, 'Bardic Inspiration', 'them');
  });

  it('opens the forms for Wild Shape, and says why it is off in one', async () => {
    const wolf = { id: 'wolf', name: 'Wolf', challengeRating: '1/4', creatureType: 'Medium beast', speed: '40 ft.' };
    const options = vi.fn().mockResolvedValue({ ok: true, limit: { types: ['beast'], maxCr: 0.25, noSpeeds: [] }, options: [wolf] });
    const shape = { held: false, busy: false, unlimited: false, options, take: vi.fn() };
    const druid = [{ name: 'Wild Shape', uses: { max: 2, used: 0, recharge: 'short' } }];
    const view = withPools(druid, pools({ shape }));
    await userEvent.click(tab().getByRole('button', { name: 'Use Wild Shape' }));
    expect(screen.getByRole('dialog').textContent).toContain('Wild Shape');
    expect(options).toHaveBeenCalled();
    await userEvent.click(await within(screen.getByRole('dialog')).findByRole('button', { name: /Wolf/ }));
    expect(shape.take).toHaveBeenCalledWith('wolf');
    view.unmount();
    const held = withPools(druid, pools({ shape: { ...shape, held: true, canEnd: true } }));
    expect(tab().queryByRole('button', { name: 'Use Wild Shape' })).toBeNull();
    expect(tab().getByText('In a form')).toBeTruthy();
    expect(tab().getByText('Revert under the name ends it')).toBeTruthy();
    held.unmount();
    // Another's Polymorph: nothing here ends it.
    withPools(druid, pools({ shape: { ...shape, held: true } }));
    expect(tab().getByText('In a form')).toBeTruthy();
    expect(tab().queryByText(/Revert/)).toBeNull();
  });

  it.each([
    ['At 0 hit points', { hp: { current: 0, maximum: 20 } }],
    ['Stunned', { conditions: ['Stunned'] }],
  ])('offers no form that cannot start: %s', (why, more) => {
    const shape = { held: false, busy: false, unlimited: false, options: vi.fn(), take: vi.fn() };
    withPools([{ name: 'Wild Shape', uses: { max: 2, used: 0, recharge: 'short' } }], pools({ shape }), more);
    expect(tab().getByRole('button', { name: 'Use Wild Shape' })).toHaveProperty('disabled', true);
    expect(tab().getByText(why)).toBeTruthy();
  });

  it('makes a spell slot from the menu of Font of Magic', async () => {
    const live = pools();
    withPools([{ name: 'Font of Magic', pool: { max: 5, used: 2, recharge: 'long' } }], live, { spellcasting: { slots: { 1: { total: 4, expended: 0 } } } });
    await userEvent.click(tab().getByRole('combobox', { name: 'Sorcery points and spell slots' }));
    await userEvent.click(screen.getAllByRole('option', { name: 'Level 1 slot' })[0]!);
    expect(live.convert).toHaveBeenCalledWith(0, 'Font of Magic', 'create', 1);
    // The second "Level 1 slot" stands under "Turn a slot into points".
    await userEvent.click(tab().getByRole('combobox', { name: 'Sorcery points and spell slots' }));
    await userEvent.click(screen.getAllByRole('option', { name: 'Level 1 slot' })[1]!);
    expect(live.convert).toHaveBeenLastCalledWith(0, 'Font of Magic', 'turn', 1);
  });

  it('opens Lay on Hands on Use and spends the amount typed', async () => {
    const live = pools();
    withPools(features, live);
    await userEvent.click(tab().getByRole('button', { name: 'Spend Lay on Hands' }));
    const amount = within(tab().getByRole('group', { name: 'Points of Lay on Hands' }));
    await userEvent.type(amount.getByRole('textbox'), '5');
    await userEvent.click(amount.getByRole('button', { name: 'Spend' }));
    expect(live.shift).toHaveBeenCalledWith(2, 'Lay on Hands', -5, true);
  });

  it('spends a foretold roll and takes rolls by hand where nothing can be rolled', async () => {
    const foretold = { spend: vi.fn(), set: vi.fn() };
    show({ ...props, onRoll: undefined, foretold }, { ...data, foretoldRolls: [7, 17], featuresAndTraits: [{ name: 'Portent', foretold: { count: 2 } }] });
    await userEvent.click(tab().getByRole('button', { name: /^Portent/ }));
    await userEvent.click(tab().getByRole('button', { name: 'Foretold 17' }));
    await userEvent.click(tab().getByRole('button', { name: "Use foretold 17 on someone else's roll" }));
    expect(foretold.spend).toHaveBeenCalledWith(17);
    await userEvent.click(tab().getByRole('button', { name: 'Enter the foretold d20s by hand' }));
    const typed = tab().getByRole('textbox', { name: 'Foretold d20s, separated by commas' });
    await userEvent.clear(typed);
    await userEvent.type(typed, '3, 9');
    await userEvent.click(tab().getByRole('button', { name: 'Save the foretold rolls' }));
    expect(foretold.set).toHaveBeenCalledWith([3, 9]);
  });
});

describe('Rest and senses', () => {
  it('writes the hit die whole with real dice, as the number window does', () => {
    localStorage.setItem(`sheet-view:${character(data).id}`, JSON.stringify({ realDice: true }));
    show({ ...props, realDice: true } as Partial<SheetProps>, { ...data, hitDice: [{ class: 'Paladin', die: 'd10', remaining: 4, maximum: 5 }] });
    expect(screen.getByRole('tabpanel').textContent).toContain('1d10 + 2');
    localStorage.clear();
  });

  it('spends a hit die and asks for a rest', () => {
    show();
    fireEvent.click(tab().getByRole('button', { name: 'Spend one hit die (Paladin): roll 1d10+2' }));
    expect(props.onSpendHitDie).toHaveBeenCalledWith(0, { expression: '1d10+2', purpose: 'Spend a Hit Die (Paladin)' });
    fireEvent.click(tab().getByRole('button', { name: 'Short rest' }));
    fireEvent.click(tab().getByRole('button', { name: 'Long rest' }));
    expect(props.onRest.mock.calls).toEqual([['short'], ['long']]);
  });

  it('adds up the passive scores', () => {
    // Wisdom 12 and Intelligence 9, proficiency +3.
    show(props, { ...data, skills: { perception: { proficient: true }, insight: {}, investigation: { proficient: true, expertise: true } } });
    ['Perception 14', 'Insight 11', 'Investigation 15'].forEach((text) => expect(tab().getByText(text)).toBeTruthy());
  });

  it('tells two pools of hit dice apart and keeps a spent one\'s button, off', () => {
    show(props, { ...data, hitDice: [{ class: 'Sorcerer', die: 'd8', total: '3d8', remaining: 0 }, { class: 'Bard', die: 'd8', total: '5d8', remaining: 5 }] });
    expect(tab().getByRole('button', { name: 'Spend one hit die (Sorcerer): roll d8+2' })).toHaveProperty('disabled', true);
    fireEvent.click(tab().getByRole('button', { name: 'Spend one hit die (Bard): roll d8+2' }));
    expect(props.onSpendHitDie).toHaveBeenCalledWith(1, { expression: 'd8+2', purpose: 'Spend a Hit Die (Bard)' });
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
