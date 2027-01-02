// Added for Mistwarden on 2027-01-02.
/** The "..." at the end of a row of buttons: what is pressed seldom, in the app's own menu (the hit points', a feature's counter). */

import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import CharacterContextMenu from '@/components/campaign/CharacterContextMenu';
import Button from '@/components/ui/Button';
import type { FlatMenuItem } from '@/components/ui/menu';

/** `label` names the button, `title` the menu. `onOpen`: where a key of the host's (Escape) is the menu's while it is open. */
export default function MoreMenu({ label, title, items, className = 'w-11 px-0!', onOpen }: { label: string; title: string; items: FlatMenuItem[]; className?: string; onOpen?: (open: boolean) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number; above: number; button: HTMLButtonElement; byKeyboard: boolean } | null>(null);
  const show = (now: typeof menu) => { setMenu(now); onOpen?.(!!now); };
  const close = () => {
    if (menu?.byKeyboard) menu.button.focus();
    show(null);
  };
  return (
    <>
      <Button type="button" variant="soft" className={className} aria-label={label} title={`${label}.`} aria-haspopup="menu" aria-expanded={!!menu}
        onMouseDown={menu ? (e) => e.stopPropagation() : undefined}
        onClick={(e) => {
          if (menu) return show(null);
          // The menu is 16 rem wide (the sketch's), its right edge on the button's, 4 px under it; on a phone it stays on the screen.
          const at = e.currentTarget.getBoundingClientRect();
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
          show({ x: Math.max(8, at.right - 16 * rem), y: at.bottom + 4, above: at.top - 4, button: e.currentTarget, byKeyboard: e.detail === 0 });
        }}>
        <MoreHorizontal className="size-4.5" aria-hidden="true" />
      </Button>
      {menu && <CharacterContextMenu x={menu.x} y={menu.y} above={menu.above} items={items} title={title} autoFocus={menu.byKeyboard} className="w-64!" onClose={close} />}
    </>
  );
}
