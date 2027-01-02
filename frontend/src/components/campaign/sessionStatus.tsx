// ============================================
// Session status: what the campaign page's header says of the session
//
// Every arrangement's header names the session's state the same way, and
// shows the same banner while tokens wait, so none writes them out.
// ============================================

import { CirclePause, Play, X } from 'lucide-react';
import { CampaignStatus } from '@/types';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/cn';

/** The header's word for each state of a session it shows one for. */
export const SESSION_STATUS_LABELS: Partial<Record<CampaignStatus, string>> = {
  [CampaignStatus.ACTIVE]: 'Live',
  [CampaignStatus.PAUSED]: 'Paused',
  [CampaignStatus.INACTIVE]: 'No session',
};

const LINE = 'flex items-center justify-center gap-2 px-4 py-2 bg-warm-amber/10 border-b border-warm-amber/20';
const WORDS = 'text-sm font-medium text-accent-ink';

/** Under the header while the session is paused, for players: what a pause stops. */
export function SessionPausedBanner({ spectator = false }: { spectator?: boolean }) {
  return (
    <div className={LINE}>
      <CirclePause className="w-4 h-4 text-accent-ink shrink-0" aria-hidden="true" />
      <p className={WORDS}>{spectator ? 'The session is paused.' : 'The session is paused. Your tokens wait. You can still roll dice.'}</p>
    </div>
  );
}

/**
 * Under the header while no session runs after the last one ended, when the server moves no player's token: players are told
 * why nothing moves, the DM is given the button. `onStart` and `onClose` are the DM's.
 */
export function NoSessionBanner({ role, starting = false, onStart, onClose }: { role: 'GM' | 'PLAYER' | 'SPECTATOR'; starting?: boolean; onStart?: () => void; onClose?: () => void }) {
  const gm = role === 'GM';
  return (
    <div className={cn(LINE, gm && 'py-1 pr-1 max-sm:flex-wrap max-sm:pb-4 max-sm:pl-4')}>
      <CirclePause className="w-4 h-4 text-accent-ink shrink-0" aria-hidden="true" />
      <p className={cn(WORDS, gm && 'min-w-0 max-sm:flex-1')}>
        {gm ? 'No session is running. Players cannot move their tokens yet.'
          : role === 'SPECTATOR' ? 'The DM has not started the session.'
            : 'The DM has not started the session. Your tokens wait until then.'}
      </p>
      {gm && onStart && <Button variant="soft-accent" icon={Play} className="ml-2 max-sm:order-last max-sm:mr-3 max-sm:ml-0 max-sm:basis-full sm:shrink-0" loading={starting} onClick={onStart}>Start session</Button>}
      {gm && onClose && (
        <button type="button" aria-label="Close" title="Close" onClick={onClose} className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-fill hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
