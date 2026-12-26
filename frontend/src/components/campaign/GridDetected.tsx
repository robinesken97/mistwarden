// Added for Mistwarden on 2026-12-26.
// What the picture's grid detection found, with the two answers to it: the one note of Create and Edit scene.

import { Sparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import { PartsLine } from '@/components/ui/TermParts';
import type { GridDetectionResult } from '@/utils/detectMapGrid';

export default function GridDetected({ grid, onApply, onDismiss }: { grid: GridDetectionResult; onApply: () => void; onDismiss: () => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-1.5 text-base font-semibold text-ink">
        <Sparkles className="size-4.5 shrink-0 text-warning-ink" aria-hidden="true" />
        Grid detected
      </p>
      <PartsLine spoken className="text-sm text-ink-muted" parts={[
        `${grid.width}×${grid.height} squares`,
        `${grid.gridSize}px/sq`,
        (grid.offsetX > 0 || grid.offsetY > 0) && `lines start ${grid.offsetX}, ${grid.offsetY}px in`,
        `${Math.round(grid.confidence * 100)}% confidence`,
      ].filter(Boolean)} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="soft" onClick={onDismiss} aria-label="Dismiss suggestion">Dismiss</Button>
        <Button type="button" variant="soft-accent" onClick={onApply}>Apply</Button>
      </div>
    </div>
  );
}
