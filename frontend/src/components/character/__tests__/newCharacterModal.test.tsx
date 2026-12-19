/**
 * Create New Character.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { chooseOption, optionLabels } from '@/test/select';
import NewCharacterModal from '../NewCharacterModal';
import { SHEET_NAME_MAX } from '@/constants/sheetLimits';
import { GameSystem } from '@/types';

const listCampaigns = vi.fn();
const getStarterSheet = vi.fn();
const createCharacter = vi.fn();
const createCharacterTemplate = vi.fn();

vi.mock('@/services/api', () => {
  const api = {
    listCampaigns: () => listCampaigns(),
    getStarterSheet: (system: string, template: string) => getStarterSheet(system, template),
    createCharacter: (body: unknown) => createCharacter(body),
    createCharacterTemplate: (body: unknown) => createCharacterTemplate(body),
  };
  return { default: api, api };
});

beforeEach(() => {
  listCampaigns.mockReset().mockResolvedValue({ campaigns: [] });
  getStarterSheet.mockReset().mockResolvedValue({ name: 'Blank', description: '', gameSystem: null, data: { sections: [] } });
  createCharacter.mockReset().mockImplementation((body: { name: string; gameSystem?: string }) =>
    Promise.resolve({ message: 'ok', character: { id: 'char-1', userId: 'user-1', campaignId: null, gameSystem: body.gameSystem ?? null, name: body.name, data: { sections: [] } } })
  );
  createCharacterTemplate.mockReset().mockResolvedValue({ id: 'tpl-1' });
});

const show = () => render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
const typeName = (name: string) => fireEvent.change(screen.getByLabelText(/Character Name/), { target: { value: name } });

describe('the character name', () => {
  it('takes as many characters as the server does', async () => {
    show();
    const name = 'A'.repeat(SHEET_NAME_MAX);
    typeName(name);
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(createCharacter).toHaveBeenCalledWith(expect.objectContaining({ name })));
  });

  it('stops at that many', () => {
    show();
    expect(screen.getByLabelText(/Character Name/)).toHaveAttribute('maxLength', String(SHEET_NAME_MAX));
  });
});

describe('the game system', () => {
  it('goes back to Flexible when a campaign without one is chosen after one with one', async () => {
    listCampaigns.mockResolvedValue({
      campaigns: [
        { id: 'camp-lantern', name: 'Lantern Road', gameSystem: 'FIFTH_EDITION' },
        { id: 'camp-flex', name: 'Freeform', gameSystem: null },
      ],
    });
    show();
    const campaignBox = screen.getByLabelText(/^Campaign/);
    await waitFor(() => expect(optionLabels(screen.getByLabelText(/^Campaign/)).some((l) => /Freeform/.test(l))).toBe(true));
    const systemBox = screen.getByLabelText(/^Game System/);

    chooseOption(campaignBox, 'camp-lantern');
    await waitFor(() => expect(systemBox).toHaveValue('FIFTH_EDITION'));
    fireEvent.click(screen.getByRole('radio', { name: /Level 1 Fighter/ }));

    chooseOption(campaignBox, 'camp-flex');
    await waitFor(() => expect(systemBox).toHaveValue(''));

    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(createCharacter).toHaveBeenCalled());
    expect(getStarterSheet).toHaveBeenCalledWith('null', 'blank');
    expect(createCharacter.mock.calls[0][0]).toMatchObject({ campaignId: 'camp-flex', gameSystem: undefined });
  });

  // A Flexible campaign takes only Flexible characters, so the system is
  // held there as a campaign's own system is.
  it('cannot be changed once a Flexible campaign is chosen', async () => {
    listCampaigns.mockResolvedValue({ campaigns: [{ id: 'camp-flex', name: 'Freeform', gameSystem: null }] });
    show();
    await waitFor(() => expect(optionLabels(screen.getByLabelText(/^Campaign/)).some((l) => /Freeform/.test(l))).toBe(true));
    chooseOption(screen.getByLabelText(/^Campaign/), 'camp-flex');
    await waitFor(() => expect(screen.getByLabelText(/^Game System/)).toBeDisabled());
  });
});

// A campaign stored with a system this build does not have, such as the
// value of one CozyVTT no longer supports, is played as one with none.
describe('a campaign of a system this build does not have', () => {
  it('chooses Flexible, held, and creates a Flexible character in it', async () => {
    listCampaigns.mockResolvedValue({ campaigns: [{ id: 'camp-old', name: 'Old Campaign', gameSystem: 'SOMETHING_ELSE' }] });
    show();
    await waitFor(() => expect(optionLabels(screen.getByLabelText(/^Campaign/)).some((l) => /Old Campaign/.test(l))).toBe(true));
    chooseOption(screen.getByLabelText(/^Campaign/), 'camp-old');
    await waitFor(() => expect(screen.getByLabelText(/^Game System/)).toBeDisabled());

    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(createCharacter).toHaveBeenCalled());
    expect(getStarterSheet).toHaveBeenCalledWith('null', 'blank');
    expect(createCharacter.mock.calls[0][0]).toMatchObject({ campaignId: 'camp-old', gameSystem: undefined });
  });
});

// The ready-made Horror d100 character is a detective, a profession of the
// open d100 rules; the server still serves it as `privateinvestigator`.
describe('the Horror d100 starting sheets', () => {
  it('offer the private detective example, asked for by its old name', async () => {
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} preselectedGameSystem={GameSystem.HORROR_D100} />);
    expect(screen.queryByText(/Investigator/)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Private Detective \(Example\)/ }));
    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(getStarterSheet).toHaveBeenCalledWith(GameSystem.HORROR_D100, 'privateinvestigator'));
  });
});

// Each system's first starting sheet is its blank one, chosen as the dialog
// opens, and Create asks the server for it by the name blank.
describe('the Blank Character Sheet', () => {
  it.each([
    ['5E', GameSystem.FIFTH_EDITION],
    ['Fantasy d20', GameSystem.FANTASY_D20],
    ['Horror d100', GameSystem.HORROR_D100],
  ])('is offered first and chosen for %s, and Create makes the character from it', async (_name, system) => {
    getStarterSheet.mockResolvedValue({ name: 'Blank', description: '', gameSystem: system, data: { from: 'the blank sheet' } });
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} preselectedGameSystem={system} />);
    const [first, example] = screen.getAllByRole('radio');
    expect(first).toHaveAccessibleName(/^Blank Character Sheet/);
    expect(first).toBeChecked();

    // Chosen again after the example, it is the one used.
    fireEvent.click(example);
    fireEvent.click(screen.getByRole('radio', { name: /Blank Character Sheet/ }));
    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));

    await waitFor(() => expect(createCharacter).toHaveBeenCalled());
    expect(getStarterSheet).toHaveBeenCalledTimes(1);
    expect(getStarterSheet).toHaveBeenCalledWith(system, 'blank');
    expect(createCharacter.mock.calls[0][0]).toMatchObject({ name: 'Aldra', gameSystem: system, data: { from: 'the blank sheet' } });
  });
});

describe('the note under the form', () => {
  it('says what happens after Create, which opens no editor', () => {
    show();
    expect(screen.queryByText(/redirected/)).toBeNull();
    expect(screen.getByText(/appears in your list/)).toHaveTextContent(/Choose Edit Character from its card's menu/);
  });
});

describe('Create & Publish as Template', () => {
  it('publishes nothing on a later Create Character after a failed create', async () => {
    createCharacter.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Database unavailable' } } });
    show();
    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create & Publish as Template/ }));
    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(createCharacter).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText('Database unavailable')).toBeNull());
    expect(createCharacterTemplate).not.toHaveBeenCalled();
  });

  it('publishes the sheet as the character was stored', async () => {
    const stored = { sections: [{ id: 'sec-1', title: 'Notes', type: 'text', content: '' }], characterName: 'Aldra' };
    createCharacter.mockImplementationOnce((body: { name: string }) =>
      Promise.resolve({ message: 'ok', character: { id: 'char-1', userId: 'user-1', campaignId: null, gameSystem: null, name: body.name, data: stored } })
    );
    show();
    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create & Publish as Template/ }));

    await waitFor(() => expect(createCharacterTemplate).toHaveBeenCalled());
    expect(createCharacterTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Aldra', gameSystem: null, data: stored }));
  });

  // The failure was set as the dialog's error and the dialog then closed, so
  // nobody saw it until the dialog was next opened, where it greeted a new
  // character. The page now hears of it with the character, and says so.
  it('tells the page the template failed, and leaves no error for the next opening', async () => {
    createCharacterTemplate.mockRejectedValueOnce({ response: { status: 409, data: { message: 'A template with this name already exists' } } });
    const onSuccess = vi.fn();
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={onSuccess} />);
    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create & Publish as Template/ }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'char-1', name: 'Aldra' }),
      { templateFailed: true, reason: 'A template with this name already exists' },
    );
    expect(screen.queryByText(/publishing it as a template failed/)).toBeNull();
    expect(screen.queryByText('A template with this name already exists')).toBeNull();
  });

  it('tells the page nothing failed when the template is published', async () => {
    const onSuccess = vi.fn();
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={onSuccess} />);
    typeName('Aldra');
    fireEvent.click(screen.getByRole('button', { name: /Create & Publish as Template/ }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess.mock.calls[0][1]).toBeUndefined();
  });
});

// Enter in the name field makes the browser click the form's default button: the first submit button of the form,
// the footer's too, since they belong to it by form=. jsdom has no implicit submission, so do what the browser does.
const pressEnter = () => {
  const form = screen.getByLabelText(/Character Name/).closest('form') as HTMLFormElement;
  const submit = Array.from(form.elements).find((el) => el instanceof HTMLButtonElement && el.type === 'submit') as HTMLButtonElement;
  if (!submit.disabled) fireEvent.click(submit);
};

describe('Enter in the name field', () => {
  it('creates the character and publishes nothing', async () => {
    show();
    typeName('Aldra');
    pressEnter();
    await waitFor(() => expect(createCharacter).toHaveBeenCalledTimes(1));
    expect(createCharacterTemplate).not.toHaveBeenCalled();
  });

  it('publishes nothing after a publish click that the form blocked', async () => {
    show();
    typeName('Aldra');
    // The browser's own check stops the submit before it fires: requestSubmit returns without a submit event.
    const field = screen.getByLabelText(/Character Name/) as HTMLInputElement;
    field.setCustomValidity('blocked');
    fireEvent.click(screen.getByRole('button', { name: /Create & Publish as Template/ }));
    expect(createCharacter).not.toHaveBeenCalled();
    field.setCustomValidity('');
    pressEnter();
    await waitFor(() => expect(createCharacter).toHaveBeenCalledTimes(1));
    expect(createCharacterTemplate).not.toHaveBeenCalled();
  });
});

describe('the publish button', () => {
  it('is a plain button, after Create Character, and publishes once', async () => {
    show();
    const buttons = screen.getAllByRole('button');
    const create = screen.getByRole('button', { name: /Create Character/ });
    const publish = screen.getByRole('button', { name: /Create & Publish as Template/ });
    expect(publish).toHaveAttribute('type', 'button');
    expect(buttons.indexOf(publish)).toBeGreaterThan(buttons.indexOf(create));
    typeName('Aldra');
    fireEvent.click(publish);
    await waitFor(() => expect(createCharacterTemplate).toHaveBeenCalledTimes(1));
    expect(createCharacter).toHaveBeenCalledTimes(1);
  });
});

describe('the grouped variant (round 13)', () => {
  it('puts the same fields under sub-headers and still creates the character', async () => {
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} grouped preselectedGameSystem={GameSystem.FIFTH_EDITION} />);
    for (const head of ['Basics', 'Campaign and system', 'Template']) expect(screen.getByRole('heading', { name: head })).toBeInTheDocument();
    typeName('Aria');
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(createCharacter).toHaveBeenCalledWith(expect.objectContaining({ name: 'Aria' })));
  });

  it('names the second group after the fields it holds', () => {
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} grouped campaign={{ id: 'c1', name: 'Lantern', gameSystem: GameSystem.FIFTH_EDITION } as never} />);
    expect(screen.getByRole('heading', { name: 'System' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Campaign and system' })).toBeNull();
  });
});

describe('the framed variant (round 13c)', () => {
  it('puts each group in one card with the same fields and still creates the character', async () => {
    render(<NewCharacterModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} framed preselectedGameSystem={GameSystem.FIFTH_EDITION} />);
    for (const head of ['Basics', 'Campaign and system', 'Template']) {
      const card = screen.getByRole('heading', { name: head }).closest('.rounded-xl');
      expect(card).not.toBeNull();
      expect(card?.classList.contains('border')).toBe(true);
    }
    typeName('Aria');
    fireEvent.click(screen.getByRole('button', { name: /Create Character/ }));
    await waitFor(() => expect(createCharacter).toHaveBeenCalledWith(expect.objectContaining({ name: 'Aria' })));
  });
});
