// Added for Mistwarden on 2027-01-02.
/** The sheet editor says what the sheet says of too much (attunements, gear without proficiency, prepared spells) and of too many skills, and keeps every box free to write in. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InstanceLibraryContext } from '../components/LibraryLink';
import { FifthEditionCharacterEditor } from '../FifthEditionCharacterEditor';
import { fifthEditionCharacter } from './fifthEditionFixture';
import { goTo } from './editorNav';

const api = vi.hoisted(() => ({
  listCampaignClasses: vi.fn(), listCampaignCharacterOptions: vi.fn(), listFeatureMappings: vi.fn(), getCampaign: vi.fn(), listCampaignItems: vi.fn(), getCampaignItem: vi.fn(),
  listCampaignSpells: vi.fn(), getCampaignSpell: vi.fn(), getFeatureOrigins: vi.fn(), getServerConfig: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const cls = (name: string, hitDie: number, casterKind: string, over: object = {}) => ({
  id: name, name, source: 'srd', gameSystem: null, campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: { hitDie, casterKind, savingThrows: [], subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })), skillChoices: { count: 2, from: [] }, ...over },
});

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignClasses.mockResolvedValue({ classes: [cls('Barbarian', 12, 'none'), cls('Cleric', 8, 'full', { spellcastingAbility: 'wisdom' })], subclasses: [] });
  api.listCampaignCharacterOptions.mockResolvedValue({
    species: [{ id: 'dwarf', name: 'Dwarf', source: 'srd', data: { speed: 25, abilityBonuses: [], skills: [], languages: [], proficiencies: [], traits: [], subspecies: [] } }],
    backgrounds: [{ id: 'acolyte', name: 'Acolyte', source: 'srd', data: { skills: ['Insight', 'Religion'] } }], feats: [],
  });
  for (const list of [api.listFeatureMappings, api.listCampaignItems, api.listCampaignSpells]) list.mockResolvedValue([]);
  for (const one of [api.getFeatureOrigins, api.getServerConfig]) one.mockResolvedValue({});
});

async function open(over: Record<string, unknown>) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InstanceLibraryContext.Provider value><FifthEditionCharacterEditor character={fifthEditionCharacter({ race: 'Dwarf', background: 'Acolyte', ...over })} onSave={vi.fn()} onCancel={vi.fn()} /></InstanceLibraryContext.Provider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(api.listCampaignClasses).toHaveBeenCalled());
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
}
const warned = () => screen.queryAllByRole('img', { name: /^Warning/ }).map((w) => w.getAttribute('aria-label'));

describe('the editor warns', () => {
  it('of a fourth attunement and of armor without proficiency', async () => {
    const ring = (name: string, attuned = true) => ({ name, quantity: 1, requiresAttunement: true, attuned });
    await open({ class: 'Barbarian', level: 1, classes: [{ name: 'Barbarian', level: 1 }], proficiencies: { armor: 'Light armor', weapons: '', tools: '', languages: '' }, inventory: [ring('A'), ring('B'), ring('C'), ring('D', false), { name: 'Plate', quantity: 1, equipped: false }] });
    goTo('Inventory');
    expect(warned()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^D/ }));
    fireEvent.click(screen.getByLabelText('Attuned'));
    expect(warned()).toEqual(['Warning: 4 of 3 attuned.']);
    expect(screen.getByLabelText('Attuned')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Plate/ }));
    fireEvent.click(screen.getByLabelText('Equipped'));
    expect(warned()[1]).toMatch(/^Warning: Not proficient\. Fine if your DM allows it\./);
  });

  it('of more prepared spells than the maximum', async () => {
    const spells = ['Bless', 'Bane', 'Command'].map((name, i) => ({ name, level: 1, prepared: i < 2, ritual: false, concentration: false, class: 'Cleric' }));
    await open({ class: 'Cleric', level: 1, classes: [{ name: 'Cleric', level: 1 }], stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: a === 'wisdom' ? 12 : 10, modifier: a === 'wisdom' ? 1 : 0 }])), spellcasting: { class: 'Cleric', ability: 'Wisdom', cantrips: [], slots: {}, spells } });
    goTo('Spells');
    expect(screen.queryByText(/^Over your maximum/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Command/ }));
    fireEvent.click(screen.getByLabelText('Prepared'));
    expect(screen.getByText('Over your maximum. Fine if your DM allows it.')).toBeInTheDocument();
    expect(screen.getByLabelText('Prepared')).toBeChecked();
  });

  it('of more skills than species, background and class give, and guesses nothing', async () => {
    const skills = (on: string[]) => Object.fromEntries(['acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival'].map((k) => [k, { proficient: on.includes(k), expertise: false, bonus: 0 }]));
    await open({ class: 'Barbarian', level: 1, classes: [{ name: 'Barbarian', level: 1 }], skills: skills(['insight', 'religion', 'athletics', 'survival']), featuresAndTraits: [] });
    goTo('Skills');
    expect(screen.queryByText(/skills chosen/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stealth: not proficient' }));
    expect(screen.getByText('5 of 4 skills chosen. Take one back, or keep it if your DM allows it.')).toBeInTheDocument();
    goTo('Features');
    fireEvent.click(screen.getByRole('button', { name: 'Add a feature' }));
    fireEvent.change(screen.getByLabelText('Feature 1 name'), { target: { value: 'Test Habit' } });
    fireEvent.change(screen.getByLabelText('Feature 1 description'), { target: { value: 'You gain proficiency in two skills of your choice.' } });
    goTo('Skills');
    expect(screen.queryByText(/skills chosen/)).toBeNull();
  });
});

it('a new hit die is the class\'s own, the next class\'s where the first has one', async () => {
  await open({ class: 'Barbarian', level: 2, classes: [{ name: 'Barbarian', level: 1 }, { name: 'Cleric', level: 1 }], hitDice: [] });
  goTo('Stats');
  fireEvent.click(screen.getByRole('button', { name: 'Add a hit die' }));
  expect([screen.getByLabelText('Class of hit dice 1'), screen.getByLabelText('Hit die of row 1')].map((f) => (f as HTMLInputElement).value)).toEqual(['Barbarian', 'd12']);
  fireEvent.click(screen.getByRole('button', { name: 'Add a hit die' }));
  expect([screen.getByLabelText('Class of hit dice 2'), screen.getByLabelText('Hit die of row 2')].map((f) => (f as HTMLInputElement).value)).toEqual(['Cleric', 'd8']);
});
