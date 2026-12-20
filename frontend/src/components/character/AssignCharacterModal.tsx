// ============================================
// Assign Character Modal
// Assign or reassign character to a campaign
// ============================================

import { useState, useEffect } from 'react';
import { Loader2, Link2, AlertCircle } from 'lucide-react';
import { CampaignRole, type CharacterSummary, type Campaign } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import api from '@/services/api';
import GameSystemBadge from '@/components/common/GameSystemBadge';
import { Button, Modal, SCROLL_TO_EDGE } from '@/components/ui';
import { Row, RowGroup } from '@/components/ui/Row';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import RadioRow, { RadioList } from './RadioRow';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { gameSystemName, playedGameSystem } from '@/constants/game-systems';
import { systemsCompatible } from '@/utils/gameSystemCompatibility';

/** A campaign row's second line: who runs it, then what it is about; nothing for a campaign with neither. */
function campaignParts(campaign: Campaign) {
  const dm = campaign.memberships?.find((m) => m.role === CampaignRole.GM)?.user?.displayName;
  const parts = [dm && `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: ${dm}`, campaign.description].filter(Boolean);
  return parts.length > 0 ? <span className="library-row-parts">{parts.map((part) => <span key={part}>{part}</span>)}</span> : undefined;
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
  // A campaign of a system CozyVTT no longer supports takes characters as one with none.
  const compatibleCampaigns = campaigns.filter((campaign) => systemsCompatible(character.gameSystem, playedGameSystem(campaign.gameSystem)));

  // Check if selected campaign is compatible
  const selectedCampaign = compatibleCampaigns.find((c) => c.id === selectedCampaignId);
  const hasIncompatibleSelection = selectedCampaignId && !selectedCampaign;

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title={currentCampaign ? 'Reassign Character' : 'Assign to Campaign'}
      icon={Link2}
      closeDisabled={loading}
      fitContent
      footer={
        <>
          <Button type="button" onClick={handleClose} disabled={loading} variant="secondary">
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={loadingCampaigns || !!hasIncompatibleSelection}
            loading={loading}
            icon={Link2}
          >
            {loading
              ? 'Assigning...'
              : selectedCampaignId === null
                ? 'Unassign'
                : 'Assign to Campaign'}
          </Button>
        </>
      }
    >
      {/* The body scrolls between the head and the buttons, and fades where there is more; 12 px of room each side for a row's fill (RadioList), 4 above and below so the trimmed first line keeps its tops. */}
      <div ref={bodyRef} className={cn('-ml-3 -my-1 min-h-0 scroll-py-12 overflow-y-auto pl-3 py-1', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
      <RowGroup
        title="Character"
        note={currentCampaign && <><strong className="text-spirit-ink">Currently assigned to:</strong> {currentCampaign.name}</>}
      >
        <Row
          lead={character.tokenImageUrl
            ? <img src={character.tokenImageUrl} alt={character.name} className="size-full rounded-lg object-cover" />
            : <span aria-hidden="true" className="text-lg font-bold text-brand-ink">{character.name.charAt(0).toUpperCase()}</span>}
          title={character.name}
          trailing={<><GameSystemBadge gameSystem={character.gameSystem} size="sm" /><span className="row-slot" aria-hidden="true" /></>}
        />
      </RowGroup>

      <RowGroup
        title="Select Campaign"
        note={character.gameSystem && <>Only showing campaigns that use {gameSystemName(character.gameSystem)}.</>}
      >
        {loadingCampaigns ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="w-6 h-6 text-brand-ink animate-spin" />
          </div>
        ) : compatibleCampaigns.length === 0 ? (
          <div className="bg-warm-amber/10 border border-warm-amber/30 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-accent-ink shrink-0 mt-0.5" />
              <p className="text-sm text-stone-gray">
                No compatible campaigns found. Create a campaign with the same
                game system as this character.
              </p>
            </div>
          </div>
        ) : (
          <RadioList label="Campaign">
            <RadioRow
              name="campaign"
              value=""
              checked={selectedCampaignId === null}
              onChange={() => setSelectedCampaignId(null)}
              disabled={loading}
              title="Unassigned"
              line="Remove character from any campaign"
            />
            {compatibleCampaigns.map((campaign) => (
              <RadioRow
                key={campaign.id}
                name="campaign"
                value={campaign.id}
                checked={selectedCampaignId === campaign.id}
                onChange={() => setSelectedCampaignId(campaign.id)}
                disabled={loading}
                title={campaign.name}
                line={campaignParts(campaign)}
                trailing={<GameSystemBadge gameSystem={campaign.gameSystem} size="sm" />}
              />
            ))}
          </RadioList>
        )}
      </RowGroup>
      </div>
      {/* Outside the scroller: a refusal shows wherever the list stands. */}
      {error && (
        <div role="alert" className="mt-4 shrink-0 bg-danger/10 border border-danger/30 rounded-lg p-4">
          <p className="text-sm text-danger-ink font-medium">{error}</p>
        </div>
      )}
    </Modal>
  );
}
