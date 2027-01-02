// Added for Mistwarden on 2027-01-02.
import { useEffect } from 'react';
import { useToast } from '@/contexts/ToastContext';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useUndo, type StepSign } from '@/stores/undoStore';

const TOAST = 'table-undo';

/** Take back or do again, and say what came of it. A tool of the map that is up steps first, and says nothing: it is seen. */
export function useTableUndo(): { undo: (id?: number) => void; redo: () => void } {
  const { showToast, dismissToast } = useToast();
  const take = async (how: { id?: number; again?: true }) => {
    const taken = await useUndo.getState().take(how);
    if (!taken) return;
    const words = taken.ok ? taken.said : taken.error;
    if (!words) return;
    const redoable = taken.ok && !taken.again && taken.redoable;
    if (!redoable) dismissToast(TOAST);
    showToast(words, taken.ok ? 'success' : 'warning', undefined, redoable ? { label: 'Redo', toastId: TOAST, onClick: () => void take({ again: true }) } : undefined);
  };
  return {
    undo: (id) => { const { tool } = useUndo.getState(); if (id === undefined && tool?.undo) tool.undo(); else void take({ id }); },
    redo: () => { const { tool } = useUndo.getState(); if (tool?.redo) tool.redo(); else void take({ again: true }); },
  };
}

/** The steps the server makes of what this page did, while the campaign's table is open. */
export function useUndoSteps(campaignId: string | undefined): void {
  const { socket } = useWebSocket();
  useEffect(() => {
    if (!socket || !campaignId) return;
    const add = ({ id, label, sign }: { id: string; label: string; sign?: StepSign }) => {
      useUndo.getState().did({ label, sign, undo: () => socket.takeUndo(id), redo: () => socket.takeUndo(id, true) });
    };
    socket.onUndoStep(add);
    return () => { socket.off('undo.step', add); };
  }, [socket, campaignId]);
  // Gone with the table, and as another one opens. What a sheet's own page did before is none of the table's.
  useEffect(() => { useUndo.getState().clear(); return () => useUndo.getState().clear(); }, [campaignId]);
}
