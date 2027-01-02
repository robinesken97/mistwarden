// Added for Mistwarden on 2026-12-06.
/**
 * The level-up wizard: it confirms the class split first when the sheet has
 * none, names an imported feature by reference only, saves with the version it
 * read, and keeps the choices when someone else saved first. Class data is
 * SRD 5.1's (Fighter); the imported class is made up.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { ClassDetail, ClassListRow } from '@/types/classes';
import type { FeatRow } from '@/types/characterOptions';
import minimal from '../../../__tests__/storedSheets/minimal/5e.json';
import LevelUpWizard from '../LevelUpWizard';
import { undoLastLevelUp } from '@/utils/levelUp';
import { chooseOption, optionLabels } from '@/test/select';

const api = vi.hoisted(() => ({
  listCampaignClasses: vi.fn(),
  getCampaignClass: vi.fn(),
  getCharacter: vi.fn(),
  updateCharacter: vi.fn(),
  listFeatureMappings: vi.fn(),
  listCampaignSpells: vi.fn(),
  listCampaignCharacterOptions: vi.fn(),
}));
vi.mock('@/services/api', () => ({ default: api, api }));
// The viewer's place in the campaign: the DM is not bound by the table's level-up rules (the server lets the DM through).
let viewerRole: 'GM' | 'PLAYER' | null = null;
vi.mock('@/contexts/CampaignContext', async (original) => ({
  ...(await original<typeof import('@/contexts/CampaignContext')>()),
  useOptionalCampaign: () => (viewerRole ? { userRole: viewerRole, campaign: undefined } : undefined),
}));

const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
const row = (id: string, name: string, source: string, features: Record<number, string[]>): ClassListRow => ({
  id, name, source, gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: levels(features) },
});
const FIGHTER = row('c-fighter', 'Fighter', 'srd', { 1: ['Fighting Style', 'Second Wind'], 2: ['Action Surge (one use)'] });
const detail = (r: ClassListRow, featureTexts: Record<string, string>): ClassDetail => ({ ...r, description: null, subclasses: [], featureTexts });

function character(data: Partial<FifthEditionCharacterData> = {}): Character {
  return {
    id: 'char-1', userId: 'user-1', name: 'Tess', gameSystem: 'FIFTH_EDITION', campaignId: 'camp-1', tokenImageUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
    data: { ...(JSON.parse(JSON.stringify(minimal)) as FifthEditionCharacterData), ...data },
  } as unknown as Character;
}

function open(c: Character, onApplied = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><LevelUpWizard character={c} onClose={vi.fn()} onApplied={onApplied} /></QueryClientProvider>);
  return onApplied;
}

const stepTitle = () => screen.getByRole('heading', { level: 2 }).textContent;
async function nextUntil(title: string) {
  for (let i = 0; i < 12 && stepTitle() !== title; i++) {
    const next = screen.getByRole('button', { name: /^Next/ });
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
  }
  expect(stepTitle()).toBe(title);
}

beforeEach(() => {
  vi.clearAllMocks();
  viewerRole = null;
  api.listFeatureMappings.mockResolvedValue([]);
  api.listCampaignSpells.mockResolvedValue([]);
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
  api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER], subclasses: [] });
  api.getCampaignClass.mockResolvedValue(detail(FIGHTER, { 'Action Surge': 'Starting at 2nd level, you can push yourself beyond your normal limits for a moment.' }));
});

describe('the level-up wizard', () => {
  it('confirms the class split first when the sheet records none', async () => {
    open(character());
    expect(await screen.findByRole('heading', { name: 'Confirm the classes' })).toBeInTheDocument();
    expect(screen.getByText('Levels: 1 of 1')).toBeInTheDocument();
  });

  it('skips the split when the sheet records its classes', async () => {
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    expect(await screen.findByRole('heading', { name: 'Class' })).toBeInTheDocument();
  });

  it('asks before it loses a choice, and closes at once without one', async () => {
    const onClose = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><LevelUpWizard character={character({ classes: [{ name: 'Fighter', level: 1 }] })} onClose={onClose} onApplied={vi.fn()} /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await nextUntil('Hit points');
    fireEvent.click(screen.getByRole('button', { name: /^Roll/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    const ask = screen.getByRole('dialog', { name: 'Discard changes?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('opens what the level brings inside the chosen row on a phone, and beside the list elsewhere', async () => {
    const c = character({ classes: [{ name: 'Fighter', level: 1 }] });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 639px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      open(c);
      expect(await screen.findByText(/^Action Surge/)).toBeInTheDocument();
      expect(screen.queryByRole('complementary', { name: 'Selected class' })).not.toBeInTheDocument();
      cleanup();
    } finally { vi.unstubAllGlobals(); }
    open(c);
    expect(within(await screen.findByRole('complementary', { name: 'Selected class' })).getByText(/^Action Surge/)).toBeInTheDocument();
  });

  it('applies to the character as stored now, with the version it read', async () => {
    const c = character({ classes: [{ name: 'Fighter', level: 1 }] });
    api.getCharacter.mockResolvedValue({ character: { ...c, updatedAt: '2026-01-03T00:00:00.000Z' } });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    const onApplied = open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Summary');
    // Named as the menu's entry is.
    expect(screen.getByText(/Undo level-up takes it back/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 2' }));

    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    const [id, body] = api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData; updatedAt: string }];
    expect(id).toBe('char-1');
    expect(body.updatedAt).toBe('2026-01-03T00:00:00.000Z');
    expect(body.data.level).toBe(2);
    expect(body.data.classes).toEqual([{ name: 'Fighter', level: 2 }]);
    expect(body.data.levelUps).toHaveLength(1);
  });

  // A subclass two books tell differently (invented): the list shows the fuller one, the character keeps the one it was built with.
  const path = (source: string, features: Array<[number, string]>, over: object = {}) => ({
    ...row(`s-${source}`, 'Path of Moss', source, {}), className: 'Fighter', description: null, featureTexts: null,
    progression: { features: features.map(([level, name]) => ({ level, name })) }, ...over,
  });
  const THIN = path('custom:thin', [[3, 'Moss Blade'], [7, 'Moss Wall']]);
  const FULLEST = path('custom:full', [[3, 'Moss Blade'], [3, 'Bark Skin'], [7, 'Bark Wall'], [10, 'Bark Crown']]);
  const TWIN = path('custom:atwin', [[3, 'Moss Blade'], [7, 'Twin Wall']]);
  it.each([
    ['whose features the sheet has', [{ ...FULLEST, versions: [THIN] }], [FULLEST, THIN], [{ name: 'Moss Blade' }], 'Moss Wall', 'custom:thin'],
    ['the fuller one where the sheet has its features', [{ ...FULLEST, versions: [THIN] }], [FULLEST, THIN], [{ name: 'Moss Blade' }, { name: 'Bark Skin' }], 'Bark Wall', 'custom:full'],
    ['the first by source where two fit alike', [{ ...FULLEST, versions: [THIN, TWIN] }], [TWIN, FULLEST, THIN], [{ name: 'Moss Blade' }], 'Twin Wall', 'custom:atwin'],
    ['the feature names, its book switched off since', [FULLEST], [FULLEST, { ...THIN, unlisted: true }], [{ name: 'Moss Blade', origin: { kind: 'subclass', owner: 'Path of Moss', level: 3, source: 'custom:thin' } }], 'Moss Wall', 'custom:thin'],
    ['of a listed book before one switched off, where two fit alike', [THIN], [THIN, { ...TWIN, unlisted: true }], [{ name: 'Moss Blade' }], 'Moss Wall', 'custom:thin'],
  ])('levels a held subclass by the book %s', async (_title, subclasses, sameNamed, featuresAndTraits, gained, source) => {
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER], subclasses });
    api.getCampaignClass.mockResolvedValue({ ...detail(FIGHTER, {}), subclasses, sameNamed });
    const c = character({ level: 6, classes: [{ name: 'Fighter', level: 6, subclass: 'Path of Moss' }], featuresAndTraits } as Partial<FifthEditionCharacterData>);
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 7' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const saved = (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data.featuresAndTraits as Array<{ name: string; origin?: { source?: string } }>;
    expect(saved.slice(featuresAndTraits.length).map((f) => [f.name, f.origin?.source])).toEqual([[gained, source]]);
  });

  it("writes the features of the version the player chose with the subclass", async () => {
    const book = (r: typeof THIN) => ({ ...r, playersChoose: true });
    const subclasses = [{ ...book(FULLEST), versions: [book(THIN)] }];
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER], subclasses });
    api.getCampaignClass.mockResolvedValue({ ...detail(FIGHTER, {}), subclasses, sameNamed: [book(FULLEST), book(THIN)] });
    const c = character({ level: 2, classes: [{ name: 'Fighter', level: 2 }] });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    open(c);
    chooseOption(await screen.findByLabelText('Subclass'), 'Path of Moss');
    expect(screen.getByLabelText('Version')).toHaveValue(FULLEST.id);
    chooseOption(screen.getByLabelText('Version'), THIN.id);
    expect(screen.getByLabelText('Version')).toHaveValue(THIN.id);
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 3' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const { classes, featuresAndTraits } = (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data;
    expect(classes?.[0].subclass).toBe('Path of Moss');
    expect((featuresAndTraits as Array<{ name: string; origin?: { kind: string; source?: string } }>).filter((f) => f.origin?.kind === 'subclass').map((f) => [f.name, f.origin?.source])).toEqual([['Moss Blade', 'custom:thin']]);
  });

  it.each(['Path-of-Moss', 'PATH OF MOSS'])('finds the subclass of a sheet that spells it %s, and keeps that spelling', async (subclass) => {
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER], subclasses: [FULLEST] });
    api.getCampaignClass.mockResolvedValue({ ...detail(FIGHTER, {}), subclasses: [FULLEST], sameNamed: [] });
    const c = character({ level: 6, classes: [{ name: 'Fighter', level: 6, subclass }], featuresAndTraits: [{ name: 'Moss Blade' }, { name: 'Bark Skin' }] } as Partial<FifthEditionCharacterData>);
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 7' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const { classes, featuresAndTraits } = (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data;
    expect(classes?.[0].subclass).toBe(subclass);
    // The effects count a subclass feature's level by this name.
    expect(featuresAndTraits?.slice(-1)[0]).toMatchObject({ name: 'Bark Wall', origin: { kind: 'subclass', owner: subclass, source: 'custom:full' } });
  });

  it('gives a feature the instance\'s mapping, read through the route, before the SRD table', async () => {
    // A made-up feature at level 2, which the SRD table has no key for.
    const fighter = row('c-fighter', 'Fighter', 'srd', { 2: ['Lantern Drill'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [fighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(fighter, {}));
    api.listFeatureMappings.mockResolvedValue([{ kind: 'class', owner: 'fighter', name: 'lantern drill', mapping: { uses: { max: 4, recharge: 'short' } } }]);
    const c = character({ classes: [{ name: 'Fighter', level: 1 }] });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await waitFor(() => expect(api.listFeatureMappings).toHaveBeenCalled());
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 2' }));

    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const saved = (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data;
    expect((saved.featuresAndTraits as Array<{ name: string; uses?: { max: unknown } }>).find((f) => f.name === 'Lantern Drill')?.uses).toMatchObject({ max: 4, recharge: 'short' });
  });

  it("offers the proficiencies a feature gives as pills in the features step, and writes the picks to the sheet", async () => {
    const fighter = row('c-fighter', 'Fighter', 'srd', { 2: ['Lantern Drill'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [fighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(fighter, {}));
    api.listFeatureMappings.mockResolvedValue([{ kind: 'class', owner: 'fighter', name: 'lantern drill', mapping: { grants: [{ what: 'skill', pick: { count: 2 } }, { what: 'armor', give: ['Heavy armor'] }] } }]);
    const c = character({ classes: [{ name: 'Fighter', level: 1 }] });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await waitFor(() => expect(api.listFeatureMappings).toHaveBeenCalled());
    await nextUntil('New features');
    const group = await screen.findByRole('group', { name: 'Lantern Drill: choose two skills' });
    expect(screen.getByRole('heading', { level: 4, name: /^Skills.*0 of 2/ })).toBeInTheDocument();
    // The picker sits in the feature's own row, not in a second one.
    expect(screen.getAllByText('Lantern Drill')).toHaveLength(1);
    fireEvent.click(within(group).getByRole('button', { name: 'Arcana' }));
    fireEvent.click(within(group).getByRole('button', { name: 'History' }));
    expect(within(group).getByRole('button', { name: 'Arcana' })).toHaveAttribute('aria-pressed', 'true');
    await nextUntil('Summary');
    for (const text of ['Skills', 'Arcana', 'History', 'Heavy armor']) expect(screen.getByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 2' }));

    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    const saved = (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data;
    expect(saved.skills?.arcana).toMatchObject({ proficient: true, expertise: false });
    expect(saved.skills?.history.proficient).toBe(true);
    expect(saved.skills?.athletics.proficient).toBe(false);
    expect(saved.proficiencies).toMatchObject({ armor: expect.stringContaining('Heavy armor') });
  });

  it("shows and writes the text of a held subclass's feature, which only the class read with it has", async () => {
    const champion = { id: 'sc-champion', name: 'Champion', className: 'Fighter', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: null, progression: { features: [{ level: 3, name: 'Improved Critical' }, { level: 7, name: 'Remarkable Athlete' }] } };
    const texts = { 'Remarkable Athlete': 'Starting at 7th level, you can add half your proficiency bonus to some checks.' };
    // The list of the classes has no feature texts; the class read by itself has them.
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER], subclasses: [champion] });
    api.getCampaignClass.mockResolvedValue({ ...detail(FIGHTER, {}), subclasses: [{ ...champion, featureTexts: texts }] });
    const c = character({ class: 'Fighter', level: 6, classes: [{ name: 'Fighter', level: 6, subclass: 'Champion' }] });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    const onApplied = open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('New features');
    expect(await screen.findByText('From the subclass')).toBeInTheDocument();
    expect(screen.getByText('From the subclass').closest('.row-group')).toHaveTextContent('Remarkable Athlete');
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 7' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    const body = api.updateCharacter.mock.calls[0]![1] as { data: FifthEditionCharacterData };
    expect(body.data.featuresAndTraits).toContainEqual(expect.objectContaining({ name: 'Remarkable Athlete', description: texts['Remarkable Athlete'] }));
  });

  it('puts a choice under its feature, a curly apostrophe in the library\'s name included', async () => {
    const ranger = row('c-ranger', 'Ranger', 'srd', {});
    const hunter = { id: 'sc-hunter', name: 'Hunter', className: 'Ranger', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '1', description: '', progression: { features: [{ level: 3, name: 'Hunter’s Prey' }] }, featureTexts: {} };
    api.listCampaignClasses.mockResolvedValue({ classes: [ranger], subclasses: [hunter] });
    api.getCampaignClass.mockResolvedValue({ ...detail(ranger, {}), subclasses: [hunter] });
    const c = character({ class: 'Ranger', level: 2, classes: [{ name: 'Ranger', level: 2 }] });
    api.getCharacter.mockResolvedValue({ character: c });
    open(c);
    chooseOption(await screen.findByLabelText('Subclass'), 'Hunter');
    await nextUntil('New features');
    await screen.findByText('Colossus Slayer');
    expect(screen.getByText('From the subclass').closest('.row-group')).toHaveTextContent('Colossus Slayer');
    // A picked row stays in its place.
    fireEvent.click(screen.getByText('Horde Breaker'));
    expect(screen.getByRole('group', { name: 'Hunter\'s Prey' }).textContent).toMatch(/Colossus Slayer.*Giant Killer.*Horde Breaker/);
    expect(screen.getAllByText(/^Hunter.s Prey$/)).toHaveLength(1);
  });

  it("offers only the druid list's cantrips for Bonus Cantrip, in the spell library picker", async () => {
    const druid: ClassListRow = { ...row('c-druid', 'Druid', 'srd', { 2: ['Druid Circle'] }), progression: { ...row('c-druid', 'Druid', 'srd', {}).progression, hitDie: 8, casterKind: 'full', subclassLevel: 2, levels: levels({ 2: ['Druid Circle'] }) } };
    const land = { id: 's-land', name: 'Circle of the Land', className: 'Druid', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z', description: null, progression: { features: [{ level: 2, name: 'Bonus Cantrip' }] } };
    api.listCampaignClasses.mockResolvedValue({ classes: [druid], subclasses: [land] });
    api.getCampaignClass.mockResolvedValue({ ...detail(druid, {}), subclasses: [land] });
    const spell = (id: string, name: string, level: number, classes: string[]) => ({ id, name, level, classes, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, school: 'Evocation', castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none' });
    api.listCampaignSpells.mockResolvedValue([
      spell('sp-1', 'Shillelagh', 0, ['Druid']), spell('sp-2', 'Fire Bolt', 0, ['Sorcerer', 'Wizard']), spell('sp-3', 'Druidcraft', 0, ['Druid']), spell('sp-4', 'Light', 0, ['Cleric', 'Wizard']),
    ]);
    open(character({ class: 'Druid', classes: [{ name: 'Druid', level: 1 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    const select = await screen.findByRole('combobox');
    await waitFor(() => expect(optionLabels(select)).toContain('Circle of the Land'));
    chooseOption(select, 'Circle of the Land');
    await nextUntil('Spells');
    expect(screen.getByText('Bonus Cantrip: add 1 cantrip, from the Druid list.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose for your features' }));
    expect(await screen.findByRole('button', { name: 'Add Shillelagh' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Druidcraft' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Fire Bolt' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Light' })).not.toBeInTheDocument();
    // No grab handle: the level-up is the step frame, and the picker over it shows none.
    expect(document.querySelectorAll('span[class*="h-[0.3125rem]"]')).toHaveLength(0);
    // Done keeps what was added, Cancel takes back what was added since the picker opened.
    fireEvent.click(screen.getByRole('button', { name: 'Add Shillelagh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText(/1 chosen/)).toBeInTheDocument();
    // The feature's own, so nothing goes past the class's number.
    expect(screen.queryByText(/learns no cantrips/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose for your features' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Druidcraft' }));
    // The feature gives one: a second is past the class's number, which is said and not refused.
    expect(screen.getByText('1 of 0 chosen')).toBeInTheDocument();
    // A second press takes one back, in the picker too.
    fireEvent.click(screen.getByRole('button', { name: 'Take back Shillelagh' }));
    expect(screen.getByText(/1 chosen/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText(/1 chosen/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Choose Druidcraft' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Choose Shillelagh' }));
    expect(screen.queryByText(/1 chosen/)).not.toBeInTheDocument();
  });

  it('shows the save DC of the levelled class\'s own ability, not of the class the sheet names', async () => {
    const wizard: ClassListRow = { ...row('c-wizard', 'Wizard', 'srd', {}), progression: { ...row('c-wizard', 'Wizard', 'srd', {}).progression, hitDie: 6, casterKind: 'full' } };
    api.listCampaignClasses.mockResolvedValue({ classes: [wizard, { ...wizard, id: 'c-cleric', name: 'Cleric' }], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(wizard, {}));
    const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
    open(character({
      class: 'Wizard 4 / Cleric 2', level: 6, proficiencyBonus: 3, classes: [{ name: 'Wizard', level: 4 }, { name: 'Cleric', level: 2 }],
      stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(18), wisdom: stat(16), charisma: stat(10) },
      spellcasting: { class: 'Cleric', ability: 'Wisdom', spellSaveDC: 14, spellAttackBonus: 6, cantrips: [], slots: {} as never, spells: [] },
    }));
    await screen.findByRole('heading', { name: 'Class' });
    fireEvent.click(screen.getByRole('button', { name: /^Wizard/ }));
    await nextUntil('Spells');
    const tile = screen.getByText('Spell save DC').closest('div')!.parentElement!;
    expect(tile).toHaveTextContent('15');
    expect(tile).not.toHaveTextContent('14');
  });

  it('keeps the choices and says so when someone else saved first', async () => {
    const c = character({ classes: [{ name: 'Fighter', level: 1 }] });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockRejectedValue(Object.assign(new Error('conflict'), { isAxiosError: true, response: { status: 409, data: {} } }));
    const onApplied = open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 2' }));

    expect(await screen.findByText(/changed while you applied/)).toBeInTheDocument();
    expect(onApplied).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Advance to level 2' })).toBeEnabled();
  });

  it('counts six steps for a sheet with its classes, the same on every step', async () => {
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    expect(screen.getByRole('group', { name: /Step 1 of 6/ })).toBeInTheDocument();
    await nextUntil('Spells');
    expect(screen.getByRole('group', { name: /Step 5 of 6/ })).toBeInTheDocument();
  });

  it('places the improvement with steppers: Next only once both points are placed', async () => {
    const asiFighter = row('c-fighter', 'Fighter', 'srd', { 4: ['Ability Score Improvement'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [asiFighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(asiFighter, {}));
    open(character({ level: 3, classes: [{ name: 'Fighter', level: 3 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Ability scores or feat');

    const next = screen.getByRole('button', { name: /^Next/ });
    expect(next).toBeDisabled();
    const tile = (name: string) => screen.getByRole('button', { name: `Level 4: ${name}` });
    fireEvent.click(tile('+1 to strength'));
    expect(next).toBeDisabled();
    fireEvent.click(tile('+1 to dexterity'));
    expect(screen.getByText('2 of 2 points placed. No score goes above 20.')).toBeInTheDocument();
    expect(next).toBeEnabled();

    // +2 to one score: a second pick moves it, so it stays on one score.
    fireEvent.click(screen.getByRole('radio', { name: '+2 to one score' }));
    expect(next).toBeDisabled();
    fireEvent.click(tile('+2 to strength'));
    fireEvent.click(tile('+2 to wisdom'));
    expect(tile('+2 to strength')).toHaveAttribute('aria-pressed', 'false');
    expect(next).toBeEnabled();
  });

  it('names an imported feature by reference, without its text', async () => {
    const book = row('c-book', 'Lamplighter', 'custom:homebrew', { 2: ['Kindle'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [book], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(book, { Kindle: 'Made-up imported text.' }));
    open(character({ class: 'Lamplighter', classes: [{ name: 'Lamplighter', level: 1 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('New features');

    expect(await screen.findByText('See Lamplighter in the class library.')).toBeInTheDocument();
    expect(screen.queryByText('Made-up imported text.')).not.toBeInTheDocument();
  });
  // Mistwarden, 2026-12-14: the campaign's optional rules (Campaign.optionalRules).
  it('offers no feat in place of the improvement while the campaign plays without feats', async () => {
    const asiFighter = row('c-fighter', 'Fighter', 'srd', { 4: ['Ability Score Improvement'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [asiFighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(asiFighter, {}));
    const c = { ...character({ level: 3, classes: [{ name: 'Fighter', level: 3 }] }), campaign: { id: 'camp-1', name: 'Keep', optionalRules: { feats: false } } } as Character;
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Ability scores or feat');
    expect(screen.getByRole('radio', { name: '+2 to one score' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'A feat instead' })).toBeNull();
  });

  it('offers a feat with the rule on, as it always did', async () => {
    const asiFighter = row('c-fighter', 'Fighter', 'srd', { 4: ['Ability Score Improvement'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [asiFighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(asiFighter, {}));
    open(character({ level: 3, classes: [{ name: 'Fighter', level: 3 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Ability scores or feat');
    expect(screen.getByRole('radio', { name: 'A feat instead' })).toBeInTheDocument();
  });

  it('lists only the character\'s own classes while the campaign plays without multiclassing', async () => {
    const WIZARD = row('c-wizard', 'Wizard', 'srd', { 1: ['Arcane Recovery'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER, WIZARD], subclasses: [] });
    const c = { ...character({ classes: [{ name: 'Fighter', level: 1 }] }), campaign: { id: 'camp-1', name: 'Keep', optionalRules: { multiclassing: false } } } as Character;
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    expect(await screen.findByRole('button', { name: /Fighter/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Wizard/ })).toBeNull();
  });

  it('lists every class with multiclassing on', async () => {
    const WIZARD = row('c-wizard', 'Wizard', 'srd', { 1: ['Arcane Recovery'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER, WIZARD], subclasses: [] });
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    expect(await screen.findByRole('button', { name: /Wizard/ })).toBeInTheDocument();
  });
});

// The campaign's table rules (Rules tab, utils/rules/tableRules.ts): hit points on a level-up and the ability minimums of a new class.
describe('the level-up under the table rules', () => {
  const inCampaign = (rules: Record<string, unknown>, data: Partial<FifthEditionCharacterData> = {}) =>
    ({ ...character({ classes: [{ name: 'Fighter', level: 1 }], ...data }), campaign: { id: 'camp-1', name: 'Keep', rules } }) as Character;
  const rollButton = () => screen.getByRole('button', { name: /Roll d10/ });
  const averageButton = () => screen.getByRole('button', { name: /Take the average/ });
  const finish = async (c: Character) => {
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 2' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    return (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data;
  };

  it.each([
    [{}, true, true],
    [{ levelUpHp: 'choose' }, true, true],
    [{ levelUpHp: 'average' }, true, false],
    [{ levelUpHp: 'roll' }, false, true],
    [{ levelUpHp: 'rerollOnes' }, false, true],
  ])('opens the ways %o gives for the hit points', async (rules, average, roll) => {
    open(inCampaign(rules));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Hit points');
    expect(averageButton().hasAttribute('disabled')).toBe(!average);
    expect(rollButton().hasAttribute('disabled')).toBe(!roll);
    // A rule that leaves one way takes it, whatever was picked first.
    if (!roll) expect(averageButton()).toHaveAttribute('aria-pressed', 'true');
    if (!average) expect(rollButton()).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens both hit point ways to the DM, whatever the rule', async () => {
    viewerRole = 'GM';
    open(inCampaign({ levelUpHp: 'average' }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Hit points');
    expect(averageButton().hasAttribute('disabled')).toBe(false);
    expect(rollButton().hasAttribute('disabled')).toBe(false);
  });

  it('records the way the rule leaves, which is the one the server judges it by', async () => {
    const c = inCampaign({ levelUpHp: 'roll' });
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Hit points');
    // Nothing is rolled yet: no number, and no way on until the die is rolled, once.
    expect(screen.getByText('Roll the hit die or enter a roll first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Next/ })).toBeDisabled();
    fireEvent.click(rollButton());
    await waitFor(() => expect(screen.getByRole('button', { name: /^Next/ })).toBeEnabled());
    await nextUntil('Summary');
    const saved = await finish(c);
    expect(saved.levelUps?.[0].choices).toMatchObject({ hp: 'roll' });
  });

  it('gives no second try at a roll the rule leaves as the only way', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValue(0.99);
    try {
      const c = inCampaign({ levelUpHp: 'roll' });
      open(c);
      await screen.findByRole('heading', { name: 'Class' });
      await nextUntil('Hit points');
      fireEvent.click(rollButton());
      fireEvent.click(rollButton());
      expect(random).toHaveBeenCalledTimes(1);
    } finally {
      random.mockRestore();
    }
  });

  it('rolls a 1 once more under Reroll 1s, and keeps the second roll', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.95);
    try {
      const c = inCampaign({ levelUpHp: 'rerollOnes' });
      open(c);
      await screen.findByRole('heading', { name: 'Class' });
      await nextUntil('Hit points');
      expect(screen.getByText(/Roll at the table or here\. A 1 is rolled once more\./)).toBeInTheDocument();
      fireEvent.click(rollButton());
      await nextUntil('Summary');
      const saved = await finish(c);
      expect(random).toHaveBeenCalledTimes(2);
      expect(saved.levelUps?.[0]).toMatchObject({ hpRoll: 10, choices: { hp: 'roll' } });
    } finally {
      random.mockRestore();
    }
  });

  describe('a new class', () => {
    const WIZARD = row('c-wizard', 'Wizard', 'srd', { 1: ['Arcane Recovery'] });
    const pickWizard = async (c: Character) => {
      api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER, WIZARD], subclasses: [] });
      api.getCampaignClass.mockImplementation(async (_campaign: string, id: string) => detail(id === 'c-wizard' ? WIZARD : FIGHTER, {}));
      open(c);
      await screen.findByRole('heading', { name: 'Class' });
      fireEvent.click(await screen.findByRole('button', { name: /Wizard/ }));
      await screen.findByText('Multiclass prerequisites');
      return screen.getByRole('button', { name: /^Next/ });
    };
    const ability = (intelligence: number, strength = 13) => ({ stats: { ...minimal.stats, intelligence: { score: intelligence, modifier: 0 }, strength: { score: strength, modifier: 0 } } }) as Partial<FifthEditionCharacterData>;

    /** The new class's row where the scores rule it out: nothing to press. */
    const wizardRow = async (c: Character, wizard = WIZARD) => {
      api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER, wizard], subclasses: [] });
      api.getCampaignClass.mockImplementation(async () => detail(FIGHTER, {}));
      open(c);
      return screen.findByRole('button', { name: /^Wizard/ });
    };

    it('cannot be chosen under 13 in its ability score, and its row says why', async () => {
      const wizard = await wizardRow(inCampaign({}, ability(12)));
      expect(wizard).toBeDisabled();
      expect(wizard).toHaveTextContent(/^WizardNeeds INT\s13, you have 12\.$/);
      expect(screen.getByRole('button', { name: /^Fighter/ })).toBeEnabled();
    });

    it('asks for the scores the library\'s class states, higher or lower than the SRD\'s', async () => {
      const asking = (score: number): ClassListRow => ({ ...WIZARD, progression: { ...WIZARD.progression, multiclass: { minimums: { all: ['intelligence'], score } } } } as ClassListRow);
      const strict = await wizardRow(inCampaign({}, ability(13)), asking(15));
      expect(strict).toBeDisabled();
      expect(strict).toHaveTextContent(/^WizardNeeds INT\s15, you have 13\.$/);
      cleanup();
      expect(await wizardRow(inCampaign({}, ability(11)), asking(11))).toBeEnabled();
    });

    it('is open with the scores met', async () => {
      const next = await pickWizard(inCampaign({}, ability(13)));
      await waitFor(() => expect(next).toBeEnabled());
    });

    it('says in a held class\'s row the level it reaches', async () => {
      await pickWizard(inCampaign({}, ability(13)));
      expect(screen.getByRole('button', { name: /^Fighter/ })).toHaveTextContent(/Level (\d+) → (?!\1)\d+/);
    });

    it('names no requirement with the scores met, nor where the table ignores the minimums', async () => {
      await pickWizard(inCampaign({}, ability(13)));
      expect(screen.queryByText(/^Needs/)).toBeNull();
      cleanup();
      await pickWizard(inCampaign({ multiclassMinimums: false }, ability(8, 8)));
      expect(screen.queryByText(/^Needs/)).toBeNull();
    });

    it('asks for the held class\'s score too', async () => {
      const wizard = await wizardRow(inCampaign({}, ability(15, 8)));
      expect(wizard).toBeDisabled();
      expect(wizard).toHaveTextContent(/Needs STR\s13 or DEX\s13 for Fighter, you have 8\sand\s\d+\./);
    });

    it('does not bind the DM, who the server lets through', async () => {
      viewerRole = 'GM';
      const next = await pickWizard(inCampaign({}, ability(8, 8)));
      await waitFor(() => expect(next).toBeEnabled());
    });

    it('is open whatever the scores when the table ignores the minimums, and still says the SRD asks for them', async () => {
      const next = await pickWizard(inCampaign({ multiclassMinimums: false }, ability(8, 8)));
      await waitFor(() => expect(next).toBeEnabled());
      expect(screen.getByText('SRD 5.1 asks for these. This campaign ignores them.')).toBeInTheDocument();
    });
  });
});

// Mistwarden, 2026-12-25: the level-up takes a library feat with what it gives, through the builder's picker.
describe('a feat of the library at level-up', () => {
  const featRow = (name: string, data: FeatRow['data'], description = 'Made-up feat text.'): FeatRow =>
    ({ id: `f-${name}`, name, source: 'custom:test', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z', description, data, featureTexts: {} }) as FeatRow;
  const FEATS = [
    featRow('Test Drill', { uses: { max: 3, recharge: 'long' }, abilityBonus: { value: 1, from: ['strength'] } }),
    featRow('Test Nerves', { abilityBonus: { value: 1, from: ['constitution', 'wisdom'] } }),
    featRow('Test Study', { prerequisite: 'Strength 13 or higher' }),
  ];
  const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
  const stats = (strength: number) => ({ stats: { strength: score(strength), dexterity: score(10), constitution: score(20), intelligence: score(10), wisdom: score(10), charisma: score(10) } });

  async function toFeats(data: Partial<FifthEditionCharacterData> = stats(12), features: string[] = []) {
    const fighter = row('c-fighter', 'Fighter', 'srd', { 4: ['Ability Score Improvement', ...features] });
    api.listCampaignClasses.mockResolvedValue({ classes: [fighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(fighter, {}));
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: FEATS });
    const c = character({ level: 3, classes: [{ name: 'Fighter', level: 3 }], ...data });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...c, data: body.data } }));
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Ability scores or feat');
    fireEvent.click(screen.getByRole('radio', { name: 'A feat instead' }));
  }
  const pick = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose a feat' }));
    fireEvent.click(await screen.findByRole('button', { name: `Add ${name}` }));
  };
  const save = async () => {
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 4' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    return (api.updateCharacter.mock.calls[0] as [string, { data: FifthEditionCharacterData }])[1].data;
  };
  const featureNamed = (data: FifthEditionCharacterData, name: string) =>
    (data.featuresAndTraits as Array<{ name: string; description?: string; uses?: unknown }>).find((f) => f.name === name);

  it('gives its uses and its ability point', async () => {
    await toFeats();
    await pick('Test Drill');
    await nextUntil('Summary');
    expect(screen.getByText('STR')).toBeInTheDocument();
    const saved = await save();
    expect(saved.stats.strength).toEqual({ score: 13, modifier: 1 });
    expect(featureNamed(saved, 'Test Drill')).toMatchObject({ uses: { max: 3, used: 0, recharge: 'long' }, description: 'See Test Drill in the character options.' });
  });

  it('holds Next until the ability is chosen, and never goes above 20', async () => {
    await toFeats();
    await pick('Test Nerves');
    expect(screen.getByRole('button', { name: /^Next/ })).toBeDisabled();
    chooseOption(screen.getByLabelText('Ability the feat raises'), 'constitution');
    const saved = await save();
    expect(saved.stats.constitution.score).toBe(20);
    expect(saved.stats.wisdom.score).toBe(10);
  });

  it('warns of a prerequisite not met and lets it be chosen all the same', async () => {
    await toFeats();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a feat' }));
    expect(await screen.findByText('Not met')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Test Study' }));
    expect(featureNamed(await save(), 'Test Study')).toBeDefined();
  });

  it('marks a feat the sheet has already, whose text does not allow it again', async () => {
    await toFeats({ ...stats(13), featuresAndTraits: [{ name: 'Test Study', description: 'Made-up feat text.' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Choose a feat' }));
    expect(await screen.findByText('Taken already')).toBeInTheDocument();
    expect(screen.queryByText('Not met')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add Test Study' })).toBeDisabled();
  });

  /** Test Study teaches a 1st-level spell, the class's Lantern Drill a cantrip, each from a list chosen first. */
  async function toLessons() {
    api.listFeatureMappings.mockResolvedValue([
      { kind: 'feat', owner: 'test study', name: 'test study', mapping: { learn: { pick: { count: 1, level: 1, lists: ['cleric', 'wizard'] } } } },
      { kind: 'class', owner: 'fighter', name: 'lantern drill', mapping: { learn: { pick: { count: 1, level: 0, lists: ['bard', 'druid'] } } } },
    ]);
    const spell = (name: string, level: number, classes: string[]) => ({ id: name, name, level, classes, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, school: 'Evocation', castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none' });
    api.listCampaignSpells.mockResolvedValue([spell('Bless', 1, ['Cleric']), spell('Shield', 1, ['Wizard']), spell('Vicious Mockery', 0, ['Bard'])]);
    await toFeats(stats(13), ['Lantern Drill']);
    await waitFor(() => expect(api.listFeatureMappings).toHaveBeenCalled());
    await pick('Test Study');
    await nextUntil('Spells');
    fireEvent.click(screen.getByRole('button', { name: /Spell Library/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Bless' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Vicious Mockery' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText(/2 chosen/)).toBeInTheDocument();
  }
  const rows = (data: FifthEditionCharacterData) => (data.spellcasting?.spells ?? []).map((r) => [r.name, r.ability ?? r.class]);

  it('teaches a fighter its 1st-level spell, and drops it with its list only; undo takes all back', async () => {
    await toLessons();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Test Study: spell list' })).getByRole('radio', { name: 'Wizard' }));
    expect(screen.getByText(/1 chosen/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Spell Library/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Shield' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const saved = await save();
    expect(rows(saved)).toEqual([['Vicious Mockery', 'Fighter'], ['Shield', 'int']]);
    const undone = undoLastLevelUp(saved)!.sheet;
    expect(rows(undone)).toEqual([]);
    expect(featureNamed(undone, 'Test Study')).toBeUndefined();
  });

  it('drops the feat\'s spell, and no other, once another feat is taken', async () => {
    await toLessons();
    fireEvent.click(screen.getByRole('button', { name: /^Back:/ }));
    fireEvent.click(screen.getByRole('button', { name: /Test Study/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Drill' }));
    expect(rows(await save())).toEqual([['Vicious Mockery', 'Fighter']]);
  });

  it('takes a feat of one\'s own by name and text', async () => {
    await toFeats();
    fireEvent.click(screen.getByRole('button', { name: 'Own feat' }));
    fireEvent.change(screen.getByLabelText('Feat name'), { target: { value: ' Test Habit ' } });
    fireEvent.change(screen.getByLabelText('What it does (optional)'), { target: { value: 'Made up.' } });
    const saved = await save();
    expect(featureNamed(saved, 'Test Habit')).toMatchObject({ description: 'Made up.' });
    expect(saved.stats.strength.score).toBe(12);
  });

  it('asks for the choices of the feat where the feat is taken', async () => {
    api.listFeatureMappings.mockResolvedValue([{ kind: 'feat', owner: 'test study', name: 'test study', mapping: { grants: [{ what: 'skill', pick: { count: 1 } }] } }]);
    await toFeats(stats(13));
    await waitFor(() => expect(api.listFeatureMappings).toHaveBeenCalled());
    await pick('Test Study');
    fireEvent.click(await screen.findByRole('button', { name: 'Stealth' }));
    const saved = await save();
    expect(saved.skills?.stealth?.proficient).toBe(true);
  });
});

describe('what the level gives, as figures', () => {
  const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });

  it('raising Constitution shows the modifier and the hit points of every level with it', async () => {
    const fighter = row('c-fighter', 'Fighter', 'srd', { 4: ['Ability Score Improvement'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [fighter], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(fighter, {}));
    open(character({
      level: 3, classes: [{ name: 'Fighter', level: 3 }], hp: { maximum: 20, current: 20, temporary: 0 },
      stats: { strength: score(10), dexterity: score(10), constitution: score(14), intelligence: score(10), wisdom: score(10), charisma: score(10) },
    }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Ability scores or feat');
    fireEvent.click(screen.getByRole('radio', { name: '+2 to one score' }));
    fireEvent.click(screen.getByRole('button', { name: 'Level 4: +2 to constitution' }));
    expect(screen.getByText('CON modifier').parentElement).toHaveTextContent('+2 →+3');
    // 20, plus the average 6 and the old +2, plus one more for each of the four levels.
    expect(screen.getAllByText('Hit points').slice(-1)[0].parentElement).toHaveTextContent(/Hit points\+4$/);
  });

  it('lists the hit dice a pool each when a second class is taken, never their sum', async () => {
    const wizard = row('c-wizard', 'Wizard', 'srd', {});
    wizard.progression = { ...wizard.progression, hitDie: 6 };
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER, wizard], subclasses: [] });
    api.getCampaignClass.mockImplementation(async (_c: string, id: string) => detail(id === 'c-wizard' ? wizard : FIGHTER, {}));
    open(character({ classes: [{ name: 'Fighter', level: 1 }], stats: { ...(minimal.stats as FifthEditionCharacterData['stats']), intelligence: score(14), strength: score(14) } }));
    await screen.findByRole('heading', { name: 'Class' });
    fireEvent.click(await screen.findByRole('button', { name: /^Wizard/ }));
    await nextUntil('Summary');
    expect(screen.getByText('Hit dice (Fighter, d10)').parentElement).toHaveTextContent(/1$/);
    expect(screen.getByText('Hit dice (Wizard, d6)').parentElement).toHaveTextContent('0 →1');
  });

  it('takes a typed die without one rolled in the window first', async () => {
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Hit points');
    fireEvent.click(screen.getByRole('button', { name: 'Raise d10 rolled at the table' }));
    fireEvent.click(screen.getByRole('button', { name: 'Raise d10 rolled at the table' }));
    await nextUntil('Summary');
    // The buttons count from the average, 6 on a d10.
    expect(screen.getByText(/^Rolled 8, /)).toBeInTheDocument();
  });

  it('takes the die typed as a number, and no number above its faces', async () => {
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Hit points');
    const box = screen.getByRole('textbox', { name: 'd10 rolled at the table' });
    fireEvent.change(box, { target: { value: '7' } });
    fireEvent.change(box, { target: { value: '74' } });
    expect(box).toHaveValue('7');
    await nextUntil('Summary');
    expect(screen.getByText(/^Rolled 7, /)).toBeInTheDocument();
  });

  it('counts the new spells against what the class table adds', async () => {
    const bard = row('c-bard', 'Bard', 'srd', {});
    bard.progression = { ...bard.progression, casterKind: 'full', levels: bard.progression.levels.map((l, i) => ({ ...l, cantripsKnown: 2, spellsKnown: 4 + i })) };
    api.listCampaignClasses.mockResolvedValue({ classes: [bard], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(bard, {}));
    open(character({ class: 'Bard', level: 2, classes: [{ name: 'Bard', level: 2 }] }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Spells');
    expect(screen.getByText('0 of 1')).toBeInTheDocument();
    expect(screen.getByText('Spells known').parentElement).toHaveTextContent('5 →6');
  });
});

describe('replacing a spell at the level', () => {
  const warlock = () => {
    const cls = row('c-warlock', 'Warlock', 'srd', {});
    cls.progression = { ...cls.progression, hitDie: 8, casterKind: 'pact', subclassLevel: 1 };
    api.listCampaignClasses.mockResolvedValue({ classes: [cls, FIGHTER], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(cls, {}));
    const spell = (id: string, name: string, level: number, classes: string[]) => ({ id, name, level, classes, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, school: 'Evocation', castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none' });
    api.listCampaignSpells.mockResolvedValue([
      spell('w-1', 'Hex', 1, ['Warlock']), spell('w-2', 'Fireball', 3, ['Wizard']), spell('w-3', 'Counterspell', 3, ['Warlock']), spell('w-4', 'Fly', 3, ['Warlock']), spell('w-5', 'Grave Whisper', 1, []), spell('w-6', 'Shield', 1, ['Wizard']),
    ]);
    const known = (name: string, level: number, over = {}) => ({ name, level, prepared: false, ritual: false, concentration: false, ...over });
    return character({
      class: 'Warlock / Wizard', level: 6, classes: [{ name: 'Warlock', level: 5, subclass: 'The Fiend' }, { name: 'Wizard', level: 1 }],
      featuresAndTraits: [{ name: 'Expanded Spell List', description: '' }],
      spellcasting: { class: 'Warlock', ability: 'Charisma', spellSaveDC: 14, spellAttackBonus: 6, cantrips: [], slots: {} as never, spells: [known('Hex', 1, { class: 'Warlock' }), known('Counterspell', 3, { class: 'Wizard' })] },
    });
  };

  async function toSpells(c: Character) {
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    fireEvent.click(screen.getByRole('button', { name: /^Warlock/ }));
    await nextUntil('Spells');
    fireEvent.click(screen.getByRole('button', { name: /Choose the spell to give up/ }));
    fireEvent.click(within(screen.getByRole('group', { name: 'The spell to give up' })).getByRole('button', { name: /^Hex/ }));
  }

  it("offers the class's list with what the subclass adds to it, and a spell held through another class", async () => {
    await toSpells(warlock());
    expect(await screen.findByRole('button', { name: 'Add Fireball' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Grave Whisper' })).toBeInTheDocument();
    // Held for this class already: not offered again.
    expect(screen.queryByRole('button', { name: 'Add Hex' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Shield' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add Counterspell' }));
    expect(screen.getByRole('button', { name: 'Keep Hex' }).closest('[data-row-item]')).toHaveTextContent('Hex → Counterspell');
  });

  it('writes in no spell chosen as the replacement, and names the reason when the old one is gone at apply', async () => {
    const c = warlock();
    await toSpells(c);
    fireEvent.click(await screen.findByRole('button', { name: 'Add Fly' }));
    fireEvent.click(screen.getByRole('button', { name: /Write one in/ }));
    fireEvent.change(screen.getByPlaceholderText('Spell name'), { target: { value: 'fly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('fly is chosen already.');
    fireEvent.change(screen.getByPlaceholderText('Spell name'), { target: { value: 'hex' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Already on the sheet.');
    await nextUntil('Summary');
    api.getCharacter.mockResolvedValue({ character: { ...c, data: { ...c.data, spellcasting: { ...(c.data as FifthEditionCharacterData).spellcasting!, spells: [] } } } });
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 7' }));
    expect(await screen.findByText('Hex cannot be replaced at this level.')).toBeInTheDocument();
    expect(api.updateCharacter).not.toHaveBeenCalled();
  });
});

describe("the class's whole list at the level", () => {
  const spell = (name: string, level: number, classes: string[]) => ({ id: name, name, level, classes, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, school: 'Evocation', castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none' });
  const ring = (name: string) => screen.getByRole('checkbox', { name });
  async function caster(name: string, progression: object, spells: object[]) {
    const cls = row(`c-${name}`, name, 'srd', {});
    cls.progression = { ...cls.progression, hitDie: 8, casterKind: 'full', subclassLevel: 1, ...progression };
    api.listCampaignClasses.mockResolvedValue({ classes: [cls], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(cls, {}));
    api.listCampaignSpells.mockResolvedValue([spell('Light', 0, [name]), spell('Bane', 1, [name]), spell('Bless', 1, [name]), spell('Silence', 2, [name]), spell('Shield', 1, ['Wizard']), spell('Revivify', 3, [name])]);
    const c = character({ class: name, level: 2, classes: [{ name, level: 2, subclass: 'Sample' }], spellcasting: { class: name, ability: 'Wisdom', cantrips: [], slots: {} as never, spells: spells as never } });
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockResolvedValue({ character: c });
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Spells');
    return c;
  }
  const known = (name: string, over = {}) => ({ name, level: 1, prepared: false, ...over });

  it('a circle chooses a spell, a second press takes it back, and one too many only warns', async () => {
    await caster('Bard', { levels: Array.from({ length: 20 }, (_, i) => ({ features: [], cantripsKnown: 0, spellsKnown: i })) }, [known('Bless')]);
    expect(screen.getByRole('heading', { name: 'Learn 1 spell' })).toBeInTheDocument();
    // What the sheet had rests, and what the level does not open or the class does not teach is not listed.
    expect(screen.getByRole('img', { name: 'On your sheet' })).toBeInTheDocument();
    for (const name of ['Choose Bless', 'Choose Revivify', 'Choose Shield']) expect(screen.queryByRole('checkbox', { name })).not.toBeInTheDocument();
    fireEvent.click(ring('Choose Silence'));
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
    fireEvent.click(ring('Choose Bane'));
    expect(screen.getByText('2 of 1')).toBeInTheDocument();
    expect(screen.getByText(/^2 of 1 new spells\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Next/ })).toBeEnabled();
    fireEvent.click(ring('Choose Silence'));
    expect(ring('Choose Silence')).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText(/new spells\./)).not.toBeInTheDocument();
    // Every spell of the library stays open to the table, off the list with a warning.
    fireEvent.click(ring('Choose Bane'));
    fireEvent.click(screen.getByRole('button', { name: 'From the Spell Library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Shield' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(ring('Choose Shield'));
    expect(screen.queryByRole('checkbox', { name: 'Choose Shield' })).not.toBeInTheDocument();
  });

  it('a class that prepares from its list saves what is chosen here as prepared, and leaves the rest alone', async () => {
    await caster('Cleric', { spellcastingAbility: 'wisdom', preparedSpells: { level: 'full' } }, [known('Bless')]);
    fireEvent.click(ring('Prepare Silence'));
    fireEvent.click(ring('Choose Light'));
    await nextUntil('Summary');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 3' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalled());
    const { spells } = (api.updateCharacter.mock.calls[0] as unknown as [string, { data: FifthEditionCharacterData }])[1].data.spellcasting!;
    expect(spells!.map((s) => [s.name, s.prepared])).toEqual([['Bless', false], ['Silence', true], ['Light', false]]);
  });
});

describe('what the steps before hold', () => {
  const spell = (id: string, name: string, level: number, classes: string[]) => ({ id, name, level, classes, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, school: 'Evocation', castingTime: null, range: null, components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none' });

  it('an exchange made for one class goes with it when another class is taken', async () => {
    const cls = row('c-warlock', 'Warlock', 'srd', { 2: ['Eldritch Invocations'] });
    api.listCampaignClasses.mockResolvedValue({ classes: [cls, FIGHTER], subclasses: [] });
    api.getCampaignClass.mockImplementation(async (_: string, id: string) => detail(id === cls.id ? cls : FIGHTER, {}));
    const feature = 'class:warlock:eldritch invocations';
    const c = character({
      class: 'Warlock / Fighter', level: 6, classes: [{ name: 'Warlock', level: 5 }, { name: 'Fighter', level: 1 }],
      choices: ['beast speech', "devil's sight", 'mask of many faces'].map((option) => ({ feature, option, level: 2 })),
      featuresAndTraits: ['Beast Speech', "Devil's Sight", 'Mask of Many Faces'].map((name) => ({ name, description: '', origin: { kind: 'class', owner: 'warlock' } })),
    } as never);
    api.getCharacter.mockResolvedValue({ character: c });
    api.updateCharacter.mockResolvedValue({ character: c });
    open(c);
    await screen.findByRole('heading', { name: 'Class' });
    fireEvent.click(screen.getByRole('button', { name: /^Warlock/ }));
    await nextUntil('New features');
    fireEvent.click(await screen.findByRole('button', { name: /(Choose|Change) Eldritch Invocations/ }));
    const dialog = (await screen.findAllByRole('dialog')).slice(-1)[0];
    for (const name of ['Replace one', 'Replace Beast Speech', 'Choose Eldritch Sight']) fireEvent.click(within(dialog).getByRole('button', { name }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1));
    await nextUntil('Summary');
    const summary = () => document.body.textContent;
    expect(summary()).toContain('Eldritch Sight');
    while (stepTitle() !== 'Class') fireEvent.click(screen.getAllByRole('button', { name: /^Back/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: /^Fighter/ }));
    await nextUntil('Summary');
    expect(summary()).not.toContain('Eldritch Sight');
    fireEvent.click(screen.getByRole('button', { name: 'Advance to level 7' }));
    await waitFor(() => expect(api.updateCharacter).toHaveBeenCalled());
    expect(JSON.stringify(api.updateCharacter.mock.calls[0])).not.toMatch(/choiceChanges|eldritch sight/i);
  });

  it('Magical Secrets shows spells of every level up to the highest, and none held as a cantrip', async () => {
    const cls = row('c-bard', 'Bard', 'srd', { 10: ['Magical Secrets'] });
    cls.progression = { ...cls.progression, hitDie: 8, casterKind: 'full', levels: cls.progression.levels.map((l, i) => ({ ...l, spellsKnown: i >= 9 ? 14 : 12 })) };
    api.listCampaignClasses.mockResolvedValue({ classes: [cls], subclasses: [] });
    api.getCampaignClass.mockResolvedValue(detail(cls, {}));
    api.listCampaignSpells.mockResolvedValue([spell('b-0', 'Light', 0, ['Bard']), spell('b-1', 'Shield', 1, ['Wizard']), spell('b-3', 'Fireball', 3, ['Wizard']), spell('b-5', 'Flame Strike', 5, ['Cleric']), spell('b-6', 'Heal', 6, ['Cleric'])]);
    open(character({ class: 'Bard', level: 9, classes: [{ name: 'Bard', level: 9 }], spellcasting: { class: 'Bard', ability: 'Charisma', cantrips: ['Light'], slots: {} as never, spells: [] } as never }));
    await screen.findByRole('heading', { name: 'Class' });
    await nextUntil('Spells');
    expect(screen.getByText('Magical Secrets: add 2 spells up to level 5, counted in the spells known.')).toBeInTheDocument();
    // This sheet holds none of the fourteen yet.
    expect(screen.getByText('0 of 14')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose for your features' }));
    for (const name of ['Shield', 'Fireball', 'Flame Strike']) expect(await screen.findByRole('button', { name: `Add ${name}` })).toBeInTheDocument();
    for (const name of ['Light', 'Heal']) expect(screen.queryByRole('button', { name: `Add ${name}` })).not.toBeInTheDocument();
  });
});

// Mistwarden (2027-01-01): on a phone the chosen class opens in its row, and a grey Next says why.
describe('the class step for a newcomer', () => {
  it('opens the chosen class above "Another class" on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    api.listCampaignClasses.mockResolvedValue({ classes: [FIGHTER, row('c-monk', 'Monk', 'srd', {})], subclasses: [] });
    try {
      open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
      const features = await screen.findByRole('heading', { name: 'New features' });
      const another = screen.getByRole('heading', { name: /^Another class/ });
      expect(features.compareDocumentPosition(another) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByRole('complementary', { name: 'Selected class' })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the subclass that Next waits for', async () => {
    const champion = { id: 'sc', className: 'Fighter', name: 'Champion', source: 'srd' };
    api.listCampaignClasses.mockResolvedValue({ classes: [{ ...FIGHTER, progression: { ...FIGHTER.progression, subclassTitle: 'Martial Archetype' } }], subclasses: [champion] });
    open(character({ level: 2, classes: [{ name: 'Fighter', level: 2 }] }));
    expect(await screen.findByText('Choose the Martial Archetype first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Next/ })).toBeDisabled();
  });
});
