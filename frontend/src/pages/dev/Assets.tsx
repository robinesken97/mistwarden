// Added for Mistwarden on 2026-12-16.
// ============================================
// /dev/assets: the asset library and its pickers with sample data, for the
// block waves and ui-check: a dev-only route (App.tsx, never in a production
// build). The real AssetLibraryPage (cards, detail panel, framing dialog)
// and the real AssetPicker, fed by one axios adapter that answers every
// request from the sample assets (nothing leaves the page). Pictures are
// drawn here as data addresses. Names are invented.
//
//   ?c=page[&state=grid|list|empty|error|long]       the library page
//   ?c=page&open=detail | token | audio | avatar | readonly | delete | inuse | framing
//   ?c=page&open=upload | zip                         the two import windows; a chosen file uploads to 62% and stays, a chosen ZIP is finished at once
//   ?c=page&open=moveone | move | move2 | move2on | moveok | moveerr   the Move choice: one scope offered, one chosen, two offered, one of two chosen, done, refused
//   ?c=picker[&state=empty|filled][&open=browse]     the picker in a form
//   ?c=framing                                       the framing dialog alone
// ============================================

import { useState } from 'react';
import type { AxiosAdapter, AxiosInstance, AxiosResponse } from 'axios';
import { Asset, AssetScope, AssetType, CampaignRole, PlatformRole, type Campaign } from '@/types';
import { api } from '@/services/api';
import { AuthContext } from '@/contexts/AuthContext';
import AssetLibraryPage from '@/pages/AssetLibraryPage';
import AssetPicker from '@/components/assets/AssetPicker';
import FramingDialog from '@/components/assets/FramingDialog';
import { Page, noop, usePress } from './panelHarness';

const query = new URLSearchParams(window.location.search);
const ONLY = query.get('c');
const OPEN = query.get('open');
const STATE = ['list', 'empty', 'error', 'long'].find((s) => s === query.get('state')) ?? 'grid';

// ── Sample pictures: drawn here, never fetched ─────────────────────────────

const svg = (body: string, w = 400, h = 300) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)}`;
const MAP_PICTURE = (hue: string) => svg(`<rect width="400" height="300" fill="${hue}"/>${Array.from({ length: 9 }, (_, i) => `<path d="M${i * 50} 0V300M0 ${i * 50}H400" stroke="#00000033" stroke-width="2"/>`).join('')}<rect x="80" y="70" width="150" height="110" fill="#00000040"/><circle cx="300" cy="190" r="50" fill="#ffffff30"/>`);
const TOKEN_PICTURE = (hue: string, eye: string) => svg(`<rect width="300" height="300" fill="${hue}"/><circle cx="150" cy="130" r="80" fill="#00000030"/><circle cx="120" cy="120" r="12" fill="${eye}"/><circle cx="180" cy="120" r="12" fill="${eye}"/><path d="M95 200Q150 250 205 200" stroke="${eye}" stroke-width="10" fill="none"/>`, 300, 300);
const PICTURES: Record<string, string> = {
  '11111111-1111-4111-8111-000000000001': MAP_PICTURE('#7d8f6a'),
  '11111111-1111-4111-8111-000000000002': TOKEN_PICTURE('#8a7a63', '#f2e9d4'),
  '11111111-1111-4111-8111-000000000003': TOKEN_PICTURE('#5c6f8a', '#f2e9d4'),
  '11111111-1111-4111-8111-000000000005': TOKEN_PICTURE('#8f5c5c', '#f2e9d4'),
  '11111111-1111-4111-8111-000000000006': MAP_PICTURE('#9a8a5c'),
  '11111111-1111-4111-8111-000000000007': TOKEN_PICTURE('#6b8f7d', '#f2e9d4'),
  '11111111-1111-4111-8111-000000000008': MAP_PICTURE('#5c5f8a'),
};
const idOf = (address: string) => address.split('/').filter(Boolean).pop() ?? '';
const picture = (id: string) => PICTURES[id] ?? MAP_PICTURE('#777777');
// Mistwarden's own addresses, answered from the table above.
Object.assign(api, {
  getAssetThumbnailUrl: (id: string) => picture(id),
  getAssetUrl: (id: string, type: string) => (type === 'avatars' ? picture('11111111-1111-4111-8111-000000000007') : type === 'audio' ? '' : picture(id)),
});

// ── Sample assets ──────────────────────────────────────────────────────────

const ME = 'user-me';
const asset = (n: number, name: string, type: AssetType, scope: AssetScope, extra: Partial<Asset> = {}): Asset => ({
  id: `11111111-1111-4111-8111-00000000000${n}`, type, scope, uploadedById: ME, campaignId: scope === AssetScope.CAMPAIGN ? 'camp-1' : null,
  filename: `${n}-stored.png`, originalName: `${name.toLowerCase().replace(/ /g, '-')}.png`, mimeType: type === AssetType.AUDIO ? 'audio/mpeg' : 'image/png',
  fileSize: 1_400_000 + n * 310_000, name, description: null, tags: [], createdAt: '2026-12-01T18:30:00.000Z', canChange: true, ...extra,
});
const FILLED: Asset[] = [
  asset(1, 'Lantern Road crossing', AssetType.MAP, AssetScope.GLOBAL, { tags: ['road', 'night'], description: 'The ford below the old keep, drawn at night with the bridge down.' }),
  asset(2, 'Wolf', AssetType.TOKEN, AssetScope.USER, { tags: ['beast', 'forest', 'pack', 'hostile'] }),
  asset(3, 'Wandering merchant', AssetType.TOKEN, AssetScope.USER, { tags: ['npc'], focusX: 0.4, focusY: 0.3, zoom: 1.6 }),
  asset(4, 'Rain on the keep', AssetType.AUDIO, AssetScope.CAMPAIGN, { tags: ['ambient'], canChange: false, campaign: { id: 'camp-1', name: 'The Lantern Road' } }),
  asset(5, 'The abandoned watchtower above the three rivers, lower level', AssetType.MAP, AssetScope.CAMPAIGN, { tags: ['dungeon', 'water', 'ruin', 'level two', 'traps'], campaign: { id: 'camp-1', name: 'The Lantern Road' } }),
  asset(6, 'Cellar', AssetType.MAP, AssetScope.USER),
  asset(7, 'My portrait', AssetType.AVATAR, AssetScope.USER, { tags: [] }),
  asset(8, 'Market square', AssetType.MAP, AssetScope.GLOBAL, { canChange: false, tags: ['town'] }),
];
const LONG: Asset[] = [
  ...FILLED,
  ...Array.from({ length: 32 }, (_, i): Asset => ({ ...FILLED[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 5], id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`, name: `Scene ${i + 1}`, tags: i % 4 ? [] : ['extra'] })),
];
const ASSETS = STATE === 'empty' ? [] : STATE === 'long' ? LONG : FILLED;

const CAMPAIGNS = [{ id: 'camp-1', name: 'The Lantern Road', userRole: CampaignRole.GM, memberships: [{ userId: ME, role: CampaignRole.GM }] }] as unknown as Campaign[];

// ── The server: every request answered from the sample data ───────────────

const client = (api as unknown as { client: AxiosInstance }).client;
const adapter: AxiosAdapter = (config) => {
  const url = (config.url ?? '').replace(/\?.*$/, '');
  const method = config.method ?? 'get';
  const answer = (data: unknown, status = 200) => Promise.resolve({ data, status, statusText: '', headers: {}, config } as AxiosResponse);
  const fail = (status: number, message: string) => Promise.reject(Object.assign(new Error(message), { isAxiosError: true, config, response: { status, data: { error: message }, headers: {}, config, statusText: '' } }));
  if (url === '/api/assets' && method === 'get') {
    if (STATE === 'error') return fail(500, 'Failed to load assets');
    const p = (config.params ?? {}) as { type?: string; scope?: string; search?: string; page?: number; limit?: number; sort?: string };
    let list = ASSETS.filter((a) => (!p.type || a.type === p.type) && (!p.scope || a.scope === p.scope) && (!p.search || a.name.toLowerCase().includes(p.search.toLowerCase())));
    if (p.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    const limit = p.limit ?? 24;
    const page = p.page ?? 1;
    return answer({ assets: list.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)) } });
  }
  if (url === '/api/assets/framing' && method === 'get') {
    const ids = String((config.params as { ids?: string })?.ids ?? '').split(',');
    return answer({ framings: Object.fromEntries(ids.flatMap((id) => { const a = ASSETS.find((x) => x.id === id && x.zoom); return a ? [[id, { focusX: a.focusX, focusY: a.focusY, zoom: a.zoom }]] : []; })) });
  }
  if (url === '/api/campaigns' && method === 'get') return answer({ campaigns: CAMPAIGNS });
  if (/\/api\/assets\/[^/]+\/scope$/.test(url)) {
    if (OPEN === 'moveerr') return fail(403, 'Only the asset owner or campaign DM can move this asset');
    return answer({ message: 'ok', asset: { ...(ASSETS.find((a) => url.includes(a.id)) ?? ASSETS[0]), scope: AssetScope.USER } });
  }
  if (url === '/api/assets/upload') {
    config.onUploadProgress?.({ loaded: 62, total: 100 } as never);
    return new Promise<AxiosResponse>(() => {});
  }
  if (url === '/api/assets/import-zip') {
    return answer({ job: { id: 'zip-1', status: 'done', total: 52, processed: 52, imported: Array.from({ length: 48 }, (_, i) => ({ id: `${i}`, name: `Picture ${i + 1}` })), duplicates: ['brown horse', 'grey wolf', 'harbour rat'], duplicateCount: 3, skipped: [{ file: 'notes.txt', reason: 'not a picture' }], skippedCount: 1 } });
  }
  if (method === 'delete' && OPEN === 'inuse') {
    return Promise.reject(Object.assign(new Error('in use'), { isAxiosError: true, config, response: { status: 409, data: { error: 'in use', code: 'ASSET_IN_USE', usage: [{ kind: 'map', name: 'The ford', campaignId: 'camp-1', campaignName: 'The Lantern Road', count: 1 }, { kind: 'token', name: 'The ford at night', campaignId: 'camp-1', campaignName: 'The Lantern Road', count: 3 }, { kind: 'character', name: 'Aldric Vane', campaignId: 'camp-1', campaignName: 'The Lantern Road', count: 1 }], omitted: 2 }, headers: {}, config, statusText: '' } }));
  }
  if (method !== 'get') return answer({ message: 'ok' });
  return answer({});
};
client.defaults.adapter = adapter;

// ── The states ─────────────────────────────────────────────────────────────

/** What a state presses once the page has drawn: a button by its name. */
const STEPS: Record<string, Array<{ name: string; row?: string; in?: string }>> = {
  detail: [{ name: 'View Lantern Road crossing' }],
  readonly: [{ name: 'View Market square' }],
  token: [{ name: 'View Wolf' }],
  audio: [{ name: 'View Rain on the keep' }],
  avatar: [{ name: 'View My portrait' }],
  moveone: [{ name: 'View Cellar' }],
  move: [{ name: 'View Cellar' }, { name: 'Campaign', in: '[role=dialog]' }],
  move2: [{ name: 'View Cellar' }],
  move2on: [{ name: 'View Cellar' }, { name: 'Global', in: '[role=dialog]' }],
  moveok: [{ name: 'View The abandoned watchtower above the three rivers, lower level' }, { name: 'Personal', in: '[role=dialog]' }, { name: 'Move to personal', in: '[role=dialog]' }],
  moveerr: [{ name: 'View The abandoned watchtower above the three rivers, lower level' }, { name: 'Personal', in: '[role=dialog]' }, { name: 'Move to personal', in: '[role=dialog]' }],
  delete: [{ name: 'More for Cellar', row: 'Delete' }],
  inuse: [{ name: 'More for Cellar', row: 'Delete' }, { name: 'Delete', in: '[role=dialog]' }],
  upload: [{ name: 'Upload asset' }],
  zip: [{ name: 'Import ZIP' }],
  framing: [{ name: 'View Wandering merchant' }, { name: 'Adjust framing' }],
};

function Library() {
  const steps = [...(STATE === 'list' ? [{ name: 'List view' }] : []), ...(OPEN && STEPS[OPEN] ? STEPS[OPEN] : [])];
  usePress(steps.length ? steps : null);
  return <AssetLibraryPage />;
}

function Picker() {
  const [selected, setSelected] = useState<string | null>(STATE === 'empty' ? null : FILLED[1].id);
  usePress(OPEN === 'browse' ? [{ name: 'Browse Assets' }] : null);
  return (
    <div className="mx-auto w-full max-w-md rounded-xl border border-ink/12 bg-surface p-4">
      <AssetPicker label="Token picture" type={AssetType.TOKEN} selectedAssetId={selected} onSelect={(a) => setSelected(a?.id ?? null)} />
    </div>
  );
}

const INDEX: Array<[string, string]> = [
  ['library, grid', '?c=page'], ['library, list', '?c=page&state=list'], ['library, empty', '?c=page&state=empty'], ['library, error', '?c=page&state=error'], ['library, long', '?c=page&state=long'],
  ['detail, map', '?c=page&open=detail'], ['detail, token', '?c=page&open=token'], ['detail, audio', '?c=page&open=audio'], ['detail, avatar', '?c=page&open=avatar'], ['detail, read only', '?c=page&open=readonly'],
  ['move, one scope', '?c=page&open=moveone'], ['move, one scope chosen', '?c=page&open=move'], ['move, two scopes', '?c=page&open=move2'], ['move, one of two chosen', '?c=page&open=move2on'], ['move, done', '?c=page&open=moveok'], ['move, refused', '?c=page&open=moveerr'], ['delete question', '?c=page&open=delete'], ['still in use', '?c=page&open=inuse'], ['upload', '?c=page&open=upload'], ['ZIP import', '?c=page&open=zip'], ['framing dialog', '?c=page&open=framing'], ['framing dialog alone', '?c=framing'],
  ['picker, nothing chosen', '?c=picker&state=empty'], ['picker, chosen', '?c=picker'], ['picker, browsing', '?c=picker&open=browse'],
];

export default function Assets() {
  return (
    <AuthContext.Provider value={{ user: { id: ME, displayName: 'Arlo', platformRole: PlatformRole.USER, globalAssetManager: OPEN === 'move2' || OPEN === 'move2on' || OPEN === 'upload' || OPEN === 'zip' } } as never}>
      {ONLY === 'page' ? <Library /> : (
        <Page title="Assets (dev)">
          {ONLY === 'picker' && <Picker />}
          {ONLY === 'framing' && <FramingDialog open onClose={noop} assetId={FILLED[2].id} src={picture(idOf(FILLED[2].id))} name="Wandering merchant" />}
          {!ONLY && (
            <nav aria-label="States" className="text-sm text-ink-muted">
              <p className="mb-2">States</p>
              <ul className="flex flex-col gap-1">{INDEX.map(([name, q]) => <li key={q}><a className="underline" href={`/dev/assets${q}`}>{name}</a></li>)}</ul>
            </nav>
          )}
        </Page>
      )}
    </AuthContext.Provider>
  );
}
