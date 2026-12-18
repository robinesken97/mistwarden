// Added for Mistwarden on 2026-12-15.
// ============================================
// The Notes tab, its Drafts list and the Documents panel with sample data, for
// ui-check and the panel waves: a dev-only route (/dev/notes, App.tsx, never
// in a production build). The real PersonalNotes (with AiDraftsList inside
// its Drafts segment) in the rail or the dock; the real
// CampaignDocumentsPanel in the Library panel slot or sheet, wrapped as
// CampaignPage.tsx 294 to 318 does. Requests are answered here
// (logNotesHarness.tsx); nothing is saved.
//
// Notes tab (GM; add ?player for Ilse's view, Drafts is the GM's):
//   (none)      folders (one nested), notes in no folder, Notes segment
//   ?empty      no notes     ?long  60 notes in 3 folders, long names
//   ?sessions   the Sessions segment     ?folded  the folders folded
//   ?search=pier    the search typed
//   ?open       the first note opened (rendered)    &edit  in the editor
//   &delete     the delete dialog    &move  the Move to folder dialog
//   ?error      the list fails to load
//   ?drafts     the GM's Drafts segment: 4 drafts; &empty none, &long 30,
//               &error fails, &loading never arrives, &open the first expanded
// Documents (?docs; ?docs&player for a player):
//   (none)      Lore, Handouts, a hidden lore note and a hidden handout
//   &empty &long (60) &error &loading &search=ledger
//   &menu       the first row's ⋯ menu    &move  Move to folder dialog
//   &remove     the remove dialog         &picker  Add from library (GM)
//   &note       a lore note opened in its editor (PersonalNotes only)
// Names: invented.
// ============================================

import { InPanelContext, PanelCloseContext, PanelTabsContext } from '@/components/ui/SlideOver';
import { BookOpen } from 'lucide-react';
import { AssetScope, AssetType, type Asset, type CampaignDocument, type NoteKind, type PersonalNote, type PersonalNoteSummary } from '@/types';
import type { AiDraftSummary } from '@/types/aiHelp';
import api from '@/services/api';
import PersonalNotes from '@/components/campaign/PersonalNotes';
import CampaignDocumentsPanel from '@/components/documents/CampaignDocumentsPanel';
import { wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { optionalStorage } from '@/utils/optionalStorage';
import { ago, button, CAMPAIGN_ID, Harness, has, PanelFrame, PLAYER, QUERY, type, useDrive, wait, waitFor } from './logNotesHarness';

const LONG_TITLE = 'A note title that is far too long for the narrow column and has to wrap onto a second and even a third line';

const note = (id: string, title: string, folder: string | null, minutes: number, extra: Partial<PersonalNoteSummary> = {}): PersonalNoteSummary => ({
  id, title, kind: 'note', folder, createdAt: ago(minutes + 60), updatedAt: ago(minutes), ...extra,
});

const FOLDERS = ['Harbor Town', 'Harbor Town/Docks', 'Ruins'];
const NOTES: PersonalNoteSummary[] = [
  note('n1', 'The harbormaster owes a favor', 'Harbor Town', 60 * 30),
  note('n2', 'Smugglers use the third pier', 'Harbor Town/Docks', 60 * 50),
  note('n3', 'Map of the lower vault', 'Ruins', 60 * 75),
  note('n4', 'Questions for Arlo', null, 60 * 2),
  note('n5', 'Shopping list', null, 60 * 200),
  note('s1', 'Session 1 — 2 Dec 2026', null, 60 * 24 * 12, { kind: 'session' }),
  note('s2', 'Session 2 — 9 Dec 2026', null, 60 * 24 * 5, { kind: 'session' }),
];
const LONG_FOLDERS = ['Harbor Town', 'Harbor Town/Docks', 'The Sunken Library of the Seven Lantern Keepers'];
const LONG_NOTES: PersonalNoteSummary[] = Array.from({ length: 60 }, (_, i) => note(`l${i}`, i % 4 === 0 ? `${LONG_TITLE} (${i + 1})` : `Note number ${i + 1}`, i % 5 === 4 ? null : LONG_FOLDERS[i % 3], 60 * (i + 1)));

const BODY = '## What I know\n\n- The harbormaster **owes** Tamsin a favor.\n- The third pier is [watched](https://example.com) at night.\n\nA longer paragraph that has to wrap over a few lines of the narrow column so the rendered note shows its measure and its line height.\n';

const stub = api as unknown as Record<string, unknown>;

// ---- notes ----
const asKind = (kind: NoteKind) => kind;
if (has('sessions')) optionalStorage.setItem(`mistwarden.notes.kind.${CAMPAIGN_ID}`, asKind('session'));
else optionalStorage.setItem(`mistwarden.notes.kind.${CAMPAIGN_ID}`, asKind('note'));
if (has('folded')) optionalStorage.setItem(`mistwarden.noteFolders.${CAMPAIGN_ID}.note`, JSON.stringify(FOLDERS));
else optionalStorage.setItem(`mistwarden.noteFolders.${CAMPAIGN_ID}.note`, '[]');

const LORE: PersonalNoteSummary[] = [
  note('g1', 'The Lantern Wardens', 'Lore', 60 * 40, { kind: 'lore', shared: true }),
  note('g2', 'What the cult really wants', 'Lore/Secrets', 60 * 60, { kind: 'lore', shared: false }),
];
const DOCS: CampaignDocument[] = [
  { id: 'd1', name: 'Harbor Town ledger', description: null, filename: 'ledger.pdf', originalName: 'ledger.pdf', mimeType: 'application/pdf', fileSize: 482_000, createdAt: ago(60 * 24 * 6), uploadedBy: { id: 'dm', displayName: 'Arlo' }, linkedAt: ago(60 * 24 * 6), linkedBy: { id: 'dm', displayName: 'Arlo' }, shared: false, folder: 'Handouts', hidden: false, canEdit: false },
  { id: 'd2', name: 'Letter from the harbormaster', description: null, filename: 'letter.md', originalName: 'letter.md', mimeType: 'text/markdown', fileSize: 1_800, createdAt: ago(60 * 24 * 2), uploadedBy: { id: 'dm', displayName: 'Arlo' }, linkedAt: ago(60 * 24 * 2), linkedBy: { id: 'dm', displayName: 'Arlo' }, shared: true, folder: 'Handouts', hidden: true, canEdit: true },
];
const LONG_DOCS: CampaignDocument[] = Array.from({ length: 60 }, (_, i) => ({ ...DOCS[i % 2], id: `ld${i}`, name: i % 3 === 0 ? `${LONG_TITLE} (${i + 1})` : `Handout number ${i + 1}`, folder: i % 2 ? 'Handouts' : 'Handouts/Maps', hidden: i % 4 === 0 }));

const noteBody = (id: string): PersonalNote => {
  const summary = [...NOTES, ...LONG_NOTES, ...LORE].find((n) => n.id === id) ?? NOTES[0];
  return { ...summary, content: has('empty') ? '' : BODY };
};

const listed = (): PersonalNoteSummary[] => {
  if (has('empty')) return PLAYER ? [] : has('docs') ? [] : [];
  const mine = has('long') ? LONG_NOTES : NOTES;
  if (has('docs')) return PLAYER ? [{ ...LORE[0], fromGm: true }] : has('long') ? [] : LORE;
  return mine;
};
stub.listNotes = async () => {
  if (has('error')) throw new Error('Could not reach the server.');
  return { notes: listed(), folders: has('docs') ? ['Lore', 'Lore/Secrets'] : has('long') ? LONG_FOLDERS : FOLDERS };
};
stub.getNote = async (_c: string, id: string) => ({ note: noteBody(id) });
stub.createNote = async (_c: string, title: string) => ({ note: { ...NOTES[0], id: 'new', title, content: '' } });
stub.updateNote = async (_c: string, id: string) => ({ note: noteBody(id) });
stub.deleteNote = async () => ({});
stub.orderNoteFolders = async () => ({ folders: FOLDERS });
stub.getAiHelpStatus = async () => ({ serverEnabled: true, allowed: true, limit: 10, used: 2, left: 8 });

// ---- drafts ----
const draft = (i: number, long = false): AiDraftSummary => ({
  id: `a${i}`, kind: i % 2 ? 'session-summary' : 'backstory', label: i % 2 ? 'Session 2' : 'Tamsin', user: { id: 'p1', displayName: i % 3 ? 'Ilse' : 'A player with a rather long display name' },
  text: long || i === 0 ? 'Tamsin grew up on the docks of Harbor Town, hauling nets for a harbormaster who never learned her name.\n\nThe night the lanterns went out, she followed the smugglers to the third pier and has been looking over her shoulder ever since.' : 'A short draft.', createdAt: ago(60 * (i + 1) * 5),
});
stub.listAiDrafts = (): Promise<{ drafts: AiDraftSummary[] }> => {
  if (has('loading')) return new Promise(() => {});
  if (has('error')) return Promise.reject(new Error('Could not reach the server.'));
  return Promise.resolve({ drafts: has('empty') ? [] : Array.from({ length: has('long') ? 30 : 4 }, (_, i) => draft(i)) });
};

// ---- documents ----
stub.listCampaignDocuments = async () => {
  if (has('loading')) return new Promise(() => {});
  if (has('error')) throw new Error('Could not reach the server.');
  const docs = has('empty') ? [] : has('long') ? LONG_DOCS : DOCS;
  return { documents: PLAYER ? docs.filter((d) => !d.hidden) : docs };
};
stub.updateCampaignDocument = async () => ({});
stub.unlinkCampaignDocument = async () => ({});
stub.linkCampaignDocument = async () => ({});
const MINE: Asset[] = [
  { id: 'a1', type: AssetType.DOCUMENT, scope: AssetScope.USER, uploadedById: 'dm', campaignId: null, filename: 'bestiary.pdf', originalName: 'bestiary.pdf', mimeType: 'application/pdf', fileSize: 2_400_000, name: 'Notes on the local wildlife', description: null, tags: [], createdAt: ago(60 * 24 * 9) },
  { id: 'a2', type: AssetType.DOCUMENT, scope: AssetScope.GLOBAL, uploadedById: 'dm', campaignId: null, filename: 'rules.md', originalName: 'rules.md', mimeType: 'text/markdown', fileSize: 9_000, name: 'House rules', description: null, tags: [], createdAt: ago(60 * 24 * 20) },
];
stub.listAssets = async () => ({ assets: MINE, pagination: { page: 1, limit: 100, total: MINE.length, totalPages: 1 } });

const press = async (name: string) => { const b = await waitFor(() => button(name)); b?.click(); await wait(250); return b; };

function Notes() {
  useDrive(async () => {
    const search = QUERY.get('search');
    if (has('drafts')) {
      await press('Drafts');
      if (has('open')) await press('Show the draft');
      return;
    }
    if (search) {
      const box = await waitFor(() => document.querySelector<HTMLInputElement>('input[type=search]'));
      if (box) type(box, search);
      return;
    }
    if (!has('open')) return;
    const first = await waitFor(() => [...document.querySelectorAll<HTMLButtonElement>('li button')].find((b) => b.textContent?.includes(has('sessions') ? 'Session 1' : 'Smugglers')));
    first?.click();
    await wait(400);
    if (has('edit')) await press('Edit');
    if (has('delete')) await press('Delete note');
    if (has('move')) { const more = await waitFor(() => document.querySelector<HTMLElement>('[aria-label^="More for"]')); more?.click(); await wait(300); await press('Move to folder…'); }
  });
  return <PanelFrame tab="notes"><PersonalNotes /></PanelFrame>;
}

function Docs() {
  useDrive(async () => {
    const search = QUERY.get('search');
    if (search) { const box = await waitFor(() => document.querySelector<HTMLInputElement>('input[type=search]')); if (box) type(box, search); return; }
    if (has('picker')) {
      const add = await waitFor(() => document.querySelector<HTMLElement>('[aria-label="Add"]'));
      add?.click(); await wait(300); await press('Add from library'); return;
    }
    const more = has('menu') || has('move') || has('remove') ? await waitFor(() => document.querySelector<HTMLElement>('[aria-label^="More for"]')) : null;
    if (more) {
      more.click(); await wait(300);
      if (has('move')) await press('Move to folder…');
      if (has('remove')) await press(has('long') ? 'Delete' : 'Delete');
    }
    if (has('note')) (await waitFor(() => document.querySelector<HTMLElement>('[aria-label^="Open The Lantern"]')))?.click();
  });
  const player = PLAYER;
  return (
    <PanelFrame tab="notes" library>
      <InPanelContext.Provider value={true}>
        <PanelCloseContext.Provider value="fold">
          <PanelTabsContext.Provider value={{ title: 'Documents', subtitle: wideTabSubtitle('documents', !player), icon: BookOpen, tabs: null }}>
            <CampaignDocumentsPanel isOpen onClose={() => {}} campaignId={CAMPAIGN_ID} isGM={!player} />
          </PanelTabsContext.Provider>
        </PanelCloseContext.Provider>
      </InPanelContext.Provider>
    </PanelFrame>
  );
}

export default function NotesDev() {
  return <Harness tab="notes">{has('docs') ? <Docs /> : <Notes />}</Harness>;
}
