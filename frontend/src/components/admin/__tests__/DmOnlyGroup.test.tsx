// Added for Mistwarden on 2027-01-01.
/** Administration › Library › DM only: a switch for each book, the entries that differ from theirs, and any other by a search. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LibrarySource } from '@/types/librarySources';
import DmOnlyGroup from '../DmOnlyGroup';

const api = vi.hoisted(() => ({ listAdminLibraryEntries: vi.fn(), setLibraryEntryDmOnly: vi.fn(), updateAdminLibrarySource: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));
const showToast = vi.fn();
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

const counts = { creatures: 0, spells: 1, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 0 };
const book = (tag: string, name: string, dmOnly?: boolean): LibrarySource => ({ tag, name, edition: '2014', builtIn: false, importedAt: '2026-12-01T00:00:00Z', counts, ...(dmOnly && { dmOnly }) });
const SOURCES = [book('custom:abc', 'The Amber Codex'), book('custom:zed', 'Zed Almanac', true)];
const open = { kind: 'spells', id: 'e1', name: 'Harbour Light', source: 'custom:zed', dmOnly: false, ownMark: true };
const found = { kind: 'items', id: 'e2', name: 'Bell of the Deep', source: 'custom:zed', dmOnly: true, ownMark: false };
const onChanged = vi.fn();
const onBook = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  api.listAdminLibraryEntries.mockImplementation(async (search: string) => ({ entries: search ? [found] : [open], more: false }));
  api.setLibraryEntryDmOnly.mockResolvedValue({});
  api.updateAdminLibrarySource.mockResolvedValue({ dmOnly: true });
  render(<QueryClientProvider client={new QueryClient()}><DmOnlyGroup everyoneCreates sources={SOURCES} onBook={onBook} onChanged={onChanged} /></QueryClientProvider>);
});

const sw = (name: string) => screen.findByRole('switch', { name: `${name}: DM only` });

describe('DM only', () => {
  it('has a switch for each book, and the entries that differ from theirs', async () => {
    expect(await sw('The Amber Codex')).not.toBeChecked();
    expect(await sw('Zed Almanac')).toBeChecked();
    expect(await sw('Harbour Light')).not.toBeChecked();
    expect((await sw('Harbour Light')).closest('.row')).toHaveTextContent('Players may see it');
  });

  it('says that whoever creates a campaign sees them, while everyone may create one', async () => {
    const line = 'Anyone who creates a campaign is its DM and sees these entries.';
    expect(screen.getByText(line)).toBeInTheDocument();
    cleanup();
    render(<QueryClientProvider client={new QueryClient()}><DmOnlyGroup everyoneCreates={false} sources={SOURCES} onBook={onBook} onChanged={onChanged} /></QueryClientProvider>);
    expect(screen.queryByText(line)).toBeNull();
  });

  it('marks a book, says so and has the library read again', async () => {
    await userEvent.click(await sw('The Amber Codex'));
    expect(api.updateAdminLibrarySource).toHaveBeenCalledWith('custom:abc', { dmOnly: true });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(onBook).toHaveBeenCalledWith('custom:abc', true);
    expect(showToast).toHaveBeenCalledWith('The Amber Codex is DM only now.', 'success');
  });

  it('finds an entry by its name and takes it out of its book\'s mark', async () => {
    await userEvent.type(screen.getByLabelText('Search entries'), 'bell');
    await userEvent.click(await sw('Bell of the Deep'));
    expect(api.listAdminLibraryEntries).toHaveBeenLastCalledWith('bell');
    expect(api.setLibraryEntryDmOnly).toHaveBeenCalledWith('items', 'e2', false);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Players may see Bell of the Deep now.', 'success'));
  });

  it('moves an entry\'s switch with the server\'s answer, while the list is still read again', async () => {
    await userEvent.type(screen.getByLabelText('Search entries'), 'bell');
    const mark = await sw('Bell of the Deep');
    api.listAdminLibraryEntries.mockReturnValue(new Promise(() => {}));
    api.setLibraryEntryDmOnly.mockResolvedValue({ ...found, dmOnly: false, ownMark: true });
    await userEvent.click(mark);
    await waitFor(() => expect(mark).not.toBeChecked());
    expect(mark).toBeEnabled();
    expect(screen.getByLabelText('Search entries')).toHaveValue('bell');
  });

  it('says what went wrong, and changes nothing', async () => {
    api.updateAdminLibrarySource.mockRejectedValue(new Error('x'));
    await userEvent.click(await sw('Zed Almanac'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error'));
    expect(onChanged).not.toHaveBeenCalled();
    expect(within((await sw('Zed Almanac')).closest('.row') as HTMLElement).getByText('DM only')).toBeInTheDocument();
  });
});
