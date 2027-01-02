// Added for Mistwarden on 2027-01-01.
/**
 * "Edit character" of a 5E sheet: the creator's window over the sheet's own form. What nobody touched is neither changed nor sent,
 * what the window does not know is kept, every old section is reachable, and a level is gained and taken back by the windows that exist.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { EditHost } from '@/components/character-sheets/fifth-edition/editor/EditWindow';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import { AuthContext } from '@/contexts/AuthContext';
import { chooseOption } from '@/test/select';
import { useStandIns } from '@/utils/standIns';
import CharacterSheetEditorModal from '../CharacterSheetEditorModal';

const mocks = vi.hoisted(() => ({ showToast: vi.fn(), updateCharacter: vi.fn(), getHeldEntries: vi.fn() }));
vi.mock('@/hooks/queries', async (original) => ({ ...(await original<object>()), useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }) }));
vi.mock('@/services/api', () => {
  const api = {
    updateCharacter: mocks.updateCharacter,
    getHeldEntries: mocks.getHeldEntries,
    listCampaignClasses: async () => ({ classes: [], subclasses: [] }),
    listCampaignCharacterOptions: async () => ({ species: [], backgrounds: [{ id: 'b1', name: 'Acolyte', source: 'srd', campaignId: null, data: { skills: ['Insight', 'Religion'], tools: [], languages: [], languageChoices: 2, equipment: [], feature: 'Shelter of the Faithful' } }], feats: [] }),
  };
  return { api, default: api };
});

const ELF = { kind: 'race' as const, source: 'High Elf', what: 'Ability Score Increase', amount: 2 };
const plain = fifthEditionCharacter().data as FifthEditionCharacterData;
const WIZARD = {
  class: 'Wizard', level: 4, race: 'High Elf', classes: [{ name: 'Wizard', level: 4, subclass: 'School of Evocation' }],
  hitDice: [{ class: 'Wizard', die: 'd6', maximum: 4, remaining: 4 }], proficiencyBonus: 2,
  stats: { ...plain.stats, intelligence: { score: 17, modifier: 3 } }, scoreParts: { intelligence: { base: 15, bonuses: [ELF] } },
  levelUps: [{ className: 'Wizard', classLevel: 4, hpRoll: 4 }], notOfThisPage: { kept: true },
};
const SECTIONS = ['Character', 'Stats', 'Skills', 'Attacks', 'Spells', 'Inventory', 'Features', 'Story'];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getHeldEntries.mockResolvedValue({ classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] });
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: Character['data'] }) => ({ character: { ...fifthEditionCharacter(), data: body.data, updatedAt: 'v2' } }));
});

function open(over: Record<string, unknown> = WIZARD, as: { campaignId?: string | null; isDm?: boolean; standIn?: boolean; step?: string; levelUpOff?: EditHost['levelUpOff'] } = {}) {
  const onClose = vi.fn();
  const onLevelUp = vi.fn();
  const onUndoLevelUp = vi.fn();
  const onChange = vi.fn();
  const modal = <CharacterSheetEditorModal character={{ ...fifthEditionCharacter(over), campaignId: as.campaignId ?? null }} isDm={as.isDm} onClose={onClose} edit={as.standIn ? {} : { step: as.step, onLevelUp, onUndoLevelUp, onChange, levelUpOff: as.levelUpOff }} />;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={{ user: { id: 'friend' } } as ComponentProps<typeof AuthContext.Provider>['value']}>{modal}</AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { onClose, onLevelUp, onUndoLevelUp, onChange };
}
const window_ = () => screen.getByRole('dialog', { name: 'Edit character' });
const press = (name: string | RegExp) => fireEvent.click(within(window_()).getByRole('button', { name }));
const step = (name: string) => press(new RegExp(`^${name}`));
/** The name field of the background, there once the library is read. */
const background = () => screen.findByRole('textbox', { name: 'Name of the background' });
const sections = () => within(window_()).getByRole('combobox', { name: 'Sheet sections' });
const section = (name: string) => chooseOption(sections(), name);
const sent = () => mocks.updateCharacter.mock.calls[0][1].data as FifthEditionCharacterData & { notOfThisPage?: unknown };

describe('nothing changed', () => {
  it('sends nothing and asks nothing, whatever steps were looked at', async () => {
    const { onClose } = open();
    for (const name of ['Class', 'Background', 'Abilities', 'Name', 'All fields']) step(name);
    for (const name of SECTIONS) section(name);
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });

  it('closes without a question', () => {
    const { onClose } = open();
    press('Close');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the steps', () => {
  const steps = () => within(screen.getByRole('navigation', { name: 'Steps' })).getAllByRole('button').map((b) => b.textContent);

  it('start with the name, where the window opens', () => {
    open();
    expect(steps()).toEqual(['Name', 'Race', 'Class', 'Background', 'Abilities', 'All fields']);
    expect(screen.getByLabelText(/^Character Name/i)).toBeInTheDocument();
  });

  it('open on the class for an opener that is about it', async () => {
    open(WIZARD, { step: 'class' });
    expect(await screen.findByText(/Remove level takes back Wizard 4/)).toBeInTheDocument();
  });

  it.each([['Race', 'Name of the race'], ['Background', 'Name of the background']])('%s: its note leads to All fields', async (name, field) => {
    open();
    step(name);
    await screen.findByRole('textbox', { name: field });
    fireEvent.click(within(screen.getByText(/The name alone changes here/)).getByRole('button', { name: 'All fields' }));
    expect(sections()).toHaveTextContent('Character');
  });
});

describe('a change', () => {
  it('is saved with every other number and every field the window does not know as they were', async () => {
    open();
    step('Name');
    fireEvent.change(screen.getByLabelText(/^Character Name/i), { target: { value: 'Elowen' } });
    press('Save');
    await waitFor(() => expect(mocks.updateCharacter).toHaveBeenCalledTimes(1));
    const was = fifthEditionCharacter(WIZARD).data as FifthEditionCharacterData;
    expect(sent()).toMatchObject({ characterName: 'Elowen', stats: was.stats, scoreParts: was.scoreParts, hp: was.hp, classes: WIZARD.classes, levelUps: WIZARD.levelUps, notOfThisPage: { kept: true } });
  });

  it('asks before the window closes on it', async () => {
    const { onClose } = open();
    step('Background');
    fireEvent.change(await background(), { target: { value: 'Sailor' } });
    press('Close');
    expect(screen.getByText('Discard changes?')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('survives going to another step', async () => {
    open();
    step('Background');
    fireEvent.change(await background(), { target: { value: 'Sailor' } });
    step('Class');
    step('Background');
    expect(await background()).toHaveValue('Sailor');
  });
});

describe('leaving with a change', () => {
  const back = async () => { act(() => { window.history.back(); }); await act(() => new Promise((resolve) => setTimeout(resolve, 30))); };
  const reload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
  const answer = async (name: string) => { fireEvent.click(screen.getByRole('button', { name })); await act(() => new Promise((resolve) => setTimeout(resolve, 30))); };
  const rename = () => { step('Name'); fireEvent.change(screen.getByLabelText(/^Character Name/i), { target: { value: 'Elowen' } }); };
  // The window of the test before gives its history entry back a moment after it is gone.
  beforeEach(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); window.history.pushState({}, '', '/before'); window.history.pushState({}, '', '/sheet'); });

  it('asks as the page is reloaded or closed, only then', () => {
    open();
    expect(reload()).toBe(false);
    rename();
    expect(reload()).toBe(true);
  });

  it('asks at the browser\'s Back, stays on a no and leaves on a yes', async () => {
    const { onClose } = open();
    rename();
    await back();
    expect(screen.getByText('Discard changes?')).toBeInTheDocument();
    await answer('Keep editing');
    expect(window.location.pathname).toBe('/sheet');
    expect(screen.getByLabelText(/^Character Name/i)).toHaveValue('Elowen');
    expect(onClose).not.toHaveBeenCalled();
    await back();
    await answer('Discard');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/before');
  });

  it('stays on the page where the window alone is closed', async () => {
    const { onClose } = open();
    rename();
    press('Close');
    await answer('Discard');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/sheet');
  });

  it('does nothing at Escape or the browser\'s Back while a save runs', async () => {
    let stored: (value: unknown) => void = () => {};
    mocks.updateCharacter.mockReturnValue(new Promise((resolve) => { stored = resolve; }));
    const { onClose } = open();
    rename();
    press('Save');
    await waitFor(() => expect(mocks.updateCharacter).toHaveBeenCalled());
    fireEvent.keyDown(document, { key: 'Escape' });
    await back();
    expect(screen.queryByText('Discard changes?')).toBeNull();
    expect(window.location.pathname).toBe('/sheet');
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { stored({ character: fifthEditionCharacter(WIZARD) }); });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe('the abilities', () => {
  const made = { campaignId: 'c1' };
  const scores = () => { step('Abilities'); fireEvent.click(screen.getAllByRole('button', { name: /^Intelligence/ })[0]); };

  it('show a player in a campaign the bonuses, and let them change the base alone', async () => {
    open(WIZARD, made);
    scores();
    expect(screen.getAllByText('High Elf').length).toBeGreaterThan(1);
    for (const name of ['High Elf raise', 'Remove High Elf', 'Bonus with a custom source']) expect(screen.queryByRole('button', { name })).toBeNull();
    press('Base lower');
    press('Save');
    await waitFor(() => expect(mocks.updateCharacter).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ stats: { intelligence: { score: 16, modifier: 3 } }, scoreParts: { intelligence: { base: 14, bonuses: [ELF] } } });
  });

  it('let the DM correct a bonus', async () => {
    open(WIZARD, { ...made, isDm: true });
    scores();
    press('High Elf lower');
    press('Save');
    await waitFor(() => expect(mocks.updateCharacter).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ stats: { intelligence: { score: 16 } }, scoreParts: { intelligence: { base: 15, bonuses: [{ ...ELF, amount: 1, standard: 2 }] } } });
  });

  it('say so where the server left the bonuses as they were', async () => {
    mocks.updateCharacter.mockResolvedValue({ character: fifthEditionCharacter(WIZARD), scoreBonusesKept: ['intelligence'] });
    open(WIZARD, made);
    scores();
    press('Base lower');
    press('Save');
    await waitFor(() => expect(mocks.showToast).toHaveBeenCalledWith('Saved, but the bonuses to Intelligence stay as they were. Only your DM changes them.', 'warning'));
  });
});

describe('the old sections', () => {
  it.each(SECTIONS)('%s is under All fields', (name) => {
    open();
    step('All fields');
    section(name);
    expect(sections()).toHaveTextContent(name);
  });

  it('opens the one with a refused box, and saves nothing', async () => {
    open();
    step('All fields');
    fireEvent.change(screen.getByRole('textbox', { name: 'Class' }), { target: { value: '' } });
    section('Stats');
    step('Background');
    press('Save');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Class' })).toBeInvalid();
  });

  it('stays closed where the open step has the refused box itself', async () => {
    open();
    step('Race');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name of the race' }), { target: { value: '' } });
    press('Save');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Name of the race' })).toBeInvalid();
    expect(screen.queryByRole('combobox', { name: 'Sheet sections' })).toBeNull();
  });
});

describe('levels', () => {
  it('are gained and taken back by the sheet\'s own windows, after the changes are saved', async () => {
    const { onClose, onLevelUp, onUndoLevelUp } = open();
    step('Background');
    fireEvent.change(await background(), { target: { value: 'Sailor' } });
    step('Class');
    expect(await screen.findByText(/Remove level takes back Wizard 4/)).toBeInTheDocument();
    press('Level up');
    await waitFor(() => expect(onLevelUp).toHaveBeenCalledTimes(1));
    expect(sent().background).toBe('Sailor');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onUndoLevelUp).not.toHaveBeenCalled();
  });

  it('opens the undo without a save where nothing changed', async () => {
    const { onUndoLevelUp } = open();
    step('Class');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove level' }));
    await waitFor(() => expect(onUndoLevelUp).toHaveBeenCalledTimes(1));
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });
});

it('shows what the opened background gives, not what a name typed over it would', async () => {
  open();
  step('Background');
  expect(await screen.findAllByText('Shelter of the Faithful')).not.toHaveLength(0);
  fireEvent.change(await background(), { target: { value: 'Sailor' } });
  expect(screen.queryAllByText('Shelter of the Faithful')).not.toHaveLength(0);
  press(/^Back to Acolyte|^Background: back to/i);
  expect(await background()).toHaveValue('Acolyte');
});

it('shows each skill of the background with its symbol, and no row for what the library does not say', async () => {
  open();
  step('Background');
  expect((await screen.findAllByText('Insight')).some((word) => word.querySelector('svg'))).toBe(true);
  expect(screen.getByText('2 of your choice')).toBeInTheDocument();
  expect(screen.queryByText('Gold')).toBeNull();
  expect(screen.queryByText('—')).toBeNull();
});

it('tells a player of a DM only background the character has', async () => {
  mocks.getHeldEntries.mockResolvedValue({ classes: [], subclasses: [], species: [], feats: [], mappings: [], backgrounds: [{ id: 'b2', name: 'Harbour Clerk', source: 'srd', campaignId: null, data: { skills: ['History'], tools: [], languages: [], languageChoices: 0, equipment: [], feature: 'Ledger Access' } }] });
  open({ ...WIZARD, background: 'Harbour Clerk' });
  step('Background');
  expect(await screen.findAllByText('Ledger Access')).not.toHaveLength(0);
});

describe('the class and its level', () => {
  afterEach(() => useStandIns.setState({ held: {} }));

  it('opens the window for another class, and for another background once the changes are saved', async () => {
    const { onChange } = open();
    step('Class');
    fireEvent.click(await screen.findByRole('button', { name: 'Change class or subclass' }));
    expect(onChange).toHaveBeenLastCalledWith('class', 'Wizard');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    step('Background');
    fireEvent.change(await background(), { target: { value: 'Sailor' } });
    press('Change background');
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('background', undefined));
    expect(sent().background).toBe('Sailor');
  });

  it('shows a stand-in the button off, with the reason', async () => {
    useStandIns.setState({ held: { [fifthEditionCharacter().id]: { ownerId: 'owner', userId: 'friend', until: 'manual' } } });
    open(WIZARD, { standIn: true });
    step('Race');
    expect(await screen.findByRole('button', { name: 'Change race' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Change race' })).toHaveAccessibleDescription('Only the character\'s own player or the DM can change the race.');
    step('Class');
    expect(await screen.findByRole('button', { name: 'Change class or subclass' })).toBeDisabled();
  });

  it('changes an only class under its row on a phone, without opening it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 639px)', addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      open(WIZARD, { step: 'class' });
      expect(await screen.findAllByRole('button', { name: 'Change class or subclass' })).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: /^Wizard/ }));
      expect(screen.getAllByRole('button', { name: 'Change class or subclass' })).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('says where a class is changed while none is open', async () => {
    open({ ...WIZARD, class: 'Wizard 4 / Rogue 1', level: 5, classes: [{ name: 'Wizard', level: 4, subclass: 'School of Evocation' }, { name: 'Rogue', level: 1 }] }, { step: 'class' });
    const wizard = await screen.findByRole('button', { name: /^Wizard 4/ });
    const hint = 'Open a class to change it or level it up.';
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.click(wizard);
    expect(await screen.findByText(hint)).toBeInTheDocument();
  });

  it('are said to a stand-in to be someone else\'s to change', async () => {
    useStandIns.setState({ held: { [fifthEditionCharacter().id]: { ownerId: 'owner', userId: 'friend', until: 'manual' } } });
    open(WIZARD, { standIn: true });
    step('Class');
    expect(await screen.findByText('Only the character\'s own player or the DM can change the class and the level.')).toBeInTheDocument();
    expect(screen.queryByText(/open the sheet|by hand/)).toBeNull();
  });

  it('count the experience typed here', async () => {
    open({ ...WIZARD, experiencePoints: 0 }, { campaignId: 'c1', levelUpOff: (sheet) => ((sheet.experiencePoints ?? 0) >= 6500 ? undefined : 'Needs 6500 XP') });
    step('Class');
    expect(await within(window_()).findByRole('button', { name: 'Level up' })).toBeDisabled();
    step('Name');
    fireEvent.change(screen.getByLabelText(/^Experience/i), { target: { value: '6500' } });
    step('Class');
    expect(within(window_()).getByRole('button', { name: 'Level up' })).toBeEnabled();
    expect(screen.queryByText(/Level up is off/)).toBeNull();
  });

  it('lead to where they are written by hand, and say what is saved first only with a change', async () => {
    open();
    step('Class');
    expect(await screen.findByText(/Remove level takes back Wizard 4, the last level gained\./)).toBeInTheDocument();
    expect(screen.queryByText(/save your changes first/)).toBeNull();
    fireEvent.click(within(screen.getByText(/can be written by hand in/)).getByRole('button', { name: 'All fields' }));
    fireEvent.change(screen.getByLabelText(/^Character Name/i), { target: { value: 'Elowen' } });
    step('Class');
    expect(screen.getByText('These buttons save your changes first.')).toBeInTheDocument();
  });
});
