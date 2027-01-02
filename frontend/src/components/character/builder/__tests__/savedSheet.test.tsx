// Added for Mistwarden on 2026-12-25.
/**
 * What the builder saves, one character of each way through it: a full guided
 * build that joins its campaign, a draft without a campaign, a build with the
 * campaign's books that joins none, and a blank draft. The snapshots were
 * written on the builder before its new look; a look change must not move them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem, type Campaign } from '@/types';
import { chooseOption } from '@/test/select';
import CharacterBuilder from '../CharacterBuilder';

const api = vi.hoisted(() => ({
  listCampaignCharacterOptions: vi.fn(),
  listCampaignClasses: vi.fn(),
  getCampaignClass: vi.fn(),
  getStarterSheet: vi.fn(),
  createCharacter: vi.fn(),
  listFeatureMappings: vi.fn().mockResolvedValue([]),
  listCampaignItems: vi.fn().mockResolvedValue([]),
  listCampaignSpells: vi.fn().mockResolvedValue([]),
  getAiHelpStatus: vi.fn().mockResolvedValue({ serverEnabled: false, allowed: false, limit: 10, used: 0, left: 10 }),
}));
vi.mock('@/services/api', () => ({ default: api, api }));
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryPicker', async (original) => ({ ...(await original<object>()), ItemPicker: () => null, SpellPicker: () => null }));

const CAMPAIGN = { id: 'c1', name: 'Practice table', gameSystem: GameSystem.FIFTH_EDITION } as unknown as Campaign;
const ELF = {
  id: 'elf', name: 'Elf', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '', featureTexts: { Darkvision: 'You can see in dim light.' },
  data: {
    size: 'Medium', speed: 30, darkvision: 60, abilityBonuses: [{ ability: 'dexterity', value: 2 }], skills: ['Perception'], languages: ['Common', 'Elvish'], proficiencies: [], traits: ['Darkvision'],
    subspecies: [{ name: 'High Elf', abilityBonuses: [{ ability: 'intelligence', value: 1 }], skills: [], languages: [], languageChoices: 1, proficiencies: ['Longsword'], traits: ['Cantrip'] }],
  },
};
const ACOLYTE = {
  id: 'acolyte', name: 'Acolyte', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '', featureTexts: { 'Shelter of the Faithful': 'You command respect.' },
  data: { skills: ['Insight', 'Religion'], tools: [], languages: [], languageChoices: 2, equipment: ['A holy symbol', 'Vestments'], gold: 15, feature: 'Shelter of the Faithful' },
};
const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
const WIZARD = {
  id: 'wiz', name: 'Wizard', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01',
  progression: {
    hitDie: 6, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'intelligence', subclassLevel: 2, subclassTitle: 'Arcane Tradition',
    levels: levels({ 1: ['Spellcasting', 'Arcane Recovery'], 2: ['Arcane Tradition'], 4: ['Ability Score Improvement'] }),
    skillChoices: { count: 2, from: ['Arcana', 'History', 'Insight', 'Investigation'] },
    proficiencies: { weapons: 'Daggers, darts, slings' },
    startingEquipment: [['Quarterstaff', 'Dagger'], ['Spellbook']],
  },
};
const EVOCATION = { id: 'evo', className: 'Wizard', name: 'School of Evocation', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01', progression: { features: [{ level: 2, name: 'Sculpt Spells' }] } };
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
};

function setup() {
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [ACOLYTE], feats: [{ id: 'f', name: 'Whistler', source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: 'c1', description: null, featureTexts: null, data: { abilityBonus: { value: 1, from: ['charisma'] } } }] });
  api.listCampaignClasses.mockResolvedValue({ classes: [WIZARD], subclasses: [EVOCATION] });
  api.getCampaignClass.mockResolvedValue({ ...WIZARD, description: null, featureTexts: { 'Arcane Recovery': 'Regain energy.' }, subclasses: [{ ...EVOCATION, description: null, featureTexts: {} }] });
  api.getStarterSheet.mockImplementation(async () => ({ data: structuredClone(STARTER) }));
  api.createCharacter.mockClear().mockImplementation(async (body: object) => ({ character: { id: 'n1', ...body } }));
}

function open(props: Partial<React.ComponentProps<typeof CharacterBuilder>> = {}) {
  setup();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} {...props} /></QueryClientProvider>);
  return screen.getByRole('dialog', { name: 'New character' });
}

// ── The page's words. A look change may change these helpers, never the snapshots. ──
const click = (el: HTMLElement) => userEvent.click(el);
const goTo = (dialog: HTMLElement, step: string) => click(within(dialog).getByRole('button', { name: new RegExp(`^${step}( \\(done\\)| \\(skipped\\))?$`) }));
const draft = async (dialog: HTMLElement) => {
  await click(within(dialog).getByRole('button', { name: 'Create as it is' }));
  await click(within(screen.getByRole('dialog', { name: 'Leave the builder?' })).getByRole('button', { name: 'Create as it is' }));
};
const levelUpOnce = (dialog: HTMLElement) => click(within(dialog).getByRole('button', { name: /^Raise starting level$/i }));
const own = (dialog: HTMLElement, noun: 'race' | 'class' | 'background') => click(within(dialog).getByRole('button', { name: new RegExp(`Add your own ${noun}`, 'i') }));
const addOwn = (dialog: HTMLElement, noun: string) => click(within(dialog).getByRole('button', { name: noun }));
const create = (dialog: HTMLElement) => click(within(dialog).getByRole('button', { name: /Create( character)?$/ }));
const type = (dialog: HTMLElement, label: string | RegExp, text: string) => userEvent.type(within(dialog).getByLabelText(label), text);
const pick = (dialog: HTMLElement, label: string, value: string) => chooseOption(within(dialog).getByLabelText(label), value);
const saved = async () => {
  await vi.waitFor(() => expect(api.createCharacter).toHaveBeenCalledTimes(1));
  // The id of the creation is another one each time.
  const { requestId, ...body } = api.createCharacter.mock.calls[0][0];
  expect(requestId).toEqual(expect.any(String));
  return body;
};

afterEach(() => vi.restoreAllMocks());

describe('what the builder saves', () => {
  it('a full guided build that joins its campaign', async () => {
    const dialog = open();
    await click(await within(dialog).findByText('Elf'));
    await goTo(dialog, 'Class');
    await click(within(dialog).getByText('Wizard'));
    for (let i = 0; i < 3; i += 1) await levelUpOnce(dialog);
    pick(dialog, 'Subclass', 'School of Evocation');
    await goTo(dialog, 'Background');
    await click(within(dialog).getByText('Acolyte'));
    await goTo(dialog, 'Abilities');
    await click(within(dialog).getByRole('radio', { name: 'Standard' }));
    pick(dialog, 'Intelligence score', '15, now STR');
    await click(within(dialog).getByRole('button', { name: 'Bonus from something else' }));
    await type(dialog, 'Source', 'A blessing');
    await click(within(dialog).getByRole('button', { name: 'Add' }));
    await goTo(dialog, 'Skills');
    await click(within(dialog).getByRole('button', { name: /^Arcana/ }));
    await click(within(dialog).getByRole('button', { name: /^History/ }));
    await click(within(dialog).getByRole('button', { name: /^Stealth/ }));
    await type(dialog, 'Source of Stealth', 'A night watch');
    await click(within(dialog).getByRole('button', { name: 'Skill, tool or language' }));
    await type(dialog, 'Name', 'Calligrapher’s supplies');
    await click(within(dialog).getByRole('button', { name: 'Add' }));
    const [first, second] = within(dialog).getAllByRole('combobox', { name: 'Free choice from Acolyte' });
    chooseOption(first, 'Draconic');
    chooseOption(second, 'Dwarvish');
    chooseOption(within(dialog).getByRole('combobox', { name: 'Free choice from High Elf' }), 'Infernal');
    await goTo(dialog, 'Equipment');
    await click(within(dialog).getByRole('radio', { name: 'Dagger' }));
    await addOwn(dialog, 'Item of your own');
    await type(dialog, 'Item of your own', 'Brass lantern{Enter}');
    pick(dialog, 'Quantity of Brass lantern', '2');
    fireEvent.change(within(dialog).getByLabelText(/Gold pieces/), { target: { value: '22' } });
    await goTo(dialog, 'Spells');
    await addOwn(dialog, 'Spell of your own');
    await type(dialog, 'Spell of your own', 'Kettle');
    pick(dialog, 'Spell level', '1');
    await type(dialog, 'Description (optional)', 'Boils water.');
    await click(within(dialog).getByRole('button', { name: 'Add' }));
    await goTo(dialog, 'Details');
    await type(dialog, /^Name/, 'Elowen Vance');
    pick(dialog, 'Alignment', 'Neutral Good');
    await type(dialog, 'Personality traits', 'Curious.');
    await type(dialog, 'Age', '120');
    await create(dialog);
    expect(await saved()).toMatchSnapshot();
  }, 30_000); // one whole build through all eight steps

  it('a draft without a campaign, from a species and a class of the player’s own, by point buy', async () => {
    const dialog = open({ campaign: null });
    await within(dialog).findByText('Elf');
    await own(dialog, 'race');
    await type(dialog, /^Name of your own/, 'Lamplit{Enter}');
    await goTo(dialog, 'Class');
    await own(dialog, 'class');
    pick(dialog, 'Hit die', 'd10');
    await type(dialog, /^Name of your own/, 'Sailor{Enter}');
    await goTo(dialog, 'Background');
    await own(dialog, 'background');
    await type(dialog, /^Name of your own/, 'Ferry hand{Enter}');
    await goTo(dialog, 'Abilities');
    await click(within(dialog).getByRole('radio', { name: 'Point Buy' }));
    await click(within(dialog).getByRole('button', { name: 'Strength raise' }));
    await draft(dialog);
    expect(await saved()).toMatchSnapshot();
  });

  it('the books of a campaign without joining it, rolled and every step skipped', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const dialog = open({ join: false });
    await click(await within(dialog).findByText('Elf'));
    await goTo(dialog, 'Abilities');
    await click(within(dialog).getByRole('radio', { name: 'Roll' }));
    await goTo(dialog, 'Race');
    for (let step = 1; step < 8; step += 1) await click(within(dialog).getByRole('button', { name: /^Skip$/ }));
    await create(dialog);
    expect(await saved()).toMatchSnapshot();
  });

  it('a blank draft', async () => {
    const dialog = open();
    await within(dialog).findByText('Elf');
    await draft(dialog);
    expect(await saved()).toMatchSnapshot();
  });

  it('waits for the spell library, so that a domain’s spells are written as it holds them', async () => {
    const cleric = {
      ...WIZARD, id: 'clr', name: 'Cleric',
      progression: { hitDie: 8, savingThrows: ['wisdom', 'charisma'], casterKind: 'full', spellcastingAbility: 'wisdom', subclassLevel: 1, levels: levels({ 1: ['Spellcasting'] }) },
    };
    const life = { ...EVOCATION, id: 'life', className: 'Cleric', name: 'Life Domain', progression: { features: [{ level: 1, name: 'Domain Spells' }] } };
    let answer = (_spells: unknown[]) => {};
    api.listCampaignClasses.mockResolvedValueOnce({ classes: [cleric], subclasses: [life] });
    api.getCampaignClass.mockResolvedValueOnce({ ...cleric, description: null, featureTexts: {}, subclasses: [{ ...life, description: null, featureTexts: {} }] });
    api.listCampaignSpells.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const dialog = open();
    await within(dialog).findByText('Elf');
    await goTo(dialog, 'Class');
    await click(within(dialog).getByText('Cleric'));
    pick(dialog, 'Subclass', 'Life Domain');
    await draft(dialog);
    await vi.waitFor(() => expect(api.getStarterSheet).toHaveBeenCalled());
    expect(api.createCharacter).not.toHaveBeenCalled();
    answer([{ id: 'bless-id', name: 'Bless', level: 1, concentration: true }]);
    expect((await saved()).data.spellcasting.spells).toContainEqual(expect.objectContaining({ name: 'Bless', librarySpellId: 'bless-id', concentration: true }));
  });
});
