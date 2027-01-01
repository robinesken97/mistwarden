// ============================================
// Campaign Info Component
// Displays campaign name, description, status
// ============================================

import { useState } from 'react';
import { CAMPAIGN_ROLE_SHORT, CAMPAIGN_ROLE_LABEL, campaignGmName, campaignOwnerName, ownerDiffersFromGm } from '@/utils/campaignRoles';
import { useCampaign } from '@/contexts/CampaignContext';
import { Users, Crown, Calendar, UserPlus, KeyRound, User, Info, ChevronRight, Moon } from 'lucide-react';
import { CampaignRole } from '@/types';
import type { AccessRevoked, CampaignStatus } from '@/types';
import GameSystemBadge from '../common/GameSystemBadge';
import InvitePlayerModal from './InvitePlayerModal';
import { skyWords } from './CalendarDate';
import { dateWords, gameDateOf } from '@/utils/calendar';
import LeaveCampaign from './LeaveCampaign';
import AboutDialog from '../common/AboutDialog';
import Button from '@/components/ui/Button';
import { Row, RowGroup } from '@/components/ui/Row';
import { PartsLine } from '@/components/ui/TermParts';
import { RingSymbol } from '@/components/common/ChangeList';
import OpenRow from '@/components/common/OpenRow';

import { AddLine } from '@/components/sheet/tab-effects/AddRows';
import { dayText } from '@/utils/format';
/** A detail row's value, centred in its column at the row's end. */
const VALUE = 'block w-24 text-center text-base break-words text-ink';

const STATUS_LABEL: Record<CampaignStatus, string> = {
  PREPARATION: 'Preparation', ACTIVE: 'Active', PAUSED: 'Paused', COMPLETED: 'Completed', ARCHIVED: 'Archived', INACTIVE: 'Inactive',
};

interface CampaignInfoProps {
  /** Told when the member has left the campaign from here (useAccessRevoked). */
  onLeft: (revoked: AccessRevoked) => void;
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
        <Button variant="soft" className="w-full" onClick={invite}>
          Invite player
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

export default function CampaignInfo({ onLeft }: CampaignInfoProps) {
  const { campaign, userRole } = useCampaign();
  const [aboutOpen, setAboutOpen] = useState(false);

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

  const memberCount = campaign.memberships?.length || 0;
  // The person running the game, which is not necessarily the person who
  // created it.
  const gmName = campaignGmName(campaign);
  const showOwner = ownerDiffersFromGm(campaign);
  const ownerName = campaignOwnerName(campaign);
  const today = gameDateOf(campaign.calendar);
  const detail = (Icon: typeof Crown, title: string, value: string | number, label?: string) => (
    <Row lead={<RingSymbol><Icon aria-hidden="true" /></RingSymbol>} title={title} trailing={<span className={VALUE} title={label}>{value}</span>} />
  );

  return (
    // No card or head of its own: it is the Campaign info dialog's body, whose title and tile already name it (ui-design-rules §6, 18.12.).
    <div>
      {/* The campaign: its name, what it is about, its state and game system, centred. */}
      <div className="flex flex-col items-center gap-u12 text-center">
        <h3 className="font-body text-[1rem] font-bold leading-5 text-ink [text-box:trim-both_cap_alphabetic]">{campaign.name}</h3>
        {/* A clamped text is not trimmed in every engine: the trim is off and the 20 px line's air (5 px) given back. */}
        {campaign.description && <p className="-my-[.3125rem] line-clamp-3 text-balance text-sm text-ink-muted">{campaign.description}</p>}
        <PartsLine spoken className="mt-u4 text-ink-muted" parts={[STATUS_LABEL[campaign.status] ?? STATUS_LABEL.PREPARATION, <GameSystemBadge gameSystem={campaign.gameSystem} size="md" />]} />
      </div>

      <RowGroup title="Details">
        {detail(Crown, CAMPAIGN_ROLE_SHORT[CampaignRole.GM], gmName)}
        {/* Only worth saying once the two have come apart — while the creator
            still runs the game, naming them twice is noise. */}
        {showOwner && detail(KeyRound, 'Owner', ownerName)}
        {detail(Users, 'Members', memberCount)}
        {today && <Row lead={<RingSymbol><Moon aria-hidden="true" /></RingSymbol>} title={dateWords(today)} line={skyWords(today)} />}
        {campaign.lastPlayedAt && detail(Calendar, 'Last played', dayText(campaign.lastPlayedAt))}
        {userRole && detail(User, 'Your role', userRole === CampaignRole.GM ? CAMPAIGN_ROLE_SHORT[userRole] : CAMPAIGN_ROLE_LABEL[userRole], CAMPAIGN_ROLE_LABEL[userRole])}
        {/* The credits for the game rules the sheets and creatures here use. */}
        <OpenRow lead={<RingSymbol><Info aria-hidden="true" /></RingSymbol>} title="About Mistwarden" label="About Mistwarden" trailing={<ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />} onOpen={() => setAboutOpen(true)} />
      </RowGroup>

      {/* The way out of the campaign, and for the GM the invitation. */}
      {userRole && (
        <div className="mt-u12 flex flex-col gap-u16">
          <LeaveCampaign campaign={campaign} userRole={userRole} onLeft={onLeft} />
          {userRole === 'GM' && <InvitePlayerButton />}
        </div>
      )}
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}
