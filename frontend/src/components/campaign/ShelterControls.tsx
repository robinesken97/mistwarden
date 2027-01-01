// Added for Mistwarden on 2027-01-01.
// ============================================
// DM tools while the scene's sheltered areas are drawn (map/tools/useShelterTool.ts), opened by Edit in the top bar's
// weather: how to draw, and how many there are with Clear all, which asks once as Terrain's does. And the areas' outlines
// over the map, on the DM's screen alone.
// ============================================

import Button from '@/components/ui/Button';
import { BlockRow, BlockRows } from '@/components/ui/Block';
import { useAskTwice } from '@/hooks/useAskTwice';
import type { Box } from '@/utils/weather';
import { GroupHeading } from './map/cardParts';

export function ShelterControls({ count, onClearAll }: { count: number; onClearAll: () => void }) {
  const clear = useAskTwice(onClearAll);
  return (
    <>
      <GroupHeading>No weather falls inside</GroupHeading>
      <BlockRows>
        <BlockRow label="Drag a box over a roof" hint="It snaps to whole squares. Tap an area to remove it." />
        {count > 0 && (
          <BlockRow label={`${count} sheltered ${count === 1 ? 'area' : 'areas'}`} hint="Players see only dry ground, never the boxes.">
            <Button
              variant="soft"
              className="px-2!"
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

export function ShelterOutlines({ areas, drawn, zoom, pan }: { areas: readonly Box[]; drawn: Box | null; zoom: number; pan: { x: number; y: number } }) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
      {[...areas, ...(drawn ? [drawn] : [])].map((a, i) => (
        <rect
          key={i}
          x={a.x * zoom + pan.x}
          y={a.y * zoom + pan.y}
          width={a.width * zoom}
          height={a.height * zoom}
          className="fill-brand/10 stroke-brand"
          strokeWidth={2}
          strokeDasharray="8 6"
        />
      ))}
    </svg>
  );
}
