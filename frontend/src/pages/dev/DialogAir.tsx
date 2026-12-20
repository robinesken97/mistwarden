// Added for Mistwarden on 2026-12-19.
// ============================================
// Dialogs with a lead text that have no page of their own, open with sample data: a dev-only route (/dev/dialog-air, App.tsx, never in a
// production build). Query: ?c=<dialog>.
//   c=class-icon   Change icon (admin, Library > Classes)
//   c=import-book  Import book (admin)
//   c=shortcuts    Keyboard shortcuts
//   c=template     New Character Template
//   c=macros       Saved rolls (dice macros: a die in each row's slot, an empty slot for a flat number)
//   c=confirm      A ConfirmDialog with a message and a second line
// Names are invented.
// ============================================

import api from '@/services/api';
import ClassIconDialog from '@/components/admin/ClassIconDialog';
import ImportBookDialog from '@/components/admin/ImportBookDialog';
import ShortcutsPanel from '@/components/campaign/ShortcutsPanel';
import NewCharacterTemplateModal from '@/components/character/NewCharacterTemplateModal';
import DiceMacroManager from '@/components/campaign/DiceMacroManager';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { ClassListRow } from '@/types/classes';

const WHICH = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('c') ?? 'class-icon';
const noop = () => {};

const macro = (id: string, name: string, expression: string, purpose: string | null = null) => ({ id, userId: 'u1', campaignId: 'c1', name, expression, characterName: null, purpose, createdAt: '', updatedAt: '' });
// The requests the dialogs make, answered with sample data (a dev page has no server).
(api as unknown as Record<string, unknown>).listDiceMacros = async () => ({ macros: [macro('m1', 'Sneak attack', '3d6'), macro('m2', 'Initiative', '1d20+3', 'Initiative'), macro('m3', 'Random weather', '1d100'), macro('m4', 'Flat bonus', '+5'), macro('m5', 'Meteor', '8d6+12')] });

export default function DialogAir() {
  if (WHICH === 'import-book') return <ImportBookDialog open onClose={noop} onImported={noop} />;
  if (WHICH === 'shortcuts') return <ShortcutsPanel open onClose={noop} role="GM" />;
  if (WHICH === 'template') return <NewCharacterTemplateModal onClose={noop} onCreated={noop} />;
  if (WHICH === 'macros') return <DiceMacroManager isOpen onClose={noop} campaignId="c1" onMacrosChanged={noop} />;
  if (WHICH === 'confirm') {
    return (
      <ConfirmDialog isOpen title="Switch edition" message="The rules switch to the other edition for every character in this campaign." confirmLabel="Switch" variant="warning" onConfirm={noop} onCancel={noop}>
        <p className="text-sm text-ink-muted">You can switch back at any time.</p>
      </ConfirmDialog>
    );
  }
  const row = { id: 'k1', name: 'Fighter', source: 'srd', gameSystem: 'FIFTH_EDITION', campaignId: null, progression: {}, icon: null, updatedAt: '' } as unknown as ClassListRow;
  return <ClassIconDialog row={row} onClose={noop} onSaved={noop} />;
}
