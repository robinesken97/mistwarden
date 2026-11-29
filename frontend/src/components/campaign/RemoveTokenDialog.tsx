// ============================================
// RemoveTokenDialog
//
// Removing a token from the map deletes it: its hit points, conditions and
// notes go with it, and there is no undo. Every place that offers the action
// asks through this one dialog so the wording cannot drift.
// ============================================

import ConfirmDialog from '@/components/common/ConfirmDialog';

interface RemoveTokenDialogProps {
  /** The token about to be removed, or null while the dialog is closed. */
  token: { name: string } | null;
  /** How many tokens the question is about, `token` the first of them; more than one asks about them all. */
  count?: number;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function RemoveTokenDialog({ token, count = 1, isLoading = false, onConfirm, onCancel }: RemoveTokenDialogProps) {
  return (
    <ConfirmDialog
      isOpen={token !== null}
      title={count > 1 ? `Remove ${count} tokens` : 'Remove token'}
      message={count > 1
        ? `Remove ${count} tokens from this map? They are deleted along with their hit points, conditions and notes, and this cannot be undone.`
        : `Remove "${token?.name ?? ''}" from this map? The token is deleted along with its hit points, conditions and notes, and this cannot be undone.`}
      confirmLabel="Remove"
      variant="danger"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
