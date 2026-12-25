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
      message="You stop seeing and playing in this campaign straight away. To come back, the DM has to invite you again."
      confirmLabel="Leave campaign"
      isLoading={leaving}
      onConfirm={() => void handleLeave()}
      onCancel={onClose}
      list
    >
      <ListGroup
        name="Goes with you"
        rows={[
          { id: 'characters', symbol: <Users aria-hidden="true" />, title: 'Your characters', parts: ['Back to My Characters'] },
          { id: 'notes', symbol: <NotebookPen aria-hidden="true" />, title: 'Notes and saved rolls', parts: ['On your dashboard, under Notes From Campaigns You Have Left'] },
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
      <Hint>
        You own this campaign, so you cannot leave it. If you no longer want it, delete it from{' '}
        <strong>{userRole === CampaignRole.GM ? 'Campaign Settings' : 'Owner Settings'}</strong>, on the{' '}
        <strong>Danger Zone</strong> tab.
      </Hint>
    );
  }
  if (userRole === CampaignRole.GM) {
    return (
      <Hint>
        To leave, hand the DM seat to another member first: in <strong>Campaign Settings</strong>, on the{' '}
        <strong>Members</strong> tab, click the crown beside them.
      </Hint>
    );
  }
  if (left) return null;

  return (
    <>
      <Button variant="soft" icon={LogOut} onClick={() => setAsking(true)} className="w-full text-danger-ink!">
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
