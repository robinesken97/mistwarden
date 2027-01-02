// Added for Mistwarden on 2026-12-05.
// ============================================
// MoveToFolderDialog: Move to folder… for a scene or a note
//
// No folder, then the folders there are, each a row with the one the item is
// in checked; a row fills the path box, where a new path can be typed too
// ("Act I/Arc C" is Arc C inside Act I). Empty means no folder, which is
// never preselected: it shows as chosen only once it is picked. The server
// checks the path (validators/folders.ts) and its refusal shows here.
// ============================================

import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { useState } from 'react';
import { Check, Folder, FolderInput, Loader2 } from 'lucide-react';
import { Button, Field, Input, Modal } from '@/components/ui';
import { Row } from '@/components/ui/Row';
import { useUnsaved } from '@/components/common/useUnsaved';

/** The longest folder path the server takes. */
const MAX_PATH = 200;

interface MoveToFolderDialogProps {
  /** The scene's or note's name, for the title. */
  itemName: string;
  /** The folder it is in now, null at the top level. */
  current: string | null;
  /** The folders there are, in order. */
  folders: readonly string[];
  /** Moves it; resolves with null once done, or with a message to show. */
  onSubmit: (folder: string | null) => Promise<string | null>;
  onClose: () => void;
  /** The empty choice's name, "No folder" unless the place has a default (Documents: its top-level folder). */
  noneLabel?: string;
  /** The hint under the path box, where its default differs. */
  hint?: string;
}

export default function MoveToFolderDialog({ itemName, current, folders, onSubmit, onClose, noneLabel = 'No folder', hint }: MoveToFolderDialogProps) {
  const [path, setPath] = useState(current ?? '');
  /** No folder is marked only when picked, never because the box starts empty. */
  const [pickedNone, setPickedNone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The folder list scrolls on its own; its lower edge fades while more folders stand below.
  const { ref: listRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  const chosen = path.split('/').map((p) => p.trim()).filter(Boolean).join('/');

  const unsaved = useUnsaved(!pickedNone && !folders.includes(chosen) && chosen !== (current ?? ''), onClose, { busy });

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const refused = await onSubmit(chosen || null);
    if (refused) {
      setError(refused);
      setBusy(false);
    }
  };

  const row = (value: string, label: string) => {
    const picked = chosen === value && (value !== '' || pickedNone);
    return (
      <Row
        key={value || '(top)'}
        as="button"
        className="w-full text-left"
        aria-pressed={picked}
        onClick={() => { setPath(value); setPickedNone(value === ''); }}
        lead={<span className="grid size-10 place-items-center rounded-full border border-ink/22"><Folder className="size-5 text-ink-secondary" aria-hidden="true" /></span>}
        title={label}
        trailing={picked && <Check className="mr-3 size-5 text-brand-ink" aria-hidden="true" />}
      />
    );
  };

  return (
    <Modal mid
      open
      onClose={unsaved.close}
      title="Move to folder"
      subtitle={itemName}
      icon={FolderInput}
      size="sm"
      closeDisabled={busy}
      footer={
        <>
          <Button type="button" variant="soft" onClick={unsaved.close} disabled={busy}>Cancel</Button>
          <Button type="button" variant={chosen === (current ?? '') ? 'soft' : 'soft-accent'} onClick={() => { void submit(); }} disabled={busy || chosen === (current ?? '')}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Move
          </Button>
        </>
      }
    >
      {unsaved.dialog}
      <div ref={listRef} role="group" aria-label="Folders" className={cn('row-list row-list-ruled mt-1! mb-3! max-h-60 overflow-y-auto', scrollFade(more, { axis: 'y' }))}>
        {row('', noneLabel)}
        {folders.map((f) => row(f, f.split('/').join(' / ')))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Folder" hint={hint ?? 'Pick one above or type a new one. Use / for a folder inside another, as in Act\u00a0I/\u2060Arc\u00a0C. Empty means no folder.'} error={error}>
          {(props) => (
            <Input {...props} value={path} onChange={(e) => { setPath(e.target.value); setPickedNone(false); }} maxLength={MAX_PATH} placeholder="New folder" autoComplete="off" className="h-11 rounded-[10px]! border-ink/20! bg-surface-dark! text-base" />
          )}
        </Field>
      </form>
    </Modal>
  );
}
