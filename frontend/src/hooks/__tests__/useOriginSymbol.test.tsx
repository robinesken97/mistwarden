// Added for Mistwarden on 2027-01-01.
/** A species several books have takes the symbol of the first row that has one: an administrator picks it on a single row. */

import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { originSymbol } from '@/utils/optionIcons';
import { SheetCharacterContext } from '../useHeldEntries';
import { useOriginSymbol } from '../useOriginSymbol';

const api = vi.hoisted(() => ({ listCampaignCharacterOptions: vi.fn(), getHeldEntries: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

it('finds the picked symbol whichever book\'s row holds it, for a subspecies too', async () => {
  const row = (source: string, icon: string | null, subspecies: string[] = []) => ({ id: source, name: 'Mossfolk', source, icon, data: { subspecies: subspecies.map((name) => ({ name })) } });
  api.listCampaignCharacterOptions.mockResolvedValue({ species: [row('custom:adds', null, ['Dusk']), row('custom:full', 'dwarf')], backgrounds: [], feats: [] });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useOriginSymbol('c1'), { wrapper });
  const picked = originSymbol('species', { name: 'Mossfolk', icon: 'dwarf' });
  expect(picked).not.toEqual(originSymbol('species', { name: 'Mossfolk' }));
  await waitFor(() => expect(result.current('species', 'Mossfolk')).toEqual(picked));
  expect(result.current('species', 'Dusk')).toEqual(picked);
});

// An answer that lacks a part (an older server, a row without its data) shows what is there.
it.each([
  ['no species list', { feats: [] }, { species: [], backgrounds: [], feats: [], classes: [], subclasses: [], mappings: [] }],
  ['a species row without its data', { species: [{ id: 's', name: 'Other', source: 'srd' }], backgrounds: [], feats: [] }, {}],
  ['a species without subspecies', { species: [{ id: 's', name: 'Other', source: 'srd', data: {} }], backgrounds: [], feats: [] }, { species: [] }],
])('takes the name\'s own symbol from an answer with %s', async (_, options, held) => {
  api.listCampaignCharacterOptions.mockResolvedValue(options);
  api.getHeldEntries.mockResolvedValue(held);
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}><SheetCharacterContext.Provider value="ch1">{children}</SheetCharacterContext.Provider></QueryClientProvider>;
  const { result } = renderHook(() => useOriginSymbol('c1'), { wrapper });
  await waitFor(() => expect(client.getQueryCache().getAll().map((q) => q.state.status)).toEqual(['success', 'success']));
  await waitFor(() => expect(result.current('species', 'High Elf')).toEqual(originSymbol('species', { name: 'High Elf' })));
});
