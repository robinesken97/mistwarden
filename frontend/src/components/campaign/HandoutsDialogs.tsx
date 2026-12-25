// ============================================
// The windows of HandoutsPanel: who sees it, move to folder, rename, remove,
// add from library, and a picture big. The panel renders the GM's only for
// the GM; BigPicture is everyone's.
// ============================================

import { useState } from 'react';
import { Check, Eye, FileText, Images, Library, Loader2, Pencil, Search, type LucideIcon, Trash2 } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { facts } from '@/components/common/rowParts';
import { documentFormat, FORMAT_LABEL } from '@/components/documents/DocumentReader';
import { Hint } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import Field from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { Row } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import type { useHandouts } from '@/hooks/useHandouts';
import type { HandoutRow } from '@/utils/handouts';
import { FIRST_LEVEL, pictureAddress } from './map/mapPictureLevel';
import MoveToFolderDialog from './MoveToFolderDialog';

export type HandoutDialog =
  | { type: 'who' | 'rename' | 'remove'; key: string }
  | { type: 'move'; keys: string[] }
  | { type: 'renameFolder'; name: string }
  | { type: 'add' };

type Handouts = ReturnType<typeof useHandouts>;

/** The ring of a row that is no picture, with its symbol. */
export function HandoutRing({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-full border-[1.5px] border-float-edge text-ink-secondary">
      <Icon className="size-5" aria-hidden="true" />
    </span>
  );
}

export function HandoutDialogs({ dialog, h, onClose }: { dialog: HandoutDialog | null; h: Handouts; onClose: () => void }) {
  if (!dialog) return null;
  if (dialog.type === 'add') return <AddFromLibrary h={h} onClose={onClose} />;
  if (dialog.type === 'renameFolder') {
    return (
      <NameDialog
        key={dialog.name}
        title="Rename folder"
        before={dialog.name}
        max={80}
        hint="Everything in the folder moves with it. A folder that has this name already takes it in."
        onSubmit={(name) => h.renameFolder(dialog.name, name)}
        onClose={onClose}
      />
    );
  }
  if (dialog.type === 'move') {
    const rows = h.rows.filter((r) => dialog.keys.includes(r.key));
    if (rows.length === 0) return null;
    const pictures = rows.every((r) => r.kind === 'picture');
    return (
      <MoveToFolderDialog
        itemName={rows.length === 1 ? rows[0].name : `${rows.length} pictures`}
        current={rows.every((r) => r.folder === rows[0].folder) ? rows[0].folder || null : null}
        // Documents and lore are offered Rules while it is still empty, as the old Documents panel did.
        folders={[...new Set([...h.folders.map((f) => f.name).filter(Boolean), ...(pictures ? [] : ['Rules'])])]}
        hint={pictures
          ? 'Pick one above or type a new one. Empty means no folder.'
          : 'Pick one above or type a new one. Use / for a folder inside another, as in Lore/Act I. A new folder goes under Lore or Handouts. Empty means no folder.'}
        onSubmit={async (to) => {
          const refused = await h.move(rows, to);
          if (!refused) onClose();
          return refused;
        }}
        onClose={onClose}
      />
    );
  }
  const row = h.rows.find((r) => r.key === dialog.key);
  if (!row) return null;
  if (dialog.type === 'who') return <WhoDialog key={row.key} row={row} h={h} onClose={onClose} />;
  if (dialog.type === 'rename') {
    return row.kind === 'picture'
      ? <NameDialog key={row.key} title="Rename picture" before={row.name} max={120} onSubmit={(name) => h.rename(row, name)} onClose={onClose} />
      : null;
  }
  const unshare = row.kind === 'document' && row.doc.shared;
  const [title, message] = row.kind === 'picture'
    ? ['Remove picture', `Take "${row.name}" out of Handouts? Players no longer see it. The file stays in the asset library.`]
    : unshare
      ? ['Remove from campaign', `Remove "${row.name}" from this campaign? Players will no longer be able to read it. The document itself is not deleted.`]
      : row.kind === 'lore'
        ? ['Delete lore note', `Delete "${row.name}"? This cannot be undone.`]
        : ['Delete document', `Delete "${row.name}"? It belongs to this campaign, so it is deleted for everyone: it leaves this list and the asset library, and cannot be brought back.`];
  const takenOut = row.kind === 'picture' || unshare;
  return (
    <ConfirmDialog
      isOpen
      title={title}
      message={message}
      confirmLabel={takenOut ? 'Remove' : 'Delete'}
      icon={Trash2}
      cancelLabel="Cancel"
      variant={takenOut ? 'warning' : 'danger'}
      onConfirm={() => { onClose(); void h.remove(row); }}
      onCancel={onClose}
    />
  );
}

/** A switch per player; nothing changes before Done. Nobody chosen hides it. */
function WhoDialog({ row, h, onClose }: { row: HandoutRow; h: Handouts; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>(() => (row.seen === 'everyone' ? h.players.map((m) => m.userId) : row.shownTo));
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const done = async () => {
    setBusy(true);
    const message = await h.setSeen(row, chosen);
    setBusy(false);
    if (message) setRefused(message);
    else onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Who sees it"
      subtitle={row.name}
      icon={Eye}
      size="sm"
      closeDisabled={busy}
      footer={<>
        <Button variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="soft-accent" onClick={() => { void done(); }} loading={busy}>Done</Button>
      </>}
    >
      {h.players.length === 0 ? <Hint>No players have joined this campaign yet.</Hint> : (
        <div className="row-list" role="group" aria-label="Players">
          {h.players.map((m) => {
            const name = m.user?.displayName ?? 'Player';
            return (
              <Row
                key={m.userId}
                lead={<span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-fill text-base font-bold text-ink"><span className="[text-box:trim-both_cap_alphabetic]">{name.charAt(0).toUpperCase()}</span></span>}
                title={name}
                line={h.classLines ? facts(...h.classLines[m.userId] ?? ['No character']) : undefined}
                trailing={<OnOff label={`Show to ${name}`} checked={chosen.includes(m.userId)} onChange={(on) => setChosen(on ? [...chosen, m.userId] : chosen.filter((id) => id !== m.userId))} />}
              />
            );
          })}
        </div>
      )}
      {refused && <Hint role="alert" className="mt-4 text-danger-ink!">{refused}</Hint>}
    </Modal>
  );
}

function NameDialog({ title, before, max, hint, onSubmit, onClose }: {
  title: string; before: string; max: number; hint?: string; onSubmit: (name: string) => Promise<string | null>; onClose: () => void;
}) {
  const [name, setName] = useState(before);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const to = name.trim();
    if (!to || busy) return;
    setBusy(true);
    const refused = await onSubmit(to);
    setBusy(false);
    if (refused) setError(refused);
    else onClose();
  };
  return (
    <Modal mid
      open
      onClose={onClose}
      title={title}
      icon={Pencil}
      size="sm"
      closeDisabled={busy}
      footer={<>
        <Button variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="soft-accent" onClick={() => { void submit(); }} loading={busy} disabled={!name.trim()}>Rename</Button>
      </>}
    >
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Name" hint={hint} error={error}>
          {(props) => <Input {...props} value={name} onChange={(e) => setName(e.target.value)} maxLength={max} autoComplete="off" data-autofocus />}
        </Field>
      </form>
    </Modal>
  );
}

/** The documents that can still be added: chosen rows are linked at Done; Cancel and the X add nothing. */
function AddFromLibrary({ h, onClose }: { h: Handouts; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const busy = h.busyKey === 'library';
  const q = query.trim().toLowerCase();
  const found = h.addable?.filter((a) => !q || a.name.toLowerCase().includes(q));
  const done = async () => {
    const result = await h.addFromLibrary(chosen);
    if (!result) return onClose();
    setChosen(result.left);
    setRefused(result.refused);
  };
  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={busy}
      title="Add from library"
      icon={Library}
      size="md"
      footer={<>
        <Button variant="soft" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="soft-accent" onClick={() => { void done(); }} loading={busy}>Done</Button>
      </>}
    >
      {!h.addable ? (
        h.error
          ? <Hint role="alert" className="text-danger-ink!">{h.error}</Hint>
          : <p role="status" className="flex items-center justify-center gap-2 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading</p>
      ) : h.addable.length === 0 ? (
        <Hint>Everything you can add is already here. Upload a rulebook to the Library from Documents on your dashboard.</Hint>
      ) : (
        <>
          <div className="relative mb-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-ink-muted" aria-hidden="true" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your documents" aria-label="Search your documents" className="h-11 border-transparent pl-[38px] text-base" />
          </div>
          {found?.length === 0 ? <Hint>Nothing is named like that.</Hint> : (
            <div className="row-list">
              {found?.map((asset) => (
                <Row
                  key={asset.id}
                  lead={<HandoutRing icon={FileText} />}
                  title={asset.name}
                  line={FORMAT_LABEL[documentFormat(asset.filename)]}
                  trailing={chosen.includes(asset.id)
                    ? <Button variant="soft" aria-pressed aria-label={`Take back ${asset.name}`} onClick={() => setChosen(chosen.filter((id) => id !== asset.id))} disabled={busy}><Check className="size-4 text-brand-ink" aria-hidden="true" /></Button>
                    : <Button variant="soft" aria-label={`Add ${asset.name}`} onClick={() => setChosen([...chosen, asset.id])} disabled={busy}>Add</Button>}
                />
              ))}
            </div>
          )}
        </>
      )}
      {refused && <Hint role="alert" className="mt-4 text-danger-ink!">{refused}</Hint>}
    </Modal>
  );
}

export function BigPicture({ row, onClose }: { row: Extract<HandoutRow, { kind: 'picture' }> | null; onClose: () => void }) {
  return (
    <Modal open={row !== null} onClose={onClose} title={row?.name ?? ''} icon={Images} size="xl" backdropClassName="bg-black/70">
      {row && <img src={pictureAddress(row.picture.url, FIRST_LEVEL)} alt={row.name} className="max-h-[75vh] w-full object-contain" />}
    </Modal>
  );
}
