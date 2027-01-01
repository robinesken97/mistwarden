// Added for Mistwarden on 2027-01-01.
// ============================================
// DM tools while the scene's sheltered areas are drawn (map/tools/useShelterTool.ts), opened by Edit in the top bar's
// weather: how to draw, and how many there are with Clear all, which asks once as Terrain's does. And the areas' outlines
// over the map, on the DM's screen alone.
// ============================================

import Button from '@/components/ui/Button';
import { BlockHeader, BlockRow, BlockRows } from '@/components/ui/Block';
import { useAskTwice } from '@/hooks/useAskTwice';
import type { Box } from '@/utils/weather';

export function ShelterControls({ count, onClearAll }: { count: number; onClearAll: () => void }) {
  const clear = useAskTwice(onClearAll);
  return (
    <>
      <BlockHeader tone="sub" as="div" count={count}>On this scene</BlockHeader>
      <BlockRows>
        <BlockRow label="Drag a sheltered area on the map" hint="A sheltered area snaps to whole squares. Tap one to remove it." />
        {count > 0 && (
          <BlockRow label="All sheltered areas" hint="Players see no outlines.">
            <Button
              variant="soft"
              onClick={clear.press}
              onBlur={clear.reset}
              title={clear.asking ? 'Press again to confirm: remove every sheltered area.' : 'Clear all: every sheltered area of this scene.'}
            >
              {clear.asking ? 'Confirm?' : 'Clear all'}
            </Button>
          </BlockRow>
        )}
      </BlockRows>
    </>
  );
}

/** An area's box in screen pixels from the map view's corner. */
export const areaOnScreen = (a: Box, zoom: number, pan: { x: number; y: number }): Box => ({ x: a.x * zoom + pan.x, y: a.y * zoom + pan.y, width: a.width * zoom, height: a.height * zoom });

export function ShelterOutlines({ areas, drawn, zoom, pan }: { areas: readonly Box[]; drawn: Box | null; zoom: number; pan: { x: number; y: number } }) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
      {[...areas, ...(drawn ? [drawn] : [])].map((a, i) => (
        <rect
          key={i}
          {...areaOnScreen(a, zoom, pan)}
          className="fill-brand/10 stroke-brand"
          strokeWidth={2}
          strokeDasharray="8 6"
        />
      ))}
    </svg>
  );
}
