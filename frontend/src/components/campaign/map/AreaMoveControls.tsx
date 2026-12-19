// Added for Mistwarden on 2026-12-19 (P8).
// ============================================
// Move on the tapped area's card in MapCanvas (useAreaMove.ts): the button
// and the line under it: the reach ("Bonus action, up to 30 ft."), what to
// do, the server's preview or its refusal, in the hint style (Block's Hint,
// 14/20). Nothing where the area does not move for this member.
//
// Three looks (area card mock, 19.12.): idle (the soft button), armed (the
// map waits for a pick, or one is made: the accent, never dimmed, even while
// the button waits for the server's preview), refused (the server said no,
// as for a surprised caster: the soft button off, the reason an alert line in
// the danger ink as the Push dialog's refusal is).
// ============================================

import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { reachWords, type AreaMove } from './useAreaMove';

const SEND = 'Press Move to send it.';

export default function AreaMoveControls({ move }: { move: Pick<AreaMove, 'reach' | 'armed' | 'refused' | 'words' | 'ready' | 'busy' | 'go'> }) {
  if (!move.reach) return null;
  const waiting = move.armed && !move.ready && !move.refused;
  return (
    <div className="flex flex-col gap-3" data-area-move data-move={move.refused ? 'refused' : move.armed ? 'armed' : 'idle'}>
      {/* Waiting for a pick or the preview: aria-disabled and a press that does nothing, so the accent is not dimmed as a disabled button is. */}
      <Button type="button" variant={move.armed && !move.refused ? 'soft-accent' : 'soft'} className="w-full" onClick={() => { if (!waiting) void move.go(); }}
        disabled={move.refused || move.busy} aria-disabled={waiting || undefined} aria-pressed={move.armed}>
        Move
      </Button>
      {move.refused
        ? <p role="alert" className="hint text-sm text-danger-ink">{move.words}</p>
        // A square is picked and the server's preview is in: the second press sends it, and nothing else on the card says so.
        : <Hint>{move.armed && move.ready && move.words ? `${move.words} ${SEND}` : move.words ?? reachWords(move.reach)}</Hint>}
    </div>
  );
}
