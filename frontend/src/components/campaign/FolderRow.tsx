// Added for Mistwarden on 2026-12-14.
// ============================================
// FolderRow: a folder's head in the Scenes and Gallery lists
//
// Lifted from the Scenes panel (MapManager) so the Gallery draws the same
// row: the chevron, the folder in the brand colour, the name (wrapped, never
// cut), its count in a pill, and the folder's ⋯ at the right. The row folds
// and unfolds its folder; the ⋯ holds what the list lets a folder do.
// ============================================

import { ChevronDown, ChevronRight, Ellipsis, Folder } from 'lucide-react';
import type { MenuItem } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import ScenesMenu from './ScenesMenu';

interface FolderRowProps {
  name: string;
  count: number;
  /** What the count counts, singular: "scene" gives "3 scenes". */
  noun: string;
  open: boolean;
  onToggle: () => void;
  menu: MenuItem[];
  className?: string;
}

export default function FolderRow({ name, count, noun, open, onToggle, menu, className }: FolderRowProps) {
  return (
    <div className={cn('flex shrink-0 items-center gap-1', className)}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`${name}, ${count} ${noun}${count === 1 ? '' : 's'}`}
        title={open ? `Fold ${name}` : `Show ${name}`}
        // The chevron 4 px in from the cards' edge at the top level, as the section labels.
        className="flex min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-transparent px-1 text-left text-sm font-medium text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        {open ? <ChevronDown className="w-4 h-4 shrink-0 text-stone-gray" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 shrink-0 text-stone-gray" aria-hidden="true" />}
        <Folder className="w-[18px] h-[18px] shrink-0 text-brand-ink" strokeWidth={1.8} aria-hidden="true" />
        {/* Name and count on their cap height, so they centre on the icons' ink rather than on the font's line box. */}
        <span className="min-w-0 [overflow-wrap:anywhere] [text-box:trim-both_cap_alphabetic]">{name}</span>
        <span className="inline-flex h-5 shrink-0 items-center rounded-full bg-ink/10 px-u8 text-xs font-medium tabular-nums text-warm-gray"><span className="[text-box:trim-both_cap_alphabetic]">{count}</span></span>
      </button>
      <ScenesMenu
        label={`More for folder ${name}`}
        sheetTitle={name}
        title={`More for folder ${name}`}
        items={menu}
        buttonClassName={cn(
          'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-stone-gray hover:bg-ink/5 hover:text-ink',
          'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink aria-expanded:border-brand',
        )}
      >
        <Ellipsis className="w-5 h-5" aria-hidden="true" />
      </ScenesMenu>
    </div>
  );
}
