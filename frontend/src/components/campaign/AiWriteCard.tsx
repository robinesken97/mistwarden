// Added for Mistwarden on 2026-11-27; the top bar's card since mistwarden-vtt C4.
// ============================================
// AI writing help (the top bar's AI, GM only, when the server has an AI):
// an NPC, a passage to read aloud, or notes, written from the GM's request
// and shown as a preview before anything is kept. Insert into note puts it
// at the cursor of the note open in Notes (PersonalNotes, through
// useOpenNote); Save as note keeps it as a new private note.
//
// A card 400 px wide under its button; on a phone a sheet on the dock. It
// stays mounted while closed, so a preview is still there when it is opened
// again (after opening a note in Notes, say).
// ============================================

import { useState, type ReactNode, type RefObject } from 'react';
import { create } from 'zustand';
import { Loader2, Wand, X } from 'lucide-react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { PHONE_SHEET_EDGES, SHEET_MAX_HEIGHT_CLASS, SIDEWAYS_QUERY, SIDEWAYS_SHEET_EDGES } from '@/constants/layout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import Markdown from '@/components/common/Markdown';
import { BottomSheet, type SheetHeight } from '@/components/campaign/compact/BottomSheet';
import { ButtonRow, Seg } from './map/cardParts';
import { Hint } from '@/components/ui/Block';
import { useDismiss } from './TopBarMenu';
import { CLOSE_BUTTON } from '@/components/ui/Modal';
import TitleTile from '@/components/ui/TitleTile';
import '@/styles/note-markdown.css';
import { CARD_TITLE_CLASS, TITLE_FACE } from '@/components/ui/PanelHeader';

export type AiKind = 'npc' | 'read-aloud' | 'note';

const KINDS: Array<{ value: AiKind; label: string; title: string; hint: string }> = [
  { value: 'npc', label: 'NPC', title: 'NPC', hint: 'e.g. A nervous innkeeper who hides a letter from his missing son' },
  { value: 'read-aloud', label: 'Read-aloud', title: 'Read aloud', hint: 'e.g. The party enters a misty village square at dusk' },
  { value: 'note', label: 'Notes', title: 'Notes', hint: 'e.g. Three rumours the villagers tell about the castle' },
];

/**
 * The note open in Notes, which PersonalNotes keeps here while one is: its
 * title, and how to put text at its cursor (through its own draft, so the
 * autosave carries it). `refresh` reloads its list after a new note.
 */
export const useOpenNote = create<{ note: { title: string; insert: (text: string) => void } | null; refresh: (() => void) | null }>(() => ({
  note: null,
  refresh: null,
}));

/** A note's title from what was written: its kind and its first line, else the request. */
export function writtenTitle(kind: AiKind, text: string, prompt: string): string {
  const first = text.split('\n').map((line) => line.replace(/^[#>*\-\s]+|[*_]+/g, '').trim()).find(Boolean);
  const title = KINDS.find((k) => k.value === kind)!.title;
  return `${title}: ${(first ?? prompt).slice(0, 60)}`.slice(0, 120);
}

const PRIMARY = 'inline-flex h-10 pointer-coarse:h-11 min-w-0 items-center justify-center gap-2 rounded-xl border border-brand bg-brand px-3 text-sm font-semibold text-brand-text hover:bg-brand/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY = 'inline-flex h-10 pointer-coarse:h-11 min-w-0 items-center justify-center gap-2 rounded-xl border border-ink/15 bg-ink/5 px-3 text-sm font-semibold text-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';

interface AiWriteCardProps {
  open: boolean;
  onClose: () => void;
  campaignId: string;
  /** A phone: a sheet on the dock rather than a card under the button. */
  phone: boolean;
  /** The card and its button: a press outside closes the card, and Escape hands the keys back to the button. */
  root: RefObject<HTMLElement | null>;
  button: RefObject<HTMLElement | null>;
}

export default function AiWriteCard({ open, onClose, campaignId, phone, root, button }: AiWriteCardProps) {
  const [kind, setKind] = useState<AiKind>('npc');
  const [prompt, setPrompt] = useState('');
  const [preview, setPreview] = useState<{ kind: AiKind; title: string; text: string } | null>(null);
  const [busy, setBusy] = useState<'write' | 'save' | null>(null);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const [height, setHeight] = useState<SheetHeight>('half');
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const openNote = useOpenNote((s) => s.note);
  // A phone's sheet closes itself (Escape, its handle, Back).
  useDismiss(open && !phone, root, onClose, button);
  const chosen = KINDS.find((k) => k.value === kind)!;

  const generate = async () => {
    if (!prompt.trim()) return;
    setBusy('write');
    setStatus(null);
    try {
      const { text } = await api.writeWithAi(campaignId, kind, prompt.trim());
      setPreview({ kind, title: writtenTitle(kind, text, prompt.trim()), text });
    } catch (err) {
      setStatus({ error: true, text: apiErrorMessage(err) ?? 'The text could not be written.' });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!preview) return;
    setBusy('save');
    setStatus(null);
    try {
      await api.createNote(campaignId, preview.title, preview.text);
      useOpenNote.getState().refresh?.();
      setStatus({ error: false, text: `Saved as “${preview.title}” in Notes.` });
    } catch (err) {
      setStatus({ error: true, text: apiErrorMessage(err) ?? 'The note could not be saved.' });
    } finally {
      setBusy(null);
    }
  };

  const insert = () => {
    if (!preview || !openNote) return;
    openNote.insert(preview.text);
    setStatus({ error: false, text: `Inserted into “${openNote.title}”.` });
  };

  const body = (
    <>
      <Seg<AiKind>
        label="What to write"
        options={KINDS.map((k) => ({ value: k.value, label: k.label }))}
        value={kind}
        onChange={(v) => { if (v) setKind(v); }}
      />
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={chosen.hint}
        aria-label="What the text is about"
        maxLength={2000}
        rows={3}
        className="input-field mt-1 w-full shrink-0 resize-none text-sm pointer-coarse:text-base"
      />
      <Hint>Sent to the AI this server is set up with: your request, the campaign&apos;s name and its game system.</Hint>
      <button type="button" onClick={() => { void generate(); }} disabled={busy !== null || !prompt.trim()} className={PRIMARY}>
        {busy === 'write' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Wand className="size-4" aria-hidden="true" />}
        {busy === 'write' ? 'Writing…' : 'Generate'}
      </button>
      {preview && (
        <section aria-label="Preview" className="max-h-60 shrink-0 overflow-y-auto overscroll-contain rounded-xl border border-hairline bg-ink/5 px-3 py-2">
          <h4 className={cn('m-0 text-base leading-6', TITLE_FACE)}>Preview · {preview.title}</h4>
          {/* A heading the title is made of is not said twice. */}
          <div className="note-markdown text-sm text-ink"><Markdown>{preview.text.replace(/^#{1,6} [^\n]*\n+/, '')}</Markdown></div>
        </section>
      )}
      {preview && (
        <ButtonRow>
          <button type="button" onClick={insert} disabled={!openNote || busy !== null} className={SECONDARY}>Insert into note</button>
          <button type="button" onClick={() => { void save(); }} disabled={busy !== null} className={PRIMARY}>
            {busy === 'save' ? 'Saving…' : 'Save as note'}
          </button>
        </ButtonRow>
      )}
      {status ? (
        <p role={status.error ? 'alert' : 'status'} className={cn('hint text-sm', status.error ? 'text-danger-ink' : 'text-ink-muted')}>{status.text}</p>
      ) : preview && (
        <Hint>{openNote ? `Inserts at the cursor in “${openNote.title}”, open in Notes.` : 'No note open in Notes. Open one to insert into it.'}</Hint>
      )}
    </>
  );

  if (phone) {
    return (
      <BottomSheet
        open={open}
        title="AI writing help"
        icon={Wand}
        height={height}
        onHeightChange={setHeight}
        onClose={onClose}
        edges={sideways ? SIDEWAYS_SHEET_EDGES : PHONE_SHEET_EDGES}
      >
        <div className="flex flex-col gap-2 px-4 pb-4">{body}</div>
      </BottomSheet>
    );
  }
  return (
    <Card open={open} onClose={onClose}>{body}</Card>
  );
}

function Card({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <section
      aria-label="AI writing help"
      hidden={!open}
      className="absolute top-full right-0 z-50 mt-2 w-[25rem] max-w-[calc(100vw-1rem)] rounded-xl border border-float-edge bg-surface/95 px-4 text-ink shadow-[0_10px_25px_var(--color-canvas)] backdrop-blur-xs"
    >
      <div className="flex min-h-10 items-center gap-u12 pt-u16">
        <TitleTile icon={Wand} />
        <h3 className={cn('m-0 min-w-0 flex-1 break-words leading-6', CARD_TITLE_CLASS)}>AI writing help</h3>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className={cn(CLOSE_BUTTON, '-my-0.5')}>
          <X className="size-[1.125rem]" aria-hidden="true" />
        </button>
      </div>
      {/* The scroller spans the card's padding, so a field's focus ring is not cut at its sides. */}
      <div className={`-mx-4 flex ${SHEET_MAX_HEIGHT_CLASS} flex-col gap-2 overflow-y-auto overscroll-contain px-4 pt-u24 pb-4`}>{children}</div>
    </section>
  );
}
