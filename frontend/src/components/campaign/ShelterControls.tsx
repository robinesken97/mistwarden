// Added for Mistwarden on 2027-01-01.
// ============================================
// DM tools while the scene's sheltered areas are drawn (map/tools/useShelterTool.ts), opened by Edit in the top bar's
// weather: how to draw, and how many there are with From walls (map/tools/useSheltersFromWalls.ts) and Clear all, which
// asks once as Terrain's does. And the areas' outlines over the map, on the DM's screen alone.
// ============================================

import { BlockHeader, BlockRow, BlockRows, Hint } from '@/components/ui/Block';
import { useAskTwice } from '@/hooks/useAskTwice';
import type { Box } from '@/utils/weather';
import { ButtonRow, CardButton } from './map/cardParts';
import type { SheltersFromWalls } from './map/tools/useSheltersFromWalls';

/** `allInSight`: the scene has neither fog nor dynamic lighting, so players see all of its dry ground. */
export function ShelterControls({ count, onClearAll, fromWalls, allInSight }: { count: number; onClearAll: () => void; fromWalls: SheltersFromWalls; allInSight: boolean }) {
  const clear = useAskTwice(onClearAll);
  const { offBecause, working, press, said, undo } = fromWalls;
  const { yards, secret } = fromWalls.leftOut ?? { yards: 0, secret: 0 };
  // Three do not fit a row at the size of touch.
  const both = yards > 0 && secret > 0;
  const undoButton = undo && <CardButton onClick={undo} disabled={working} title="Undo: remove the areas From walls just added.">Undo</CardButton>;
  return (
    <>
      <BlockHeader tone="sub" as="div" count={count}>On this scene</BlockHeader>
      <BlockRows>
        <BlockRow label="Drag a sheltered area on the map" hint={`A sheltered area snaps to whole squares. Tap one to remove it. Players see no outlines${allInSight ? ', but without fog and lighting they see where it stays dry' : ''}.`} />
      </BlockRows>
      <ButtonRow>
        <CardButton onClick={() => press()} disabled={offBecause !== null || working}>{working ? 'Finding rooms' : 'From walls'}</CardButton>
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
      <Hint role="status">{offBecause ?? said ?? 'From walls adds an area for every room that walls, windows and doors close in.'}</Hint>
      {(yards > 0 || secret > 0 || undo) && (
        <ButtonRow>
          {yards > 0 && <CardButton onClick={() => press({ yards: true })} disabled={working} title="Add what lies inside the yard's wall as sheltered too.">{yards === 1 ? 'Add yard' : 'Add yards'}</CardButton>}
          {secret > 0 && <CardButton onClick={() => press({ secret: true })} disabled={working} title="Add what lies behind secret doors too. Players who see it stay dry learn of it.">{secret === 1 ? 'Add room' : 'Add rooms'}</CardButton>}
          {!both && undoButton}
        </ButtonRow>
      )}
      {both && undoButton && <ButtonRow>{undoButton}</ButtonRow>}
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
