// Added for Mistwarden on 2026-12-23.
// The log head's actions (sketch leiste-neu): the eye for secret rolls and, for the DM, "..." with the two clearings.
// Props only: slice C puts it beside the head's collapse button and passes useLogStream's values.

import { useState } from 'react';
import { Ellipsis, Eye, EyeOff } from 'lucide-react';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import IconButton from '@/components/ui/IconButton';
import { MORE_BUTTON, type MenuItem } from '@/components/ui/menu';
import type { socketClient } from '@/services/socket';
import { CampaignRole } from '@/types';
import { cn } from '@/utils/cn';

interface LogHeadActionsProps {
  role: CampaignRole | null;
  /** The eye: shown where the list holds a secret roll. It changes this viewer's list only. */
  hasSecret: boolean;
  showSecret: boolean;
  onShowSecret: (show: boolean) => void;
  socket: Pick<typeof socketClient, 'clearDiceHistory'> | null;
  /** No "Clear history" with nothing to clear. */
  hasRolls: boolean;
  /** useLogStream's `removeJoinLeave`. */
  onRemoveJoinLeave: () => Promise<void>;
}

export default function LogHeadActions({ role, hasSecret, showSecret, onShowSecret, socket, hasRolls, onRemoveJoinLeave }: LogHeadActionsProps) {
  const [asked, setAsked] = useState<'history' | 'joins' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { setAsked(null); setError(null); };

  const clearHistory = async () => {
    setBusy(true);
    const answer = await socket?.clearDiceHistory();
    setBusy(false);
    if (answer && !answer.ok) setError(answer.error);
    else close();
  };
  const clearJoins = () => { close(); void onRemoveJoinLeave(); };

  const items: MenuItem[] = [
    ...(hasRolls ? [{ kind: 'command' as const, id: 'history', label: 'Clear history', tone: 'danger' as const, run: () => setAsked('history') }] : []),
    { kind: 'command', id: 'joins', label: 'Clear join and leave messages', run: () => setAsked('joins') },
  ];

  return (
    <>
      {hasSecret && (
        <IconButton
          ghost
          icon={showSecret ? Eye : EyeOff}
          label="Secret"
          onClick={() => onShowSecret(!showSecret)}
          aria-pressed={showSecret}
          // The sketch's head symbols: 18 px, at every pointer.
          className={cn('[&>svg]:size-[18px]', !showSecret && 'bg-fill text-brand-ink')}
          title={showSecret ? 'Hide secret rolls in this list (only affects your view).' : 'Show secret rolls in this list (only affects your view).'}
        />
      )}
      {role === CampaignRole.GM && (
        <ScenesMenu label="More" title="More" sheetTitle="Log" items={items} buttonClassName={cn(MORE_BUTTON, 'my-0 text-ink-secondary')}>
          <Ellipsis className="size-[18px]" aria-hidden="true" />
        </ScenesMenu>
      )}
      <ConfirmDialog
        isOpen={asked === 'history'}
        title="Clear history"
        message="Clear all roll history for everyone? This cannot be undone."
        confirmLabel="Clear history"
        variant="danger"
        isLoading={busy}
        onConfirm={() => void clearHistory()}
        onCancel={close}
      >
        {error && <p role="alert" className="text-sm leading-5 text-danger-ink">{error}</p>}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={asked === 'joins'}
        title="Clear join and leave messages?"
        message="Removes the old “has joined” and “has left” notices from this campaign's chat for everyone. The rest of the conversation is untouched, and no new ones are created."
        confirmLabel="Clear"
        cancelLabel="Keep"
        variant="warning"
        onConfirm={clearJoins}
        onCancel={close}
      />
    </>
  );
}
