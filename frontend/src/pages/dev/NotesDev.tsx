// Added for Mistwarden on 2026-12-15.
// ============================================
// The Notes tab and its Drafts list with sample data, for ui-check and the
// panel waves: a dev-only route (/dev/notes, App.tsx, never in a production
// build). The real PersonalNotes (with AiDraftsList inside its Drafts
// segment) in the rail or the dock. Requests are answered here
// (logNotesHarness.tsx); nothing is saved.
//
// Notes tab (GM; add ?player for Ilse's view, Drafts is the GM's):
//   (none)      folders (one nested), notes in no folder, Notes segment
//   ?empty      no notes     ?long  60 notes in 3 folders, long names (?long=306: that many)
//   ?sessions   the Sessions segment     ?folded  the folders folded
//   ?search=pier    the search typed
//   ?open       the first note opened (rendered)    &edit  in the editor, the formatting bar under the field
//   &delete     the delete dialog    &move  the Move to folder dialog
//   ?error      the list fails to load
//   ?drafts     the GM's Drafts segment: 4 drafts; &empty none, &long 30,
//               &error fails, &loading never arrives, &open the first expanded
// Names: invented.
// ============================================

import { type NoteKind, type PersonalNote, type PersonalNoteSummary } from '@/types';
import type { AiDraftSummary } from '@/types/aiHelp';
import api from '@/services/api';
import PersonalNotes from '@/components/campaign/PersonalNotes';
import { optionalStorage } from '@/utils/optionalStorage';
import { ago, button, CAMPAIGN_ID, Harness, has, PanelFrame, QUERY, type, useDrive, wait, waitFor } from './logNotesHarness';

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
const LONG_NOTES: PersonalNoteSummary[] = Array.from({ length: Number(new URLSearchParams(window.location.search).get('long')) || 60 }, (_, i) => note(`l${i}`, i % 4 === 0 ? `${LONG_TITLE} (${i + 1})` : `Note number ${i + 1}`, i % 5 === 4 ? null : LONG_FOLDERS[i % 3], 60 * (i + 1)));

const BODY = '## What I know\n\n- The harbormaster **owes** Tamsin a favor.\n- The third pier is [watched](https://example.com) at night.\n\nA longer paragraph that has to wrap over a few lines of the narrow column so the rendered note shows its measure and its line height.\n';

const stub = api as unknown as Record<string, unknown>;

// ---- notes ----
const asKind = (kind: NoteKind) => kind;
if (has('sessions')) optionalStorage.setItem(`mistwarden.notes.kind.${CAMPAIGN_ID}`, asKind('session'));
else optionalStorage.setItem(`mistwarden.notes.kind.${CAMPAIGN_ID}`, asKind('note'));
if (has('folded')) optionalStorage.setItem(`mistwarden.noteFolders.${CAMPAIGN_ID}.note`, JSON.stringify(FOLDERS));
else optionalStorage.setItem(`mistwarden.noteFolders.${CAMPAIGN_ID}.note`, '[]');

const noteBody = (id: string): PersonalNote => {
  const summary = [...NOTES, ...LONG_NOTES].find((n) => n.id === id) ?? NOTES[0];
  return { ...summary, content: has('empty') ? '' : BODY };
};

const listed = (): PersonalNoteSummary[] => {
  if (has('empty')) return [];
  return has('long') ? LONG_NOTES : NOTES;
};
stub.listNotes = async () => {
  if (has('error')) throw new Error('Could not reach the server.');
  return { notes: listed(), folders: has('long') ? LONG_FOLDERS : FOLDERS };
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
    const first = await waitFor(() => document.querySelector<HTMLButtonElement>(`button[aria-label^="Open ${has('sessions') ? 'Session 1' : 'Smugglers'}"]`));
    first?.click();
    await wait(400);
    if (has('edit')) await press('Edit');
    if (has('delete')) await press('Delete note');
    if (has('move')) { const more = await waitFor(() => document.querySelector<HTMLElement>('[aria-label^="More for"]')); more?.click(); await wait(300); await press('Move to folder'); }
  });
  return <PanelFrame tab="notes"><PersonalNotes /></PanelFrame>;
}

export default function NotesDev() {
  return <Harness tab="notes"><Notes /></Harness>;
}
