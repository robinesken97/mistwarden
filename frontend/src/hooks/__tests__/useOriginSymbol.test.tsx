// Added for Mistwarden on 2027-01-01.
/** A species several books have takes the symbol of the first row that has one: an administrator picks it on a single row. */

import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { originSymbol } from '@/utils/optionIcons';
import { useOriginSymbol } from '../useOriginSymbol';

const api = vi.hoisted(() => ({ listCampaignCharacterOptions: vi.fn() }));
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
