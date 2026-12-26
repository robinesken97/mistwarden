// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
// ============================================
// Assign Character Modal
// Assign or reassign character to a campaign
// ============================================

import { useState, useEffect } from 'react';
import { Link2, Map as MapIcon, Unlink } from 'lucide-react';
import { CampaignRole, type CharacterSummary, type Campaign } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import api from '@/services/api';
import { Button, Hint, Modal } from '@/components/ui';
import { OVER_FOOTER, SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { facts } from '@/components/common/rowParts';
import { characterRing } from './characterFacts';
import RadioRow, { RadioList } from './RadioRow';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { GAME_SYSTEM_SHORT_LABELS, gameSystemName, isGameSystem, playedGameSystem } from '@/constants/game-systems';
import { systemsCompatible } from '@/utils/gameSystemCompatibility';

/** A campaign row's second line: who runs it, then what it is about; nothing for a campaign with neither. */
function campaignParts(campaign: Campaign) {
  const dm = campaign.memberships?.find((m) => m.role === CampaignRole.GM)?.user?.displayName;
  return dm || campaign.description ? facts(dm && `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: ${dm}`, campaign.description) : undefined;
}

interface AssignCharacterModalProps {
  isOpen: boolean;
  character: CharacterSummary | null;
  currentCampaign?: Campaign | null;
  onClose: () => void;
  onConfirm: (characterId: string, campaignId: string | null) => Promise<void>;
}

export default function AssignCharacterModal({
  isOpen,
  character,
  currentCampaign,
  onClose,
  onConfirm,
}: AssignCharacterModalProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(
    currentCampaign?.id || null
  );
  const [loading, setLoading] = useState(false);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [error, setError] = useState('');
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');

  // Fetch campaigns when modal opens
  useEffect(() => {
    if (isOpen) {
      fetchCampaigns();
      setSelectedCampaignId(currentCampaign?.id || null);
    }
  }, [isOpen, currentCampaign]);

  const fetchCampaigns = async () => {
    setLoadingCampaigns(true);
    setError('');

    try {
      const response = await api.listCampaigns();
      setCampaigns(response.campaigns);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to load campaigns.');
    } finally {
      setLoadingCampaigns(false);
    }
  };

  const handleConfirm = async () => {
    if (!character) return;

    setError('');
    setLoading(true);

    try {
      await onConfirm(character.id, selectedCampaignId);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to assign character.');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) {
      setError('');
      setSelectedCampaignId(currentCampaign?.id || null);
      onClose();
    }
  };

  if (!character) return null;

  // Filter compatible campaigns — game systems must match exactly:
  // flexible character → only flexible (null) campaigns
  // typed character → only campaigns with the same game system
  // A campaign of a system the app no longer supports takes characters as one with none.
  const compatibleCampaigns = campaigns.filter((campaign) => systemsCompatible(character.gameSystem, playedGameSystem(campaign.gameSystem)));

  // Check if selected campaign is compatible
  const selectedCampaign = compatibleCampaigns.find((c) => c.id === selectedCampaignId);
  const hasIncompatibleSelection = selectedCampaignId && !selectedCampaign;

  const system = isGameSystem(character.gameSystem) ? GAME_SYSTEM_SHORT_LABELS[character.gameSystem] : gameSystemName(character.gameSystem);
  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title={currentCampaign ? 'Reassign character' : 'Assign to campaign'}
      icon={Link2}
      size="md"
      closeDisabled={loading}
      fitContent
      phoneSheet
      footer={
        <>
          <Button type="button" onClick={handleClose} disabled={loading} variant="soft">Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={handleConfirm} disabled={loadingCampaigns || !!hasIncompatibleSelection} loading={loading}>Assign</Button>
        </>
      }
    >
      {/* The body scrolls between the head and the buttons, and fades where there is more; 12 px of room each side for a row's fill (RadioList). */}
      <div ref={bodyRef} className={cn('-ml-3 -my-1 min-h-0 scroll-py-12 overflow-y-auto pl-3 py-1', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
        <RowGroup title="Character">
          <Row lead={characterRing(character)} title={character.name} line={facts(system, currentCampaign && `Currently in ${currentCampaign.name}`)} />
        </RowGroup>
        <RowGroup title="Campaign" note={character.gameSystem && `Only campaigns that use ${system}.`}>
          {loadingCampaigns ? <Hint role="status">Loading campaigns.</Hint> : (
            <RadioList label="Campaign">
              <RadioRow name="campaign" value="" quiet="brand" checked={selectedCampaignId === null} onChange={() => setSelectedCampaignId(null)} disabled={loading}
                lead={<RingSymbol grey><Unlink /></RingSymbol>} title="Unassigned" line="Remove the character from any campaign." />
              {compatibleCampaigns.map((campaign) => (
                <RadioRow key={campaign.id} name="campaign" value={campaign.id} quiet="brand" checked={selectedCampaignId === campaign.id} onChange={() => setSelectedCampaignId(campaign.id)} disabled={loading}
                  lead={<RingSymbol grey><MapIcon /></RingSymbol>} title={campaign.name} line={campaignParts(campaign)} />
              ))}
            </RadioList>
          )}
          {!loadingCampaigns && !error && compatibleCampaigns.length === 0 && <Hint className="py-3">{character.gameSystem ? `You are in no campaign that uses ${system}.` : 'You are in no campaign without a game system.'}</Hint>}
        </RowGroup>
      </div>
      {/* Outside the scroller: a refusal shows wherever the list stands. */}
      {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{error}</p>}
    </Modal>
  );
}
