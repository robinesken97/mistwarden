// ============================================
// SheetMenuRows: a menu's items as a sheet draws them
//
// The rows of an action sheet: each command a row at least 44 px tall with
// its icon, in ink (a danger entry in red), a submenu's command with an
// arrow that opens its choices as a page of their own, a hairline between
// groups, a heading as a group's label, and a line of text. The
// same MenuItems the desktop's popovers draw (components/ui/menu.ts), so a
// menu built once is offered the same way in either.
// ============================================

import { Check, ChevronRight } from 'lucide-react';
import { type MenuAction, type MenuCommand, type MenuItem, type MenuSubmenu, type SubmenuChoice } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { BlockHeader } from '@/components/ui/Block';
import ChoiceSegments from '@/components/ui/ChoiceSegments';

export interface SheetMenuRowsProps {
  items: MenuItem[];
  /** Closes the sheet: called as a command is pressed, before it runs, unless it keeps the menu open. */
  onClose: () => void;
  /** A submenu's command was pressed; with none, a submenu's command does nothing. */
  onOpenSubmenu?: (item: MenuSubmenu) => void;
  /** Draws an arrow after every command, for a list whose rows each open something. */
  chevrons?: boolean;
}

/** A row's classes: 44 px or more, the width of the sheet, no rule of its own (ui rules, menus: rules between groups only). */
export const SHEET_ROW = 'flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-base transition-colors focus:outline-hidden focus-visible:bg-ink/5 disabled:cursor-not-allowed';

function commandClass(item: MenuCommand): string {
  return cn(SHEET_ROW, 'hover:bg-fill disabled:opacity-50', item.note && 'py-3', item.tone === 'danger' ? 'text-danger-ink' : 'text-ink', item.strong && 'font-medium');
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

export default function SheetMenuRows({ items, onClose, onOpenSubmenu, chevrons = false }: SheetMenuRowsProps) {
  return (
    <>
      {items.map((item) => {
        switch (item.kind) {
          case 'separator':
            return <div key={item.id} role="separator" className="my-1 h-px bg-hairline" />;
          case 'heading':
            // 28 px of ink over the head, 16 under it, the rows' own air (20) counted.
            if (item.group) return <BlockHeader key={item.id} as="p" tone="sub" className="flex-none select-none [--grp-head:.5625rem] [--sub-gap:-.25rem]">{item.label}</BlockHeader>;
            return (
              <BlockHeader key={item.id} as="p" tone="menu" className="px-4 pt-4 pb-3 h-auto! select-none">{item.label}</BlockHeader>
            );
          case 'text':
            return item.note
              // A fact under the commands: their symbol column and air, muted, not pressed.
              ? <div key={item.id} className="flex flex-none items-center gap-3 px-4 py-4 text-base text-ink-muted select-none">{item.icon && <item.icon className="h-5 w-5 shrink-0" />}<MenuNote label={item.label} note={item.note} value={item.value} /></div>
              : <p key={item.id} className="px-4 py-3 text-sm text-ink-muted italic select-none">{item.label}</p>;
          case 'choice':
            return <ChoiceSegments key={item.id} hideLabel label={item.label} value={item.value} options={item.options} onChange={(value) => { if (value !== item.value) { onClose(); item.choose(value); } }} className="px-4 py-2" />;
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
                className={commandClass(item)}
              >
                {Icon && <Icon className={cn('h-5 w-5 shrink-0', item.tone !== 'danger' && 'text-ink-muted')} aria-hidden="true" />}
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
