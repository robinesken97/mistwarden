// Added for Mistwarden on 2026-12-26.
/** Administration › Library › Tables and rules: the encounter budget, a book's roll tables and the rules of features. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  getEncounterTable: vi.fn(), putEncounterTable: vi.fn(), deleteEncounterTable: vi.fn(), putLibraryTables: vi.fn(), listAdminFeatureMappings: vi.fn(), putFeatureMapping: vi.fn(),
}));
vi.mock('@/services/api', () => ({ default: api, api }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
const downloadTextFile = vi.hoisted(() => vi.fn());
vi.mock('@/utils/download', () => ({ downloadTextFile }));

import LibraryData from '../LibraryData';

const onTables = vi.fn();
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LibraryData tables={4} onTables={onTables} /></QueryClientProvider>);
const json = (value: unknown, name = 'data.json') => new File([typeof value === 'string' ? value : JSON.stringify(value)], name, { type: 'application/json' });
const refusal = (message: string, status = 400, headers = {}) => ({ response: { status, data: { message }, headers } });
const open = async (what: string, file: File) => {
  await userEvent.click(await screen.findByRole('button', { name: `Import ${what}` }));
  const dialog = await screen.findByRole('dialog');
  await userEvent.upload(within(dialog).getByLabelText('File'), file);
  return within(dialog);
};
const RULE = { kind: 'class', owner: 'warden', name: 'iron vow', source: null, mapping: { uses: { max: 1, recharge: 'long' } }, updatedAt: '2026-12-01T00:00:00Z' };

beforeEach(() => {
  vi.clearAllMocks();
  // The dates below are written without their year, which holds within 2026.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
  api.getEncounterTable.mockResolvedValue({ table: null, updatedAt: null });
  api.putEncounterTable.mockResolvedValue({ table: {}, updatedAt: '2026-12-20T12:00:00Z' });
  api.deleteEncounterTable.mockResolvedValue(undefined);
  api.listAdminFeatureMappings.mockResolvedValue([RULE]);
  api.putFeatureMapping.mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe('the encounter budget', () => {
  it('stores the file as it is, and shows the new state', async () => {
    show();
    expect(await screen.findByText(/None stored/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More for encounter budget' })).toBeNull();
    const dialog = await open('encounter budget', json({ steps: ['a'] }));
    api.getEncounterTable.mockResolvedValue({ table: { steps: ['a'] }, updatedAt: '2026-12-20T12:00:00Z' });
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(api.putEncounterTable).toHaveBeenCalledWith({ steps: ['a'] });
    expect(await screen.findByText(/^Stored \d+ [A-Z][a-z]+$/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the server\'s refusal in the window, and a file that is no JSON', async () => {
    api.putEncounterTable.mockRejectedValue(refusal('counts.0.to: The last range is open (null)'));
    show();
    const dialog = await open('encounter budget', json({}));
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('counts.0.to: The last range is open (null)');
    await userEvent.upload(dialog.getByLabelText('File'), json('# A book', 'book.json'));
    expect(dialog.queryByRole('alert')).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('book.json is not a JSON file.');
    expect(api.putEncounterTable).toHaveBeenCalledTimes(1);
  });

  it('is removed once confirmed', async () => {
    api.getEncounterTable.mockResolvedValue({ table: {}, updatedAt: '2026-12-20T12:00:00Z' });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'More for encounter budget' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    expect(api.deleteEncounterTable).not.toHaveBeenCalled();
    api.getEncounterTable.mockResolvedValue({ table: null, updatedAt: null });
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    expect(api.deleteEncounterTable).toHaveBeenCalled();
    expect(await screen.findByText(/None stored/)).toBeInTheDocument();
  });
});

describe('the roll tables of a book', () => {
  const BODY = { sourceTag: 'glass', edition: '2014', tables: [{ key: 'ruins' }] };
  const report = (dryRun: boolean) => ({ source: 'custom:glass', dryRun, counts: { imported: 3, updated: 0, unchanged: 0, deleted: 2 }, missing: [{ source: 'custom:ash', key: 'embers' }], warnings: ['custom:glass is stored as a 2024 source'] });

  it('are checked by a dry run that lists what goes, and stored on a second press', async () => {
    api.putLibraryTables.mockImplementation(async (body: { dryRun: boolean }) => report(body.dryRun));
    show();
    const dialog = await open('roll tables', json(BODY));
    await userEvent.click(dialog.getByRole('button', { name: 'Check import' }));
    expect(api.putLibraryTables).toHaveBeenCalledWith({ ...BODY, dryRun: true });
    const said = await dialog.findByRole('status');
    expect(said).toHaveTextContent(/New.*3.*Deleted, not in the file.*2.*embers.*stored as a 2024 source/);
    expect(onTables).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(api.putLibraryTables).toHaveBeenLastCalledWith({ ...BODY, dryRun: false });
    await waitFor(() => expect(onTables).toHaveBeenCalled());
  });

  it('ask once before a file without tables takes all of them away', async () => {
    api.putLibraryTables.mockImplementation(async (body: { dryRun: boolean }) => ({ ...report(body.dryRun), counts: { imported: 0, updated: 0, unchanged: 0, deleted: 2 } }));
    show();
    const dialog = await open('roll tables', json({ ...BODY, tables: [] }));
    await userEvent.click(dialog.getByRole('button', { name: 'Check import' }));
    await userEvent.click(await dialog.findByRole('button', { name: 'Import' }));
    const question = await screen.findByRole('dialog', { name: 'Delete all roll tables of this book?' });
    expect(question).toHaveTextContent('every roll table of custom:glass is deleted: 2.');
    expect(api.putLibraryTables).toHaveBeenCalledTimes(1);
    await userEvent.click(within(question).getByRole('button', { name: 'Delete' }));
    expect(api.putLibraryTables).toHaveBeenLastCalledWith({ ...BODY, tables: [], dryRun: false });
    await waitFor(() => expect(onTables).toHaveBeenCalled());
  });

  it('are checked again for another file, and a refusal stores nothing', async () => {
    api.putLibraryTables.mockResolvedValueOnce(report(true)).mockRejectedValueOnce(refusal('Two tables have the key "embers"'));
    show();
    const dialog = await open('roll tables', json(BODY));
    await userEvent.click(dialog.getByRole('button', { name: 'Check import' }));
    await dialog.findByRole('button', { name: 'Import' });
    await userEvent.upload(dialog.getByLabelText('File'), json({ ...BODY, sourceTag: 'ash' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Check import' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Two tables have the key "embers"');
    expect(api.putLibraryTables.mock.calls.map(([b]) => b.dryRun)).toEqual([true, true]);
  });
});

describe('the rules of features', () => {
  it('are downloaded as they can be imported again', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'More for feature rules' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Download' }));
    const [name, text] = downloadTextFile.mock.calls[0];
    expect(name).toBe('feature-rules.json');
    const dialog = await open('feature rules', json(text));
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    const { updatedAt: _at, source: _source, ...sent } = RULE;
    await waitFor(() => expect(api.putFeatureMapping).toHaveBeenCalledWith(sent));
  });

  it('say before the import how many the file removes', async () => {
    show();
    const dialog = await open('feature rules', json([RULE, { ...RULE, name: 'tide step', mapping: null }]));
    expect(await dialog.findByText('2 entries in this file. 1 rule will be removed.')).toBeInTheDocument();
    expect(api.putFeatureMapping).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByRole('list', { name: 'Result' })).toHaveTextContent('Stored1Deleted1');
  });

  it('go one after another: what is refused or warned of is listed, the rest is stored', async () => {
    api.putFeatureMapping.mockResolvedValueOnce({}).mockRejectedValueOnce(refusal('mapping: Unrecognized key')).mockResolvedValueOnce({ warnings: ['rider: no damage type given'] });
    show();
    const dialog = await open('feature rules', json([RULE, { ...RULE, name: 'tide step' }, { ...RULE, name: 'glass edge' }]));
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    const said = await dialog.findByText('Refused');
    expect(said).toBeInTheDocument();
    expect(within(dialog.getByRole('list', { name: 'Result' })).getByText('2')).toBeInTheDocument();
    expect(dialog.getByRole('list', { name: 'Refused' })).toHaveTextContent('tide stepclass, warden: mapping: Unrecognized key');
    expect(dialog.getByRole('list', { name: 'Warnings' })).toHaveTextContent('glass edgeclass, warden: rider: no damage type given');
    await userEvent.click(dialog.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('wait where the server has had enough requests for the minute, and go on', async () => {
    api.putFeatureMapping.mockRejectedValueOnce(refusal('Rate limit exceeded.', 429, { 'retry-after': '7' })).mockResolvedValue({});
    show();
    const dialog = await open('feature rules', json([RULE]));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByText(/the rest follows by itself/)).toBeInTheDocument();
    expect(api.putFeatureMapping).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(7000));
    await waitFor(() => expect(api.putFeatureMapping).toHaveBeenCalledTimes(2));
    expect(await dialog.findByRole('list', { name: 'Result' })).toHaveTextContent('Stored1');
  });

  it('stop where the server no longer answers, and say how far it came', async () => {
    api.putFeatureMapping.mockResolvedValueOnce({}).mockRejectedValue(new Error('Network Error'));
    show();
    const dialog = await open('feature rules', json([RULE, RULE, RULE]));
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Stopped after 1 of 3.');
    expect(api.putFeatureMapping).toHaveBeenCalledTimes(2);
  });

  it('sends nothing of a file that holds none', async () => {
    show();
    const dialog = await open('feature rules', json({ tables: [] }));
    await userEvent.click(dialog.getByRole('button', { name: 'Import' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('data.json holds no feature rules.');
    expect(api.putFeatureMapping).not.toHaveBeenCalled();
  });
});
