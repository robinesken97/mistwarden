/**
 * The question before the Dungeon Master's seat goes to another member: who becomes what, what goes with the seat and what
 * stays. Asked from Campaign settings, Members, and from the Party tab.
 */

import { Crown, ScrollText } from 'lucide-react';
import { Change, ListGroup, PictureGroup } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { CampaignRole, type Campaign, type CampaignMembership } from '@/types';
import { CAMPAIGN_ROLE_LABEL as ROLE_FULL, CAMPAIGN_ROLE_SHORT as ROLE_SHORT } from '@/utils/campaignRoles';
import { Avatar } from './LibraryRow';

export default function HandOverDialog({ campaign, member, viewerId, isLoading, onConfirm, onCancel }: {
  campaign: Pick<Campaign, 'name' | 'memberships'>;
  /** Who gets the seat; null while nothing is asked. */
  member: CampaignMembership | null;
  viewerId?: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      isOpen={!!member}
      title={`Hand over the ${ROLE_FULL[CampaignRole.GM]} role`}
      icon={Crown}
      message={`Make ${member?.user?.displayName ?? 'this player'} the ${ROLE_FULL[CampaignRole.GM]} of "${campaign.name}"? They get the ${ROLE_FULL[CampaignRole.GM]}'s controls.`}
      confirmLabel={`Make them ${ROLE_SHORT[CampaignRole.GM]}`}
      cancelLabel="Cancel"
      isLoading={isLoading}
      onConfirm={onConfirm}
      onCancel={onCancel}
      list
    >
      {member && (
        <>
          <PictureGroup
            name="Roles"
            note={`You stay in the campaign and can be made ${ROLE_FULL[CampaignRole.GM]} again later.`}
            rows={[member, ...(campaign.memberships ?? []).filter((m) => m.role === CampaignRole.GM)].map((m) => ({
              id: m.userId,
              lead: <span className="size-10"><Avatar name={m.user?.displayName ?? '?'} /></span>,
              title: m.userId === viewerId ? 'You' : m.user?.displayName ?? 'Unknown',
              trailing: <Change words from={ROLE_SHORT[m.role]} to={ROLE_SHORT[m.userId === member.userId ? CampaignRole.GM : CampaignRole.PLAYER]} />,
            }))}
          />
          {/* The server moves them with the seat (PUT /campaigns/:id/gm). */}
          <ListGroup name="Goes with the role" rows={[{ id: 'npcs', symbol: <ScrollText aria-hidden="true" />, title: 'NPC sheets', parts: [`Move to the new ${ROLE_SHORT[CampaignRole.GM]}`] }]} />
          <ListGroup name="Stays" rows={[{ id: 'owner', symbol: <Crown aria-hidden="true" />, title: 'Campaign ownership', parts: ['Does not change'] }]} />
        </>
      )}
    </ConfirmDialog>
  );
}
