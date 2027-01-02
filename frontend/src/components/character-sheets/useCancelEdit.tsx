import { useCallback, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';

/**
 * The editor's Cancel on a sheet's own page: with something unsaved it asks first, in the words of the window at the table
 * (CharacterSheetEditorModal). `onDirtyChange` goes to the editor, `dialog` stands beside it.
 */
export function useCancelEdit(tellHost: ((dirty: boolean) => void) | undefined, leave: () => void) {
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const onDirtyChange = useCallback((now: boolean) => {
    setDirty(now);
    tellHost?.(now);
  }, [tellHost]);
  const discard = () => {
    setAsking(false);
    // Nothing is outstanding any more for the page to warn about.
    onDirtyChange(false);
    leave();
  };
  return {
    onDirtyChange,
    cancel: () => (dirty ? setAsking(true) : discard()),
    dialog: (
      <ConfirmDialog
        isOpen={asking}
        title="Discard changes?"
        icon={AlertTriangle}
        message="Are you sure you want to cancel? Any unsaved changes will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        variant="warning"
        onConfirm={discard}
        onCancel={() => setAsking(false)}
      />
    ),
  };
}
