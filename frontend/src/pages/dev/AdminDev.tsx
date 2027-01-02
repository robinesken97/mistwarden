// Added for Mistwarden on 2026-12-25.
// ============================================
// The admin page with a sample server: a dev-only route (/dev/admin, App.tsx,
// never in a production build). The real AdminPage; its requests are answered
// here, nothing is saved. Query states:
//   ?state=loading   nothing has answered yet
//   ?state=error     every request fails
//   ?state=empty     nothing to list yet
//   ?state=degraded  the server's live connections are down, the disk is nearly full
//   ?tables=none     Library: no encounter budget and no feature rules stored
//   ?imports=refuse  Library: the server refuses every file of Tables and rules
//   ?names=60        Library: so many more names in several books, every second with a choice, one with a book of a very long title
// Library, Tables and rules: any .json file is taken. Roll tables answer a check with counts, a missing table and a warning;
// feature rules ({"mappings": [{"name": "a"}, {"name": "b"}, {"name": "c"}]}) store the first, refuse the second, warn of the third.
// ============================================

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/contexts/AuthContext';
import AdminPage from '@/pages/AdminPage';
import api from '@/services/api';

const STATE = new URLSearchParams(window.location.search).get('state') ?? 'default';
const EMPTY = STATE === 'empty';
const NO_TABLES = EMPTY || new URLSearchParams(window.location.search).get('tables') === 'none';
const NAMES = Number(new URLSearchParams(window.location.search).get('names')) || 0;
const REFUSE = new URLSearchParams(window.location.search).get('imports') === 'refuse';

const CONTEXT = {
  user: { id: 'u-maren', email: 'maren@example.org', displayName: 'Maren', avatarUrl: null, platformRole: 'ADMIN' },
  authenticated: true, loading: false, serverUnreachable: false,
  logout: async () => {}, refreshUser: async () => {},
} as never;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const MB = 1024 * 1024;

const account = (id: string, displayName: string, o: Record<string, unknown> = {}) => ({
  id, displayName, email: `${id.slice(2)}@example.org`, platformRole: 'USER', globalAssetManager: false,
  templateEditor: false, mfaEnabled: false, avatarUrl: null, bio: null, createdAt: ago(110 * DAY),
  updatedAt: ago(DAY), lastLoginAt: ago(2 * HOUR), isApproved: true, ...o,
});
const USERS = EMPTY ? [] : [
  account('u-pia', 'Pia Lindner', { isApproved: false, createdAt: ago(2 * DAY), lastLoginAt: null }),
  account('u-maren', 'Maren', { platformRole: 'ADMIN', mfaEnabled: true, templateEditor: true, globalAssetManager: true }),
  account('u-jonas', 'Jonas', { templateEditor: true }),
  account('u-ilse', 'Ilse', { mfaEnabled: true, signInLockedUntil: new Date(Date.now() + HOUR).toISOString(), lastLoginAt: ago(3 * DAY) }),
  account('u-konstantin', 'Konstantin Aurelius Weidenbach', { lastLoginAt: null, createdAt: ago(9 * DAY) }),
];

const STATS = {
  userCount: EMPTY ? 1 : 9, campaignCount: EMPTY ? 0 : 4, activeCampaignCount: EMPTY ? 0 : 3,
  totalStorageBytes: EMPTY ? 0 : 2048 * MB, activeSessionCount: EMPTY ? 0 : 1, sessionCount: EMPTY ? 0 : 27,
  characterCount: EMPTY ? 0 : 14, mapCount: EMPTY ? 0 : 23,
  assetBreakdown: EMPTY ? [] : [
    { type: 'MAP', count: 23, sizeBytes: 1310 * MB }, { type: 'TOKEN', count: 41, sizeBytes: 96 * MB },
    { type: 'AUDIO', count: 12, sizeBytes: 590 * MB }, { type: 'AVATAR', count: 6, sizeBytes: 4 * MB },
    { type: 'DOCUMENT', count: 5, sizeBytes: 48 * MB },
  ],
  pendingApprovals: EMPTY ? 0 : 1,
  uploadsDisk: { totalBytes: 233_000 * MB, freeBytes: (STATE === 'degraded' ? 18_000 : 190_000) * MB, usedPercent: STATE === 'degraded' ? 92 : 18, warning: STATE === 'degraded' },
};
const HEALTH = STATE === 'degraded'
  ? { status: 'degraded', services: { api: 'ok', database: 'ok', websocket: 'error' }, connections: 0 }
  : { status: 'healthy', services: { api: 'ok', database: 'ok', websocket: 'ok' }, connections: 2 };

const SETTINGS = {
  id: 's', instanceName: 'Mistwarden', timezone: 'UTC', allowRegistration: true, requireAdminApproval: true,
  inviteLinksCreateAccounts: true, usersCreateCampaigns: true, usersReadImportedTexts: true, themeId: 'mistwarden', customThemeColors: null, fontId: 'mistwarden',
  customLogoUrl: null, customFaviconUrl: null, customMascotUrl: null,
};
const CONFIG = {
  uploadLimits: { MAP: 50 * MB, TOKEN: 10 * MB, AUDIO: 25 * MB, AVATAR: 5 * MB, DOCUMENT: 25 * MB },
  sessionTimeoutMs: DAY, rememberMeTimeoutMs: 30 * DAY,
  smtp: { configured: !EMPTY, host: 'smtp.example.org', port: 587, user: null, secure: false },
};

const counts = (creatures: number, spells: number, items: number, classes: number, subclasses: number, species: number, backgrounds: number, feats: number) =>
  ({ creatures, spells, items, classes, subclasses, species, backgrounds, feats, tables: creatures === 14 ? 19 : 0 });
const LONG_BOOK = 'custom:quill';
const LIBRARY = {
  sources: EMPTY ? [] : [
    { tag: 'srd', name: 'SRD 5.1', edition: '2014', builtIn: true, importedAt: ago(200 * DAY), counts: counts(320, 319, 362, 12, 12, 9, 1, 1) },
    { tag: 'custom:hog', name: 'Harbour of Glass', edition: '2014', builtIn: false, importedAt: ago(19 * DAY), counts: counts(14, 6, 11, 1, 2, 0, 1, 0) },
    { tag: 'custom:vow', name: 'Vault of Winter', edition: '2014', builtIn: false, importedAt: ago(5 * DAY), dmOnly: true, counts: counts(3, 2, 5, 0, 0, 1, 0, 1) },
    { tag: 'custom:ash', name: 'Ashes of the Old Road, the long second printing', edition: '2024', builtIn: false, importedAt: ago(3 * DAY), counts: counts(2, 0, 4, 0, 0, 1, 0, 2) },
    ...(NAMES ? [{ tag: LONG_BOOK, name: 'The Long Quill Almanac of Tides, Lanterns, Marshes and Everything the Harbour Forgot', edition: '2014', builtIn: false, importedAt: ago(2 * DAY), counts: counts(0, 0, 0, 0, 0, 30, 0, 30) }] : []),
  ],
  duplicates: EMPTY ? [] : [
    { kind: 'spells', name: 'Fire Bolt', sources: ['srd', 'custom:hog'], shown: ['srd', 'custom:hog'] },
    { kind: 'creatures', name: 'Bandit', sources: ['srd', 'custom:hog'], shown: ['srd', 'custom:hog'] },
    { kind: 'classes', name: 'Warden', sources: ['srd', 'custom:hog'], shown: ['custom:hog'] },
    { kind: 'feats', name: 'Tide Reader', sources: ['custom:hog', 'custom:vow'], shown: ['custom:hog'], dmOnly: ['custom:vow'] },
    { kind: 'species', name: 'Moss Folk', sources: ['custom:ash', 'custom:hog', 'custom:vow', 'srd'], dmOnly: ['custom:vow'], shown: ['custom:hog'], versions: [{ edition: '2014', fullest: 'custom:hog', sources: ['custom:ash', 'custom:hog', 'srd'], shown: null as string | null }] },
    { kind: 'subclasses', name: 'Order of the Tide', className: 'Warden', sources: ['custom:ash', 'custom:hog'], shown: ['custom:hog'], versions: [{ edition: '2014', fullest: 'custom:hog', sources: ['custom:ash', 'custom:hog'], shown: 'custom:ash' as string | null }] },
    ...Array.from({ length: NAMES }, (_, i) => {
      const sources = i % 3 === 0 ? [LONG_BOOK, 'custom:hog', 'srd'] : ['custom:ash', 'custom:hog'];
      const shown = { kind: ['species', 'feats', 'backgrounds'][i % 3], name: `Sample Name ${i + 1}`, sources, shown: [sources[0]] };
      return i % 2 ? { ...shown, versions: undefined } : { ...shown, versions: [{ edition: '2014', fullest: sources[0], sources, shown: null as string | null }] };
    }),
  ],
};
/** DM only: what differs from its book, and what a search finds. */
let entries = EMPTY ? [] : [
  { kind: 'items', id: 'e1', name: 'Bell of the Deep', source: 'custom:ash', dmOnly: true, ownMark: true },
  { kind: 'spells', id: 'e2', name: 'Winter Light', source: 'custom:vow', dmOnly: false, ownMark: true },
  { kind: 'creatures', id: 'e3', name: 'The Frozen Steward', source: 'custom:vow', dmOnly: true, ownMark: false },
];
const CLASSES = EMPTY ? [] : ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard']
  .map((name, i) => ({ id: `c${i}`, name, index: name.toLowerCase(), source: 'srd', icon: null, hitDie: 8 }));

const asset = (id: string, type: string, scope: string, name: string, size: number, uploadedById: string | null = 'u-maren', campaignId: string | null = null) =>
  ({ id, type, scope, name, originalName: name, filename: `${id}.bin`, mimeType: 'image/png', fileSize: size, uploadedById, campaignId,
     description: null, tags: [], createdAt: ago(DAY), updatedAt: ago(DAY),
     uploadedBy: uploadedById ? { id: uploadedById, displayName: uploadedById === 'u-maren' ? 'Maren' : 'Jonas' } : null,
     campaign: campaignId ? { id: campaignId, name: 'Harbour of Glass' } : null });
const ASSETS = EMPTY ? [] : [
  asset('a1', 'MAP', 'CAMPAIGN', 'Drowned chapel', 4.2 * MB, 'u-maren', 'hog'),
  asset('a2', 'AUDIO', 'USER', 'Tide bells', 6.1 * MB, 'u-jonas'),
  asset('a3', 'TOKEN', 'GLOBAL', 'Lighthouse keeper', 0.3 * MB),
  asset('a4', 'DOCUMENT', 'GLOBAL', 'Letter from the harbour master with a very long file name indeed', 1.4 * MB, null),
];
const ORPHANS = { files: EMPTY ? [] : [
  { path: 'maps/1738-chapel-old.png', size: 4.2 * MB, modifiedAt: ago(30 * DAY) },
  { path: 'tokens/keeper-copy.png', size: 0.2 * MB, modifiedAt: ago(52 * DAY) },
], total: EMPTY ? 0 : 2, totalBytes: EMPTY ? 0 : 4.4 * MB, recent: EMPTY ? 0 : 1, minimumAgeMinutes: 60 };

const BACKUPS = EMPTY ? [] : [0, 1, 2].map((d) => ({ filename: `mistwarden-backup-2026-12-${23 - d}T03-00-00.zip`, sizeBytes: (1950 - d * 40) * MB, createdAt: ago(d * DAY + 3 * HOUR) }));

const online = (u: ReturnType<typeof account>, expires: number) => ({ id: u.id, email: u.email, displayName: u.displayName, platformRole: u.platformRole, lastLoginAt: u.lastLoginAt, sessionExpiry: new Date(Date.now() + expires).toISOString() });
const ACTIVITY = {
  onlineUsers: EMPTY ? [] : [online(USERS[1], 20 * HOUR), online(USERS[2], 29 * DAY)],
  recentUsers: USERS.map((u) => ({ id: u.id, email: u.email, displayName: u.displayName, platformRole: u.platformRole, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, mfaEnabled: u.mfaEnabled, isApproved: u.isApproved })),
  recentSessions: EMPTY ? [] : [
    { id: 'g1', sessionNumber: 12, startedAt: ago(2 * HOUR), endedAt: null, campaign: { id: 'hog', name: 'Harbour of Glass' } },
    { id: 'g2', sessionNumber: 4, startedAt: ago(5 * DAY), endedAt: ago(5 * DAY - 3 * HOUR), campaign: { id: 'ash', name: 'Ashes of the Old Road' } },
  ],
  recentLogs: EMPTY ? [] : [
    { id: 'l1', level: 'INFO', message: 'Updated system settings', action: 'SETTINGS', userId: 'u-maren', actor: { id: 'u-maren', email: 'maren@example.org', displayName: 'Maren' }, context: { changes: { instanceName: { from: 'Mistwarden', to: 'Harbour Table' } } }, createdAt: ago(HOUR) },
    { id: 'l2', level: 'WARNING', message: 'Sign-ins to ilse@example.org locked', userId: null, actor: null, context: null, createdAt: ago(5 * HOUR) },
    { id: 'l3', level: 'ERROR', message: 'A backup could not be made', userId: 'u-maren', actor: { id: 'u-maren', email: 'maren@example.org', displayName: 'Maren' }, context: null, createdAt: ago(3 * DAY) },
  ],
};

const never = () => new Promise<never>(() => {});
const answer = <T,>(value: T) => () => (STATE === 'loading' ? never() : STATE === 'error' ? Promise.reject(new Error('The server did not answer.')) : Promise.resolve(value));
const ok = async () => ({ message: 'ok' });

let encounter: { table: object | null; updatedAt: string | null } = NO_TABLES ? { table: null, updatedAt: null } : { table: {}, updatedAt: ago(6 * DAY) };
const FEATURE_RULES = NO_TABLES ? [] : ['iron vow', 'tide step', 'glass edge'].map((name) => ({ kind: 'class', owner: 'warden', name, source: 'Harbour of Glass', mapping: { uses: { max: 1, recharge: 'long' } }, updatedAt: ago(6 * DAY) }));
const refused = (message: string) => Promise.reject({ response: { status: 400, data: { message } } });
let sent = 0;

Object.assign(api as unknown as Record<string, unknown>, {
  getAdminStats: answer(STATS),
  getAdminHealth: answer(HEALTH),
  getAdminSettings: answer(SETTINGS),
  updateAdminSettings: answer(SETTINGS),
  getAdminConfig: answer(CONFIG),
  testAdminSmtp: answer({ message: 'A test email was sent to maren@example.org.' }),
  listUsers: answer({ users: USERS }),
  createAdminUser: answer({ user: USERS[0], emailSent: false, temporaryPassword: 'ABCD-EFGH-IJKL-MNOP' }),
  adminResetUserPassword: answer({ temporaryPassword: 'ABCD-EFGH-IJKL-MNOP' }),
  inviteAdminUser: answer({ user: USERS[0], expiresInDays: 7 }),
  getAdminActivity: answer(ACTIVITY),
  getAdminLibrary: async () => answer({ ...LIBRARY })(),
  updateAdminLibrarySource: async (tag: string, data: object) => { LIBRARY.sources = LIBRARY.sources.map((s) => (s.tag === tag ? { ...s, ...data } : s)); return {}; },
  listAdminLibraryEntries: async (search: string) => ({ entries: entries.filter((e) => (search ? e.name.toLowerCase().includes(search.toLowerCase()) : e.ownMark)), more: false }),
  setLibraryEntryDmOnly: async (_kind: string, id: string, dmOnly: boolean) => { entries = entries.map((e) => (e.id === id ? { ...e, dmOnly, ownMark: dmOnly !== (e.source === 'custom:vow') } : e)); return {}; },
  setAdminShownVersion: async ({ name, source }: { name: string; source: string | null }) => {
    for (const d of LIBRARY.duplicates) if (d.name === name && d.versions) d.versions = d.versions.map((v) => ({ ...v, shown: source }));
  },
  getEncounterTable: () => answer(encounter)(),
  putEncounterTable: async () => (REFUSE ? refused('thresholds: Too small: expected array to have >=20 items; counts.2.to: The last range is open (null)') : (encounter = { table: {}, updatedAt: ago(0) })),
  deleteEncounterTable: async () => { encounter = { table: null, updatedAt: null }; },
  putLibraryTables: async ({ dryRun }: { dryRun: boolean }) => (REFUSE ? refused('Table "tide-finds": The rows leave 6 of the die out') : {
    source: 'custom:hog', dryRun, counts: { imported: 6, updated: 2, unchanged: 11, deleted: 1 },
    missing: [{ source: 'custom:ash', key: 'embers-and-omens' }], warnings: ['custom:hog is stored as a 2014 source: this import makes everything of it 2024'],
  }),
  listAdminFeatureMappings: answer(FEATURE_RULES),
  putFeatureMapping: async () => {
    const at = sent++ % 3;
    if (REFUSE || at === 1) return refused('mapping.uses.recharge: Invalid option: expected one of "short", "long", "dawn"');
    return at === 2 ? { warnings: ['rider: no damage type given, so its damage has the weapon\'s type'] } : {};
  },
  listCampaignClasses: answer({ classes: CLASSES, subclasses: [] }),
  listCampaignCharacterOptions: answer({ species: [{ id: 's1', name: 'Elf', source: 'srd' }, { id: 's2', name: 'Moss Folk', source: 'custom:hog' }], backgrounds: [], feats: [{ id: 'f1', name: 'Grappler', source: 'srd', description: 'You grapple with ease.' }, { id: 'f2', name: 'Iron Vow', source: 'custom:hog' }] }),
  setOptionIcon: ok,
  listAssets: answer({ assets: ASSETS, pagination: { total: EMPTY ? 0 : 87, page: 1, totalPages: EMPTY ? 1 : 15, limit: 6 } }),
  adminListAllCampaigns: answer({ campaigns: [{ id: 'hog', name: 'Harbour of Glass' }] }),
  listOrphanedFiles: answer(ORPHANS),
  listAdminBackups: answer(BACKUPS),
  createAdminBackup: ok,
  getAssetUrl: () => '',
  // `?form`: one is uploaded (read as unreadable), for Remove and its question.
  getSheetForm: async () => { if (new URLSearchParams(window.location.search).has('form')) return new ArrayBuffer(0); throw { response: { status: 404 } }; },
  getUserPreferences: async () => ({}),
});

export default function AdminDev() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <AuthContext.Provider value={CONTEXT}>
      <QueryClientProvider client={client}>
        <AdminPage />
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}
