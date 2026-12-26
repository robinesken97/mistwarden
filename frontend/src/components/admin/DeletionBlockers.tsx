/**
 * The campaigns that stop a user being deleted, and what an admin can do
 * about each: hand the GM seat to another member, or delete the campaign.
 * Both are routes an admin may call for any campaign. Without this, a user
 * who runs campaigns of their own could keep their account by refusing to
 * hand them over.
 */
import { useState } from 'react';
import { api } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import type { DeletionBlocker } from '@/types';
import { Select } from '@/components/ui/Input';
import Button from '@/components/ui/Button';

interface DeletionBlockersProps {
  campaigns: DeletionBlocker[];
  /** A campaign no longer stands in the way. */
  onCleared: (campaignId: string) => void;
  onError: (message: string) => void;
}

export default function DeletionBlockers({ campaigns, onCleared, onError }: DeletionBlockersProps) {
  const [heirs, setHeirs] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const act = async (campaignId: string, action: () => Promise<unknown>, fallback: string) => {
    setWorking(campaignId);
    try {
      await action();
      onCleared(campaignId);
    } catch (err: unknown) {
      onError(apiErrorMessage(err) ?? fallback);
    } finally {
      setWorking(null);
      setConfirming(null);
    }
  };

  return (
    <div className="mb-3">
      <p className="mb-3 text-sm text-ink-muted">
        Hand each campaign to another member as DM, or delete it. The campaign then belongs to its new DM.
      </p>
      {campaigns.map((c) => {
        const heir = heirs[c.id] ?? c.members[0]?.userId ?? '';
        const busy = working === c.id;
        return (
          <div key={c.id} className="flex flex-col gap-3 border-t border-hairline py-3">
            <p className="text-base font-semibold text-ink">{c.name}</p>
            {c.members.length > 0 ? (
              <div className="flex items-center gap-2">
                <Select
                  aria-label={`New DM for ${c.name}`}
                  value={heir}
                  onChange={(e) => setHeirs((prev) => ({ ...prev, [c.id]: e.target.value }))}
                  disabled={busy}
                  className="flex-1"
                >
                  {c.members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName} ({m.role.toLowerCase()})
                    </option>
                  ))}
                </Select>
                <Button type="button" variant="soft" loading={busy} disabled={busy || heir === ''}
                  onClick={() => act(c.id, () => api.transferGM(c.id, heir), 'Failed to hand over the campaign.')}>
                  Make DM
                </Button>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">No other members, so it can only be deleted.</p>
            )}
            {confirming === c.id ? (
              <>
                <p className="text-sm text-danger-ink">Its maps, tokens, chat and rolls go with it.</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="soft" onClick={() => setConfirming(null)}>Keep it</Button>
                  <Button type="button" variant="danger" disabled={busy}
                    onClick={() => act(c.id, () => api.deleteCampaign(c.id), 'Failed to delete the campaign.')}>
                    {`Delete ${c.name} for good`}
                  </Button>
                </div>
              </>
            ) : (
              <Button type="button" variant="soft" className="self-start text-danger-ink!" disabled={busy} onClick={() => setConfirming(c.id)}>
                Delete campaign
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
