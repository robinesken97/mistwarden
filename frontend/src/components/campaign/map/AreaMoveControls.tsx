// Added for Mistwarden on 2026-12-19 (P8).
// ============================================
// Move on the tapped area's card in MapCanvas (useAreaMove.ts): the button,
// in the accent while the map is armed, and the line under it: the reach
// ("Bonus action, up to 30 ft."), what to do, the server's preview or its
// refusal, in the hint style (Block's Hint, 14/20). Nothing where the area
// does not move for this member.
// ============================================

import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { reachWords, type AreaMove } from './useAreaMove';

export default function AreaMoveControls({ move }: { move: Pick<AreaMove, 'reach' | 'armed' | 'words' | 'ready' | 'busy' | 'go'> }) {
  if (!move.reach) return null;
  return (
    <div className="space-y-3" data-area-move>
      <Button type="button" variant={move.armed ? 'soft-accent' : 'soft'} size="sm" className="w-full" onClick={() => { void move.go(); }}
        disabled={!move.ready || move.busy} aria-pressed={move.armed}>
        Move
      </Button>
      <Hint>{move.words ?? reachWords(move.reach)}</Hint>
    </div>
  );
}
