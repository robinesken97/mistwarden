// Added for Mistwarden on 2026-12-22.
// ============================================
// The Handouts panel with sample data, for ui-check and the comparison with its
// sketch: a dev-only route (/dev/handouts, App.tsx, never in a production
// build). The panel is not mounted at the table yet, so the card and the panel
// head around it are drawn here. Requests are answered here; nothing is saved.
// The content is the sketch's own. Names: invented.
//
//   (none)     the GM's folders          ?player  a player's view (Jonas)
//   ?flat      one list without folders  ?empty   nothing handed out
//   ?nohit     a search without a hit    ?many    300 entries
//   ?long      long names                ?error   one list fails to load
//   ?loading   never arrives             ?upload  pictures being added
//   ?menu=add|row|folder|who             a menu open
//   ?dialog=who|rename|move|remove|add|big    a window open
//   ?theme=cozy-default                  a light theme
//   ?old=pictures|documents              today's panel, with the same data
// ============================================

import { useState } from 'react';
import { BookOpen, ChevronDown, Images, PanelLeftClose } from 'lucide-react';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { InPanelContext, PanelCloseContext, PanelTabsContext } from '@/components/ui/SlideOver';
import { wideTabSubtitle } from '@/components/campaign/sessionTabs';
import GalleryPanel from '@/components/campaign/GalleryPanel';
import HandoutsPanel from '@/components/campaign/HandoutsPanel';
import CampaignDocumentsPanel from '@/components/documents/CampaignDocumentsPanel';
import { SHEET_WIDTH } from '@/components/campaign/compact/BottomSheet';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { CampaignContext } from '@/contexts/CampaignContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import api from '@/services/api';
import { applyThemeColors, getThemeById } from '@/themes';
import type { CampaignDocument, GalleryPicture, PersonalNoteSummary } from '@/types';
import { cn } from '@/utils/cn';
import { GALLERY_VIEW_KEY, handoutFoldedKey } from '@/utils/handouts';
import { optionalStorage } from '@/utils/optionalStorage';
import { button, CAMPAIGN_ID, has, Harness, PLAYER, QUERY, type, useDrive, wait, waitFor } from './logNotesHarness';

const PEOPLE = [['p1', 'Jonas', 'Paladin'], ['p2', 'Mira', 'Wizard'], ['p3', 'Tomasz', 'Fighter'], ['p4', 'Lukas', 'Rogue']] as const;
const CAMPAIGN = {
  id: CAMPAIGN_ID, name: 'The Lantern Road', gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', userRole: PLAYER ? 'PLAYER' : 'GM', rules: {}, automation: {}, characters: [],
  memberships: [['dm', 'Arlo'], ...PEOPLE].map(([userId, displayName]) => ({ id: `m-${userId}`, userId, campaignId: CAMPAIGN_ID, role: userId === 'dm' ? 'GM' : 'PLAYER', characterIds: [], joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName } })),
};
const CAMPAIGN_CONTEXT = { campaign: CAMPAIGN, userRole: PLAYER ? 'PLAYER' : 'GM', refreshCampaign: async () => {}, trackEncumbrance: false } as never;

/** A day of this year, or a time today. */
const on = (month: number, day: number, hour = 12) => new Date(new Date().getFullYear(), month - 1, day, hour).toISOString();
const today = (hour: number, minute: number) => { const d = new Date(); d.setHours(hour, minute, 0, 0); return d.toISOString(); };

const svg = (body: string, box = '0 0 40 40') => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="xMidYMid slice">${body}</svg>`)}`;
const ramp = (id: string, stops: string, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops}</linearGradient>`;
const stop = (at: number, colour: string) => `<stop offset="${at}" stop-color="${colour}"/>`;
const PICTURES = {
  map: svg('<rect width="1440" height="1180" fill="#8db25c"/><path d="M-20 560C120 500 260 640 430 610S700 470 900 520 1250 700 1470 640" fill="none" stroke="#e6cf93" stroke-width="86"/><path d="M330 -20C380 160 250 300 300 460S480 760 430 1200" fill="none" stroke="#7fc3dc" stroke-width="64"/><g stroke="#7a7264" stroke-width="12"><rect x="560" y="260" width="430" height="300" fill="#eadbb0"/><rect x="930" y="330" width="260" height="270" fill="#f3e6c1"/><rect x="700" y="640" width="250" height="170" fill="#d8d2c2"/></g><g stroke="#6b4a2e" stroke-width="5"><rect x="1140" y="-10" width="210" height="120" fill="#d9764a"/><rect x="20" y="700" width="170" height="130" fill="#c9563f"/><rect x="1060" y="840" width="240" height="160" fill="#b9783f"/></g>', '0 0 1440 1180'),
  poster: svg(`${ramp('a', stop(0, '#6d5a44') + stop(1, '#3b2f25'), 0.35)}<rect width="40" height="40" fill="url(#a)"/><ellipse cx="20" cy="36" rx="13.5" ry="24" fill="#8d7656"/><circle cx="20" cy="15.2" r="7.5" fill="#b9a27c"/>`),
  mill: svg(`${ramp('a', stop(0, '#4a5468') + stop(0.48, '#4a5468') + stop(0.62, '#8a6a52') + stop(1, '#3f3327'))}<rect width="40" height="40" fill="url(#a)"/><circle cx="27.2" cy="13.6" r="5.5" fill="#e2b277"/>`),
  tower: svg(`${ramp('a', stop(0, '#4b3f63') + stop(0.6, '#2b2942') + stop(1, '#1d1c26'))}<rect width="40" height="40" fill="url(#a)"/><rect x="16" width="9" height="40" fill="#241f33"/>`),
};

const picture = (id: string, name: string, art: keyof typeof PICTURES, folder: string, updatedAt: string, shownToAll: boolean): GalleryPicture => ({
  id, assetId: id, name, folder, ...(PLAYER ? { shownAt: updatedAt } : { updatedAt }), shownToAll, shownTo: [], url: PICTURES[art], thumbnailUrl: PICTURES[art],
});
const document_ = (id: string, name: string, folder: string, linkedAt: string, extra: Partial<CampaignDocument> = {}): CampaignDocument => ({
  id, name, description: null, filename: `${id}.md`, originalName: `${id}.md`, mimeType: 'text/markdown', fileSize: 1_800,
  ...(PLAYER ? { shownAt: linkedAt } : { createdAt: linkedAt, linkedAt }),
  uploadedBy: { id: 'dm', displayName: 'Arlo' }, linkedBy: { id: 'dm', displayName: 'Arlo' }, shared: true, folder, hidden: false, canEdit: !PLAYER, ...extra,
});

const PHOTOS: GalleryPicture[] = [
  picture('map', 'Harbour map', 'map', '', today(20, 5), true),
  picture('wanted', 'Wanted poster', 'poster', 'Village', on(12, 14, 14), true),
  picture('mill', 'The old mill', 'mill', 'Village', on(12, 14, 9), true),
  picture('tower', 'Ruined tower', 'tower', 'Chapel', on(11, 30, 9), false),
];
const DOCS: CampaignDocument[] = [
  document_('letter', 'Letter from the mayor', 'Handouts/Village', today(19, 40), { hidden: true, shownTo: ['p1', 'p2'] }),
  document_('chapel', 'The Drowned Chapel', 'Handouts/Chapel', on(12, 7), { hidden: true, shownTo: [] }),
  document_('ferry', 'Ferry timetable', 'Handouts', on(11, 30, 18)),
  document_('laws', 'Harbour laws', 'Rules', on(11, 2)),
];
const LORE: PersonalNoteSummary = { id: 'lore', title: 'The keeper’s warning', kind: 'lore', folder: 'Lore', shared: false, createdAt: on(12, 12), updatedAt: on(12, 12) };

const LONG = 'A handout name that is far too long for the narrow column and has to wrap onto a second and even a third line';
const many = (): GalleryPicture[] => Array.from({ length: 300 }, (_, i) => picture(
  `m${i}`, `Sketch number ${i + 1}`, (['map', 'poster', 'mill', 'tower'] as const)[i % 4], (['', 'Village', 'Chapel'] as const)[i % 3], on(1 + (i % 11), 1 + (i % 27)), i % 2 === 0,
));

const listed = () => {
  if (has('empty')) return { pictures: [] as GalleryPicture[], documents: [] as CampaignDocument[], notes: [] as PersonalNoteSummary[] };
  let pictures = has('many') ? many() : PHOTOS;
  let documents = DOCS;
  if (has('long')) {
    pictures = pictures.map((p, i) => (i % 2 === 0 ? { ...p, name: `${LONG} (${p.name})`, folder: p.folder && 'The Sunken Library of the Seven Lantern Keepers' } : p));
    documents = documents.map((d, i) => (i % 2 === 0 ? { ...d, name: `${LONG} (${d.name})` } : d));
  }
  if (!PLAYER) return { pictures, documents, notes: [LORE] };
  // As the server answers a player (Jonas): only what he sees.
  return {
    pictures: pictures.filter((p) => p.shownToAll),
    documents: documents.filter((d) => !d.hidden || d.shownTo?.includes('p1')),
    notes: [] as PersonalNoteSummary[],
  };
};

const stub = api as unknown as Record<string, unknown>;
stub.listGallery = () => {
  if (has('loading')) return new Promise(() => {});
  if (has('error')) return Promise.reject(new Error('down'));
  return Promise.resolve({ pictures: listed().pictures, folders: PLAYER ? undefined : has('long') ? ['Village', 'The Sunken Library of the Seven Lantern Keepers'] : ['Village', 'Chapel'] });
};
stub.listCampaignDocuments = async () => ({ documents: listed().documents });
stub.listNotes = async () => ({ notes: listed().notes, folders: [] });
stub.getNote = async () => ({ note: { ...LORE, content: 'The lamp must never go out.' } });
stub.getCampaignCharacterOverview = async () => ({ characters: PEOPLE.map(([userId, name, cls]) => ({ id: userId, userId, name, data: { class: cls, level: 5 } })) });
stub.uploadAsset = () => new Promise(() => {});
stub.listAssets = async () => ({
  assets: [
    { id: 'a1', name: 'Notes on the local wildlife', filename: 'wildlife.pdf', scope: 'USER', uploadedById: 'dm' },
    { id: 'a2', name: 'House rules', filename: 'rules.md', scope: 'GLOBAL', uploadedById: 'dm' },
  ],
  pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
});

// The GM's view as the sketch opens it, set before the first render.
optionalStorage.setItem(GALLERY_VIEW_KEY, has('flat') ? 'all' : 'folders');
optionalStorage.setItem(handoutFoldedKey(CAMPAIGN_ID), JSON.stringify(has('long') || has('many') ? [] : ['Chapel', 'Rules']));

const find = (selector: string) => waitFor(() => document.querySelector<HTMLElement>(selector));
const press = async (name: string) => { (await waitFor(() => button(name)))?.click(); await wait(250); };
const contextMenu = (el: Element | null) => el?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

const OLD = QUERY.get('old');

function Frame() {
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useDrive(async () => {
    const theme = getThemeById(QUERY.get('theme') ?? '');
    if (theme) applyThemeColors(theme.colors);
    if (has('nohit')) { const box = await find('input[type=search]'); if (box) type(box as HTMLInputElement, 'zzz'); }
    if (has('upload')) {
      const input = await find('input[type=file]') as HTMLInputElement | null;
      if (input) {
        Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'cellar.png', { type: 'image/png' })] });
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    const menu = QUERY.get('menu');
    if (menu === 'add') (await find('button[aria-label="Add"]'))?.click();
    if (menu === 'row') (await find('button[aria-label="More for Harbour map"]'))?.click();
    if (menu === 'folder') contextMenu(await find('[data-menu="f:Village"]'));
    if (menu === 'who') (await find('[aria-label^="Who sees Harbour map"]'))?.click();
    const dialog = QUERY.get('dialog');
    if (dialog === 'big') (await find('button[aria-label="Open Harbour map"]'))?.click();
    if (dialog === 'add') { (await find('button[aria-label="Add"]'))?.click(); await wait(250); await press('Add from library'); }
    if (dialog === 'who') { (await find('[aria-label^="Who sees Letter"]'))?.click(); await wait(250); (await waitFor(() => [...document.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent === 'Players')))?.click(); }
    if (dialog === 'rename' || dialog === 'move' || dialog === 'remove') {
      (await find('button[aria-label="More for Harbour map"]'))?.click();
      await wait(250);
      await press(dialog === 'rename' ? 'Rename' : dialog === 'move' ? 'Move to folder' : 'Remove');
    }
  });

  return (
    <div className={cn('flex h-screen bg-canvas', compact ? 'items-end justify-center' : 'items-start p-2')}>
      <section
        aria-label="Handouts"
        className={cn('flex min-h-0 flex-col overflow-hidden border-float-edge bg-surface', compact ? cn('finger-controls h-[calc(100%-4rem)] rounded-t-2xl border-t', SHEET_WIDTH) : 'h-full w-96 rounded-2xl border')}
      >
        {/* The Documents tab draws its own head, inside the contexts below. */}
        {OLD !== 'documents' && <PanelHeader
          className="border-b border-hairline"
          icon={Images}
          title={OLD ? 'Gallery' : 'Handouts'}
          subtitle={OLD ? undefined : PLAYER ? 'What the DM shows you' : 'What you show your players'}
          actions={<>
            <div ref={setSlot} className="flex shrink-0 items-center gap-1" />
            <button type="button" aria-label="Fold panel" title="Fold panel" className="touch-hit inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] text-ink-secondary hover:bg-ink/5 hover:text-ink">
              {compact ? <ChevronDown className="size-4" aria-hidden="true" /> : <PanelLeftClose className="size-4" aria-hidden="true" />}
            </button>
          </>}
        />}
        <div className={cn('min-h-0 flex-1', OLD === 'documents' && 'flex flex-col')}>
          {OLD === 'pictures' ? <GalleryPanel /> : OLD === 'documents' ? (
            <InPanelContext.Provider value={true}>
              <PanelCloseContext.Provider value="fold">
                <PanelTabsContext.Provider value={{ title: 'Documents', subtitle: wideTabSubtitle('documents', !PLAYER), icon: BookOpen, tabs: null }}>
                  <CampaignDocumentsPanel isOpen onClose={() => {}} campaignId={CAMPAIGN_ID} isGM={!PLAYER} />
                </PanelTabsContext.Provider>
              </PanelCloseContext.Provider>
            </InPanelContext.Provider>
          ) : <HandoutsPanel headSlot={slot} />}
        </div>
      </section>
    </div>
  );
}

export default function HandoutsDev() {
  return (
    <Harness tab="notes">
      <CampaignContext.Provider value={CAMPAIGN_CONTEXT}>
        <Frame />
      </CampaignContext.Provider>
    </Harness>
  );
}
