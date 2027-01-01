// Added for Mistwarden on 2027-01-01.
/** The question before the DM takes a member out of the campaign, and what is said once it is done. Asked from Campaign settings, Members, and from the Party tab. */

import { UserMinus } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { CampaignRole, type Campaign, type CampaignMembership } from '@/types';
import { CAMPAIGN_ROLE_LABEL } from '@/utils/campaignRoles';

/** Added to what a removal says when the campaign's invitation link went off with it. */
export const LINK_OFF = '. The invitation link is off now.';

/** What is said once `member` is out. */
export const removedWords = (member: CampaignMembership, inviteLinkEnded?: boolean): string =>
  `${CAMPAIGN_ROLE_LABEL[member.role]} removed from campaign${inviteLinkEnded ? LINK_OFF : ''}`;

export default function RemoveMemberDialog({ campaign, member, onConfirm, onCancel }: {
  campaign: Pick<Campaign, 'name'>;
  /** Who is taken out; null while nothing is asked. */
  member: CampaignMembership | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const role = CAMPAIGN_ROLE_LABEL[member?.role ?? CampaignRole.PLAYER].toLowerCase();
  return (
    <ConfirmDialog
      isOpen={!!member}
      title={`Remove ${role}`}
      icon={UserMinus}
      message={`Remove ${member?.user?.displayName ?? `this ${role}`} from "${campaign.name}"? They will lose access to the campaign immediately.`}
      confirmLabel="Remove"
      cancelLabel="Cancel"
      variant="danger"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
