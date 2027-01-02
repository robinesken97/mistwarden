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

import { useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { create } from 'zustand';
import { WandSparkles, X, type LucideIcon } from 'lucide-react';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { PHONE_SHEET_EDGES, SHEET_MAX_HEIGHT_CLASS, SIDEWAYS_QUERY, SIDEWAYS_SHEET_EDGES } from '@/constants/layout';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import Markdown from '@/components/common/Markdown';
import { BottomSheet, type SheetHeight } from '@/components/campaign/compact/BottomSheet';
import { Seg } from './map/cardParts';
import { Hint } from '@/components/ui/Block';
import { useDismiss } from './TopBarMenu';
import { CLOSE_BUTTON, DIALOG_HEAD_LINE, ScrollBody } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { RowGroup } from '@/components/ui/Row';
import TitleTile from '@/components/ui/TitleTile';
import '@/styles/note-markdown.css';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { useSlideAway } from '@/components/ui/slideAway';
import { CAP } from './panelList';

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
  const card = useRef<HTMLDivElement>(null);
  const held = useSlideAway(card, open, 'translateY(-0.75rem)', '');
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
      setStatus({ error: false, text: `Saved as "${preview.title}" in Notes.` });
    } catch (err) {
      setStatus({ error: true, text: apiErrorMessage(err) ?? 'The note could not be saved.' });
    } finally {
      setBusy(null);
    }
  };

  const insert = () => {
    if (!preview || !openNote) return;
    openNote.insert(preview.text);
    setStatus({ error: false, text: `Inserted into "${openNote.title}".` });
  };

  const body = (
    <>
      <Seg<AiKind>
        label="What to write"
        caption={null}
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
        className="input-field bg-surface-dark! h-20 px-u12! py-u12! w-full shrink-0 resize-none text-sm pointer-coarse:text-base"
      />
      <Hint>Sent to the AI this server is set up with: your request, the campaign&apos;s name and its game system.</Hint>
      {/* Off it is the quiet fill, as every button that cannot be pressed yet. */}
      <Button variant={busy !== null || !prompt.trim() ? 'soft' : 'soft-accent'} icon={WandSparkles} className="w-full shrink-0" disabled={busy !== null || !prompt.trim()} onClick={() => { void generate(); }}>
        {busy === 'write' ? 'Writing' : 'Generate'}
      </Button>
      {status?.error && <p role="alert" className="hint text-sm text-danger-ink">{status.text}</p>}
      {preview && (
        <RowGroup title="Preview" className="shrink-0">
          <h4 className="m-0 font-body text-[1rem] font-bold leading-6 text-ink">{preview.title}</h4>
          {/* The end of a long text fades out; the air under it lets the last line scroll clear of the fade. */}
          <div className="max-h-28 overflow-y-auto overscroll-contain pb-u24 [mask-image:linear-gradient(#000_70%,transparent)]">
            {/* A heading the title is made of is not said twice. */}
            <div className="note-markdown text-sm text-ink"><Markdown>{preview.text.replace(/^#{1,6} [^\n]*\n+/, '')}</Markdown></div>
          </div>
        </RowGroup>
      )}
      {status && !status.error ? (
        <p role="status" className="hint text-sm text-ink-muted">{status.text}</p>
      ) : preview && !status && (
        <Hint>{openNote ? `Inserts at the cursor in "${openNote.title}", open in Notes.` : 'No note open in Notes. Open one to insert into it.'}</Hint>
      )}
      {preview && (
        <div className="mt-u4 grid shrink-0 grid-cols-2 gap-u8">
          <Button variant="soft" onClick={insert} disabled={!openNote || busy !== null}>Insert into note</Button>
          <Button variant="soft-accent" loading={busy === 'save'} onClick={() => { void save(); }} disabled={busy !== null}>Save as note</Button>
        </div>
      )}
    </>
  );

  if (phone) {
    return (
      <BottomSheet
        open={open}
        title="AI writing help"
        icon={WandSparkles}
        height={height}
        onHeightChange={setHeight}
        onClose={onClose}
        edges={sideways ? SIDEWAYS_SHEET_EDGES : PHONE_SHEET_EDGES}
      >
        <div className="flex flex-col gap-u12 px-4 pb-4">{body}</div>
      </BottomSheet>
    );
  }
  return (
    <BarCard ref={card} open={held} inert={!open} title="AI writing help" icon={WandSparkles} onClose={onClose} className="right-0 w-[25rem]">{body}</BarCard>
  );
}

/** A card that hangs under the top bar: its head with the X, and a body that scrolls. */
export function BarCard({ open, title, subtitle, icon, onClose, className, children, ref, role, inert }: {
  open: boolean;
  title: string;
  /** The line under the title, as in a side panel's head. */
  subtitle?: string;
  icon: LucideIcon;
  onClose: () => void;
  /** Its side, width and, for another than the header and tab row leave, its height. */
  className: string;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
  role?: 'dialog';
  /** On its way out: no press and no focus. */
  inert?: boolean;
}) {
  return (
    <section
      ref={ref}
      role={role}
      inert={inert}
      aria-label={title}
      hidden={!open}
      className={cn('absolute top-full z-50 mt-2 max-w-[calc(100vw-1rem)] rounded-2xl ring-1 ring-inset ring-float-edge bg-surface px-4 text-ink shadow-[0_10px_25px_var(--color-canvas)]', className)}
    >
      <div className={cn('flex items-center gap-u12 pt-u16', DIALOG_HEAD_LINE)}>
        <TitleTile icon={icon} />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
          <h3 className={cn('m-0 break-words leading-6', subtitle && CAP, CARD_TITLE_CLASS)}>{title}</h3>
          {subtitle && <p className={cn('text-sm leading-5 text-ink-muted', CAP)}>{subtitle}</p>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close" className={cn(CLOSE_BUTTON, '-my-0.5')}>
          <X className="size-[1.125rem]" aria-hidden="true" />
        </button>
      </div>
      {/* The scroller spans the card's padding, so a field's focus ring is not cut at its sides. With more below, its last row is cut and fades as the side panels' lists do (panelList LIST_SCROLL); else 16 px stand under it. */}
      <ScrollBody slack={1} cutRow className={`-mx-4 [--foot-fade:2rem] flex ${SHEET_MAX_HEIGHT_CLASS} flex-col gap-u12 overflow-y-auto overscroll-contain px-4 pt-u16 pb-4`}>{children}</ScrollBody>
    </section>
  );
}
