// ============================================
// The keyboard shortcuts window: every key the map takes, from MAP_SHORTCUTS,
// for whoever is looking. Opened by ? on the map and by the header's
// Keyboard shortcuts button; the campaign page holds whether it is open.
// ============================================

import { Fragment } from 'react';
import { Keyboard } from 'lucide-react';
import Modal, { ModalLead, ScrollBody } from '@/components/ui/Modal';
import { shortcutsFor, type MapShortcut } from './map/keyboard';
import { BlockHeader } from '@/components/ui/Block';
import { cn } from '@/utils/cn';

interface ShortcutsPanelProps {
  open: boolean;
  onClose: () => void;
  /** The viewer's role in the campaign: a player is shown no wall keys, a spectator no token keys. */
  role: string | null | undefined;
}

/** The window's sentence: the Mapmaker group's head says when, so its rows do not. */
const said = (does: string) => `${does.replace(/, while Mapmaker is on$/, '')}.`;
const forMapmaker = (s: MapShortcut) => s.who === 'gm' && /Mapmaker|painted/.test(s.does);

/**
 * One group of rows in the window's one table, so all groups share one key column and the descriptions start at one x. Rows are ruled (12 / line / 12,
 * measured to the key cap's frame); the first row under the group head has no hairline.
 */
function ShortcutGroup({ caption, shortcuts, first }: { caption: string; shortcuts: MapShortcut[]; first?: boolean }) {
  return (
    <tbody>
      <tr>
        <th scope="colgroup" colSpan={2} className="p-0 text-left font-normal">
          {/* 28 px over it: under the dialog's head its 24, under a group the last row's air. */}
          <BlockHeader as="div" tone="sub" className={cn('[--sub-has:var(--row-air)]', first ? '[--sub-above:1.5rem]' : '[--sub-air:var(--row-air)]')}>{caption}</BlockHeader>
        </th>
      </tr>
      {shortcuts.map((s) => (
        <tr key={`${s.who}:${s.does}`}
          /* The line is on the cells: a row's collapsed border is painted twice, twice as bright as every other hairline. */
          className="[&:nth-child(2)>td]:border-t-0 [&>td]:border-t [&>td]:border-hairline">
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
          <td className="py-3 align-middle text-ink"><span className="block [text-box:trim-both_cap_alphabetic]">{said(s.does)}</span></td>
        </tr>
      ))}
    </tbody>
  );
}

export default function ShortcutsPanel({ open, onClose, role }: ShortcutsPanelProps) {
  const shown = shortcutsFor(role);
  const map = shown.filter((s) => s.who !== 'gm');
  const walls = shown.filter((s) => s.who === 'gm' && !forMapmaker(s));
  const mapmaker = shown.filter(forMapmaker);

  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" icon={Keyboard} size="md" fitContent>
      {/* Head stays, the list scrolls under it and fades where there is more. */}
      <ScrollBody label="Shortcut list" className="-mx-u16 -mb-u16 min-h-0 flex-1 overflow-y-auto px-u16 pb-u16">
      <ModalLead>
        Click the map first, so the keys go to it. Shift+Tab leaves it. None of them act while you type. On a Mac, use Cmd where it says Ctrl.
      </ModalLead>
      <table className="w-full border-separate border-spacing-0 text-sm">
        <colgroup><col className="w-24 sm:w-36" /><col /></colgroup>
        <thead className="sr-only">
          <tr>
            <th scope="col">Keys</th>
            <th scope="col">What they do</th>
          </tr>
        </thead>
        <ShortcutGroup caption="On the map" shortcuts={map} first />
        {walls.length > 0 && <ShortcutGroup caption="Walls and undo, yours alone" shortcuts={walls} />}
        {mapmaker.length > 0 && <ShortcutGroup caption="Mapmaker, yours alone" shortcuts={mapmaker} />}
      </table>
      </ScrollBody>
    </Modal>
  );
}
