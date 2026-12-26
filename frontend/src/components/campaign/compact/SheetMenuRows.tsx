// ============================================
// SheetMenuRows: a menu's items as a sheet draws them
//
// The rows of an action sheet and of More: each command a row at least
// 52 px tall with its icon, in its tone (commandLook), a submenu's command
// with an arrow that opens its choices as a page of their own, a rule as a
// gap between groups, a heading as a group's label, and a line of text. The
// same MenuItems the desktop's popovers draw (components/ui/menu.ts), so a
// menu built once is offered the same way in either.
// ============================================

import { Check, ChevronRight } from 'lucide-react';
import { commandLook, type MenuAction, type MenuCommand, type MenuItem, type MenuSubmenu, type SubmenuChoice } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';

export interface SheetMenuRowsProps {
  items: MenuItem[];
  /** Closes the sheet: called as a command is pressed, before it runs, unless it keeps the menu open. */
  onClose: () => void;
  /** A submenu's command was pressed; with none, a submenu's command does nothing. */
  onOpenSubmenu?: (item: MenuSubmenu) => void;
  /** Draws an arrow after every command, for a list whose rows each open something. */
  chevrons?: boolean;
  /** A menu of the map (ui rules, menus): rows of 44 px, rules between its groups only. */
  calm?: boolean;
}

const ROW = 'flex w-full items-center gap-3 px-4 text-left text-base transition-colors focus:outline-hidden focus-visible:bg-ink/5 disabled:cursor-not-allowed';

/** A row's classes: 52 px or more, the width of the sheet, a rule under all but the last. */
export const SHEET_ROW = `${ROW} min-h-13 border-b border-hairline last:border-b-0`;

/** A map menu's row instead: 44 px, no rule of its own. */
export const CALM_ROW = `${ROW} min-h-11 py-2`;

function commandClass(item: MenuCommand, calm?: boolean): string {
  const { text, hover, dims } = commandLook(item);
  // A map menu is plain ink but for its danger entry: the tone's own class would win over an added one (cn only joins).
  const plain = calm && item.tone !== 'danger';
  return cn(calm ? CALM_ROW : SHEET_ROW, item.note && 'py-3', plain ? 'text-ink' : text, plain && item.strong && 'font-medium', calm ? 'hover:bg-fill' : hover, dims);
}

/** Runs a pressed action or submenu choice, closing the sheet first unless it keeps the menu open. */
export function pressRow(item: MenuAction | SubmenuChoice, onClose: () => void): void {
  if (!('keepsOpen' in item && item.keepsOpen)) onClose();
  item.run();
}

/** A command's words with their second line (`note`): 12 px of ink under the label, its own lines 10 apart. */
export function MenuNote({ label, note, value }: { label: string; note: string; value?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex justify-between gap-3">
        <span className="min-w-0 [text-box:trim-both_cap_alphabetic]">{label}</span>
        {value && <span className="shrink-0 [text-box:trim-both_cap_alphabetic]">{value}</span>}
      </span>
      <span className="mt-3 block text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">{note}</span>
    </span>
  );
}

export default function SheetMenuRows({ items, onClose, onOpenSubmenu, chevrons = false, calm }: SheetMenuRowsProps) {
  return (
    <>
      {items.map((item, i) => {
        // The group head draws its own line: the row over it has none.
        const next = items[i + 1];
        const unruled = next?.kind === 'heading' && next.group && '!border-b-0';
        switch (item.kind) {
          case 'separator':
            return <div key={item.id} role="separator" className={calm ? 'my-1 h-px bg-hairline' : 'h-2 bg-ink/5'} />;
          case 'heading':
            // 28 px of ink over the head, 16 under it, the rows' own air (20) counted.
            if (item.group) return <BlockHeader key={item.id} as="p" tone="sub" className="flex-none select-none [--grp-head:.5625rem] [--sub-gap:-.25rem]">{item.label}</BlockHeader>;
            return (
              <BlockHeader key={item.id} as="p" tone="menu" className="px-4 pt-4 pb-3 h-auto! select-none">{item.label}</BlockHeader>
            );
          case 'text':
            return item.note
              // A fact under the commands: their symbol column and air, muted, not pressed.
              ? <div key={item.id} className={cn('flex flex-none items-center gap-3 px-4 text-base text-ink-muted select-none', calm ? 'py-4' : 'border-b border-hairline py-5 last:border-b-0')}>{item.icon && <item.icon className="h-5 w-5 shrink-0" />}<MenuNote label={item.label} note={item.note} value={item.value} /></div>
              : <p key={item.id} className="px-4 py-3 text-sm text-ink-muted italic select-none">{item.label}</p>;
          case 'command': {
            const Icon = item.icon;
            const opens = item.children !== undefined;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                aria-pressed={item.checked}
                data-tour={`menu-${item.id}`}
                disabled={!opens && (item.busy?.active || item.disabled)}
                onClick={() => {
                  if (item.children) onOpenSubmenu?.(item);
                  else pressRow(item, onClose);
                }}
                className={cn(commandClass(item, calm), unruled)}
              >
                {Icon && <Icon className={cn('h-5 w-5 shrink-0', calm && item.tone !== 'danger' && 'text-ink-muted')} aria-hidden="true" />}
                {item.note
                  ? <MenuNote label={item.label} note={item.note} />
                  : <span className="min-w-0 flex-1">{!opens && item.busy?.active ? item.busy.label : item.label}</span>}
                {item.value !== undefined && <span className="shrink-0 text-sm text-ink-muted">{item.value}</span>}
                {item.checked && <Check className="h-5 w-5 shrink-0 text-brand-ink" aria-hidden="true" />}
                {(opens || chevrons) && <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />}
              </button>
            );
          }
        }
      })}
    </>
  );
}
