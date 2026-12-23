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
//   c=who          Who sees it, with the content of the approved sketch (leiste-neu): a subtitle, switch rows, Cancel and Done
//   c=revive       Revive, with the content of the approved sketch (bogen-offen, A): a lead, rows with a button, Cancel
//   c=panel        a side panel's head with the Handouts sketch's content, and a group head whose name wraps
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
import { Eye, Heart, Images, List, PanelLeftClose } from 'lucide-react';
import { Avatar, StaticLibraryRow } from '@/components/campaign/LibraryRow';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import Button from '@/components/ui/Button';
import { BlockHeader } from '@/components/ui/Block';
import { PanelHeader } from '@/components/ui/PanelHeader';
import Modal, { ModalLead } from '@/components/ui/Modal';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { spellSymbol } from '@/utils/libraryRowContent';

const WHICH = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('c') ?? 'class-icon';
const noop = () => {};

const macro = (id: string, name: string, expression: string, purpose: string | null = null) => ({ id, userId: 'u1', campaignId: 'c1', name, expression, characterName: null, purpose, createdAt: '', updatedAt: '' });
// The requests the dialogs make, answered with sample data (a dev page has no server).
(api as unknown as Record<string, unknown>).listDiceMacros = async () => ({ macros: [macro('m1', 'Fireball', '8d6'), macro('m2', 'Wild surge', '1d20+3'), macro('m3', 'Random weather', '1d100'), macro('m4', 'Flat bonus', '+5'), macro('m5', 'Meteor', '8d6+12')] });

const PLAYERS = [['Jonas', 'Paladin 5', true], ['Mira', 'Wizard 5', true], ['Tomasz', 'Fighter 5', false], ['Lukas', 'Rogue 5', false]] as const;
const REVIVALS = [['Revivify', '1 HP', 'No penalty', '1 minute'], ['Raise Dead', '1 HP', '\u22124 penalty', '10 days'], ['Resurrection', 'All HP', '\u22124 penalty', '100 years'], ['True Resurrection', 'All HP', 'No penalty', '200 years']] as const;

// The two sketch samples stand as opened by a click, as the sketches draw them: no focus ring on the X (useFocusTrap).
if ((WHICH === 'who' || WHICH === 'revive') && typeof document !== 'undefined') document.dispatchEvent(new Event('pointerdown'));

export default function DialogAir() {
  if (WHICH === 'who') {
    return (
      <Modal open onClose={noop} title="Who sees it" subtitle="Letter from the mayor" icon={Eye} size="sm" footer={<><Button variant="soft">Cancel</Button><Button variant="soft-accent">Done</Button></>}>
        <ul aria-label="Players" className="row-list row-list-ruled">
          {PLAYERS.map(([name, line, on]) => (
            <StaticLibraryRow key={name} symbol={<Avatar name={name} />} name={name} parts={[line]} slots={[{ width: 44, node: <OnOff label={`Show to ${name}`} checked={on} onChange={noop} /> }]} />
          ))}
        </ul>
      </Modal>
    );
  }
  if (WHICH === 'panel') {
    const icon = 'touch-hit inline-flex shrink-0 items-center justify-center rounded-[12px] text-ink-secondary hover:bg-ink/5';
    return (
      <div className="min-h-page bg-canvas p-2">
        <section aria-label="Handouts" className="w-96 max-w-full rounded-2xl border border-float-edge bg-surface">
          <PanelHeader icon={Images} title="Handouts" subtitle="What you show your players" actions={<>
            <button type="button" aria-label="Contents" className={`${icon} size-11`}><List className="size-5" aria-hidden="true" /></button>
            <button type="button" aria-label="Fold panel" className={`${icon} size-10`}><PanelLeftClose className="size-4" aria-hidden="true" /></button>
          </>} />
          <div className="px-4 pb-4"><BlockHeader tone="sub" count={3}>The Winter Court of the Ninth Lantern</BlockHeader></div>
        </section>
      </div>
    );
  }
  if (WHICH === 'revive') {
    return (
      <Modal open onClose={noop} title="Revive Aldric" icon={Heart} size="sm" footer={<Button variant="soft">Cancel</Button>}>
        <ModalLead>A penalty falls by 1 after each long rest.</ModalLead>
        <ul aria-label="Revival spells" className="row-list row-list-ruled border-b border-hairline">
          {REVIVALS.map(([name, ...parts]) => (
            <StaticLibraryRow key={name} symbol={<SymbolDisc {...spellSymbol({ name, school: 'necromancy' })} className="size-10" />} name={name} parts={[...parts]} slots={[{ width: 72, node: <Button variant="soft" className="w-full">Use</Button> }]} />
          ))}
        </ul>
      </Modal>
    );
  }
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
