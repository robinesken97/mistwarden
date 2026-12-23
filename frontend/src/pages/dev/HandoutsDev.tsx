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
import { listed, LORE, PEOPLE } from './handoutsSample';
import { cn } from '@/utils/cn';
import { GALLERY_VIEW_KEY, handoutFoldedKey } from '@/utils/handouts';
import { optionalStorage } from '@/utils/optionalStorage';
import { button, CAMPAIGN_ID, has, Harness, PLAYER, QUERY, type, useDrive, wait, waitFor } from './logNotesHarness';

const CAMPAIGN = {
  id: CAMPAIGN_ID, name: 'The Lantern Road', gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', userRole: PLAYER ? 'PLAYER' : 'GM', rules: {}, automation: {}, characters: [],
  memberships: [['dm', 'Arlo'], ...PEOPLE].map(([userId, displayName]) => ({ id: `m-${userId}`, userId, campaignId: CAMPAIGN_ID, role: userId === 'dm' ? 'GM' : 'PLAYER', characterIds: [], joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName } })),
};
const CAMPAIGN_CONTEXT = { campaign: CAMPAIGN, userRole: PLAYER ? 'PLAYER' : 'GM', refreshCampaign: async () => {}, trackEncumbrance: false } as never;

const stub = api as unknown as Record<string, unknown>;
stub.listGallery = () => {
  if (has('loading')) return new Promise(() => {});
  if (has('error')) return Promise.reject(new Error('down'));
  return Promise.resolve({ pictures: listed(PLAYER, has).pictures, folders: PLAYER ? undefined : has('long') ? ['Village', 'The Sunken Library of the Seven Lantern Keepers'] : ['Village', 'Chapel'] });
};
stub.listCampaignDocuments = async () => ({ documents: listed(PLAYER, has).documents });
stub.listNotes = async () => ({ notes: listed(PLAYER, has).notes, folders: [] });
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
                <PanelTabsContext.Provider value={{ title: 'Documents', subtitle: wideTabSubtitle('handouts', !PLAYER), icon: BookOpen, tabs: null }}>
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
