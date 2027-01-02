/**
 * Editing a token template changes only what was edited.
 *
 * The form tied a template's hit points to its Show HP Bar box, which decides
 * only whether players see the bar. With the box off it sent `hp: null`, so
 * renaming a goblin whose bar was hidden deleted its hit points, and a
 * template of another type lost its stat block the same way.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { waitForDialogFocus } from '@/test/dialogFocus';
import userEvent from '@testing-library/user-event';
import type { TokenTemplate } from '@/types';
import { TokenType, TokenDisposition } from '@/types';
import { chooseOption } from '@/test/select';
import TokenTemplateLibrary from '../TokenTemplateLibrary';

vi.mock('@/contexts/CampaignContext', () => ({
  useCampaign: () => ({ campaign: { id: 'campaign-1', gameSystem: 'FIFTH_EDITION' }, currentMap: null, viewedMap: null }),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ socket: null }) }));
vi.mock('@/hooks/queries', () => ({ useServerConfigQuery: () => ({ data: undefined }) }));

const api = vi.hoisted(() => ({
  listTokenTemplates: vi.fn(),
  listCampaigns: vi.fn(),
  updateTokenTemplate: vi.fn(),
  createTokenTemplate: vi.fn(),
  storedAssetSrc: (s: string) => s,
}));
vi.mock('@/services/api', () => ({ api, default: api }));

function template(overrides: Partial<TokenTemplate>): TokenTemplate {
  return {
    id: 'template-1', name: 'Goblin', imageUrl: null, type: TokenType.NPC, disposition: TokenDisposition.HOSTILE,
    displayMode: 'pog', size: { width: 1, height: 1 }, notes: null, hp: { current: 7, max: 7, temp: 0 },
    showHpBar: false, statBlock: null, sightRadius: null, campaignId: 'campaign-1', createdById: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function listReturns(t: TokenTemplate) {
  api.listTokenTemplates.mockResolvedValue({ templates: [t], total: 1, limit: 100, offset: 0 });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaigns.mockResolvedValue({ campaigns: [] });
  api.updateTokenTemplate.mockImplementation(async (_c: string, id: string, data: Partial<TokenTemplate>) => ({ ...template({}), id, ...data }));
  api.createTokenTemplate.mockImplementation(async (_c: string, data: Partial<TokenTemplate>) => ({ ...template({}), id: 'new', ...data }));
});

async function openEditor(t: TokenTemplate) {
  listReturns(t);
  render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
  await waitForDialogFocus();
  await userEvent.click(await screen.findByText(t.name));
  await userEvent.click(screen.getByRole('button', { name: `More for ${t.name}` }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
}

async function rename(to: string) {
  const name = screen.getByPlaceholderText('e.g. Treasure Chest');
  await userEvent.clear(name);
  await userEvent.type(name, to);
}

/** What the last update sent. */
async function sentUpdate(): Promise<Record<string, unknown>> {
  await waitFor(() => expect(api.updateTokenTemplate).toHaveBeenCalled());
  return api.updateTokenTemplate.mock.calls[0][2] as Record<string, unknown>;
}

describe('editing a token template', () => {
  it('keeps the hit points of a template whose HP bar is hidden', async () => {
    await openEditor(template({}));
    await rename('Hobgoblin');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const sent = await sentUpdate();
    expect(sent.name).toBe('Hobgoblin');
    expect(sent).not.toHaveProperty('hp');
    expect(sent).not.toHaveProperty('showHpBar');
  });

  it('does not heal a damaged template when something else is edited', async () => {
    await openEditor(template({ hp: { current: 3, max: 7, temp: 0 }, showHpBar: true }));
    await rename('Hurt Goblin');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await sentUpdate()).not.toHaveProperty('hp');
  });

  it('shows the hit points whether or not the bar is shown, and saves a change to them', async () => {
    await openEditor(template({}));
    const max = screen.getByLabelText('Max HP') as HTMLInputElement;
    expect(max.value).toBe('7');

    await userEvent.clear(max);
    await userEvent.type(max, '11');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const sent = await sentUpdate();
    expect(sent.hp).toEqual({ current: 11, max: 11, temp: 0 });
    expect(sent).not.toHaveProperty('showHpBar');
  });

  it('keeps the stat block of a template that is not an NPC', async () => {
    await openEditor(template({ name: 'Statue', type: TokenType.OBJECT, statBlock: { ac: 15, speed: '0 ft.' } as unknown as TokenTemplate['statBlock'] }));
    await rename('Old Statue');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await sentUpdate()).not.toHaveProperty('statBlock');
  });

  it('sends nothing when nothing was changed, and closes the form', async () => {
    await openEditor(template({}));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    expect(api.updateTokenTemplate).not.toHaveBeenCalled();
  });

  it('removes the hit points only when the box is emptied', async () => {
    await openEditor(template({}));
    await userEvent.clear(screen.getByLabelText('Max HP'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await sentUpdate()).hp).toBeNull();
  });
});

describe('the search row and filter of the token templates', () => {
  it('has New alone beside the search, and the same Type filter as the other tabs', async () => {
    listReturns(template({}));
    render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
    await screen.findByText('Goblin');
    expect(screen.getByRole('searchbox', { name: 'Search saved tokens' })).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')).filter((n) => n && /^(Sort|New|Import)/.test(n))).toEqual(['New saved token']);
    const type = screen.getByRole('combobox', { name: 'Token type' });
    expect(type.textContent).toBe('Type');
    chooseOption(type, 'npc');
    expect(type.textContent).toBe('NPCs');
  });
});

describe('creating a token template', () => {
  it('records hit points with the HP bar hidden from players', async () => {
    listReturns(template({}));
    render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
    await waitForDialogFocus();
    await userEvent.click(await screen.findByRole('button', { name: /New saved token/ }));

    await userEvent.type(screen.getByPlaceholderText('e.g. Treasure Chest'), 'Orc');
    await userEvent.type(screen.getByLabelText('Max HP'), '15');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(api.createTokenTemplate).toHaveBeenCalled());
    const sent = api.createTokenTemplate.mock.calls[0][1] as Record<string, unknown>;
    expect(sent.hp).toEqual({ current: 15, max: 15, temp: 0 });
    expect(sent.showHpBar).toBe(false);
  });
});

describe('the Token Templates panel as a dialog', () => {
  it('opens from the left, is announced by name, and Escape and its Close button close it', async () => {
    const onClose = vi.fn();
    listReturns(template({}));
    render(<TokenTemplateLibrary isOpen onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Saved tokens' });
    expect(dialog.className).toMatch(/\bleft-0\b/);
    await waitFor(() => expect(api.listTokenTemplates).toHaveBeenCalled());

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('a library of more saved tokens than the list asks for', () => {
  it('says that the first ones are shown, and nothing where all are', async () => {
    api.listTokenTemplates.mockResolvedValueOnce({ templates: [template({})], total: 130 });
    const { unmount } = render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
    expect(await screen.findByText('Showing the first 1 of 130. Search to narrow the list.')).toBeInTheDocument();
    unmount();
    listReturns(template({}));
    render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
    await waitFor(() => expect(screen.queryByText('Loading saved tokens.')).toBeNull());
    expect(screen.queryByText(/Showing the first/)).toBeNull();
  });
});

it("keeps the newest list when an older answer comes last", async () => {
  let late: (v: unknown) => void = () => {};
  api.listTokenTemplates.mockImplementation((_c: string, p?: { type?: string }) => (p?.type === 'npc'
    ? new Promise((done) => { late = done; })
    : Promise.resolve({ templates: [template({ id: p?.type ?? 'all', name: p?.type === 'object' ? 'Newest' : 'First' })], total: 1 })));
  render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
  await screen.findByText('First');
  const type = screen.getByRole('combobox', { name: 'Token type' });
  chooseOption(type, 'npc');
  await waitFor(() => expect((api.listTokenTemplates.mock.lastCall![1] as { type?: string }).type).toBe('npc'));
  chooseOption(type, 'object');
  expect(await screen.findByText('Newest')).toBeInTheDocument();
  await act(async () => late({ templates: [template({ id: 'stale', name: 'Stale' })], total: 1 }));
  expect(screen.queryByText('Stale')).toBeNull();
  expect(screen.getByText('Newest')).toBeInTheDocument();
});

it('offers the display mode Round, with what it does', async () => {
  listReturns(template({}));
  render(<TokenTemplateLibrary isOpen onClose={() => {}} />);
  await waitForDialogFocus();
  await userEvent.click(await screen.findByRole('button', { name: /New saved token/ }));
  expect(screen.getByText('Round')).toBeInTheDocument();
  expect(screen.getByText('Round cuts the picture to a circle with a ring.')).toBeInTheDocument();
  expect(screen.queryByText(/Pog/)).toBeNull();
});
