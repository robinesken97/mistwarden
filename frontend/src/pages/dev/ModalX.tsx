// Added for Mistwarden on 2026-12-19.
// ============================================
// The shared Modal's X (a ghost icon button, rules §3) in the head kinds the
// app does not show elsewhere on a dev page: a dev-only route (/dev/modal-x,
// App.tsx, never in a production build). The opener is a button, so the focus
// ring after a tap and after the keyboard can be tried. Query:
//   c=plain    no tile, a short title
//   c=long     a tile and a title of two lines
//   c=aside    a tile, the title centred between pills, a line below
//   c=confirm  the shared ConfirmDialog
//   c=chooser  the New character chooser (its own dialog, the same X)
//   c=wide     a wide (lg) dialog with two footer buttons: they stay at the right
//   c=paint    "Your painting was not saved" (PaintLeftoverQuestion: title tile, closeDisabled X)
//   ?open      starts open (else the "Open dialog" button opens it)
// ============================================

import { useState } from 'react';
import { Bell } from 'lucide-react';
import api from '@/services/api';
import NewCharacterChooser from '@/components/character/builder/NewCharacterChooser';
import Modal from '@/components/ui/Modal';
import { PaintLeftoverQuestion } from '@/components/campaign/PaintQuestions';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Button from '@/components/ui/Button';
import StatusPill from '@/components/ui/StatusPill';

const q = new URLSearchParams(window.location.search);
const KIND = q.get('c') ?? 'plain';

// The chooser asks which books a campaign has: answered empty, nothing is sent.
const stub = api as unknown as Record<string, unknown>;
stub.listCampaignCharacterOptions = async () => ({ species: [], backgrounds: [], feats: [] });
stub.listCampaignClasses = async () => ({ classes: [] });

export default function ModalX() {
  const [open, setOpen] = useState(q.has('open'));
  const close = () => setOpen(false);
  return (
    <main className="min-h-page bg-canvas p-u24 text-ink">
      <Button variant="soft" onClick={() => setOpen(true)}>Open dialog</Button>
      {KIND === 'chooser' ? (
        open && <NewCharacterChooser campaigns={[]} onClose={close} onChoose={close} />
      ) : KIND === 'paint' ? (
        <PaintLeftoverQuestion leftover={open ? ({ mapId: 'm1', field: 'background', mapName: 'Harbour of Glass', reason: 'map' } as never) : null} onDownload={close} onDiscard={close} />
      ) : KIND === 'confirm' ? (
        <ConfirmDialog isOpen={open} title="Delete this scene" message="The scene and its tokens are removed. This cannot be undone." confirmLabel="Delete" onConfirm={close} onCancel={close} />
      ) : (
        <Modal
          open={open}
          onClose={close}
          title={KIND === 'long' ? 'Assign Ilse the Quiet to the Lantern Warden campaign of the Seven Houses' : KIND === 'aside' ? 'Session notes' : 'Invite player'}
          icon={KIND === 'plain' ? undefined : Bell}
          titleAside={KIND === 'aside' ? <StatusPill>Draft</StatusPill> : undefined}
          titleBelow={KIND === 'aside' ? <span className="text-sm text-ink-muted">Saved a minute ago.</span> : undefined}
          size={KIND === 'wide' ? 'lg' : undefined}
          footer={KIND === 'wide' ? <><Button variant="soft" onClick={close}>Cancel</Button><Button variant="soft-accent" onClick={close}>Save</Button></> : <Button variant="soft" onClick={close}>Done</Button>}
        >
          <p className="text-sm text-ink-muted">Nothing here is saved. The X in the head is the control under test.</p>
        </Modal>
      )}
    </main>
  );
}
