/**
 * Administration › Library: the books in order with their counts, as a row
 * each below 1024 px, Delete with its confirmation, a class's, species' and feat's icon,
 * who reads the imported texts, and Import book's dry run.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AdminLibrary, LibrarySource } from '@/types/librarySources';
import AdminLibraryTab from '../AdminLibraryTab';
import { afterDuplicates, sortSources, totalCounts } from '../adminLibrary';

const api = vi.hoisted(() => ({
  getAdminLibrary: vi.fn(),
  listCampaignClasses: vi.fn(),
  setAdminShownVersion: vi.fn(async () => undefined),
  updateAdminLibrarySource: vi.fn(),
  deleteAdminLibrarySource: vi.fn(),
  setClassIcon: vi.fn(),
  listCampaignCharacterOptions: vi.fn(),
  setOptionIcon: vi.fn(),
  importCreatureMarkdown: vi.fn(),
  importSpellMarkdown: vi.fn(),
  importItemMarkdown: vi.fn(),
  importOptionMarkdown: vi.fn(),
  getEncounterTable: vi.fn(async () => ({ table: null, updatedAt: null })),
  listAdminFeatureMappings: vi.fn(async () => []),
}));
vi.mock('@/services/api', () => ({ api, default: api }));
const adminService = vi.hoisted(() => ({ getSettings: vi.fn(), updateSettings: vi.fn() }));
vi.mock('@/services/admin.service', () => ({ adminService }));
const showToast = vi.fn();
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));

const ZERO = { creatures: 0, spells: 0, items: 0, classes: 0, subclasses: 0, species: 0, backgrounds: 0, feats: 0 };
const source = (tag: string, name: string | null, counts: Partial<typeof ZERO>, builtIn = false): LibrarySource => ({
  tag, name, edition: '2014', builtIn, importedAt: '2026-11-28T12:00:00Z', counts: { ...ZERO, ...counts },
});
const LIBRARY: AdminLibrary = {
  sources: [
    source('custom:zed', 'Zed Almanac', { creatures: 4 }),
    source('custom:abc', 'The Amber Codex', { classes: 1, feats: 2 }),
    source('srd', null, { classes: 2, species: 1 }, true),
    source('custom:mid', null, { spells: 3 }),
  ],
  duplicates: [{ kind: 'classes', name: 'Wizard', sources: ['custom:abc', 'srd'], shown: ['custom:abc'] }],
};
const CLASSES = {
  classes: [
    { id: 'c2', name: 'Wizard', source: 'custom:abc', icon: null },
    { id: 'c1', name: 'Fighter', source: 'srd', icon: null },
  ],
  subclasses: [{ id: 's1', name: 'Champion', className: 'Fighter', source: 'srd' }],
};

let width = 1440;
beforeEach(() => {
  vi.clearAllMocks();
  // The dates below are written without their year, which holds within 2026.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
  width = 1440;
  vi.stubGlobal('matchMedia', (query: string) => ({
    // The compact layout's "(width < 64rem)", and "(min-width: 640px)".
    matches: query.includes('64rem') ? width < 1024 : Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity) <= width,
    addEventListener: () => {}, removeEventListener: () => {},
  }));
  api.getAdminLibrary.mockResolvedValue(LIBRARY);
  api.listCampaignClasses.mockResolvedValue(CLASSES);
  api.deleteAdminLibrarySource.mockResolvedValue({ tag: 'custom:abc', deleted: ZERO });
  api.setClassIcon.mockResolvedValue({ id: 'c1', icon: 'gear' });
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
  api.setOptionIcon.mockResolvedValue({ id: 'x', icon: null });
  adminService.getSettings.mockResolvedValue({ usersReadImportedTexts: false });
  adminService.updateSettings.mockImplementation(async (body) => ({ usersReadImportedTexts: false, ...body }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const renderTab = () => render(<QueryClientProvider client={new QueryClient()}><AdminLibraryTab /></QueryClientProvider>);

describe('the library helpers', () => {
  it('sort built in first, then imported, alphabetically without a leading "The"', () => {
    expect(sortSources(LIBRARY.sources).map((s) => s.tag)).toEqual(['srd', 'custom:abc', 'custom:mid', 'custom:zed']);
  });

  it('group shared names per kind and count what the lists show after them', () => {
    expect(afterDuplicates(totalCounts(LIBRARY.sources), LIBRARY.duplicates)).toMatchObject({ classes: 2, species: 1 });
    // A DM only row stands beside the one players get, so it counts.
    const shared = { kind: 'feats' as const, name: 'Tide Reader', sources: ['srd', 'custom:hog'], shown: ['srd'] };
    const total = { ...totalCounts([]), feats: 2 };
    expect([afterDuplicates(total, [shared]).feats, afterDuplicates(total, [{ ...shared, dmOnly: ['custom:hog'] }]).feats]).toEqual([1, 2]);
  });
});

describe('Administration › Library', () => {
  it('lists the books in order with one count per column, 0 for none, and the totals', async () => {
    renderTab();
    const rows = await screen.findAllByRole('row');
    const names = rows.slice(1).map((r) => within(r).getByRole('rowheader').textContent);
    expect(names).toEqual([
      'SRD 5.1SRD2014Built in',
      'The Amber CodexABC2014Imported 28 Nov',
      'MIDMID2014Imported 28 Nov',
      'Zed AlmanacZED2014Imported 28 Nov',
      'All books, after duplicates',
    ]);
    expect(within(rows[2]).getAllByRole('cell').slice(0, 8).map((c) => c.textContent)).toEqual(['0', '0', '0', '1', '0', '0', '0', '2']);
    // Wizard stands in two books and is counted once.
    expect(within(rows[5]).getAllByRole('cell').slice(3, 6).map((c) => c.textContent)).toEqual(['2', '0', '1']);
    const both = screen.getByRole('heading', { name: /^In several books/ }).closest('section') as HTMLElement;
    const shared = within(both).getByText('Wizard').closest('.row') as HTMLElement;
    expect(shared).toHaveTextContent('Shown from The Amber CodexIn The Amber Codex and SRD 5.1');
  });

  it('shows the fullest book of a name whose books differ until an administrator picks another or lets the players choose', async () => {
    const entry = (shown: string | null) => ({ ...LIBRARY, duplicates: [...LIBRARY.duplicates, { kind: 'species', name: 'Moss Folk', sources: ['custom:abc', 'custom:zed'], shown: ['custom:abc'], versions: [{ edition: '2014', fullest: 'custom:abc', sources: ['custom:abc', 'custom:zed'], shown }] }] });
    api.getAdminLibrary.mockResolvedValue(entry(null));
    renderTab();
    const select = await screen.findByRole('combobox', { name: 'Shown book of Moss Folk' });
    expect(select).toHaveTextContent('Fullest book (The Amber Codex)');
    expect(select.closest('.row')).toHaveTextContent('RaceIn The Amber Codex and Zed Almanac');
    expect(screen.queryByRole('button', { name: /^Back to the fullest book/ })).toBeNull();
    api.getAdminLibrary.mockResolvedValue(entry('custom:zed'));
    await userEvent.click(select);
    // The default stands first, the players' choice last.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Fullest book (The Amber Codex)', 'Zed Almanac', 'Players chooseEach player picks the book.']);
    await userEvent.click(screen.getByRole('option', { name: /Zed Almanac/ }));
    const body = { kind: 'species', name: 'Moss Folk', edition: '2014' };
    await waitFor(() => expect(api.setAdminShownVersion).toHaveBeenLastCalledWith({ ...body, source: 'custom:zed' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Back to the fullest book for Moss Folk' }));
    await waitFor(() => expect(api.setAdminShownVersion).toHaveBeenLastCalledWith({ ...body, source: null }));
    await userEvent.click(select);
    await userEvent.click(screen.getByRole('option', { name: /^Players choose/ }));
    await waitFor(() => expect(api.setAdminShownVersion).toHaveBeenLastCalledWith({ ...body, source: 'players' }));
  });

  it('on a phone names the books by their tags, and by their titles in the menu', async () => {
    width = 390;
    api.getAdminLibrary.mockResolvedValue({ ...LIBRARY, duplicates: [{ kind: 'species', name: 'Moss Folk', sources: ['custom:abc', 'custom:zed'], shown: ['custom:abc'], versions: [{ edition: '2014', fullest: 'custom:abc', sources: ['custom:abc', 'custom:zed'], shown: null }] }] });
    renderTab();
    const select = await screen.findByRole('combobox', { name: 'Shown book of Moss Folk' });
    expect(select).toHaveTextContent('Fullest book (ABC)');
    expect(select.closest('.row')).toHaveTextContent('RaceIn ABC and ZED');
    select.getBoundingClientRect = () => new DOMRect(56, 300, 280, 44);
    await userEvent.click(select);
    // The menu is as wide as its field.
    expect(screen.getByRole('listbox')).toHaveStyle({ minWidth: '280px', maxWidth: '280px' });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Fullest book (ABC)The Amber Codex', 'ZEDZed Almanac', 'Players chooseEach player picks the book.']);
  });

  it('deletes a book from its ⋯ after a confirmation naming what it removes', async () => {
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'More for The Amber Codex' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete book' }));
    // Each kind the book brought is a row with its count; a kind it has none of is left out.
    expect(within(screen.getByRole('list', { name: 'Deleted' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Classes1', 'Feats2']);
    expect(screen.getByRole('list', { name: 'Stays' })).toHaveTextContent('Copied content kept');
    expect(screen.getByText(/This cannot be undone\./)).toBeInTheDocument();
    expect(api.deleteAdminLibrarySource).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete book' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteAdminLibrarySource).toHaveBeenCalledWith('custom:abc'));
    // The rows under Tables and rules are read again with the books.
    await waitFor(() => expect(api.getEncounterTable).toHaveBeenCalledTimes(2));
    expect(api.listAdminFeatureMappings).toHaveBeenCalledTimes(2);
  });

  it('below 1024 px lists each book with its counts, Edit and Delete in its ⋯; the SRD has no Delete', async () => {
    width = 820;
    renderTab();
    const more = await screen.findByRole('button', { name: 'More for SRD 5.1' });
    expect(screen.queryByRole('table')).toBeNull();
    expect(more.closest('.row')).toHaveTextContent('2 classes1 race');
    await userEvent.click(more);
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Edit']);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'More for The Amber Codex' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Edit', 'Delete book']);
  });

  it('saves a class icon picked in Change icon', async () => {
    renderTab();
    const buttons = await screen.findAllByRole('button', { name: /^Change icon for/ });
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Change icon for Fighter', 'Change icon for Wizard']);
    await userEvent.click(buttons[0]);
    await userEvent.click(screen.getByRole('radio', { name: 'Gear' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.setClassIcon).toHaveBeenCalledWith('c1', 'gear'));
  });

  it('saves a species’ and a feat’s icon the same way', async () => {
    api.listCampaignCharacterOptions.mockResolvedValue({
      species: [{ id: 'sp1', name: 'Moss Folk', source: 'custom', data: {}, icon: null }],
      backgrounds: [],
      feats: [{ id: 'ft1', name: 'Invented Feat', source: 'custom', data: {}, icon: null }],
    });
    renderTab();
    for (const [name, pick, call] of [['Moss Folk', 'Half-Elf', ['species', 'sp1', 'half-elf']], ['Invented Feat', 'Armor', ['feat', 'ft1', 'armour']]] as const) {
      await userEvent.click(await screen.findByRole('button', { name: `Change icon for ${name}` }));
      await userEvent.click(screen.getByRole('radio', { name: pick }));
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(api.setOptionIcon).toHaveBeenLastCalledWith(...call));
    }
  });

  it('lets other accounts read book texts with the May read switch, saved at once', async () => {
    renderTab();
    const pill = await screen.findByRole('switch', { name: 'May read' });
    await waitFor(() => expect(pill).toBeEnabled());
    expect(pill).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Always')).toBeInTheDocument();
    await userEvent.click(pill);
    await waitFor(() => expect(adminService.updateSettings).toHaveBeenCalledWith({ usersReadImportedTexts: true }));
  });

  it('takes the feats of a file with another kind where the file marks them', async () => {
    const report = (n: number, marked?: boolean) => ({ dryRun: true, counts: { imported: n, updated: 0, skipped: 0, errors: 0 }, marked });
    api.importCreatureMarkdown.mockResolvedValue(report(0));
    api.importSpellMarkdown.mockResolvedValue(report(3));
    api.importItemMarkdown.mockResolvedValue(report(0));
    api.importOptionMarkdown.mockImplementation(async (kind: string) => report(kind === 'feats' ? 1 : 0, kind === 'feats' || undefined));
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Import book' }));
    const dialog = screen.getByRole('dialog', { name: 'Import book' });
    await userEvent.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, new File(['# Roads'], 'roads.md', { type: 'text/markdown' }));
    await userEvent.type(within(dialog).getByLabelText('Tag'), 'abc');
    await userEvent.click(within(dialog).getByRole('radio', { name: '2014' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));
    const rows = within(await within(dialog).findByRole('list', { name: 'Found' })).getAllByRole('listitem');
    expect(rows.map((li) => li.textContent)).toEqual(['Spells3', 'Feats1']);
  });

  it('imports a book: a dry run of every kind, then only the kinds found and left on', async () => {
    const report = (n: number) => ({ dryRun: true, counts: { imported: n, updated: 0, skipped: 0, errors: 0 } });
    // The feat reader claims any headings: the spell file "holds" feats too, the feat file only feats; the item file items.
    const holds = (body: { markdown: string }, kind: string) => body.markdown.includes(kind) || kind === 'feats';
    api.importCreatureMarkdown.mockResolvedValue(report(0));
    api.importSpellMarkdown.mockImplementation(async (b) => report(holds(b, 'spells') ? 3 : 0));
    api.importItemMarkdown.mockImplementation(async (b) => report(holds(b, 'items') ? 5 : 0));
    api.importOptionMarkdown.mockImplementation(async (kind: string, b) => report(kind === 'feats' && holds(b, 'feats') ? 2 : 0));
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Import book' }));
    const dialog = screen.getByRole('dialog', { name: 'Import book' });
    const files = ['spells', 'feats', 'items'].map((k) => new File([`# ${k}`], `${k}.md`, { type: 'text/markdown' }));
    await userEvent.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, files);
    await userEvent.type(within(dialog).getByLabelText('Tag'), 'abc');
    expect(within(dialog).getByRole('button', { name: 'Check import' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('radio', { name: '2024' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));

    // Feats only from the file in which nothing else was found.
    const foundRows = within(await within(dialog).findByRole('list', { name: 'Found' })).getAllByRole('listitem');
    expect(foundRows.map((li) => li.textContent)).toEqual(['Spells3', 'Items5', 'Feats2']);
    expect(api.importCreatureMarkdown).toHaveBeenCalledWith(expect.objectContaining({ sourceTag: 'abc', edition: '2024', dryRun: true }));
    expect(api.importCreatureMarkdown).toHaveBeenCalledTimes(3);

    await userEvent.click(within(dialog).getByRole('switch', { name: 'Import items' }));
    expect(within(dialog).getByRole('switch', { name: 'Import items' })).not.toBeChecked();
    vi.mocked(api.importItemMarkdown).mockClear();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Imported 3 spells, 2 feats.', 'success'));
    expect(api.importItemMarkdown).not.toHaveBeenCalled();
    const stored = api.importOptionMarkdown.mock.calls.filter(([, b]) => !b.dryRun);
    expect(stored).toHaveLength(1);
    expect(stored[0][1].markdown).toBe('# feats');
    expect(api.importSpellMarkdown).toHaveBeenLastCalledWith(expect.objectContaining({ markdown: '# spells', dryRun: false }));
    expect(api.importCreatureMarkdown).toHaveBeenCalledTimes(3);
  });

  it('can keep the book from players with the import, from its first entry on', async () => {
    const report = (n: number) => ({ dryRun: true, counts: { imported: n, updated: 0, skipped: 0, errors: 0 } });
    api.importCreatureMarkdown.mockResolvedValue(report(0));
    api.importSpellMarkdown.mockResolvedValue(report(3));
    api.importItemMarkdown.mockResolvedValue(report(0));
    api.importOptionMarkdown.mockResolvedValue(report(0));
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Import book' }));
    const dialog = screen.getByRole('dialog', { name: 'Import book' });
    await userEvent.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, new File(['# Roads'], 'roads.md', { type: 'text/markdown' }));
    await userEvent.type(within(dialog).getByLabelText('Tag'), 'abc');
    await userEvent.click(within(dialog).getByRole('radio', { name: '2014' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));
    const dmOnly = await within(dialog).findByRole('switch', { name: 'DM only' });
    expect(dmOnly).not.toBeChecked();
    expect(api.importSpellMarkdown.mock.lastCall![0]).not.toHaveProperty('dmOnly');
    await userEvent.click(dmOnly);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(api.importSpellMarkdown).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: false, dmOnly: true })));
  });

  it('lists the check\'s warnings, counts entries kept as stored, and replaces them only when asked', async () => {
    const none = { dryRun: true, counts: { imported: 0, updated: 0, skipped: 0, errors: 0 }, rows: [] };
    api.importCreatureMarkdown.mockResolvedValue({
      dryRun: true,
      counts: { imported: 1, updated: 0, kept: 1, skipped: 0, errors: 0, descriptions: 2 },
      rows: [
        { line: 3, name: 'Reed Toad', status: 'imported', lairActionItems: 3, regionalEffectItems: 1, descriptionLength: 1200, warnings: ['"Bite": Text ends mid-sentence ("…it hops"): check the book, nothing was added'] },
        { line: 20, name: 'Bog Heron', status: 'kept', lairActionItems: 0, regionalEffectItems: 0, descriptionLength: 40, warnings: [] },
      ],
    });
    api.importSpellMarkdown.mockResolvedValue(none);
    api.importItemMarkdown.mockResolvedValue(none);
    api.importOptionMarkdown.mockResolvedValue(none);
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Import book' }));
    const dialog = screen.getByRole('dialog', { name: 'Import book' });
    await userEvent.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, [new File(['# x'], 'marsh.md', { type: 'text/markdown' })]);
    await userEvent.type(within(dialog).getByLabelText('Tag'), 'abc');
    await userEvent.click(within(dialog).getByRole('radio', { name: '2014' }));
    const replace = within(dialog).getByRole('switch', { name: 'Replace entries this tag already holds' });
    expect(replace).not.toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));

    const found = await within(dialog).findByRole('list', { name: 'Found' });
    expect(found).toHaveTextContent('Creatures2 with a description1,240 characters of description3 lair actions1 regional effect1 kept as stored2');
    expect(within(dialog).getByText('1 warning to check.').closest('[role="status"]')).not.toBeNull();
    // The warnings are a group of their own, open, a row each.
    const warnings = within(dialog).getByRole('list', { name: 'Warnings' });
    expect(within(warnings).getByRole('listitem')).toHaveTextContent('Reed Toadmarsh.md, line 3: "Bite": Text ends mid-sentence ("…it hops"): check the book, nothing was added');
    expect(api.importCreatureMarkdown).toHaveBeenCalledWith(expect.not.objectContaining({ replaceExisting: true }));

    // Switching it on asks for a new check, which sends it.
    await userEvent.click(replace);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));
    await within(dialog).findByRole('list', { name: 'Found' });
    expect(api.importCreatureMarkdown).toHaveBeenLastCalledWith(expect.objectContaining({ dryRun: true, replaceExisting: true }));
  });

  it('names the first three entries refused with the reason, and counts the rest', async () => {
    const none = { dryRun: true, counts: { imported: 0, updated: 0, skipped: 0, errors: 0 }, rows: [] };
    const rows = Array.from({ length: 5 }, (_, i) => ({ line: i + 1, name: `Toad ${i + 1}`, status: 'error', errors: ['No Armor Class', 'hitPoints: Invalid input: expected number, received string; speed.walk: Invalid input: expected number, received undefined'], warnings: [] }));
    api.importCreatureMarkdown.mockResolvedValue({ dryRun: true, counts: { imported: 0, updated: 0, skipped: 0, errors: 5 }, rows });
    api.importSpellMarkdown.mockResolvedValue(none);
    api.importItemMarkdown.mockResolvedValue(none);
    api.importOptionMarkdown.mockResolvedValue(none);
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Import book' }));
    const dialog = screen.getByRole('dialog', { name: 'Import book' });
    await userEvent.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, [new File(['# x'], 'marsh.md', { type: 'text/markdown' })]);
    await userEvent.type(within(dialog).getByLabelText('Tag'), 'abc');
    await userEvent.click(within(dialog).getByRole('radio', { name: '2014' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));
    const refused = within(await within(dialog).findByRole('list', { name: 'Refused' })).getAllByRole('listitem').map((l) => l.textContent);
    expect(refused).toHaveLength(4);
    expect(refused[0]).toBe('Toad 1marsh.md, line 1: No Armor Class. Hit points must be a number. Walk is missing.');
    expect(refused[3]).toMatch(/2 more/);
  });

  it('counts the warnings past the 300th in the last row of their group', async () => {
    const none = { dryRun: true, counts: { imported: 0, updated: 0, skipped: 0, errors: 0 }, rows: [] };
    const rows = Array.from({ length: 305 }, (_, i) => ({ line: i + 1, name: `Toad ${i + 1}`, status: 'imported', warnings: ['looks split'] }));
    api.importCreatureMarkdown.mockResolvedValue({ dryRun: true, counts: { imported: 305, updated: 0, skipped: 0, errors: 0 }, rows });
    api.importSpellMarkdown.mockResolvedValue(none);
    api.importItemMarkdown.mockResolvedValue(none);
    api.importOptionMarkdown.mockResolvedValue(none);
    renderTab();
    await userEvent.click(await screen.findByRole('button', { name: 'Import book' }));
    const dialog = screen.getByRole('dialog', { name: 'Import book' });
    await userEvent.upload(dialog.querySelector('input[type="file"]') as HTMLInputElement, [new File(['# x'], 'marsh.md', { type: 'text/markdown' })]);
    await userEvent.type(within(dialog).getByLabelText('Tag'), 'abc');
    await userEvent.click(within(dialog).getByRole('radio', { name: '2014' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check import' }));

    const items = within(await within(dialog).findByRole('list', { name: 'Warnings' })).getAllByRole('listitem');
    expect(items).toHaveLength(301);
    expect(items[300]).toHaveTextContent('and 5 more');
  }, 15000);
});
