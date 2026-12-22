// ============================================
// The keyboard shortcuts window: every key the map takes, from MAP_SHORTCUTS,
// for whoever is looking. Opened by ? on the map and by the header's
// Keyboard shortcuts button; the campaign page holds whether it is open.
// ============================================

import { Fragment } from 'react';
import { Keyboard } from 'lucide-react';
import Modal, { ModalLead } from '@/components/ui/Modal';
import { shortcutsFor, type MapShortcut } from './map/keyboard';
import { BlockHeader } from '@/components/ui/Block';
import { cn } from '@/utils/cn';

interface ShortcutsPanelProps {
  open: boolean;
  onClose: () => void;
  /** The viewer's role in the campaign: a player is shown no wall keys, a spectator no token keys. */
  role: string | null | undefined;
}

/**
 * One group of rows in the window's one table, so both groups share one key column and the descriptions start at one x. Rows are ruled (12 / line / 12,
 * measured to the key cap's frame); the first row under the sub-header has no hairline, and a group after a group starts with one, 16 of ink on each side.
 */
function ShortcutGroup({ caption, shortcuts, first, more }: { caption: string; shortcuts: MapShortcut[]; first?: boolean; /** Another group follows: its hairline is 16 of ink from this group's last key cap (the row's 12 and 4 more). */ more?: boolean }) {
  return (
    <tbody>
      <tr>
        <th scope="colgroup" colSpan={2} className={cn('p-0 pb-[calc(var(--sub-gap)-var(--row-air))] text-left font-normal', !first && 'border-t border-hairline pt-4')}>
          <BlockHeader as="div" tone="sub">{caption}</BlockHeader>
        </th>
      </tr>
      {shortcuts.map((s) => (
        <tr key={`${s.who}:${s.does}`} className={cn('border-t border-hairline [&:nth-child(2)]:border-t-0', more && '[&:last-child>td]:pb-4')}>
          <td className="py-3 pr-3 align-middle">
            <div className="flex flex-wrap gap-1">
              {s.keys.map((k, i) => (
                <Fragment key={k}>
                  {/* A space between the keys for a screen reader and for copied text; the flex gap spaces them on screen. */}
                  {i > 0 && ' '}
                  <kbd className="inline-flex h-5 items-center whitespace-nowrap rounded-sm border border-brand/30 bg-surface-light px-1.5 font-mono text-xs text-ink"><span className="[text-box:trim-both_cap_alphabetic]">{k}</span></kbd>
                </Fragment>
              ))}
            </div>
          </td>
          <td className="py-3 align-middle text-ink"><span className="block [text-box:trim-both_cap_alphabetic]">{s.does}</span></td>
        </tr>
      ))}
    </tbody>
  );
}

export default function ShortcutsPanel({ open, onClose, role }: ShortcutsPanelProps) {
  const shown = shortcutsFor(role);
  const map = shown.filter((s) => s.who !== 'gm');
  const walls = shown.filter((s) => s.who === 'gm');

  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" icon={Keyboard} size="md">
      <ModalLead>
        Click the map first, so the keys go to it. Shift+Tab leaves it. None of them act while you type. On a Mac, use Cmd where it says Ctrl.
      </ModalLead>
      <table className="w-full text-sm">
        <colgroup><col className="w-40" /><col /></colgroup>
        <thead className="sr-only">
          <tr>
            <th scope="col">Keys</th>
            <th scope="col">What they do</th>
          </tr>
        </thead>
        <ShortcutGroup caption="On the map" shortcuts={map} first more={walls.length > 0} />
        {walls.length > 0 && <ShortcutGroup caption="Walls and undo, yours alone" shortcuts={walls} />}
      </table>
    </Modal>
  );
}
