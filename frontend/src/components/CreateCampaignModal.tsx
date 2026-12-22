// ============================================
// Create Campaign Modal
// Modal dialog for creating a new campaign
// ============================================

import { useState, useCallback, FormEvent } from 'react';
import { Plus } from 'lucide-react';
import campaignService from '@/services/campaign.service';
import { GameSystem, type Campaign } from '@/types';
import type { ContentPolicy, LibraryEdition, RuleParams } from '@/types/librarySources';
import { CONTENT_POLICY_NOTES, CONTENT_POLICY_OPTIONS, RULESET_PRESETS, derivePreset, type Ruleset } from '@/constants/ruleset';
import { RuleParameterRows, RulesetSegments } from '@/components/campaign/RulesetControls';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { GAME_SYSTEM_OPTIONS } from '@/constants/game-systems';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { Button, Modal, SCROLL_TO_EDGE, Field, Input, Textarea, Select } from '@/components/ui';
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
  const [gameSystem, setGameSystem] = useState<GameSystem | null>(null);
  const [description, setDescription] = useState('');
  // The ruleset picker's values: a preset fills them, Custom lets the rows change them.
  const [ruleValues, setRuleValues] = useState<{ edition: LibraryEdition; rules: RuleParams; contentPolicy: ContentPolicy }>(RULESET_PRESETS['2014']);
  const [customOpen, setCustomOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const ruleset: Ruleset = customOpen ? 'custom' : derivePreset(ruleValues.edition, ruleValues.rules);

  const handleClose = useCallback(() => {
    if (!loading) {
      setName('');
      setGameSystem(null);
      setDescription('');
      setRuleValues(RULESET_PRESETS['2014']);
      setCustomOpen(false);
      setError('');
      onClose();
    }
  }, [loading, onClose]);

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
        ...ruleValues,
      });

      // Reset form
      setName('');
      setGameSystem(null);
      setDescription('');
      setRuleValues(RULESET_PRESETS['2014']);
      setCustomOpen(false);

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
    <Modal
      open={isOpen}
      onClose={handleClose}
      title="Create Campaign"
      icon={Plus}
      closeDisabled={loading}
      fitContent
      footer={
        <>
          <Button type="button" onClick={handleClose} disabled={loading} variant="secondary">
            Cancel
          </Button>
          <Button type="submit" form="create-campaign-form" disabled={!name.trim()} loading={loading} icon={Plus}>
            {loading ? 'Creating...' : 'Create Campaign'}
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
            <Field label="Campaign Name" required hint={`Give your campaign a memorable name (up to ${CAMPAIGN_LIMITS.maxNameLength} characters).`}>
              {(field) => (
                <Input
                  {...field}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="The Lantern Road"
                  maxLength={CAMPAIGN_LIMITS.maxNameLength}
                  disabled={loading}
                  data-autofocus
                  required
                />
              )}
            </Field>

            <Field label="Game System" hint="Select the game system for this campaign. This determines character sheet layouts and validation.">
              {(field) => (
                <Select
                  {...field}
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

            {gameSystem === GameSystem.FIFTH_EDITION && (
              <Block role="group" aria-labelledby="create-ruleset">
                <FieldLabel as="div" id="create-ruleset">Ruleset</FieldLabel>
                <RulesetSegments
                  className="bg-canvas! ring-1 ring-inset ring-ink/10"
                  value={ruleset}
                  onPick={(v) => {
                    if (v === 'custom') setCustomOpen(true);
                    else { setRuleValues(RULESET_PRESETS[v]); setCustomOpen(false); }
                  }}
                />
                <Hint>Sets the rule parameters and the books the Library lists. Custom lets you change each one.</Hint>
                {ruleset === 'custom' && (
                  <div>
                    <RuleParameterRows stacked rules={ruleValues.rules} disabled={loading} onChange={(patch) => setRuleValues((v) => ({ ...v, rules: { ...v.rules, ...patch } }))} />
                    <div className="flex min-h-[52px] flex-col gap-2.5 border-t border-hairline py-3 text-[1rem] text-ink">
                      <span className="flex flex-col gap-1">Content policy<span className="text-[13px] text-ink-muted">{CONTENT_POLICY_NOTES[ruleValues.contentPolicy]}</span></span>
                      <ChoiceSegments
                        label="Content policy"
                        hideLabel
                        value={ruleValues.contentPolicy}
                        onChange={(contentPolicy) => setRuleValues((v) => ({ ...v, contentPolicy }))}
                        options={CONTENT_POLICY_OPTIONS}
                        disabled={loading}
                        className="w-full [&_[role=radiogroup]]:bg-canvas [&_[role=radiogroup]]:ring-1 [&_[role=radiogroup]]:ring-inset [&_[role=radiogroup]]:ring-ink/10"
                      />
                    </div>
                  </div>
                )}
              </Block>
            )}

            <Field label="Description" hint="Brief overview of your campaign's story and setting">
              {(field) => (
                <Textarea
                  {...field}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="A classic fantasy adventure where heroes search for a forgotten temple..."
                  maxLength={CAMPAIGN_LIMITS.maxDescriptionLength}
                  rows={4}
                  disabled={loading}
                />
              )}
            </Field>
          </BlockStack>

          {/* Info Box */}
          <div className="rounded-lg p-4 bg-brand/10 border border-brand/30">
            <p className="text-sm text-ink">
              <strong className="text-brand-ink">Note:</strong> You will be automatically assigned
              as the Dungeon Master (DM) for this campaign. You can invite players from the campaign
              settings page.
            </p>
          </div>
        </form>
      </div>
    </Modal>
  );
}
