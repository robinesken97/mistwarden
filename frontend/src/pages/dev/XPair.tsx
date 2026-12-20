// Dev-only picture pair (owner question, 2026-12-20): the card head's X 16 px against 20 px from the edge.
// /dev/x-pair?part=card shows the real AreaCard twice; ?part=dlg&x=16|20 opens the real wide dialog.
// The 20 px variant is the class `x20` only (moves the shared CLOSE_BUTTON 4 px in).
import { useEffect } from 'react';
import AreaCard, { type AreaCardProps } from '@/components/campaign/map/AreaCard';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';

const q = new URLSearchParams(window.location.search);
const SPHERE: AreaCardProps['area'] = { label: 'Flaming Sphere', shape: 'sphere', sizeFt: 5, widthFt: null, element: 'fire', damage: '2d6', damageType: 'fire', audience: 'ALL' };
const MOVE = { reach: { feet: 30, cost: 'bonus' }, armed: false, refused: false, words: null, ready: true, busy: false, go: async () => undefined };
// The card's X sits 16 px in today (left-4); the dialog's 24 px. xd16 / xd20 set 16 / 20 px in the dialog.
const CSS = '.x20 button[aria-label^="Close"]{left:.75rem}.xd16 button[aria-label^="Close"]{left:1.5rem}.xd20 button[aria-label^="Close"]{left:1.25rem}';

export default function XPair() {
  const x = q.get('x');
  useEffect(() => { document.documentElement.classList.toggle(q.get('part') === 'dlg' ? 'xd20' : 'x20', x === '20'); document.documentElement.classList.toggle('xd16', q.get('part') === 'dlg' && x === '16'); }, [x]);
  return (
    <main className="min-h-page bg-canvas p-u24 text-ink">
      <style>{CSS}</style>
      {q.get('part') === 'dlg' ? (
        <Modal open onClose={() => undefined} title="Invite player" size="lg" footer={<><Button variant="soft">Cancel</Button><Button variant="soft-accent">Save</Button></>}>
          <p className="text-sm text-ink-muted">Nothing here is saved.</p>
        </Modal>
      ) : (
        <div className="flex gap-u24">
          {[16, 20].map(n => (
            <div key={n} className={n === 20 ? 'x20' : ''} data-x={n}>
              <AreaCard area={SPHERE} covers={[]} move={MOVE} onClose={() => undefined} onDelete={() => undefined} />
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
