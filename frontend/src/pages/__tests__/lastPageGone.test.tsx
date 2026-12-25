// Added for Mistwarden on 2026-12-25: the last entry of the last page is deleted, and the page before it shows.
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { AssetScope, AssetType } from '@/types';
import DocumentsPage from '../DocumentsPage';
import AssetLibraryPage from '../AssetLibraryPage';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', platformRole: 'USER' } }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '' }) }));
vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/assets/AssetUploadModal', () => ({ default: () => null }));
vi.mock('@/services/api', () => ({ api: {}, default: {} }));

const held = vi.hoisted(() => ({ total: 25 }));
vi.mock('@/hooks/queries', () => ({
  useAssetsQuery: ({ scope, page, limit }: { scope?: string; page: number; limit: number }) => {
    const total = !scope || scope === 'USER' ? held.total : 0;
    const assets = Array.from({ length: total }, (_, i) => ({
      id: `a${i}`, type: AssetType.DOCUMENT, scope: AssetScope.USER, uploadedById: 'u1', campaignId: null, filename: `${i}.md`, originalName: `${i}.md`,
      mimeType: 'text/markdown', fileSize: 1, name: `Entry ${i + 1}`, description: null, tags: [], createdAt: '2026-01-01T00:00:00.000Z', canChange: true,
    })).slice((page - 1) * limit, page * limit);
    return { data: { assets, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } }, isLoading: false, isError: false };
  },
}));

it.each([['Documents', DocumentsPage], ['Asset Library', AssetLibraryPage]])('%s goes back to the last page there is', async (_, Page) => {
  held.total = 25;
  const page = () => <QueryClientProvider client={new QueryClient()}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>;
  const view = render(page());
  await userEvent.click(screen.getByRole('button', { name: /^Next/ }));
  expect(screen.getByText('Entry 25')).toBeInTheDocument();
  held.total = 24;
  await act(async () => { view.rerender(page()); });
  expect(screen.getByText('Entry 1')).toBeInTheDocument();
  expect(screen.queryByText(/^No assets yet/)).toBeNull();
});
