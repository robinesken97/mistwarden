// ============================================
// RemoveTokenDialog
//
// Removing a token from the map deletes it: its hit points, conditions and
// notes go with it, until Undo brings it back (stores/undoStore.ts). Every place
// that offers the action asks through this one dialog so the wording cannot drift.
// ============================================

import { Trash2 } from 'lucide-react';
import { PictureGroup } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import CombatantPicture, { tokenPictureEntry } from '@/components/campaign/CombatantPicture';
import type { Token } from '@/types';
import { groupCreatures } from '@/utils/creatureGroups';
import { tokenDisplayName } from '@/utils/tokenDisplayName';

interface RemoveTokenDialogProps {
  /** The token about to be removed, or null while the dialog is closed. */
  token: { name: string } | null;
  /** All the tokens the question is about, `token` the first of them; more than one asks about them all, and lists them. */
  several?: readonly Token[];
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function RemoveTokenDialog({ token, several = [], isLoading = false, onConfirm, onCancel }: RemoveTokenDialogProps) {
  const count = several.length;
  return (
    <ConfirmDialog
      isOpen={token !== null}
      title={count > 1 ? `Remove ${count} tokens` : 'Remove token'}
      icon={Trash2}
      message={count > 1
        ? `Remove ${count} tokens from this scene? Hit points, conditions and notes go too. Undo brings them back while this page stays open.`
        : `Remove "${token?.name ?? ''}" from this scene? The token is deleted along with its hit points, conditions and notes. Undo brings it back while this page stays open.`}
      confirmLabel="Remove"
      variant="danger"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
      list={count > 1}
    >
      {count > 1 && groupCreatures(several, (t) => ({ type: t.type, disposition: t.disposition, name: tokenDisplayName(t) })).map((group) => (
        <PictureGroup
          key={group.key}
          name={group.label}
          count={group.items.length}
          rows={group.items.map((t) => ({ id: t.id, lead: <CombatantPicture entry={tokenPictureEntry(t)} token={t} down={false} slot decorative />, title: tokenDisplayName(t) }))}
        />
      ))}
    </ConfirmDialog>
  );
}
