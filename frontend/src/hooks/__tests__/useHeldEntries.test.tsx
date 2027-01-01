// Added for Mistwarden on 2027-01-01.
/** What a sheet has of DM only entries stands beside the lists for that sheet alone: its class's text, its library and its feature rules. */
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PointerText } from '@/components/character-sheets/fifth-edition/components/FeaturePointer';
import { SheetCharacterContext, withHeld } from '../useHeldEntries';
import { useFeatureMappingsQuery } from '../useFeatureMappings';
import { useSheetLibrary } from '../useSheetLibrary';

const api = vi.hoisted(() => ({
  getHeldEntries: vi.fn(), listCampaignClasses: vi.fn(), listCampaignCharacterOptions: vi.fn(), listFeatureMappings: vi.fn(), getCampaignClass: vi.fn(), getCampaign: vi.fn(),
}));
vi.mock('@/services/api', () => ({ api, default: api }));

const WARDEN = { id: 'w', name: 'Gloam Warden', source: 'custom:bell', campaignId: null, progression: { hitDie: 10 }, updatedAt: '' };
const RULE = { kind: 'class', owner: 'gloam warden', name: 'veil', mapping: {} };
const NONE = { classes: [], subclasses: [], species: [], backgrounds: [], feats: [], mappings: [] };

beforeEach(() => {
  vi.clearAllMocks();
  api.listCampaignClasses.mockResolvedValue({ classes: [], subclasses: [] });
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [], backgrounds: [], feats: [] });
  api.listFeatureMappings.mockResolvedValue([]);
  api.getCampaign.mockResolvedValue({ campaign: {} });
  api.getCampaignClass.mockResolvedValue({ ...WARDEN, description: 'x', featureTexts: { Veil: 'You step behind the veil.' }, subclasses: [] });
  api.getHeldEntries.mockImplementation(async (id: string) => (id === 'holder' ? { ...NONE, classes: [WARDEN], mappings: [RULE] } : NONE));
});

const around = (characterId: string | null) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Around({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}><SheetCharacterContext.Provider value={characterId}>{children}</SheetCharacterContext.Provider></QueryClientProvider>;
  };
};
const pointer = <PointerText campaignId="c" library="class library" owner="Gloam Warden" feature="Veil" sentence="See Gloam Warden in the class library." />;

it('reads the text of a feature its class gave, which no list names', async () => {
  render(pointer, { wrapper: around('holder') });
  expect(await screen.findByText('You step behind the veil.')).toBeInTheDocument();
});

it('reads none for another sheet', async () => {
  render(pointer, { wrapper: around('other') });
  expect(await screen.findByText('The library has no text for this.')).toBeInTheDocument();
  expect(api.getCampaignClass).not.toHaveBeenCalled();
});

it('adds them to the sheet\'s library and rules, and asks nothing without a sheet', async () => {
  const held = renderHook(() => ({ library: useSheetLibrary('c'), rules: useFeatureMappingsQuery().data }), { wrapper: around('holder') });
  await waitFor(() => expect(held.result.current.library.classes?.map((c) => c.name)).toEqual(['Gloam Warden']));
  await waitFor(() => expect(held.result.current.rules).toEqual([RULE]));
  api.getHeldEntries.mockClear();
  const none = renderHook(() => useSheetLibrary('c'), { wrapper: around(null) });
  await waitFor(() => expect(none.result.current.classes).toEqual([]));
  expect(api.getHeldEntries).not.toHaveBeenCalled();
});

it('keeps a list as it is where the sheet has nothing new', () => {
  const rows = [{ id: 'a' }];
  expect(withHeld(rows, undefined)).toBe(rows);
  expect(withHeld(rows, [{ id: 'a' }])).toBe(rows);
  const other = [{ id: 'a', name: 'A' }];
  expect(withHeld(other, [{ id: 'b', name: 'B' }])).toEqual([{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }]);
  // In place of the one of its name: the sheet means its own. A subclass of another class is another.
  const named = [{ id: 'a', name: 'Path', className: 'Fighter' }, { id: 'c', name: 'Path', className: 'Monk' }];
  expect(withHeld(named, [{ id: 'b', name: 'Path', className: 'Fighter' }]).map((r) => r.id)).toEqual(['b', 'c']);
});
