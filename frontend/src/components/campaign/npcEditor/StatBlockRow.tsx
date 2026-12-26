// Added for Mistwarden on 2026-12-25.
/** The stat block: one row with "..." (Edit, View, Remove), the viewer or the editor under it; "Add stat block" without one. */

import Unfold from '@/components/ui/Unfold';
import { useEffect, useState, type FocusEvent, type ReactNode, useRef } from 'react';
import { Ellipsis, ScrollText, Trash2 } from 'lucide-react';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Row } from '@/components/ui/Row';
import { ROW_DOTS } from './shared';

export type StatBlockOpen = 'view' | 'edit' | null;

interface StatBlockRowProps {
  /** Whether the token has one. */
  has: boolean;
  /** The linked creature's name and the challenge rating, what is known of them. */
  parts: ReactNode[];
  open: StatBlockOpen;
  onOpen: (open: StatBlockOpen) => void;
  onAdd: () => void;
  onRemove: () => void;
  onLeave: (e: FocusEvent<HTMLDivElement>) => void;
  children: ReactNode;
}

export default function StatBlockRow({ has, parts, open, onOpen, onAdd, onRemove, onLeave, children }: StatBlockRowProps) {
  const [removing, setRemoving] = useState(false);
  useEffect(() => { if (!has) setRemoving(false); }, [has]);
  // Removed, the row gives way to "Add stat block": the focus, gone with the "..." button, goes there.
  const add = useRef<HTMLButtonElement>(null);
  const had = useRef(has);
  useEffect(() => {
    if (had.current && !has && document.activeElement === document.body) add.current?.focus({ preventScroll: true });
    had.current = has;
  }, [has]);
  if (!has) {
    return (
      <button ref={add} type="button" onClick={onAdd} className="-mb-2 block w-full rounded-[10px] py-2 text-left hover:bg-fill focus-visible:outline-2 focus-visible:outline-brand">
        <AddLine>Add stat block</AddLine>
      </button>
    );
  }
  const ring = 'grid size-10 place-items-center rounded-full border-[1.5px] border-ink/22 text-ink-secondary';
  return (
    <div>
      {/* The block below brings its own distance: the row gives its air back. */}
      <div className="-mb-(--row-air)">
        <Row
          lead={<span className={ring}><ScrollText className="size-5" aria-hidden="true" /></span>}
          title="Stat block"
          line={parts.length > 0 ? <span className="library-row-parts">{parts.map((p, i) => <span key={i}>{p}</span>)}</span> : undefined}
          trailing={
            <ScenesMenu
              label="More for the stat block"
              title="More for the stat block."
              buttonClassName={ROW_DOTS}
              asPanel
              items={[
                { kind: 'command', id: 'edit', label: 'Edit', run: () => onOpen(open === 'edit' ? null : 'edit') },
                { kind: 'command', id: 'view', label: 'View', run: () => onOpen(open === 'view' ? null : 'view') },
                { kind: 'command', id: 'remove', label: 'Remove stat block', tone: 'danger', run: () => setRemoving(true) },
              ]}
            >
              <Ellipsis className="size-[1.125rem]" aria-hidden="true" />
            </ScenesMenu>
          }
        />
      </div>
      <Unfold open={!!open}>{open && <div onBlur={onLeave}>{children}</div>}</Unfold>
      <ConfirmDialog
        isOpen={removing}
        title="Remove stat block"
        icon={Trash2}
        message="Remove the stat block from this token? This cannot be undone."
        confirmLabel="Remove"
        onConfirm={() => { setRemoving(false); onRemove(); }}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
}
