// Added for Mistwarden on 2026-12-25.
// ============================================
// The Documents page with sample documents: a dev-only route (/dev/documents,
// App.tsx, never in a production build). The real DocumentsPage; its requests
// are answered here, nothing is saved. Query states:
//   ?state=empty    no document yet
//   ?state=loading  nothing has answered yet
//   ?state=error    the list failed to load
//   ?state=long     long names and descriptions
//   ?state=many     more than one page of campaign documents
//   ?state=unread   the reader cannot load the text
//   ?user           not an administrator
// ============================================

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/AuthContext';
import DocumentsPage from '@/pages/DocumentsPage';
import api from '@/services/api';

const QUERY = new URLSearchParams(window.location.search);
const STATE = QUERY.get('state') ?? 'default';

const CONTEXT = {
  user: { id: 'dev', email: 'maren@example.com', displayName: 'Maren', avatarUrl: null, platformRole: QUERY.has('user') ? 'USER' : 'ADMIN' },
  authenticated: true, loading: false, serverUnreachable: false,
  logout: async () => {}, refreshUser: async () => {},
} as never;

const DAY = 86_400_000;
let count = 0;
function doc(name: string, filename: string, fileSize: number, scope: 'USER' | 'CAMPAIGN' | 'GLOBAL', description: string | null, by: string, days: number) {
  return {
    id: `d${count += 1}`, type: 'DOCUMENT', scope, name, filename, originalName: filename, fileSize, description, tags: [],
    mimeType: filename.endsWith('.pdf') ? 'application/pdf' : 'text/markdown', campaignId: scope === 'CAMPAIGN' ? 'c1' : null,
    uploadedById: by === 'Maren' ? 'dev' : by, uploadedBy: { id: by === 'Maren' ? 'dev' : by, displayName: by },
    createdAt: new Date(Date.now() - (days + 0.25) * DAY).toISOString(),
    canChange: by === 'Maren' || !QUERY.has('user'),
  };
}

const SKETCH = [
  doc('Session recaps', 'recaps.md', 12_288, 'USER', 'What happened, in my own words', 'Maren', 0),
  doc('Carter backstory', 'carter.txt', 4096, 'USER', null, 'Maren', 3),
  doc('Table rules', 'table-rules.md', 2048, 'CAMPAIGN', 'Dice, snacks, phones', 'Maren', 12),
  doc('The Harbour Gazetteer', 'gazetteer.pdf', 2_202_009, 'CAMPAIGN', 'Places, people and rumours of the harbour quarter', 'Konstantin Weidenbach', 40),
  doc('House rules', 'house-rules.md', 3072, 'CAMPAIGN', null, 'Maren', 41),
  doc('SRD quick reference', 'srd.pdf', 1_468_006, 'GLOBAL', 'Conditions, actions, cover and the rest', 'Ilse', 200),
];
const LONG = [
  doc('The Exceedingly Long Chronicle of the Lighthouse Keepers beneath the Drowned Cathedral of Saint Verrin', 'chronicle.md', 999_999, 'CAMPAIGN',
    'Every keeper who ever climbed the stair, what they saw from the top, and which of them came back down again the following morning', 'Bartholomew Maximilian Featherstonehaugh', 500),
  doc('Supercalifragilisticexpialidocious-Unbroken-Document-Name', 'x.pdf', 5_000_000, 'USER', null, 'Maren', 1),
];
const DOCS = STATE === 'empty' ? [] : STATE === 'long' ? LONG
  : STATE === 'many' ? Array.from({ length: 30 }, (_, i) => doc(`Recap of session ${i + 1}`, 'r.md', 2048, 'CAMPAIGN', null, 'Maren', i)) : SKETCH;

const TEXT = '# Table rules\n\n- Dice stay on the table where everyone sees them.\n- Say what your character wants before you roll.\n\n## Food\n\nWhoever hosts chooses, the others split the bill.\n';
const never = () => new Promise<never>(() => {});

Object.assign(api as unknown as Record<string, unknown>, {
  listAssets: ({ scope, page = 1, limit = 50 }: { scope?: string; page?: number; limit?: number }) => {
    if (STATE === 'loading') return never();
    if (STATE === 'error') return Promise.reject(new Error('Failed to load assets.'));
    const found = DOCS.filter((d) => !scope || d.scope === scope);
    return Promise.resolve({ assets: found.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: found.length, totalPages: Math.ceil(found.length / limit) } });
  },
  getDocumentUrl: (id: string) => (STATE === 'unread' ? '/dev/no-such-document' : `data:${DOCS.find((d) => d.id === id)?.mimeType ?? 'text/markdown'};charset=utf-8,${encodeURIComponent(TEXT)}`),
  updateDocumentContent: async () => ({}),
  createDocument: async (body: { name: string }) => ({ asset: { name: body.name } }),
  deleteAsset: async () => ({ message: 'ok' }),
  getUserPreferences: async () => ({}),
});

export default function DocumentsDev() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <AuthContext.Provider value={CONTEXT}>
      <QueryClientProvider client={client}>
        <DocumentsPage />
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}
