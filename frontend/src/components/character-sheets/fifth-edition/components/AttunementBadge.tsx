// Added for Mistwarden on 2026-12-18 (dev picture /dev/vergleich?q=A1, behind `attunedInPlace`; nothing else draws it).
// The attunement badge on an item's ring: the same small accent disc as the in-use check (InventoryList), at the ring's
// bottom-left corner, the one corner free in both lists (bottom-right is the warning badge, top-right the check).
// PLACEHOLDER glyph (lucide Link2) until the owner gives a reference picture.
import { Link2 } from 'lucide-react';
import { cn } from '@/utils/cn';

export function AttunementBadge({ className }: { className?: string }) {
  return (
    <span data-attune-badge="" role="img" aria-label="Attuned" className={cn('grid size-4 place-items-center rounded-full bg-accent text-accent-text ring-2 ring-canvas', className)}>
      <Link2 className="size-3" strokeWidth={3} aria-hidden="true" />
    </span>
  );
}
