import type { KeyboardEvent } from 'react';
import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * A menu as data: the rows a menu shows, in order, with what each does. One
 * shape for every menu (the map's token and door menus, the roster's and the
 * initiative tracker's character menu), so a menu's builder decides what it
 * offers once and any container draws it: a popover at the pointer, or a
 * list of rows on a phone.
 */
export type MenuItem = MenuCommand | MenuSeparator | MenuHeading | MenuText;

/** How a command is coloured; plain is the menu's ordinary text. */
export type MenuTone = 'plain' | 'brand' | 'accent' | 'spirit' | 'danger';

/** What every command carries, whatever pressing it does. */
export interface MenuCommandBase {
  kind: 'command';
  /** Unique within its list: the row's key. */
  id: string;
  label: string;
  /** Plain when left out. */
  tone?: MenuTone;
  /** Drawn heavier: the item most often wanted. */
  strong?: boolean;
  /** Drawn before the label, in a menu that shows icons: a Lucide icon, or one of the app's own symbols. */
  icon?: ComponentType<{ className?: string }>;
  /** A tooltip. */
  title?: string;
  /** A second line under the label, for what a touch screen cannot hover (a command without a submenu's arrow). */
  note?: string;
  /** Drawn dimmed and cannot be pressed, its label unchanged (Move up on the first row); `busy` swaps the label instead. */
  disabled?: boolean;
  /** An on/off command: a check at the row's end while it is on (ScenesMenu, the map's menus). */
  checked?: boolean;
  /** Muted at the row's end: what a submenu is set to (the token menu's Size; drawn by the map's menus). */
  value?: string;
  /**
   * For a command whose work takes a moment. While `active` an action shows
   * `label` in its own label's place and cannot be pressed, and a submenu
   * shows `label` in place of its choices.
   */
  busy?: { active: boolean; label: string };
}

/** A command that does something when pressed. */
export interface MenuAction extends MenuCommandBase {
  run: () => void;
  /**
   * Pressing it leaves the menu open, so presses add up. Every other action
   * closes it: the container closes the menu around `run`, the map's popovers
   * before it and `CharacterContextMenu` after it, and no action may rely on
   * either order.
   */
  keepsOpen?: boolean;
  children?: never;
}

/** A command that opens and closes a submenu when pressed, and does nothing itself. */
export interface MenuSubmenu extends MenuCommandBase {
  children: SubmenuChoice[];
  run?: never;
  keepsOpen?: never;
}

/** A row that does something when pressed, or opens a submenu: always one of the two. */
export type MenuCommand = MenuAction | MenuSubmenu;

/** One choice in a submenu, as the popover draws it. Pressing it closes the menu, unless it keeps it open. */
export interface SubmenuChoice extends Pick<MenuCommandBase, 'id' | 'label' | 'icon' | 'checked' | 'title' | 'busy'> {
  run: () => void;
  keepsOpen?: boolean;
  /** A hairline over this choice: another group starts. */
  rule?: boolean;
}

/** A submenu's choices as rows of their own, for a menu that draws a submenu as it draws itself (the map's menus). */
export function submenuRows(choices: readonly SubmenuChoice[]): MenuItem[] {
  return choices.flatMap(({ rule, ...choice }, i): MenuItem[] => [
    ...(rule && i > 0 ? [{ kind: 'separator' as const, id: `rule:${choice.id}` }] : []),
    { kind: 'command', ...choice },
  ]);
}

/** The command or submenu choice with this id, wherever in the menu it stands. */
export function findCommand(items: readonly MenuItem[], id: string): Pick<MenuAction, 'label' | 'run'> | undefined {
  for (const item of items) {
    if (item.kind !== 'command') continue;
    if (item.children) {
      const choice = item.children.find((c) => c.id === id);
      if (choice) return choice;
    } else if (item.id === id) return item;
  }
  return undefined;
}

/** A rule between groups of rows. */
export interface MenuSeparator {
  kind: 'separator';
  id: string;
}

/** A line naming what the menu is about, above its commands. */
export interface MenuHeading {
  kind: 'heading';
  id: string;
  label: string;
  icon?: LucideIcon;
  /** A group head between rows (ui/Block, line, word, line), not the menu's title. */
  group?: boolean;
}

/** A line of text that is not a command. */
export interface MenuText {
  kind: 'text';
  id: string;
  label: string;
  /** A second, muted line under it. */
  note?: string;
  /** At the first line's end, on a row with a note: a fact's value. */
  value?: string;
  /** As a command's, on a row with a note. */
  icon?: ComponentType<{ className?: string }>;
}

/** A menu's rows with no submenu, for a menu that draws none (the character menu). */
export type FlatMenuItem = Exclude<MenuItem, MenuSubmenu>;

/** The classes a popover draws a rule, a heading and a line of text with. */
export const MENU_ROW_CLASSES = {
  separator: 'h-px bg-hairline my-1',
  heading: 'px-4 py-1.5 text-xs font-semibold text-stone-gray border-b border-hairline select-none',
  text: 'px-4 py-2 text-sm text-stone-gray italic select-none',
};

/**
 * Where a popover of `size` opened at page point `at` stands on a screen of
 * `screen`: at the point, or flipped to the left of it where it would run
 * off the right edge and above it where it would run off the bottom, never
 * past the left or the top. Every popover menu at a point is placed by it:
 * the map's token and door menus, the character menu of the roster and the
 * initiative tracker, and the Roll... pickers.
 * `margin`: that far from every edge, for a window as tall as the screen allows.
 */
export function flipOntoScreen(
  at: { x: number; y: number },
  size: { width: number; height: number },
  screen: { width: number; height: number },
  margin = 0,
): { x: number; y: number } {
  const x = at.x + size.width > screen.width ? Math.max(0, at.x - size.width) : at.x;
  const y = at.y + size.height > screen.height ? Math.max(0, at.y - size.height) : at.y;
  if (!margin) return { x, y };
  const keep = (v: number, length: number, room: number) => Math.max(margin, Math.min(v, room - margin - length));
  return { x: keep(x, size.width, screen.width), y: keep(y, size.height, screen.height) };
}

/** The ⋯ button in a row's 44 px action slot, its 8 px overhang above and below given back: the token roster's and the initiative tracker's rows (CampaignSettings' members rows have the same, one shared token is a follow-up). */
export const MORE_BUTTON = '-my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';

/** Each tone's text colour, and the background it takes under the pointer. */
export const MENU_TONES: Record<MenuTone, { text: string; hover: string }> = {
  plain: { text: 'text-stone-gray', hover: 'hover:bg-moss-green/10' },
  brand: { text: 'text-brand-ink', hover: 'hover:bg-moss-green/10' },
  accent: { text: 'text-accent-ink', hover: 'hover:bg-warm-amber/10' },
  spirit: { text: 'text-spirit-ink', hover: 'hover:bg-spirit-purple/10' },
  danger: { text: 'text-danger-ink', hover: 'hover:bg-danger/10' },
};

/**
 * A command's look by its tone, the one rule both popovers lay out in their
 * own order: the tone's text colour (with `font-medium` for a strong
 * command), the background it takes under the pointer, and
 * `disabled:opacity-50` for an action that can be busy or disabled, which dims while it
 * is; a submenu never dims.
 */
export function commandLook(item: MenuCommand): { text: string; hover: string; dims: string } {
  const { text, hover } = MENU_TONES[item.tone ?? 'plain'];
  return {
    text: item.strong ? `${text} font-medium` : text,
    hover,
    dims: (item.busy || item.disabled) && !item.children ? 'disabled:opacity-50' : '',
  };
}

/** Moves the focus among a list's enabled rows with the arrows, Home and End. */
export function moveFocus(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[role="menuitem"]'));
  if (rows.length === 0) return;
  e.preventDefault();
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1
    : e.key === 'ArrowDown' ? (at + 1) % rows.length : (at - 1 + rows.length) % rows.length;
  rows[next].focus();
}
