// Added for Mistwarden on 2026-12-26.
/** The Rules tab's house rules: the rows, the window and what each change sends. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EventPrompt } from '@/types/eventPrompts';

const api = vi.hoisted(() => ({ getEventPrompts: vi.fn(), putEventPrompts: vi.fn(), listCampaignTables: vi.fn() }));
vi.mock('@/services/api', () => ({ default: api, api }));
const role = vi.hoisted(() => ({ now: 'GM' }));
vi.mock('@/contexts/CampaignContext', () => ({ useCampaign: () => ({ campaign: { id: 'c1' }, userRole: role.now }) }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

import EventPrompts from '../EventPrompts';

const WOUND: EventPrompt = { id: 'p1', label: 'Lingering wound', when: 'half', who: 'characters', save: { ability: 'con', dc: 12 }, tableId: 't1', note: 'Roll it openly', on: true };
const MORALE: EventPrompt = { id: 'p2', label: 'Morale', when: 'bigHit', amount: 15, who: 'creatures', on: false };
const refusal = (message: string) => ({ response: { status: 400, data: { message } } });

const show = (saves = true) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><EventPrompts saves={saves} /></QueryClientProvider>);
const pick = async (field: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

beforeEach(() => {
  vi.clearAllMocks();
  role.now = 'GM';
  api.getEventPrompts.mockResolvedValue([WOUND, MORALE]);
  api.putEventPrompts.mockImplementation(async (_id: string, list: EventPrompt[]) => list.map((p, i) => ({ ...p, id: p.id ?? `new${i}` })));
  api.listCampaignTables.mockResolvedValue([{ id: 't1', name: 'Wounds' }]);
});

it.each(['PLAYER', 'SPECTATOR'])('is absent for a %s, and asks the server nothing', (who) => {
  role.now = who;
  const { container } = show();
  expect(container).toBeEmptyDOMElement();
  expect(api.getEventPrompts).not.toHaveBeenCalled();
});

describe('the rows', () => {
  it('say when a rule fires, for whom and what its card asks', async () => {
    show();
    const wound = await screen.findByRole('button', { name: 'Edit Lingering wound' });
    expect(wound).toHaveAccessibleDescription(/Half hit points.*Characters.*DC 12.*CON.*Table.*Note/);
    expect(screen.getByRole('button', { name: 'Edit Morale' })).toHaveAccessibleDescription(/15 damage or more.*Creatures/);
    expect(screen.getByRole('switch', { name: 'Lingering wound' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Morale' })).not.toBeChecked();
  });

  it('switch one by sending the whole list with its ids, and show what the server answers', async () => {
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Morale' }));
    expect(api.putEventPrompts).toHaveBeenCalledWith('c1', [WOUND, { ...MORALE, on: true }]);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Morale' })).toBeChecked());
  });

  it('leave the switch as it was where the server refuses, with its message', async () => {
    api.putEventPrompts.mockRejectedValue(refusal('An event prompt names a table that is not one of this campaign'));
    show();
    await userEvent.click(await screen.findByRole('switch', { name: 'Morale' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('An event prompt names a table that is not one of this campaign', 'error'));
    expect(screen.getByRole('switch', { name: 'Morale' })).not.toBeChecked();
  });

  it('take no eleventh rule', async () => {
    api.getEventPrompts.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ ...MORALE, id: `p${i}`, label: `Rule ${i}` })));
    show();
    expect(await screen.findByRole('button', { name: 'Add house rule' })).toBeDisabled();
    expect(screen.getByText('10 rules are the most.')).toBeInTheDocument();
  });

  it('offer another try where the list cannot be read, and no way to overwrite it', async () => {
    api.getEventPrompts.mockRejectedValueOnce(refusal('No answer.'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('No answer.');
    expect(screen.queryByRole('button', { name: 'Add house rule' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Morale')).toBeInTheDocument();
  });
});

describe('the window', () => {
  it('adds a rule, with the fields that depend on others only then', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Add house rule' }));
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(screen.queryByLabelText(/Least damage/)).toBeNull();
    expect(screen.queryByLabelText('DC')).toBeNull();
    await userEvent.type(screen.getByLabelText(/Name/), 'Shaken');
    await pick('When', 'A large hit');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Least damage/), '20');
    await userEvent.click(screen.getByRole('radio', { name: 'Creatures' }));
    await pick('Saving throw', 'Wisdom');
    await userEvent.type(screen.getByLabelText('DC'), '10');
    await pick('Random table', 'Wounds');
    await userEvent.click(save);
    expect(api.putEventPrompts).toHaveBeenCalledWith('c1', [WOUND, MORALE, { label: 'Shaken', when: 'bigHit', amount: 20, who: 'creatures', save: { ability: 'wis', dc: 10 }, tableId: 't1', on: true }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Shaken')).toBeInTheDocument();
  });

  it('edits one in its place, and drops the amount once it no longer asks for one', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morale' }));
    await pick('When', 'Critical hit');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.putEventPrompts).toHaveBeenCalledWith('c1', [WOUND, { id: 'p2', label: 'Morale', when: 'critical', who: 'creatures', on: false }]);
  });

  it('refuses a number out of range before it is sent', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morale' }));
    await userEvent.clear(screen.getByLabelText(/Least damage/));
    await userEvent.type(screen.getByLabelText(/Least damage/), '0');
    expect(screen.getByRole('alert')).toHaveTextContent('A whole number from 1 to 9999.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps what was typed where the server refuses, with its message', async () => {
    api.putEventPrompts.mockRejectedValue(refusal('A campaign holds at most 10 event prompts'));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morale' }));
    await userEvent.type(screen.getByLabelText('Note'), 'Flee');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A campaign holds at most 10 event prompts');
    expect(screen.getByLabelText('Note')).toHaveValue('Flee');
  });

  it('asks before typed text is thrown away, and closes at once where nothing changed', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Morale' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Edit Morale' }));
    // The window takes the focus a moment after it opens.
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
    await userEvent.type(screen.getByLabelText('Note'), 'Flee');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const question = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    await userEvent.click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Note')).toHaveValue('Flee');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Discard your changes?' })).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.putEventPrompts).not.toHaveBeenCalled();
  });

  it('removes one once confirmed', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Lingering wound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Remove this house rule?' })).getByRole('button', { name: 'Remove' }));
    expect(api.putEventPrompts).toHaveBeenCalledWith('c1', [MORALE]);
    await waitFor(() => expect(screen.queryByText('Lingering wound')).toBeNull());
  });

  it('offers no saving throw in a system without them, and no table where there is none', async () => {
    api.listCampaignTables.mockResolvedValue([]);
    show(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Add house rule' }));
    expect(screen.queryByRole('combobox', { name: 'Saving throw' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Random table' })).toBeNull();
  });
});
