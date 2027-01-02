// Added for Mistwarden on 2027-01-02.
/** The question before the sheet from before a change of class, race or background comes back: what was changed since, which goes too. */
import { useState } from 'react';
import { PenLine, Undo2 } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { ListGroup } from '@/components/common/ChangeList';
import { originWords } from '@/utils/originWords';

export default function OriginUndoDialog({ parts, stays, edition, onGoBack, onKeep }: { /** As utils/originUndo.ts changedSince names them. */ parts: readonly string[]; /** Said where the inventory stays too. */ stays?: string | false; edition?: string; onGoBack: () => Promise<void>; onKeep: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <ConfirmDialog isOpen list icon={Undo2} variant="warning" title="Go back to before the change?" message={`What was changed since goes too. Damage, conditions and coins stay as they are now.${stays ? ` ${stays}` : ''}`}
      confirmLabel="Go back" cancelLabel="Keep it" isLoading={busy} onCancel={onKeep} onConfirm={() => { setBusy(true); void onGoBack().finally(() => setBusy(false)); }}>
      <ListGroup name="Changed since" rows={parts.map((part) => ({ id: part, symbol: <PenLine aria-hidden="true" />, title: part === 'Race' ? originWords(edition).One : part }))} />
    </ConfirmDialog>
  );
}
