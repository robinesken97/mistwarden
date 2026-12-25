// ============================================
// Campaign Info Component
// Displays campaign name, description, status
// ============================================

import { useState } from 'react';
import { CAMPAIGN_ROLE_SHORT, CAMPAIGN_ROLE_LABEL, campaignGmName, campaignOwnerName, ownerDiffersFromGm } from '@/utils/campaignRoles';
import { useCampaign } from '@/contexts/CampaignContext';
import { Users, Crown, Calendar, UserPlus, KeyRound} from 'lucide-react';
import { CampaignRole } from '@/types';
import type { AccessRevoked, CampaignStatus } from '@/types';
import GameSystemBadge from '../common/GameSystemBadge';
import InvitePlayerModal from './InvitePlayerModal';
import LeaveCampaign from './LeaveCampaign';
import { AboutButton } from '../common/AboutDialog';
import Button from '@/components/ui/Button';
import { Block, BlockHeader, BlockRows, BlockStack, Hint } from '@/components/ui/Block';
import { Row } from '@/components/ui/Row';

import { AddLine } from '@/components/sheet/tab-effects/AddRows';
/** A detail row's symbol: the grey disc of the invite row in the campaign settings, the icon 20 px. */
const RING = 'grid size-full place-items-center rounded-full bg-fill text-ink-secondary';
/** A detail row's value, at its right. */
const VALUE = 'text-base text-ink';

interface CampaignInfoProps {
  /** Told when the member has left the campaign from here (useAccessRevoked). */
  onLeft: (revoked: AccessRevoked) => void;
  /**
   * The "Your role" row's value (Robin 18.12./19.12., "nicht mehr vertikal zentriert mit your role"), three looks until he picks: 'pill' (today: capitals of the words,
   * the frame and the label on one middle, rules §3), 'plain' (no pill, a word on the label's line like the other values, rules §2) or 'pill-baseline'
   * (the pill's 12 px word on the label's baseline, the frame moving with it: breaks §3's shared middle on purpose, a picture for Robin's decision).
   * 'pill-up1' / 'pill-up2' (Robin 19.12., "nur höher, 2px oder so"): the pill's frame raised 1 / 2 px above today's place, by its margin in the row's centring.
   */
  roleLook?: 'pill' | 'plain' | 'pill-baseline' | 'pill-up1' | 'pill-up2';
}

/**
 * The GM's Invite Player button and its dialog: a button in this card, and with
 * `row` the dashed add row at the end of the Party tab's players.
 */
export function InvitePlayerButton({ row = false }: { row?: boolean }) {
  const { campaign } = useCampaign();
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteKey, setInviteKey] = useState(0);
  const invite = () => { setInviteKey((k) => k + 1); setShowInviteModal(true); };
  return (
    <>
      {row ? (
        <div data-row-item="">
          <button type="button" className="block w-full py-3 text-left outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" onClick={invite}>
            <AddLine icon={UserPlus}>Invite player</AddLine>
          </button>
        </div>
      ) : (
        <Button variant="soft" icon={UserPlus} className="w-full" onClick={invite}>
          Invite Player
        </Button>
      )}
      {/* Mounted from its first opening on, so it fades out on close. */}
      {campaign && inviteKey > 0 && (
        <InvitePlayerModal
          key={inviteKey}
          open={showInviteModal}
          campaignId={campaign.id}
          onClose={() => setShowInviteModal(false)}
          // The invite dialog says it was sent. Nothing on the campaign
          // changes until it is accepted, which the roster hears about.
          onSuccess={() => setShowInviteModal(false)}
        />
      )}
    </>
  );
}

export default function CampaignInfo({ onLeft, roleLook = 'pill' }: CampaignInfoProps) {
  const { campaign, userRole } = useCampaign();

  if (!campaign) {
    return (
      <div className="glass-panel p-4">
        <div className="animate-pulse space-y-3">
          <div className="h-6 bg-warm-gray/20 rounded-sm w-3/4" />
          <div className="h-4 bg-warm-gray/20 rounded-sm w-full" />
          <div className="h-4 bg-warm-gray/20 rounded-sm w-5/6" />
        </div>
      </div>
    );
  }

  // Get status badge styling
  const getStatusBadge = (status: CampaignStatus) => {
    const badges = {
      PREPARATION: {
        label: 'Preparation',
        class: 'bg-warm-amber/15 text-accent-ink border-warm-amber/30',
      },
      ACTIVE: {
        label: 'Active',
        class: 'bg-moss-green/15 text-brand-ink border-moss-green/30',
      },
      PAUSED: {
        label: 'Paused',
        class: 'bg-stone-gray/20 text-stone-gray border-stone-gray/30',
      },
      COMPLETED: {
        label: 'Completed',
        class: 'bg-spirit-purple/15 text-spirit-ink border-spirit-purple/30',
      },
      ARCHIVED: {
        label: 'Archived',
        class: 'bg-warm-gray/20 text-warm-gray border-warm-gray/30',
      },
      INACTIVE: {
        label: 'Inactive',
        class: 'bg-warm-gray/20 text-warm-gray border-warm-gray/30',
      },
    };

    return badges[status] || badges.PREPARATION;
  };

  const statusBadge = getStatusBadge(campaign.status);
  const memberCount = campaign.memberships?.length || 0;
  // The person running the game, which is not necessarily the person who
  // created it.
  const gmName = campaignGmName(campaign);
  const showOwner = ownerDiffersFromGm(campaign);
  const ownerName = campaignOwnerName(campaign);

  return (
    // No card or head of its own: it is the Campaign info dialog's body, whose title and tile already name it (ui-design-rules §6, 18.12.).
    <BlockStack>
      {/* Campaign Name: the title may be long, so its box grows with its lines (h-auto) */}
      <Block>
        <BlockHeader as="h3" size={20} bold className="h-auto leading-6">{campaign.name}</BlockHeader>
        {/* A clamped text is not trimmed in every engine: the trim is off and the 20 px line's air (5 px) given back, so its words keep the 12 px. */}
        {campaign.description && <Hint className="-my-[.3125rem] line-clamp-3 [text-box:normal]!">{campaign.description}</Hint>}
        {/* Status and Game System Badges */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* The game system badge's box (22 px), so the two pills on this line are one height. */}
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-medium ${statusBadge.class}`}
          >
            {statusBadge.label}
          </span>
          <GameSystemBadge gameSystem={campaign.gameSystem} size="md" />
        </div>
      </Block>

      {/* Details */}
      <BlockRows>
        <Row lead={<span className={RING}><Crown className="size-5" aria-hidden="true" /></span>} title={CAMPAIGN_ROLE_SHORT[CampaignRole.GM]} trailing={<span className={VALUE}>{gmName}</span>} />

        {/* Only worth saying once the two have come apart — while the creator
            still runs the game, naming them twice is noise. */}
        {showOwner && (
          <Row lead={<span className={RING}><KeyRound className="size-5" aria-hidden="true" /></span>} title="Owner" trailing={<span className={VALUE}>{ownerName}</span>} />
        )}

        <Row lead={<span className={RING}><Users className="size-5" aria-hidden="true" /></span>} title="Members" trailing={<span className={VALUE}>{memberCount}</span>} />

        {campaign.lastPlayedAt && (
          <Row lead={<span className={RING}><Calendar className="size-5" aria-hidden="true" /></span>} title="Last played" trailing={<span className={VALUE}>{new Date(campaign.lastPlayedAt).toLocaleDateString()}</span>} />
        )}
      </BlockRows>

      {/* GM Actions - Invite Player Button */}
      {userRole === 'GM' && (
        <div className="block-group">
          <InvitePlayerButton />
        </div>
      )}

      {/* User Role Badge, and the way out of the campaign */}
      {userRole && (
        <Block className="block-group">
          <BlockRows>
            <Row
              title="Your role"
              trailing={roleLook === 'plain' ? (
                // No pill (rules §2: a role that cannot change has none): a word in full ink on the label's cap band, like the values above.
                <span className={`${VALUE} [text-box:trim-both_cap_alphabetic]`}>{CAMPAIGN_ROLE_LABEL[userRole]}</span>
              ) : (
                <span
                  // pill-baseline: half the difference of the 16 px label's and the 12 px word's capitals (0.727 em: 11.63 - 8.72 = 2.9, half 1.45, rounded to 1.5 so the frame stays on whole device pixels at 2x) lowers the whole pill, so the word stands on the label's baseline.
                  // pill-up1 / pill-up2: a negative top margin of 2 / 4 px takes that much off the pill's margin box above, so the row's centring (align-items: center) puts the frame 1 / 2 px higher; the margin box is smaller than the frame, so the row keeps its height.
                  className={`inline-flex h-5.5 items-center px-2.5 rounded-full border text-xs font-medium ${roleLook === 'pill-baseline' ? 'translate-y-[1.5px]' : roleLook === 'pill-up1' ? '-mt-0.5' : roleLook === 'pill-up2' ? '-mt-1' : ''} ${
                    userRole === 'GM'
                      ? 'bg-moss-green/15 text-brand-ink border-moss-green/40'
                      : 'bg-spirit-purple/15 text-spirit-ink border-spirit-purple/40'
                  }`}
                >
                  {/* The words trimmed to their capitals (rules §3) in a fixed 22 px pill: frame, words and the label's capitals on one middle. */}
                  <span className="[text-box:trim-both_cap_alphabetic]">{CAMPAIGN_ROLE_LABEL[userRole]}</span>
                </span>
              )}
            />
          </BlockRows>
          <LeaveCampaign campaign={campaign} userRole={userRole} onLeft={onLeft} />
        </Block>
      )}

      {/* The credits for the game rules the sheets and creatures here use. */}
      <div className="block-group flex justify-center">
        <AboutButton />
      </div>
    </BlockStack>
  );
}
