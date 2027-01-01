// Added for Mistwarden on 2027-01-01.
/**
 * "Edit character" of a 5E sheet: the creator's window over the sheet's own form. What nobody touched is neither changed nor sent,
 * what the window does not know is kept, every old section is reachable, and a level is gained and taken back by the windows that exist.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { fifthEditionCharacter } from '@/components/character-sheets/fifth-edition/__tests__/fifthEditionFixture';
import CharacterSheetEditorModal from '../CharacterSheetEditorModal';

const mocks = vi.hoisted(() => ({ showToast: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/hooks/queries', async (original) => ({ ...(await original<object>()), useServerConfigQuery: () => ({ data: undefined }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: mocks.showToast }) }));
vi.mock('@/services/api', () => {
  const api = {
    updateCharacter: mocks.updateCharacter,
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
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: Character['data'] }) => ({ character: { ...fifthEditionCharacter(), data: body.data, updatedAt: 'v2' } }));
});

function open(over: Record<string, unknown> = WIZARD, as: { campaignId?: string | null; isDm?: boolean } = {}) {
  const onClose = vi.fn();
  const onLevelUp = vi.fn();
  const onUndoLevelUp = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CharacterSheetEditorModal character={{ ...fifthEditionCharacter(over), campaignId: as.campaignId ?? null }} isDm={as.isDm} onClose={onClose} edit={{ onLevelUp, onUndoLevelUp }} />
    </QueryClientProvider>,
  );
  return { onClose, onLevelUp, onUndoLevelUp };
}
const window_ = () => screen.getByRole('dialog', { name: 'Edit character' });
const press = (name: string | RegExp) => fireEvent.click(within(window_()).getByRole('button', { name }));
const step = (name: string) => press(new RegExp(`^${name}`));
/** The name field of the background, there once the library is read. */
const background = () => screen.findByRole('textbox', { name: 'Name of the background' });
const section = (name: string) => fireEvent.click(within(window_()).getByRole('radio', { name }));
const sent = () => mocks.updateCharacter.mock.calls[0][1].data as FifthEditionCharacterData & { notOfThisPage?: unknown };

describe('nothing changed', () => {
  it('sends nothing and asks nothing, whatever steps were looked at', async () => {
    const { onClose } = open();
    for (const name of ['Class', 'Background', 'Abilities', 'Details', 'All fields']) step(name);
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

describe('a change', () => {
  it('is saved with every other number and every field the window does not know as they were', async () => {
    open();
    step('Details');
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
    expect(within(window_()).getByRole('radio', { name })).toBeChecked();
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
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name of the race' }), { target: { value: '' } });
    press('Save');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Name of the race' })).toBeInvalid();
    expect(screen.queryByRole('radio', { name: 'Stats' })).toBeNull();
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
