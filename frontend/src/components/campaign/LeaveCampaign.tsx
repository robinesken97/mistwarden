// ============================================
// Leave Campaign
// A player's or a spectator's way out of the campaign, asked first, in the
// Campaign Info panel (the top bar's "..." menu offers it too). The GM and the owner, whom the server refuses, are
// shown how to get out instead.
// ============================================

import { CircleDot, LogOut, NotebookPen, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { isCampaignOwner } from '@/utils/campaignRoles';
import { useState } from 'react';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { ListGroup } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import Button from '@/components/ui/Button';
import { Hint } from '@/components/ui/Block';
import { CampaignRole } from '@/types';
import type { AccessRevoked, Campaign } from '@/types';

interface LeaveCampaignProps {
  campaign: Pick<Campaign, 'id' | 'name' | 'ownerId'>;
  userRole: CampaignRole;
  onLeft: (revoked: AccessRevoked) => void;
}

/**
 * The question and what follows it, shared with the row in the top bar's "..."
 * menu. Mounted only while asked, outside whatever closes around the press.
 */
export function LeaveCampaignDialog({ campaign, onClose, onLeft }: {
  campaign: Pick<Campaign, 'id' | 'name'>;
  onClose: () => void;
  onLeft: LeaveCampaignProps['onLeft'];
}) {
  const { showToast } = useToast();
  const [leaving, setLeaving] = useState(false);

  const handleLeave = async () => {
    setLeaving(true);
    try {
      const { message } = await api.leaveCampaign(campaign.id);
      onClose();
      onLeft({ campaignId: campaign.id, reason: 'left', message });
    } catch (err) {
      onClose();
      showToast(apiErrorMessage(err) ?? 'Failed to leave the campaign.', 'error');
    }
  };

  return (
    <ConfirmDialog
      isOpen
      title={`Leave ${campaign.name}?`}
      icon={LogOut}
      variant="quiet"
      message="You stop seeing and playing in this campaign straight away. To come back, you need an invitation or the campaign's invitation link."
      confirmLabel="Leave campaign"
      isLoading={leaving}
      onConfirm={() => void handleLeave()}
      onCancel={onClose}
      list
    >
      <ListGroup
        name="Goes with you"
        rows={[
          { id: 'characters', symbol: <Users aria-hidden="true" />, title: 'Your characters', parts: ['Back to My characters'] },
          { id: 'notes', symbol: <NotebookPen aria-hidden="true" />, title: 'Notes and saved rolls', parts: ['On your dashboard, under Campaigns you have left'] },
        ]}
      />
      <ListGroup name="Stays here" rows={[{ id: 'tokens', symbol: <CircleDot aria-hidden="true" />, title: 'Your tokens', parts: ['On the map, for the DM'] }]} />
    </ConfirmDialog>
  );
}

export default function LeaveCampaign({ campaign, userRole, onLeft }: LeaveCampaignProps) {
  const { user } = useAuth();
  const [asking, setAsking] = useState(false);
  const [left, setLeft] = useState(false);

  // In the order the server refuses them: an owner in the GM seat is told
  // about owning it, since handing the seat over would not let them leave.
  if (isCampaignOwner(campaign, user?.id)) {
    return (
      <Hint className="[&_strong]:text-ink-secondary">
        You own this campaign, so you cannot leave it. If you no longer want it, delete it with{' '}
        <strong>Delete campaign</strong>, at the end of the campaign&apos;s settings.
      </Hint>
    );
  }
  if (userRole === CampaignRole.GM) {
    return (
      <Hint className="[&_strong]:text-ink-secondary">
        To leave, hand the DM seat to another member first: in <strong>Campaign settings</strong>, under{' '}
        <strong>Members</strong>, choose <strong>⋯ › Make DM</strong> beside them.
      </Hint>
    );
  }
  if (left) return null;

  return (
    <>
      <Button variant="soft" onClick={() => setAsking(true)} className="w-full text-danger-ink!">
        Leave campaign
      </Button>
      {asking && (
        <LeaveCampaignDialog
          campaign={campaign}
          onClose={() => setAsking(false)}
          onLeft={(revoked) => { setLeft(true); onLeft(revoked); }}
        />
      )}
    </>
  );
}
