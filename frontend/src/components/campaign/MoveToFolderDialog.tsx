// Added for Mistwarden on 2026-12-05.
// ============================================
// MoveToFolderDialog: Move to folder… for a scene or a note
//
// The folders there are as pills, the one the item is in marked, then No
// folder; a pill fills the path box, where a new path can be typed too
// ("Act I/Arc C" is Arc C inside Act I). Empty means no folder, which is
// never preselected: it shows as chosen only once it is picked. The server
// checks the path (validators/folders.ts) and its refusal shows here.
// ============================================

import { useState } from 'react';
import { FolderInput, Loader2 } from 'lucide-react';
import { Button, Field, Input, Modal } from '@/components/ui';
import { cn } from '@/utils/cn';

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

const PILL =
  'inline-flex min-h-10 pointer-coarse:min-h-11 max-w-full items-center rounded-full border px-4 text-sm transition-colors ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

export default function MoveToFolderDialog({ itemName, current, folders, onSubmit, onClose, noneLabel = 'No folder', hint }: MoveToFolderDialogProps) {
  const [path, setPath] = useState(current ?? '');
  /** No folder is marked only when picked, never because the box starts empty. */
  const [pickedNone, setPickedNone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = path.split('/').map((p) => p.trim()).filter(Boolean).join('/');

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

  const pill = (value: string, label: string) => (
    <button
      key={value || '(top)'}
      type="button"
      aria-pressed={chosen === value && (value !== '' || pickedNone)}
      onClick={() => { setPath(value); setPickedNone(value === ''); }}
      className={cn(PILL, chosen === value && (value !== '' || pickedNone) ? 'border-brand bg-brand/10 font-medium text-brand-ink' : 'border-transparent bg-ink/5 text-ink hover:bg-ink/10')}
    >
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={`Move ${itemName}`}
      icon={FolderInput}
      size="sm"
      closeDisabled={busy}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={() => { void submit(); }} disabled={busy || chosen === (current ?? '')} className="flex items-center gap-2">
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Move
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Folder" hint={hint ?? 'Pick one above or type a new one. Use / for a folder inside another, as in Act I/Arc C. Empty means no folder.'} error={error}>
          {(props) => (
            <>
              <div role="group" aria-label="Folders" className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
                {folders.map((f) => pill(f, f))}
                {pill('', noneLabel)}
              </div>
              <Input {...props} value={path} onChange={(e) => { setPath(e.target.value); setPickedNone(false); }} maxLength={MAX_PATH} placeholder="New folder" autoComplete="off" />
            </>
          )}
        </Field>
      </form>
    </Modal>
  );
}
