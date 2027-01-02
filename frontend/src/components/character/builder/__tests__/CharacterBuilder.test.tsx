// Added for Mistwarden on 2026-12-06.
/**
 * The guided builder end to end in the page: New character asks how to start,
 * Guided opens the eight steps with the campaign's SRD options, and the last
 * step creates a plain 5E character in that campaign.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GameSystem, type Campaign } from '@/types';
import { chooseOption, optionLabels } from '@/test/select';
import { emptyBuilderState } from '@/utils/characterBuilder';
import { dropDraft, keepDraft, readDraft, type BuilderDraft } from '@/utils/builderDraft';
import NewCharacterChooser from '../NewCharacterChooser';
import { onePerName } from '@/utils/onePerName';
import CharacterBuilder from '../CharacterBuilder';
import { openSpells } from '@/utils/rules/classSpells';

const api = vi.hoisted(() => ({
  listCampaignCharacterOptions: vi.fn(),
  listCampaignClasses: vi.fn(),
  getCampaignClass: vi.fn(),
  getCampaignSources: vi.fn(async (): Promise<unknown> => ({ sources: [] })),
  getStarterSheet: vi.fn(),
  createCharacter: vi.fn(),
  listFeatureMappings: vi.fn().mockResolvedValue([]),
  listCampaignItems: vi.fn().mockResolvedValue([]),
  listCampaignSpells: vi.fn().mockResolvedValue([]),
  getAiHelpStatus: vi.fn().mockResolvedValue({ serverEnabled: false, allowed: false, limit: 10, used: 0, left: 10 }),
}));
vi.mock('@/services/api', () => ({ default: api, api }));
// The library pickers are tested beside them.
vi.mock('@/components/character-sheets/fifth-edition/components/LibraryPicker', async (original) => ({ ...(await original<object>()), ItemPicker: () => null, SpellPicker: () => null }));

// Counted: working the class's whole list out is the builder's dearest step.
vi.mock('@/utils/rules/classSpells', async (original) => { const all = await original<typeof import('@/utils/rules/classSpells')>(); return { ...all, openSpells: vi.fn(all.openSpells) }; });

const CAMPAIGN = { id: 'c1', name: 'Practice table', gameSystem: GameSystem.FIFTH_EDITION } as unknown as Campaign;
const ELF = {
  id: 'elf', name: 'Elf', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, description: '', featureTexts: {},
  data: { size: 'Medium', speed: 30, darkvision: 60, abilityBonuses: [{ ability: 'dexterity', value: 2 }], skills: ['Perception'], languages: ['Common', 'Elvish'], proficiencies: [], traits: ['Darkvision'], subspecies: [] },
};
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
  inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: {} },
};

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

/** Opens the feat dialog of the first feat button in `scope` and taps the feat's row. */
async function pickFeat(scope: HTMLElement, name: string) {
  await userEvent.click(within(scope).getAllByRole('button', { name: /Choose a feat|^Whistler|^Hearty Supper/ })[0]);
  await userEvent.click(await screen.findByRole('button', { name: `Add ${name}` }));
}

describe('New character', () => {
  it.each([['2014', 'Race', 'races'], ['2024', 'Species', 'species']])('names the first step by the %s rules', async (edition, word, many) => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={{ ...CAMPAIGN, edition } as Campaign} onClose={() => {}} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    // Seen, but nothing is chosen on it yet.
    expect(within(dialog).getByRole('button', { name: word })).toBeInTheDocument();
    expect(await within(dialog).findByLabelText(`Search ${many}`)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByText('Elf'));
    expect(within(dialog).getByRole('button', { name: `${word} (done)` })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /^Skills/ }));
    // Where a skill comes from.
    expect(within(dialog).getByText(word, { selector: 'span.w-23' })).toBeInTheDocument();
  });

  it('offers the two ways, the import having its button on the page, and shows the campaign\'s sources', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const onChoose = vi.fn();
    wrap(<NewCharacterChooser campaigns={[CAMPAIGN]} onClose={() => {}} onChoose={onChoose} />);
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([expect.stringMatching(/^Guided/), expect.stringMatching(/^Blank sheet/)]);
    expect(await screen.findByText('SRD 5.1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Let's go/ }));
    expect(onChoose).toHaveBeenCalledWith('guided', CAMPAIGN, true);
    await userEvent.click(screen.getByRole('switch', { name: 'Add to this campaign' }));
    await userEvent.click(screen.getByRole('button', { name: /Let's go/ }));
    expect(onChoose).toHaveBeenLastCalledWith('guided', CAMPAIGN, false);
  });

  it("opens where the campaign's own list of sources is in the cache already, as a library shown before leaves it", async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['campaign-sources', 'c1'], { sources: [{ tag: 'srd', name: null, edition: '2014', allowed: true }] });
    render(<QueryClientProvider client={client}><NewCharacterChooser campaigns={[CAMPAIGN]} onClose={() => {}} onChoose={() => {}} /></QueryClientProvider>);
    expect(await screen.findByText('SRD 5.1')).toBeInTheDocument();
  });

  it("starts from the server library when the user has no 5E campaign, with no campaign to join", async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const onChoose = vi.fn();
    wrap(<NewCharacterChooser campaigns={[]} onClose={() => {}} onChoose={onChoose} />);
    const source = screen.getByRole('combobox');
    expect(source).toHaveValue('');
    expect(optionLabels(source)).toEqual(['Server library (no campaign)']);
    expect(await screen.findByText('SRD 5.1')).toBeInTheDocument();
    // Every row, so that a book whose rows are merged away is still named.
    expect(api.listCampaignCharacterOptions).toHaveBeenLastCalledWith(null, true);
    expect(api.listCampaignClasses).toHaveBeenLastCalledWith(null, true);
    expect(screen.queryByRole('switch', { name: 'Add to this campaign' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Let's go/ }));
    expect(onChoose).toHaveBeenCalledWith('guided', null, true);
  });

  it('offers the server library first beside the 5E campaigns, the campaign chosen by default', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const onChoose = vi.fn();
    wrap(<NewCharacterChooser campaigns={[CAMPAIGN]} onClose={() => {}} onChoose={onChoose} />);
    const source = screen.getByRole('combobox');
    expect(source).toHaveValue('c1');
    expect(optionLabels(source)).toEqual(['Server library (no campaign)', 'Practice table']);
    chooseOption(source, '');
    expect(screen.queryByRole('switch', { name: 'Add to this campaign' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Let's go/ }));
    expect(onChoose).toHaveBeenLastCalledWith('guided', null, true);
  });

  it("builds an unassigned character from the server library without a campaign", async () => {
    api.listCampaignCharacterOptions.mockClear().mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockClear().mockResolvedValue({ classes: [], subclasses: [] });
    api.getStarterSheet.mockResolvedValue({ data: STARTER });
    api.createCharacter.mockClear().mockImplementation(async (body: object) => ({ character: { id: 'n1', ...body } }));
    wrap(<CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} />);

    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    expect(api.listCampaignCharacterOptions.mock.calls.every(([id]) => id === null)).toBe(true);
    expect(api.listCampaignClasses.mock.calls.every(([id]) => id === null)).toBe(true);
    for (let step = 1; step < 8; step += 1) {
      await userEvent.click(within(dialog).getAllByRole('button', { name: /^Next|^Skip$/ }).find((b) => /^Next/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!);
    }
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Aldra');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create character/ }));

    expect(api.createCharacter).toHaveBeenCalledTimes(1);
    expect(api.createCharacter.mock.calls[0][0]).toMatchObject({ name: 'Aldra', gameSystem: GameSystem.FIFTH_EDITION, data: { race: 'Elf' } });
    expect(api.createCharacter.mock.calls[0][0].campaignId).toBeUndefined();
  });

  it('leaves the character unassigned when it only takes the books', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    api.getStarterSheet.mockResolvedValue({ data: STARTER });
    api.createCharacter.mockImplementation(async (body: object) => ({ character: { id: 'n1', ...body } }));
    const onCreated = vi.fn();
    wrap(<CharacterBuilder campaign={CAMPAIGN} join={false} onClose={() => {}} onCreated={onCreated} />);

    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    for (let step = 1; step < 8; step += 1) {
      expect(within(dialog).getByRole('group', { name: `Step ${step} of 8` })).toBeInTheDocument();
      await userEvent.click(within(dialog).getAllByRole('button', { name: /^Next|^Skip$/ }).find((b) => /^Next/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!);
    }
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Aldra');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create character/ }));

    expect(api.createCharacter.mock.calls[0][0].campaignId).toBeUndefined();
  });

  it('builds a character through the eight steps', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    api.getStarterSheet.mockResolvedValue({ data: STARTER });
    api.createCharacter.mockImplementation(async (body: object) => ({ character: { id: 'n1', ...body } }));
    const onCreated = vi.fn();
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={onCreated} />);

    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    for (let step = 1; step < 8; step += 1) {
      expect(within(dialog).getByRole('group', { name: `Step ${step} of 8` })).toBeInTheDocument();
      await userEvent.click(within(dialog).getAllByRole('button', { name: /^Next|^Skip$/ }).find((b) => /^Next/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))!);
    }
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Aldra');
    await userEvent.click(within(dialog).getByRole('button', { name: /Create character/ }));

    expect(api.createCharacter).toHaveBeenCalledTimes(1);
    const body = api.createCharacter.mock.calls[0][0];
    expect(body).toMatchObject({ name: 'Aldra', campaignId: 'c1', gameSystem: GameSystem.FIFTH_EDITION });
    expect(body.data).toMatchObject({ race: 'Elf', speed: 30 });
    expect(body.data.skills.perception.proficient).toBe(true);
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
  });
  it('shows a species of several books once, from the fullest book, and the version only where players choose it', async () => {
    const book = { ...ELF, id: 'elf-book', source: 'custom:abc', data: { ...ELF.data, traits: ['Darkvision', 'Keen Senses'] } };
    const other = { ...ELF, id: 'elf-other', source: 'custom:def', data: { ...ELF.data, speed: 35 } };
    const adds = { ...ELF, id: 'elf-adds', source: 'custom:ghi', data: { ...ELF.data, size: undefined, speed: undefined, abilityBonuses: [], traits: [], subspecies: [{ name: 'Marsh Elf', abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [] }] } };
    api.listCampaignCharacterOptions.mockResolvedValue({ species: onePerName([ELF, book, other, adds]), backgrounds: [], feats: [] });
    api.getCampaignSources.mockResolvedValue({ sources: [{ tag: 'custom:ghi', name: 'Guide of Hidden Isles', edition: '2014' }] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    api.getStarterSheet.mockResolvedValue({ data: STARTER });
    const { unmount } = wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    await userEvent.click(await screen.findByText('Elf'));
    expect(screen.queryByLabelText('Version')).toBeNull();
    expect(optionLabels(screen.getByLabelText('Subrace'))).toEqual(['Base', 'Marsh Elf (Guide of Hidden Isles)']);
    expect(screen.getByText('Subraces from all books are listed. Base means none of them.')).toBeInTheDocument();
    // The entry ends with its book, and the one the chosen subspecies is from.
    expect(screen.getByText('Source:').parentElement).toHaveTextContent('Source: ABC, Guide of Hidden Isles');
    unmount();

    api.listCampaignCharacterOptions.mockResolvedValue({ species: onePerName([ELF, book, other, adds].map((s) => ({ ...s, playersChoose: true }))), backgrounds: [], feats: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    expect(optionLabels(within(dialog).getByLabelText('Version'))).toEqual(['ABC', 'DEF', 'SRD 5.1']);
    chooseOption(within(dialog).getByLabelText('Version'), 'elf-other');
    expect(within(dialog).getByText('35 ft')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Version')).toHaveValue('elf-other');
  });

  it.each([[1, '+1 to one ability of your choice'], [2, '+1 to two abilities of your choice']])('says in words where a species lets %i abilities be chosen', async (abilityChoices, words) => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [{ ...ELF, data: { ...ELF.data, abilityChoices } }], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    api.getStarterSheet.mockResolvedValue({ data: STARTER });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    await userEvent.click(await screen.findByText('Elf'));
    expect(screen.getByText('Ability Score Increase')).toBeInTheDocument();
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it("picks a background's skills in selects, each offered once", async () => {
    const lamplighter = {
      id: 'lamp', name: 'Lamplighter', source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: 'c1', description: '', featureTexts: {},
      data: { skills: [], skillChoices: { count: 2, from: ['Arcana', 'Perception', 'Survival'] }, tools: [], languages: [], equipment: [] },
    };
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [lamplighter], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);

    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    await userEvent.click(within(dialog).getByRole('button', { name: /^Background$/ }));
    await userEvent.click(within(dialog).getByText('Lamplighter'));
    const first = within(dialog).getByRole('combobox', { name: 'Background skill 1 of 2' });
    const second = within(dialog).getByRole('combobox', { name: 'Background skill 2 of 2' });
    // The elf's Perception is not offered.
    expect(optionLabels(first)).toEqual(['Choose a skill', 'Arcana', 'Survival']);
    chooseOption(first, 'Arcana');
    expect(optionLabels(second)).toEqual(['Choose a skill', 'Survival']);
  });

  it('shows an added item\'s name, and an own spell\'s description and the right one removed', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Equipment' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Item of your own' }));
    await userEvent.type(within(dialog).getByLabelText('Item of your own', { selector: 'input' }), 'Brass lantern{Enter}');
    expect(within(dialog).getByText('Brass lantern')).toBeVisible();
    chooseOption(within(dialog).getByLabelText('Quantity of Brass lantern'), '2');
    expect(within(dialog).getByLabelText('Quantity of Brass lantern')).toHaveValue('2');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Spells' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Spell of your own' }));
    const add = async (name: string, level: string, text: string) => {
      await userEvent.type(within(dialog).getByLabelText('Spell of your own', { selector: 'input' }), name);
      chooseOption(within(dialog).getByLabelText('Spell level'), level);
      await userEvent.type(within(dialog).getByLabelText('Description (optional)'), text);
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    };
    await add('Kettle', '1', 'Boils water.');
    await add('Glimmer', '0', 'A faint light.');
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Cantrips1', '1st level1', 'Add spells']);
    await userEvent.click(within(dialog).getByRole('button', { name: /^Glimmer/ }));
    expect(within(dialog).getByText('A faint light.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Glimmer' }));
    expect(within(dialog).queryByText('Glimmer')).toBeNull();
    expect(within(dialog).getByText('Kettle')).toBeInTheDocument();
  });

  it('gives a species feat its row, and an ability select where the feat raises one of several', async () => {
    const feat = (id: string, name: string, from: string[]) => ({ id, name, source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: 'c1', description: null, featureTexts: null, data: { abilityBonus: { value: 1, from } } });
    api.listCampaignCharacterOptions.mockResolvedValue({
      species: [{ ...ELF, data: { ...ELF.data, featChoices: 1 } }], backgrounds: [],
      feats: [feat('w', 'Whistler', ['dexterity', 'charisma']), feat('h', 'Hearty Supper', ['constitution'])],
    });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abilities' }));

    const row = within(dialog).getByRole('group', { name: 'Race feat 1' });
    expect(within(row).queryByRole('button', { name: /^Remove/ })).toBeNull();
    await pickFeat(row, 'Whistler');
    const ability = within(row).getByLabelText('Ability the feat raises');
    expect(optionLabels(ability)).toEqual(['+1 to an ability', '+1 DEX', '+1 CHA']);
    chooseOption(ability, 'charisma');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Details' }));
    expect(within(dialog).getByText('Whistler, +1 Charisma')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: /^Abilities/ }));
    await pickFeat(dialog, 'Hearty Supper');
    expect(within(dialog).queryByLabelText('Ability the feat raises')).toBeNull();
    expect(within(dialog).getByText('+1 Constitution')).toBeInTheDocument();
  });

  it('offers the elemental languages, and names the feat a background gives in the summary', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({
      species: [], feats: [],
      backgrounds: [{ id: 'r', name: 'Reed Student', source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: 'c1', description: '', featureTexts: {}, data: { skills: [], tools: [], languages: [], languageChoices: 1, equipment: [], feature: 'Reed Lore', feat: 'Reed Initiate' } }],
    });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Background' }));
    await userEvent.click(await within(dialog).findByText('Reed Student'));
    await userEvent.click(within(dialog).getByRole('button', { name: /^Skills/ }));
    expect(within(dialog).getAllByRole('combobox').flatMap(optionLabels)).toEqual(expect.arrayContaining(['Aquan', 'Auran', 'Ignan', 'Terran']));
    await userEvent.click(within(dialog).getByRole('button', { name: /^Details/ }));
    expect(within(dialog).getByText('Reed Lore, Reed Initiate')).toBeInTheDocument();
  });

  it('shows a feat\'s prerequisite and text only after its toggle, and the toggle does not pick the feat', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({
      species: [{ ...ELF, data: { ...ELF.data, featChoices: 1 } }], backgrounds: [],
      feats: [{ id: 't', name: 'Test Feat', source: 'custom', gameSystem: 'FIFTH_EDITION', campaignId: 'c1', description: 'Whistles at dusk.', featureTexts: null, data: { prerequisite: 'Level 4' } }],
    });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(await within(dialog).findByText('Elf'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abilities' }));
    const row = within(dialog).getByRole('group', { name: 'Race feat 1' });
    await userEvent.click(within(row).getByRole('button', { name: 'Choose a feat' }));
    const toggle = await screen.findByRole('button', { name: 'Test Feat' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Whistles at dusk.')).toBeNull();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Whistles at dusk.')).toBeInTheDocument();
    expect(screen.getByText('Level 4', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a feat' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add Test Feat' }));
    expect(within(row).getByRole('button', { name: 'Test Feat' })).toBeInTheDocument();
  });
});

describe('closing the builder', () => {
  it('asks when the only thing typed is for the AI writing help', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    api.getAiHelpStatus.mockResolvedValue({ serverEnabled: true, allowed: true, limit: 10, used: 0, left: 10 });
    const onClose = vi.fn();
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={onClose} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(within(dialog).getByRole('button', { name: /Details/ }));
    const trigger = await within(dialog).findByRole('button', { name: 'Write with AI' });
    await waitFor(() => expect(trigger).toBeEnabled());
    await userEvent.click(trigger);
    await userEvent.type(within(dialog).getByLabelText('Keywords (optional)'), 'lost a brother');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Leave the builder?' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    api.getAiHelpStatus.mockResolvedValue({ serverEnabled: false, allowed: false, limit: 10, used: 0, left: 10 });
  });

  it('says it leads back to the table one came from, on the first step\'s Back too', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const onClose = vi.fn();
    wrap(<CharacterBuilder campaign={CAMPAIGN} toTable onClose={onClose} onCreated={() => {}} />);
    const ways = within(screen.getByRole('dialog', { name: 'New character' })).getAllByRole('button', { name: 'Back to the table' });
    for (const way of ways) await userEvent.click(way);
    expect(ways).toHaveLength(2);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('asks before it creates the character early', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    api.createCharacter.mockClear();
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    const builder = within(screen.getByRole('dialog', { name: 'New character' }));
    // Open from the start: until the points are spent the scores are six 8s.
    expect(builder.getByRole('button', { name: 'Abilities' })).toHaveAttribute('title', '1 choice open.');
    await userEvent.click(builder.getByRole('button', { name: 'Create as it is' }));
    expect(screen.getByRole('dialog', { name: 'Leave the builder?' })).toHaveTextContent('You have 27 ability points left.');
    expect(api.createCharacter).not.toHaveBeenCalled();
  });

  it('closes at once while nothing is chosen, and asks once something is', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const onClose = vi.fn();
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={onClose} onCreated={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: 'New character' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.click(await within(dialog).findByText('Elf'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    const ask = screen.getByRole('dialog', { name: 'Leave the builder?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('dialog', { name: 'Leave the builder?' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Leave the builder?' })).getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

// Campaign settings, Rules: the ways a campaign allows to choose ability scores.
describe('the ability score methods', () => {
  const openAbilities = async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    await userEvent.click(await screen.findByRole('button', { name: 'Abilities' }));
    return screen.getByRole('radiogroup', { name: 'Method' });
  };

  it('offers only the ways the campaign allows, starting on the first', async () => {
    wrap(<CharacterBuilder campaign={{ ...CAMPAIGN, abilityMethods: ['pointBuy', 'manual'] } as Campaign} onClose={() => {}} onCreated={() => {}} />);
    const methods = await openAbilities();
    expect(within(methods).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Point Buy', 'Manual']);
    expect(within(methods).getByRole('radio', { name: 'Point Buy' })).toHaveAttribute('aria-checked', 'true');
  });

  it('offers all four without a campaign', async () => {
    wrap(<CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} />);
    const methods = await openAbilities();
    expect(within(methods).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Point Buy', 'Standard', 'Roll', 'Manual']);
    // Point Buy is the way a new character starts in.
    expect(within(methods).getByRole('radio', { name: 'Point Buy' })).toHaveAttribute('aria-checked', 'true');
  });

  it('suggests a spread for the class, takes it back, and says why a step rests', async () => {
    const state = { ...emptyBuilderState(), cls: { name: 'Cleric', level: 1, hitDie: 8 } };
    wrap(<CharacterBuilder campaign={null} initial={{ step: 3, state }} onClose={() => {}} onCreated={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Suggest for a Cleric' }));
    expect(screen.getByText('0 of 27')).toBeInTheDocument();
    const raise = screen.getByRole('button', { name: 'Strength raise' });
    expect(raise).toHaveAttribute('aria-description', '13 costs 1 more point, you have 0.');
    await userEvent.click(raise);
    expect(screen.getByRole('tooltip')).toHaveTextContent('13 costs 1 more point, you have 0.');
    expect(screen.getByText('0 of 27')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Wisdom, a main ability of your class' }));
    expect(screen.getByText('Your spells, noticing things.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo suggestion' }));
    expect(screen.getByText('27 of 27')).toBeInTheDocument();
  });

  it('gives the six results back on the way back to Roll, and leaves them where they are placed', async () => {
    wrap(<CharacterBuilder campaign={null} onClose={() => {}} onCreated={() => {}} />);
    const methods = within(await openAbilities());
    const scores = () => ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'].map((a) => Number((screen.getByRole('combobox', { name: `${a} score` }) as HTMLSelectElement).value));
    await userEvent.click(methods.getByRole('radio', { name: 'Roll' }));
    const rolled = scores();
    await userEvent.click(methods.getByRole('radio', { name: 'Point Buy' }));
    await userEvent.click(methods.getByRole('radio', { name: 'Roll' }));
    expect(scores()).toEqual(rolled);
    const lowest = String(Math.min(...rolled));
    chooseOption(screen.getByRole('combobox', { name: 'Strength score' }), lowest);
    const placed = scores();
    await userEvent.click(methods.getByRole('radio', { name: 'Roll' }));
    expect(scores()).toEqual(placed);
  });
});

describe('the work behind a key press', () => {
  it('does not work the spell list out again while the name is typed', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const state = { ...emptyBuilderState(), cls: { name: 'Cleric', level: 1, hitDie: 8 } };
    wrap(<CharacterBuilder campaign={null} initial={{ step: 7, state }} onClose={() => {}} onCreated={() => {}} />);
    const name = await screen.findByLabelText('Name');
    await waitFor(() => expect(openSpells).toHaveBeenCalled());
    vi.mocked(openSpells).mockClear();
    await userEvent.type(name, 'Mira');
    expect(name).toHaveValue('Mira');
    expect(openSpells).not.toHaveBeenCalled();
  });
});

// Mistwarden (2027-01-01): a reload or a closed tab loses nothing.
describe('the draft on this device', () => {
  const KEY = 'draft-test';
  const open = (props: Partial<React.ComponentProps<typeof CharacterBuilder>> = {}) => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    const view = wrap(<CharacterBuilder campaign={CAMPAIGN} draft={KEY} onClose={() => {}} onCreated={() => {}} {...props} />);
    return { view, dialog: within(screen.getByRole('dialog', { name: 'New character' })) };
  };
  const chooseElf = async () => {
    const first = open();
    await userEvent.click(await first.dialog.findByText('Elf'));
    await userEvent.click(first.dialog.getByRole('button', { name: 'Abilities' }));
    first.view.unmount();
  };

  it('comes back with its choices and its step, and goes once the character is made', async () => {
    localStorage.clear();
    await chooseElf();
    const onCreated = vi.fn();
    const { dialog } = open({ onCreated });
    expect(await dialog.findByRole('radiogroup', { name: 'Method' })).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Race (done)' }));
    expect((await dialog.findByText('Elf', { selector: '[aria-pressed="true"] *, [aria-checked="true"] *' }))).toBeInTheDocument();

    api.getStarterSheet.mockResolvedValue({ data: STARTER });
    api.createCharacter.mockResolvedValue({ character: { id: 'new' } });
    await userEvent.click(dialog.getByRole('button', { name: 'Create as it is' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Leave the builder?' })).getByRole('button', { name: 'Create as it is' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('stays on Save as draft and goes on Discard', async () => {
    localStorage.clear();
    await chooseElf();
    const onClose = vi.fn();
    const { dialog } = open({ onClose });
    await dialog.findByRole('radiogroup', { name: 'Method' });
    const leave = async (name: string) => {
      await userEvent.click(dialog.getByRole('button', { name: 'Close' }));
      await userEvent.click(within(screen.getByRole('dialog', { name: 'Leave the builder?' })).getByRole('button', { name }));
    };
    await leave('Save as draft');
    expect(onClose).toHaveBeenLastCalledWith(true);
    expect(localStorage.getItem(KEY)).toContain('Elf');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Leave the builder?' })).getByRole('button', { name: 'Discard' }));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('names a choice the library no longer has', async () => {
    localStorage.clear();
    await chooseElf();
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} draft={KEY} onClose={() => {}} onCreated={() => {}} />);
    expect(await screen.findByText('No longer in the library: Elf. Pick something else instead.')).toBeInTheDocument();
  });

  it('says where a choice is from another book now', async () => {
    localStorage.clear();
    await chooseElf();
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [{ ...ELF, id: 'moved', source: 'custom:lantern' }], backgrounds: [], feats: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} draft={KEY} onClose={() => {}} onCreated={() => {}} />);
    expect(await screen.findByText('Now from another book, check the choices: Elf (LANTERN).')).toBeInTheDocument();
  });
});

// Mistwarden (2027-01-01): Create right after a reload, and a second press or tab.
describe('Create character from a draft', () => {
  const KEY = 'draft-test';
  const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
  const DRUID = {
    id: 'druid', name: 'Druid', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1',
    progression: { hitDie: 8, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'wisdom', subclassLevel: 2, levels: levels({ 1: ['Druidic', 'Spellcasting'] }) },
  };
  const LAND = {
    id: 'land', className: 'Druid', name: 'Circle of the Land', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: null, featureTexts: {},
    progression: { features: [{ level: 3, name: 'Circle Spells' }] },
  };
  const DETAIL = { ...DRUID, description: '', featureTexts: {}, subclasses: [LAND] };
  const keepDruid = (over: Partial<BuilderDraft> = {}) => keepDraft(KEY, {
    state: { ...emptyBuilderState(), name: 'Aldra', cls: { id: 'druid', name: 'Druid', level: 3, hitDie: 8, subclass: 'Circle of the Land' } }, step: 7, rolls: [], skipped: [], ...over,
  });
  const open = (onCreated = vi.fn()) => {
    const { container, unmount } = wrap(<CharacterBuilder campaign={CAMPAIGN} draft={KEY} onClose={() => {}} onCreated={onCreated} />);
    return { container, unmount, onCreated };
  };
  const create = async () => {
    const all = await screen.findAllByRole('button', { name: /Create character/ });
    await userEvent.click(all[all.length - 1]);
  };
  const refusal = (status: number) => Object.assign(new Error('Request failed'), { response: { status, data: { message: 'No.' } } });

  beforeEach(() => {
    localStorage.clear();
    api.listCampaignCharacterOptions.mockReset().mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockReset().mockResolvedValue({ classes: [DRUID], subclasses: [LAND] });
    api.getCampaignClass.mockReset().mockResolvedValue(DETAIL);
    api.getStarterSheet.mockReset().mockResolvedValue({ data: STARTER });
    api.createCharacter.mockReset().mockResolvedValue({ character: { id: 'new' } });
  });

  it('counts the open picks of Magical Secrets once: a Suggest leaves their 2 spells of the Bard\'s 14', async () => {
    const BARD = { ...DRUID, id: 'bard', name: 'Bard', progression: { ...DRUID.progression, spellcastingAbility: 'charisma', subclassLevel: 3,
      levels: levels({ 1: ['Spellcasting'], 10: ['Magical Secrets'] }).map((l) => ({ ...l, cantripsKnown: 4, spellsKnown: 14 })) } };
    api.listCampaignClasses.mockResolvedValue({ classes: [BARD], subclasses: [] });
    api.getCampaignClass.mockResolvedValue({ ...BARD, description: null, subclasses: [], featureTexts: {} });
    const spell = (name: string, level: number) => ({ id: name, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, level, school: 'evocation', classes: ['Bard'], updatedAt: '1' });
    api.listCampaignSpells.mockResolvedValue([...Array.from({ length: 8 }, (_, i) => spell(`Note ${i}`, 0)), ...Array.from({ length: 30 }, (_, i) => spell(`Verse ${i}`, 1 + (i % 5)))]);
    try {
      keepDruid({ step: 6, state: { ...emptyBuilderState(), name: 'Aldra', cls: { id: 'bard', name: 'Bard', level: 10, hitDie: 8 } } });
      const { container } = open();
      const left = () => container.ownerDocument.querySelector('[data-left]')?.textContent;
      await waitFor(() => expect(left()).toBe('4 cantrips and 14 spells left'));
      await userEvent.click(screen.getByRole('button', { name: 'Suggest for a Bard' }));
      await waitFor(() => expect(left()).toBe('2 spells left'));
      expect(readDraft(KEY)!.state.spells.filter((s) => s.level > 0)).toHaveLength(12);
    } finally { api.listCampaignSpells.mockResolvedValue([]); }
  });

  it('stores the speed armor too heavy for the character leaves it, from the start', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    keepDruid({ state: { ...emptyBuilderState(), name: 'Aldra', species: { id: 'elf', name: 'Elf' }, cls: { id: 'druid', name: 'Druid', level: 1, hitDie: 8 }, items: [{ name: 'Plate', quantity: 1, armor: { kind: 'heavy', base: 18, strengthReq: 15 } }] } });
    const { onCreated } = open();
    await screen.findByLabelText(/^Name/);
    await create();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(api.createCharacter.mock.calls[0][0].data).toMatchObject({ baseSpeed: 30, speed: 20, speedMode: 'computed', armorClass: 18 });
  });

  it('reads a class that failed to load again, and writes its features and saves', async () => {
    api.getCampaignClass.mockReset().mockRejectedValueOnce(new Error('Down')).mockResolvedValue(DETAIL);
    keepDruid();
    const { onCreated } = open();
    await screen.findByLabelText(/^Name/);
    await waitFor(() => expect(api.getCampaignClass).toHaveBeenCalledTimes(1));
    await create();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const { data } = api.createCharacter.mock.calls[0][0];
    expect(data.featuresAndTraits.map((f: { name: string }) => f.name)).toEqual(expect.arrayContaining(['Druidic', 'Circle Spells']));
    expect(data.savingThrows.wisdom.proficient).toBe(true);
  });

  it('makes nothing and keeps the draft while the class cannot be read', async () => {
    api.getCampaignClass.mockReset().mockRejectedValue(new Error('The class could not be read.'));
    keepDruid();
    open();
    await create();
    expect(await screen.findByText('The class could not be read.')).toBeInTheDocument();
    expect(api.createCharacter).not.toHaveBeenCalled();
    expect(readDraft(KEY)?.state.cls?.name).toBe('Druid');
  });

  it('does not write before the draft was compared with the library', async () => {
    api.listCampaignCharacterOptions.mockReset().mockRejectedValueOnce(new Error('Down')).mockResolvedValue({ species: [], backgrounds: [], feats: [] });
    keepDruid();
    open();
    await screen.findByText(/options could not be loaded/);
    await create();
    expect(await screen.findByText(/were still loading/)).toBeInTheDocument();
    expect(api.createCharacter).not.toHaveBeenCalled();
    await create();
    await waitFor(() => expect(api.createCharacter).toHaveBeenCalledTimes(1));
  });

  it('asks before a second character when no answer came, after a reload too', async () => {
    api.createCharacter.mockReset().mockRejectedValueOnce(new Error('Network Error')).mockResolvedValue({ character: { id: 'new' } });
    keepDruid();
    const first = open();
    await create();
    expect(await screen.findByText(/^The server did not answer\. This character may have been created already/)).toBeInTheDocument();
    expect(readDraft(KEY)?.creating).toBe(true);
    first.unmount();

    const { onCreated } = open();
    expect(await screen.findByText(/^This character may have been created already/)).toBeInTheDocument();
    await create();
    expect(api.createCharacter).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Press again to create it anyway/)).toBeInTheDocument();
    await create();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(api.createCharacter).toHaveBeenCalledTimes(2);
    expect(readDraft(KEY)).toBeNull();
  });

  it('asks nothing after a refusal', async () => {
    api.createCharacter.mockReset().mockRejectedValueOnce(refusal(400)).mockResolvedValue({ character: { id: 'new' } });
    keepDruid();
    const { onCreated } = open();
    await create();
    expect(await screen.findByText('No.')).toBeInTheDocument();
    expect(readDraft(KEY)?.creating).toBeFalsy();
    await create();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });

  it('asks where another tab made the character meanwhile', async () => {
    keepDruid();
    open();
    await screen.findByLabelText(/^Name/);
    dropDraft(KEY);
    await create();
    expect(screen.getByText(/^This character may have been created already/)).toBeInTheDocument();
    expect(api.createCharacter).not.toHaveBeenCalled();
  });

  it('creates one character of two presses in the same moment, and takes no change meanwhile', async () => {
    let done = (_: object) => {};
    api.createCharacter.mockReset().mockReturnValue(new Promise((resolve) => { done = resolve; }));
    keepDruid();
    const { onCreated } = open();
    const name = await screen.findByLabelText(/^Name/);
    await waitFor(() => expect(api.getCampaignClass).toHaveBeenCalled());
    const all = await screen.findAllByRole('button', { name: /Create character/ });
    act(() => { all[all.length - 1].click(); all[all.length - 1].click(); });
    expect(await screen.findByText('Creating')).toBeInTheDocument();
    expect(name).toBeDisabled();
    await waitFor(() => expect(api.createCharacter).toHaveBeenCalledTimes(1));
    done({ character: { id: 'new' } });
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(api.createCharacter).toHaveBeenCalledTimes(1);
  });

  it('sends the same creation from a second tab with the same choices, and another once they differ', async () => {
    keepDruid({ id: 'draft-1' });
    const tabs = [open(), open(), open()];
    // By the placeholder: three tabs in one page share the field's id.
    const names = () => screen.queryAllByPlaceholderText("Your character's name");
    const press = async (i: number) => { await userEvent.click(within(tabs[i].container.ownerDocument.querySelectorAll<HTMLElement>('[role="dialog"]')[i]).getByRole('button', { name: /Create character/ })); };
    await waitFor(() => expect(names()).toHaveLength(3));
    await userEvent.type(names()[2], ' II');
    for (const i of [0, 1, 2]) {
      await press(i);
      // The draft is gone by now: the tab asks first.
      if (i > 0) await press(i);
      await waitFor(() => expect(tabs[i].onCreated).toHaveBeenCalled());
    }
    const ids = api.createCharacter.mock.calls.map(([body]) => body.requestId);
    expect(ids[0]).toMatch(/^draft-1:/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('drops and names the spells the class of another book does not have', async () => {
    const spell = (id: string, name: string, classes: string[]) => ({ id, name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, level: 1, school: null, classes });
    api.listCampaignSpells.mockResolvedValueOnce([spell('s1', 'Goodberry', ['Druid']), spell('s2', 'Shield', ['Wizard'])]);
    keepDruid({ step: 6, state: {
      ...emptyBuilderState(), name: 'Aldra', cls: { id: 'old', name: 'Druid', source: 'custom:lantern', level: 3, hitDie: 8, subclass: 'Circle of the Land' },
      spells: [{ name: 'Goodberry', level: 1, librarySpellId: 's1' }, { name: 'Shield', level: 1, librarySpellId: 's2' }],
    } });
    open();
    expect(await screen.findByText(/Left out, they no longer fit: Shield\./)).toBeInTheDocument();
    await waitFor(() => expect(readDraft(KEY)?.state.spells.map((s) => s.name)).toEqual(['Goodberry']));
    expect(readDraft(KEY)?.state.cls?.source).toBe('srd');
  });

  const movedDruid = () => keepDruid({ step: 1, state: {
    ...emptyBuilderState(), name: 'Aldra', cls: { id: 'old', name: 'Druid', source: 'custom:lantern', level: 3, hitDie: 8 }, spells: [{ name: 'Shield', level: 1, librarySpellId: 's2' }],
  } });

  it('keeps the draft while the class of another book cannot be read, and compares its spells after a reload', async () => {
    api.getCampaignClass.mockReset().mockRejectedValue(new Error('Down'));
    api.listCampaignSpells.mockResolvedValue([{ id: 's2', name: 'Shield', level: 1, classes: ['Wizard'] }, { id: 's1', name: 'Goodberry', level: 1, classes: ['Druid'] }]);
    try {
      movedDruid();
      const first = open();
      await waitFor(() => expect(readDraft(KEY)).toMatchObject({ spellsUnread: true, state: { cls: { source: 'srd' }, spells: [{ name: 'Shield' }] } }));
      first.unmount();
      api.getCampaignClass.mockReset().mockResolvedValue(DETAIL);
      open();
      expect(await screen.findByText(/Left out, they no longer fit: Shield\./)).toBeInTheDocument();
      await waitFor(() => expect(readDraft(KEY)?.state.spells).toEqual([]));
      expect(readDraft(KEY)?.spellsUnread).toBeUndefined();
    } finally { api.listCampaignSpells.mockResolvedValue([]); }
  });

  it.each([
    ['mappings', () => api.listFeatureMappings, []],
    ['species and feats', () => api.listCampaignCharacterOptions, { species: [ELF], backgrounds: [], feats: [] }],
  ])('compares the spells of a moved class only once the %s are read, which may add to its list', async (_what, late, answer) => {
    api.getCampaignClass.mockReset().mockResolvedValue(DETAIL);
    api.listCampaignSpells.mockResolvedValue([{ id: 's2', name: 'Shield', level: 1, classes: ['Wizard'] }, { id: 's1', name: 'Goodberry', level: 1, classes: ['Druid'] }]);
    let read = (_: unknown) => {};
    late().mockReturnValueOnce(new Promise((resolve) => { read = resolve; }));
    try {
      movedDruid();
      keepDraft(KEY, { ...readDraft(KEY)!, spellsUnread: true, state: { ...readDraft(KEY)!.state, cls: { id: 'druid', name: 'Druid', source: 'srd', level: 3, hitDie: 8 } } });
      open();
      await waitFor(() => expect(api.getCampaignClass).toHaveBeenCalled());
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
      expect(readDraft(KEY)).toMatchObject({ spellsUnread: true, state: { spells: [{ name: 'Shield' }] } });
      await act(async () => read(answer));
      await waitFor(() => expect(readDraft(KEY)?.state.spells).toEqual([]));
    } finally { api.listCampaignSpells.mockResolvedValue([]); }
  });

  it('creates the character once the class that could not be read gives way to one of the player\'s own', async () => {
    api.getCampaignClass.mockReset().mockRejectedValue(new Error('Down'));
    movedDruid();
    const { onCreated } = open();
    await waitFor(() => expect(readDraft(KEY)?.spellsUnread).toBe(true));
    await userEvent.click(await screen.findByRole('button', { name: /Add your own class/ }));
    await userEvent.type(document.activeElement!, 'Lamplighter{Enter}');
    await waitFor(() => expect(readDraft(KEY)?.state.cls?.name).toBe('Lamplighter'));
    await userEvent.click(screen.getByRole('button', { name: 'Create as it is' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Leave the builder?' })).getByRole('button', { name: 'Create as it is' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });

  it("names a land's circle spells on the spells step", async () => {
    keepDruid({ step: 6 });
    const draft = readDraft(KEY)!;
    keepDraft(KEY, { ...draft, state: { ...draft.state, choicePicks: { 'subclass:circle of the land:circle spells': [{ feature: 'subclass:circle of the land:circle spells', action: 'pick', option: 'Forest' }] } } });
    open();
    expect(await screen.findByText(/^Given by Circle of the Land, without a pick: .*Barkskin/)).toBeInTheDocument();
  });
});

describe('scores from paper', () => {
  it('are typed in Manual, between the two steps', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [ELF], backgrounds: [], feats: [] });
    api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
    wrap(<CharacterBuilder campaign={CAMPAIGN} onClose={() => {}} onCreated={() => {}} />);
    await userEvent.click(await screen.findByText('Elf'));
    await userEvent.click(screen.getByRole('button', { name: 'Abilities' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Manual' }));
    expect(screen.getByText('Type the scores your DM gives you.')).toBeInTheDocument();
    expect(screen.getByText('The number at the bottom, which you set here.')).toBeInTheDocument();
    const box = screen.getByRole('spinbutton', { name: 'Dexterity score' });
    await userEvent.clear(box);
    await userEvent.type(box, '17');
    await userEvent.tab();
    expect(box).toHaveValue(17);
    // The elf's 2 on top, named.
    expect(screen.getByText('19')).toBeInTheDocument();
    expect(screen.getByText('with +2 race')).toBeInTheDocument();

    // Emptied digit by digit and left: what stood there, not the 1 on the way.
    await userEvent.click(box);
    await userEvent.keyboard('{End}{Backspace}{Backspace}');
    expect(box).toHaveValue(null);
    await userEvent.tab();
    expect(box).toHaveValue(17);

    // 30 is the highest score, the elf's 2 counted.
    await userEvent.clear(box);
    await userEvent.type(box, '29');
    const over = 'Dexterity comes to 31 with what is added on top. A score is 30 at most.';
    expect(screen.getByText(over)).toBeInTheDocument();
    await userEvent.tab();
    expect(box).toHaveValue(28);
    expect(screen.queryByText(over)).toBeNull();
    expect(screen.getByRole('button', { name: 'Dexterity raise' })).toBeDisabled();
  });
});
