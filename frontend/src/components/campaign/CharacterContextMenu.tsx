/**
 * Character Context Menu: the roster's and the initiative tracker's menu on
 * a character or a combatant, a popover at the pointer drawing the items it
 * is given (components/ui/menu.ts), each with its icon. It is drawn on the
 * body (components/ui/FloatingLayer.tsx), where the panel dividers beside
 * the party column and the rail cannot take the presses on its items.
 * On the compact layout the same items are an action sheet
 * (compact/ActionSheet.tsx), which closes itself: the popover's closers, a
 * press anywhere else and its own Escape, are off there.
 */

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { MENU_ROW_CLASSES, flipOntoScreen, type FlatMenuItem } from '@/components/ui/menu';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { menuOpened, menuShown, whenMenuOpens } from '@/components/ui/openMenus';
import { useCompactLayout } from '@/contexts/LayoutContext';
import ActionSheet from '@/components/campaign/compact/ActionSheet';
import { MenuNote } from '@/components/campaign/compact/SheetMenuRows';
import { BlockHeader } from '@/components/ui/Block';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';

interface CharacterContextMenuProps {
  x: number;
  y: number;
  /** The top of the button it opens under: flipped up, the menu ends there. */
  above?: number;
  /** What the menu offers, in order. With none, no menu is drawn. */
  items: FlatMenuItem[];
  onClose: () => void;
  /** Put the cursor on the first item: the menu was opened from the keyboard. */
  autoFocus?: boolean;
  /** What the menu is on, the character or the combatant, which names it as an action sheet. */
  title?: string;
  /** More classes for the popover (a wider menu). */
  className?: string;
  /** Drawn before the title on the sheet: the disc of whoever the menu is on. */
  leading?: ReactNode;
}

export default function CharacterContextMenu({
  x,
  y,
  above,
  items,
  onClose,
  leading,
  autoFocus = false,
  title = 'Character',
  className,
}: CharacterContextMenuProps) {
  const compact = useCompactLayout();
  const menuRef = useRef<HTMLDivElement>(null);
  // Start invisible; adjusted position set after measuring
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  // On mount: measure menu and flip if it would overflow viewport. Again
  // when the layout turns from the compact one, which drew the menu as an
  // action sheet, so the popover drawn in its place is placed and shown.
  useEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    setPos(flipOntoScreen({ x, y, above }, rect, { width: window.innerWidth, height: window.innerHeight }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- measured as the menu opens at its point, and on a change of layout
  }, [compact]);

  // Its opening closes the map's token or door menu, which a right-click or a
  // long-press here, sending no click, would leave open beside it. A menu
  // with no items is not drawn and closes nothing. Each opening mounts a new
  // menu: the roster and the tracker key it by opening. While it is drawn it
  // is a menu on the screen, so the tap on the map that closes it is not the
  // first of a double tap to ping.
  const drawn = items.length > 0;
  useEffect(() => {
    if (!drawn) return;
    menuOpened();
    return menuShown();
  }, [drawn]);
  // And another menu's opening closes this one: a long-press that opens the
  // map's, or the other list's, brings no mousedown here. It listens from
  // after its own opening was told, and stays listening while the list hands
  // it a new onClose on each render, as the roster and the tracker do.
  const closeOnOtherMenu = useEffectEvent(() => onClose());
  useEffect(() => (drawn ? whenMenuOpens(() => closeOnOtherMenu()) : undefined), [drawn]);

  // Once placed, and so visible: a hidden button cannot take the cursor.
  const placed = pos !== null;
  useEffect(() => {
    if (autoFocus && placed) menuRef.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus();
  }, [autoFocus, placed]);

  // Close on click outside
  useEffect(() => {
    if (compact) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose, compact]);

  // Close on Escape, which is used up: the map hears keys after this and
  // would otherwise also put its tool away on the same press.
  useEffect(() => {
    if (compact) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose, compact]);

  if (items.length === 0) {
    return null;
  }

  if (compact) return <ActionSheet open title={title} leading={leading} items={items} onClose={onClose} />;

  return (
    <FloatingLayer>
      <div
        ref={menuRef}
        // Never taller than the screen on a touch screen: with a finger's
        // 44-pixel items a long menu scrolls inside, where it would run off the
        // bottom. A mouse's menu fits, and keeps the sides of a keyboard's
        // focus ring, which a scrolling box would cut off.
        className={cn('fixed z-50 flex w-max min-w-[12.5rem] max-w-80 flex-col rounded-xl border border-float-edge bg-surface p-1 shadow-[0_12px_32px_rgb(0_0_0/.6)] pointer-coarse:max-h-[calc(100dvh-1rem)] pointer-coarse:overflow-y-auto pointer-coarse:overscroll-contain', className)}
        style={{
          left: pos ? pos.x : x,
          top: pos ? pos.y : y,
          visibility: pos ? 'visible' : 'hidden',
        }}
      >
        {items.map((item) => {
          switch (item.kind) {
            case 'separator':
              return <div key={item.id} className={MENU_ROW_CLASSES.separator} />;
            case 'heading':
              // 28 px of ink over a group head, 16 under it, the rows' own air (10, on touch 16) counted.
              if (item.group) return <BlockHeader key={item.id} as="p" tone="sub" className="flex-none select-none [--grp-head:1.125rem] [--sub-gap:.25rem] pointer-coarse:[--grp-head:.75rem] pointer-coarse:[--sub-gap:0rem]">{item.label}</BlockHeader>;
              // Only the menu's title is ruled; a group inside it is its word alone.
              return <p key={item.id} className={cn(MENU_ROW_CLASSES.heading, item !== items[0] && 'border-b-0 pt-3')}>{item.label}</p>;
            case 'text':
              // Said, not pressed: quieter than the commands, and no hover.
              return item.note
                ? <div key={item.id} className="flex flex-none items-center gap-3 px-3 py-3 pointer-coarse:py-4 text-base text-ink-muted select-none">{item.icon && <item.icon className="w-4 h-4 shrink-0" />}<MenuNote label={item.label} note={item.note} value={item.value} /></div>
                : <p key={item.id} className={MENU_ROW_CLASSES.text}>{item.label}</p>;
            case 'choice':
              return <ChoiceSegments key={item.id} hideLabel fit label={item.label} value={item.value} options={item.options} onChange={(value) => { if (value !== item.value) { item.choose(value); onClose(); } }} className="px-3 py-1" />;
            case 'command': {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  title={item.title}
                  disabled={item.busy?.active || item.disabled}
                  onClick={() => {
                    item.run();
                    if (!item.keepsOpen) onClose();
                  }}
                  className={cn('flex min-h-8 flex-none items-center gap-3 rounded-lg px-3 py-1 text-left text-base hover:bg-fill disabled:cursor-default disabled:text-ink-muted disabled:hover:bg-transparent pointer-coarse:min-h-11', item.tone === 'danger' ? 'text-danger-ink' : 'text-ink')}
                >
                  {Icon && <Icon className={cn('size-4.5 shrink-0', item.tone !== 'danger' && 'text-ink-muted')} />}
                  <span>{item.busy?.active ? item.busy.label : item.label}</span>
                </button>
              );
            }
          }
        })}
      </div>
    </FloatingLayer>
  );
}
