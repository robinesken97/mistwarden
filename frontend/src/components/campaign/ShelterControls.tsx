// Added for Mistwarden on 2027-01-01.
// ============================================
// DM tools while the scene's sheltered areas are drawn (map/tools/useShelterTool.ts), opened by Edit in the Atmosphere
// panel: how to draw, and how many there are with From walls (map/tools/useSheltersFromWalls.ts) and Clear all, which
// asks once as Terrain's does. And the areas' outlines over the map, on the DM's screen alone.
// ============================================

import { BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { useAskTwice } from '@/hooks/useAskTwice';
import type { Box } from '@/utils/weather';
import { ButtonRow, CardButton, GroupHeading } from './map/cardParts';
import type { SheltersFromWalls } from './map/tools/useSheltersFromWalls';

export function ShelterControls({ count, onClearAll, fromWalls }: { count: number; onClearAll: () => void; fromWalls: SheltersFromWalls }) {
  const clear = useAskTwice(onClearAll);
  return (
    <>
      <GroupHeading>Boxes</GroupHeading>
      <BlockRows>
        <BlockRow label="Drag a box over a roof" hint="No weather falls inside. It snaps to whole squares. Tap a box to remove it." />
        <BlockRow label={<>Sheltered areas <span className="font-normal text-ink-muted">{count}</span></>} hint={fromWalls.offBecause ?? 'Players never see the boxes.'} />
      </BlockRows>
      <ButtonRow>
        <CardButton onClick={fromWalls.press} disabled={fromWalls.offBecause !== null || fromWalls.working} title={fromWalls.offBecause ?? 'From walls: a sheltered area for every room that walls close in.'}>From walls</CardButton>
        {count > 0 && (
          <CardButton
            onClick={clear.press}
            onBlur={clear.reset}
            title={clear.asking ? 'Press again to confirm: remove every sheltered area.' : 'Clear all: every sheltered area of this scene.'}
          >
            {clear.asking ? 'Confirm?' : 'Clear all'}
          </CardButton>
        )}
      </ButtonRow>
      {fromWalls.said && <Hint role="status">{fromWalls.said}</Hint>}
      {fromWalls.undo && <ButtonRow><CardButton onClick={fromWalls.undo} title="Undo: remove the areas From walls just added.">Undo</CardButton></ButtonRow>}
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
