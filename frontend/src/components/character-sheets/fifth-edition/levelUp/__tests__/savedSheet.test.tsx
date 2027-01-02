// Added for Mistwarden on 2026-12-25.
/**
 * What the level-up saves, one character of each way through it: a single
 * class, a new second class, a half caster, a warlock, a wizard copying, a
 * feat with a choice, a spell taken back for another, an old sheet with no
 * class levels, and two levels in a row. The snapshots were written on the
 * wizard before its new look; a look change must not move them.
 * Class data is SRD 5.1's, cut down to what the wizard reads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { ClassDetail, ClassListRow, SubclassListRow } from '@/types/classes';
import type { FeatRow } from '@/types/characterOptions';
import minimal from '../../../__tests__/storedSheets/minimal/5e.json';
import { chooseOption } from '@/test/select';
import LevelUpWizard from '../LevelUpWizard';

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
vi.mock('@/utils/uuid', () => ({ randomId: () => 'id' }));

const levels = (features: Record<number, string[]>) => Array.from({ length: 20 }, (_, i) => ({ features: features[i + 1] ?? [] }));
type Prog = Partial<ClassListRow['progression']>;
const row = (name: string, features: Record<number, string[]>, progression: Prog = {}): ClassListRow => ({
  id: name.toLowerCase(), name, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z',
  progression: { hitDie: 10, savingThrows: ['strength', 'constitution'], casterKind: 'none', subclassLevel: 3, levels: levels(features), ...progression },
});
const FIGHTER = row('Fighter', { 1: ['Fighting Style', 'Second Wind'], 2: ['Action Surge (one use)'], 3: ['Martial Archetype'], 4: ['Ability Score Improvement'] });
const PALADIN = row('Paladin', { 1: ['Divine Sense', 'Lay on Hands'], 2: ['Fighting Style', 'Spellcasting', 'Divine Smite'] }, {
  savingThrows: ['wisdom', 'charisma'], casterKind: 'half', spellcastingAbility: 'charisma', preparedSpells: { level: 'half' },
});
const WARLOCK = row('Warlock', { 1: ['Pact Magic'], 2: ['Eldritch Invocations'] }, {
  hitDie: 8, savingThrows: ['wisdom', 'charisma'], casterKind: 'pact', spellcastingAbility: 'charisma', subclassLevel: 1,
});
const WIZARD = row('Wizard', { 1: ['Spellcasting', 'Arcane Recovery'], 2: ['Arcane Tradition'] }, {
  hitDie: 6, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'intelligence', subclassLevel: 2,
});
const CHAMPION = { id: 'champion', className: 'Fighter', name: 'Champion', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z', description: null, progression: { features: [{ level: 3, name: 'Improved Critical' }] } } as unknown as SubclassListRow;
const CLASSES = [FIGHTER, PALADIN, WARLOCK, WIZARD];
const detail = (r: ClassListRow): ClassDetail => ({ ...r, description: null, subclasses: r.name === 'Fighter' ? [{ ...CHAMPION, featureTexts: {} }] : [], featureTexts: {} }) as unknown as ClassDetail;

const spell = (name: string, level: number, classes: string[]) => ({
  id: name, name, level, classes, source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, school: 'Evocation', castingTime: null, range: null,
  components: null, duration: null, concentration: false, ritual: false, area: null, element: 'none',
});
const SPELLS = [
  spell('Bless', 1, ['Cleric', 'Paladin']), spell('Heroism', 1, ['Bard', 'Paladin']), spell('Hex', 1, ['Warlock']), spell('Magic Missile', 1, ['Wizard']),
  spell('Shield', 1, ['Wizard']), spell('Misty Step', 2, ['Wizard', 'Warlock']), spell('Vicious Mockery', 0, ['Bard']),
];

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const STATS = { strength: score(15), dexterity: score(12), constitution: score(14), intelligence: score(16), wisdom: score(10), charisma: score(13) };
const sheet = (data: Partial<FifthEditionCharacterData> = {}) => ({ ...(structuredClone(minimal) as unknown as FifthEditionCharacterData), stats: STATS, ...data }) as FifthEditionCharacterData;
const character = (data: Partial<FifthEditionCharacterData> = {}) => ({
  id: 'char-1', userId: 'user-1', name: 'Tess', gameSystem: 'FIFTH_EDITION', campaignId: 'camp-1', tokenImageUrl: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', data: sheet(data),
}) as unknown as Character;

let stored: Character;
function open(c: Character, onClose = vi.fn(), onApplied = vi.fn()) {
  stored = c;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><LevelUpWizard character={c} onClose={onClose} onApplied={onApplied} /></QueryClientProvider>);
  return { ...view, onClose, onApplied };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-25T12:00:00.000Z'));
  vi.clearAllMocks();
  api.listCampaignClasses.mockResolvedValue({ classes: CLASSES, subclasses: [CHAMPION] });
  api.getCampaignClass.mockImplementation(async (_c: string, id: string) => detail(CLASSES.find((r) => r.id === id)!));
  api.listFeatureMappings.mockResolvedValue([]);
  api.listCampaignSpells.mockResolvedValue(SPELLS);
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
  api.getCharacter.mockImplementation(async () => ({ character: stored }));
  api.updateCharacter.mockImplementation(async (_id: string, body: { data: unknown }) => ({ character: { ...stored, data: body.data } }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ── The page's words. A look change may change these helpers, never the snapshots. ──
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const radio = (name: string, group?: string) => fireEvent.click((group ? within(screen.getByRole('radiogroup', { name: group })) : screen).getByRole('radio', { name }));
const ready = () => screen.findByRole('heading', { name: 'Class' });
const stepTitle = () => screen.getByRole('heading', { level: 2 }).textContent;
const nextButton = () => screen.getByRole('button', { name: /^Next/ });
async function nextUntil(title: string) {
  for (let i = 0; i < 12 && stepTitle() !== title; i++) {
    await vi.waitFor(() => expect(nextButton()).toBeEnabled());
    fireEvent.click(nextButton());
  }
  expect(stepTitle()).toBe(title);
}
const takeClass = async (name: string) => fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
const roll = () => click(/Roll d\d/);
const raiseRoll = (die: number, times: number) => { for (let i = 0; i < times; i++) click(`Raise d${die} rolled at the table`); };
const raiseLevels = () => screen.getAllByRole('button', { name: 'Raise level' }).forEach((b) => fireEvent.click(b));
const fromLibrary = async (...names: string[]) => {
  click(/Spell Library/);
  for (const name of names) fireEvent.click(await screen.findByRole('button', { name: `Add ${name}` }));
  click('Done');
};
const writeIn = (name: string, level: number) => {
  click('Write one in');
  fireEvent.change(screen.getByRole('textbox', { name: 'A spell of your own' }), { target: { value: name } });
  chooseOption(screen.getByRole('combobox', { name: 'Level' }), String(level));
  click('Add');
};
const takeBack = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Choose ${name}` }));
const finish = (level: number) => click(`Advance to level ${level}`);
const finishing = (level: number) => screen.queryByRole('button', { name: `Advance to level ${level}` });
// ──

const save = async (level: number) => {
  await nextUntil('Summary');
  finish(level);
  await vi.waitFor(() => expect(api.updateCharacter).toHaveBeenCalled());
  return (api.updateCharacter.mock.calls[api.updateCharacter.mock.calls.length - 1] as unknown as [string, { data: FifthEditionCharacterData; updatedAt: string }])[1];
};

describe('what the level-up saves', () => {
  it('a single class, average hit points', async () => {
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await ready();
    expect(await save(2)).toMatchSnapshot();
  });

  it('a new second class, hit points rolled here', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.6);
    open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await ready();
    await takeClass('Wizard');
    await nextUntil('Hit points');
    roll();
    await nextUntil('Spells');
    await fromLibrary('Magic Missile', 'Shield');
    expect(await save(2)).toMatchSnapshot();
  });

  it('a half caster, the roll typed in', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    open(character({ class: 'Paladin', classes: [{ name: 'Paladin', level: 1 }] }));
    await ready();
    await nextUntil('Hit points');
    roll();
    raiseRoll(10, 3);
    await nextUntil('Spells');
    await fromLibrary('Bless');
    writeIn('Lantern Ward', 1);
    expect(await save(2)).toMatchSnapshot();
  });

  it('a known spell replaced by another, offered from the class list only', async () => {
    const row = { name: 'Hex', level: 1, class: 'Warlock', prepared: false, ritual: false, concentration: true };
    open(character({ class: 'Warlock', level: 3, classes: [{ name: 'Warlock', level: 3, subclass: 'The Fiend' }], spellcasting: { class: 'Warlock', ability: 'Charisma', spells: [row] } as never }));
    await ready();
    await nextUntil('Spells');
    click('Choose the spell to give up');
    fireEvent.click(within(screen.getByRole('group', { name: 'The spell to give up' })).getByRole('button', { name: /^Hex/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add Misty Step' }));
    expect(screen.queryByRole('button', { name: 'Add Magic Missile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep Hex' }).closest('[data-row-item]')).toHaveTextContent('Hex → Misty Step');
    await nextUntil('Summary');
    expect(screen.getByText('Replaced spell')).toBeInTheDocument();
    const saved = await save(4);
    expect(saved.data.spellcasting!.spells!.map((x) => x.name)).toEqual(['Misty Step']);
  });

  it('a warlock', async () => {
    open(character({ class: 'Warlock', classes: [{ name: 'Warlock', level: 1, subclass: 'The Fiend' }] }));
    await ready();
    await nextUntil('Spells');
    await fromLibrary('Hex');
    expect(await save(2)).toMatchSnapshot();
  });

  it('a wizard copying spells, one taken back for another', async () => {
    open(character({
      class: 'Wizard', level: 2, classes: [{ name: 'Wizard', level: 2, subclass: 'School of Evocation' }],
      spellcasting: { class: 'Wizard', ability: 'Intelligence', spellSaveDC: 13, spellAttackBonus: 5, cantrips: [], slots: {} as never, spells: [{ name: 'Magic Missile', level: 1, prepared: true }] as never },
    }));
    await ready();
    await nextUntil('Spells');
    await fromLibrary('Shield');
    takeBack('Shield');
    await fromLibrary('Misty Step', 'Shield');
    expect(await save(3)).toMatchSnapshot();
  });

  it('a feat with a choice', async () => {
    const feat = { id: 'f1', name: 'Test Nerves', source: 'custom:test', gameSystem: 'FIFTH_EDITION', campaignId: null, updatedAt: '2026-01-01T00:00:00.000Z', description: 'Made-up feat text.', data: { abilityBonus: { value: 1, from: ['constitution', 'wisdom'] }, uses: { max: 2, recharge: 'long' } }, featureTexts: {} } as unknown as FeatRow;
    api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [feat] });
    api.listFeatureMappings.mockResolvedValue([{ kind: 'feat', owner: 'test nerves', name: 'test nerves', mapping: { grants: [{ what: 'skill', pick: { count: 1 } }] } }]);
    open(character({ level: 3, classes: [{ name: 'Fighter', level: 3, subclass: 'Champion' }] }));
    await ready();
    await vi.waitFor(() => expect(api.listFeatureMappings).toHaveBeenCalled());
    await nextUntil('Ability scores or feat');
    radio('A feat instead');
    click('Choose a feat');
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Nerves' }));
    chooseOption(screen.getByLabelText('Ability the feat raises'), 'wisdom');
    fireEvent.click(await screen.findByRole('button', { name: 'Stealth' }));
    expect(await save(4)).toMatchSnapshot();
  });

  it('a sheet with no class levels, split first', async () => {
    open(character({ class: 'Fighter / Wizard', level: 2, classes: undefined }));
    await screen.findByRole('heading', { name: 'Confirm the classes' });
    await vi.waitFor(() => expect(screen.getAllByRole('button', { name: 'Raise level' })).toHaveLength(2));
    raiseLevels();
    await nextUntil('Class');
    await takeClass('Fighter');
    expect(await save(3)).toMatchSnapshot();
  });

  it('two levels in a row, the second with its subclass', async () => {
    const first = open(character({ classes: [{ name: 'Fighter', level: 1 }] }));
    await ready();
    const { data } = await save(2);
    first.unmount();
    api.updateCharacter.mockClear();
    open({ ...character(), data } as unknown as Character);
    await ready();
    await vi.waitFor(() => expect(api.getCampaignClass).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Champion' }));
    expect(await save(3)).toMatchSnapshot();
  });
});

describe('the level-up when saving goes wrong or is left', () => {
  const fighter = () => character({ classes: [{ name: 'Fighter', level: 1 }] });

  it('says so when the save fails, keeps the choices and saves on the next press', async () => {
    api.updateCharacter.mockRejectedValueOnce(new Error('down'));
    const { onApplied } = open(fighter());
    await ready();
    await nextUntil('Summary');
    finish(2);
    expect(await screen.findByText('The level-up could not be saved. Try again.')).toBeInTheDocument();
    expect(onApplied).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(finishing(2)).toBeEnabled());
    finish(2);
    await vi.waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
  });

  it('saves once when Finish is pressed twice while the answer is late', async () => {
    let answer!: (v: unknown) => void;
    api.updateCharacter.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const { onApplied } = open(fighter());
    await ready();
    await nextUntil('Summary');
    const button = finishing(2)!;
    fireEvent.click(button);
    fireEvent.click(button);
    await vi.waitFor(() => expect(button).toBeDisabled());
    await vi.waitFor(() => expect(api.updateCharacter).toHaveBeenCalledTimes(1));
    answer({ character: stored });
    await vi.waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    expect(api.updateCharacter).toHaveBeenCalledTimes(1);
  });

  it('saves nothing when closed with choices made, and opens again at the start', async () => {
    const first = open(fighter());
    await ready();
    await nextUntil('Hit points');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(first.onClose).toHaveBeenCalledTimes(1);
    expect(api.updateCharacter).not.toHaveBeenCalled();
    first.unmount();
    open(fighter());
    expect(await ready()).toBeInTheDocument();
  });
});
