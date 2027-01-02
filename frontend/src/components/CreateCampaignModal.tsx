// ============================================
// Create Campaign Modal
// Modal dialog for creating a new campaign
// ============================================

import { useState, FormEvent } from 'react';
import { Map as MapIcon } from 'lucide-react';
import campaignService from '@/services/campaign.service';
import { GameSystem, type Campaign } from '@/types';
import { RULESET_PRESETS } from '@/constants/ruleset';
import { GAME_SYSTEM_OPTIONS } from '@/constants/game-systems';
import { BlockStack } from '@/components/ui/Block';
import { FIELD } from '@/components/ui/SettingsBlocks';
import { Button, Modal, SCROLL_TO_EDGE, Field, Input, Textarea, Select } from '@/components/ui';
import { UnsavedDialog } from '@/components/common/ConfirmDialog';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';

interface CreateCampaignModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (campaign: Campaign) => void;
}

export default function CreateCampaignModal({
  isOpen,
  onClose,
  onSuccess,
}: CreateCampaignModalProps) {
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  const [name, setName] = useState('');
  const [gameSystem, setGameSystem] = useState<GameSystem | null>(GameSystem.FIFTH_EDITION);
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [asking, setAsking] = useState(false);

  const discard = () => {
    setAsking(false);
    setName('');
    setGameSystem(GameSystem.FIFTH_EDITION);
    setDescription('');
    setError('');
    onClose();
  };
  const changed = name !== '' || description !== '' || gameSystem !== GameSystem.FIFTH_EDITION;
  const handleClose = () => {
    if (loading) return;
    if (changed) setAsking(true);
    else discard();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    // The box stops at the server's longest name; an empty one is refused here.
    if (!name.trim()) {
      setError('Campaign name is required.');
      return;
    }

    setLoading(true);

    try {
      const campaign = await campaignService.createCampaign({
        name: name.trim(),
        gameSystem: gameSystem || undefined,
        description: description.trim() || undefined,
        // The edition is no question here: it changes nothing until the server has a 2024 book (Campaign settings, Rules, Books in this campaign).
        ...RULESET_PRESETS['2014'],
      });

      // Reset form
      setName('');
      setGameSystem(GameSystem.FIFTH_EDITION);
      setDescription('');

      // Notify parent
      onSuccess(campaign);

      // Close modal
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to create campaign.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <Modal mid
      open={isOpen}
      onClose={handleClose}
      title="Create campaign"
      icon={MapIcon}
      closeDisabled={loading}
      fitContent
      footer={
        <>
          <Button type="button" onClick={handleClose} disabled={loading} variant="soft">
            Cancel
          </Button>
          <Button type="submit" form="create-campaign-form" variant="soft-accent" disabled={!name.trim()} loading={loading}>
            {loading ? 'Creating' : 'Create campaign'}
          </Button>
        </>
      }
    >
      {/* The body scrolls between the head and the buttons, and fades where there is more (as Assign to Campaign); 12 px of room each side for a focus ring, 4 above and below. */}
      <div ref={bodyRef} className={cn('-ml-3 -my-1 min-h-0 scroll-py-12 overflow-y-auto pl-3 py-1', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
        {/* Error Alert */}
        {error && (
          <div
            role="alert"
            className="mb-4 bg-danger/10 border border-danger/30 rounded-lg p-4"
          >
            <p className="text-sm text-danger-ink font-medium">{error}</p>
          </div>
        )}

        {/* Form */}
        <form id="create-campaign-form" onSubmit={handleSubmit} className="space-y-4">
          <BlockStack>
            <Field label="Campaign name" hint={`Give your campaign a memorable name (up to ${CAMPAIGN_LIMITS.maxNameLength} characters).`}>
              {(field) => (
                <Input
                  {...field}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="The Lantern Road"
                  maxLength={CAMPAIGN_LIMITS.maxNameLength}
                  disabled={loading}
                  className={FIELD}
                  data-autofocus
                  required
                />
              )}
            </Field>

            <Field label="Game system" hint="Select the game system for this campaign. This determines character sheet layouts and validation.">
              {(field) => (
                <Select
                  {...field}
                  className={cn('input-field', FIELD)}
                  value={gameSystem || ''}
                  onChange={(e) => setGameSystem((e.target.value as GameSystem) || null)}
                  disabled={loading}
                >
                  <option value="">Flexible (No System)</option>
                  {GAME_SYSTEM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field label="Description" hint="Brief overview of your campaign's story and setting.">
              {(field) => (
                <Textarea
                  {...field}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="A classic fantasy adventure where heroes search for a forgotten temple."
                  maxLength={CAMPAIGN_LIMITS.maxDescriptionLength}
                  rows={4}
                  className={FIELD}
                  disabled={loading}
                />
              )}
            </Field>
          </BlockStack>

          <p className="text-center text-sm text-ink-muted">You will be the DM of this campaign. You can invite players from the campaign settings.</p>
        </form>
      </div>
    </Modal>
    <UnsavedDialog isOpen={asking} onConfirm={discard} onCancel={() => setAsking(false)} />
    </>
  );
}
