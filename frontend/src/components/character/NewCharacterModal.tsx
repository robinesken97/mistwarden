// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.
/**
 * New Character Modal
 * Modal dialog for creating a new character with game system templates
 */

import { SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useState, FormEvent, useEffect, useRef } from 'react';
import { Loader2, User, Sparkles } from 'lucide-react';
import { Block, BlockHeader, BlockStack, Hint, Modal, Select } from '@/components/ui';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { RowGroup } from '@/components/ui/Row';
import RadioRow, { RadioList } from './RadioRow';
import { Character, GameSystem, Campaign } from '@/types';
import { GAME_SYSTEM_OPTIONS, gameSystemName, playedGameSystem } from '@/constants/game-systems';
import { SHEET_NAME_MAX } from '@/constants/sheetLimits';
import api from '@/services/api';
import Button from '@/components/ui/Button';
import { apiErrorMessage, apiValidationIssues, errorMessage, errorSummary } from '@/utils/errors';
import { useUnsaved } from '@/components/common/useUnsaved';

/** Set when the character was made and publishing it as a template was not. */
export interface TemplatePublishFailure {
  templateFailed: true;
  /** The server's reason, when it gave one. */
  reason?: string;
}

interface NewCharacterModalProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The character was created. The second argument is set when Create &
   * Publish as Template made the character and failed to publish it, so the
   * page can say so once this dialog has closed.
   */
  onSuccess: (character: Character, templateFailure?: TemplatePublishFailure) => void;
  /** If provided, character will be assigned to this campaign */
  campaign?: Campaign;
  /** The campaign chosen to begin with; another, or none, can still be chosen. */
  initialCampaign?: Campaign | null;
  /** If provided, this game system will be pre-selected and locked */
  preselectedGameSystem?: GameSystem | null;
}

interface TemplateOption {
  value: string;
  label: string;
  description: string;
}

const TEMPLATE_OPTIONS_BY_SYSTEM: Record<string, TemplateOption[]> = {
  [GameSystem.FIFTH_EDITION]: [
    {
      value: 'blank',
      label: 'Blank Character Sheet',
      description: 'Start with an empty Level 1 character.',
    },
    {
      value: 'fighter',
      label: 'Level 1 Fighter (Example)',
      description: 'A pre-built Fighter with standard array stats',
    },
  ],
  [GameSystem.FANTASY_D20]: [
    {
      value: 'blank',
      label: 'Blank Character Sheet',
      description: 'Start with an empty Level 1 character.',
    },
    {
      value: 'fighter',
      label: 'Level 1 Fighter (Example)',
      description: 'A pre-built Dwarf Fighter',
    },
  ],
  [GameSystem.HORROR_D100]: [
    {
      value: 'blank',
      label: 'Blank Character Sheet',
      description: 'Start with an empty character.',
    },
    {
      value: 'privateinvestigator',
      label: 'Private Detective (Example)',
      description: 'A gritty private eye ready for mysteries',
    },
  ],
};

const FORM_ID = 'new-character-form';

export default function NewCharacterModal({
  isOpen,
  onClose,
  onSuccess,
  campaign,
  preselectedGameSystem,
  initialCampaign,
}: NewCharacterModalProps) {
  const [name, setName] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(
    campaign?.id || initialCampaign?.id || null
  );
  const [gameSystem, setGameSystem] = useState<GameSystem | null>(
    preselectedGameSystem || playedGameSystem((campaign ?? initialCampaign)?.gameSystem)
  );
  const [selectedTemplate, setSelectedTemplate] = useState<string>('blank');
  const [availableCampaigns, setAvailableCampaigns] = useState<Campaign[]>(initialCampaign ? [initialCampaign] : []);
  const [loading, setLoading] = useState(false);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [error, setError] = useState('');

  // Fetch user's campaigns when modal opens
  useEffect(() => {
    if (isOpen && !campaign) {
      fetchUserCampaigns();
    }
  }, [isOpen, campaign]);

  // The game system follows the chosen campaign's, Flexible for a campaign
  // with none: a 5E campaign and then a Flexible one left 5E chosen, with
  // nothing locking it. A new system starts from its blank sheet. A campaign
  // of a system the app no longer supports is one with none.
  const chooseCampaign = (campaignId: string | null) => {
    setSelectedCampaignId(campaignId);
    const chosen = availableCampaigns.find((c) => c.id === campaignId);
    if (!chosen) return;
    const system = playedGameSystem(chosen.gameSystem);
    if (system !== gameSystem) {
      setGameSystem(system);
      setSelectedTemplate('blank');
    }
  };

  const fetchUserCampaigns = async () => {
    setLoadingCampaigns(true);
    try {
      const response = await api.listCampaigns();
      setAvailableCampaigns(response.campaigns);
    } catch (err) {
      console.error('Failed to fetch campaigns:', errorSummary(err));
    } finally {
      setLoadingCampaigns(false);
    }
  };

  const isGameSystemLocked = (): boolean => {
    // If preselected (from campaign context), lock it
    if (preselectedGameSystem !== undefined) {
      return true;
    }

    // A chosen campaign decides the system, Flexible for a campaign with none:
    // the server takes only a character of the campaign's own system.
    if (selectedCampaignId && availableCampaigns.length > 0) {
      return availableCampaigns.some((c) => c.id === selectedCampaignId);
    }

    return false;
  };

  const getTemplateOptions = (): TemplateOption[] => {
    if (!gameSystem) {
      return [
        {
          value: 'blank',
          label: 'Blank Character',
          description: 'Start with an empty flexible character sheet.',
        },
        {
          value: 'basic',
          label: 'Basic Template',
          description: 'Attributes, Skills, Inventory, and Background sections',
        },
      ];
    }

    return TEMPLATE_OPTIONS_BY_SYSTEM[gameSystem] || [];
  };

  /**
   * When true, the sheet is also published as a shared template after the
   * character is created. Set only while the publish button's requestSubmit
   * runs the submit handler (synchronously), so a submit the form blocks
   * cannot leave it set for the next one.
   */
  const alsoPublishTemplate = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  const publishAndCreate = () => {
    alsoPublishTemplate.current = true;
    try {
      formRef.current?.requestSubmit();
    } finally {
      alsoPublishTemplate.current = false;
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    const publishTemplate = alsoPublishTemplate.current;

    // Validation
    if (name.trim().length < 2) {
      setError('Character name must be at least 2 characters.');
      return;
    }

    // The server and the sheet editors take names up to SHEET_NAME_MAX.
    if (name.trim().length > SHEET_NAME_MAX) {
      setError(`Character name can be at most ${SHEET_NAME_MAX} characters`);
      return;
    }

    setLoading(true);

    try {
      // Always fetch the template from the backend (even for 'blank') so that
      // the character is created with all required schema fields populated.
      let templateData: Record<string, unknown> = {};
      if (selectedTemplate) {
        const systemParam = gameSystem || 'null';
        const starter = await api.getStarterSheet(systemParam, selectedTemplate);
        templateData = starter.data || {};
      }

      // Create character using the api client
      const response = await api.createCharacter({
        name: name.trim(),
        campaignId: selectedCampaignId || undefined,
        gameSystem: gameSystem || undefined,
        data: templateData as unknown as import('@/types').CharacterData,
      });

      // Optionally publish the character's sheet as a shared template: the
      // sheet as the server stored it, with the name and anything else it
      // filled in, and not the starter sheet sent. Done after the character
      // exists, and failing softly: the character is the thing the user asked
      // for, so a template error must not lose it. The dialog closes either
      // way, so the failure goes to the page to say.
      let templateFailure: TemplatePublishFailure | undefined;
      if (publishTemplate) {
        try {
          await api.createCharacterTemplate({
            name: name.trim(),
            gameSystem: response.character.gameSystem ?? null,
            data: response.character.data,
          });
        } catch (templateErr) {
          const reason = apiErrorMessage(templateErr);
          templateFailure = reason ? { templateFailed: true, reason } : { templateFailed: true };
        }
      }

      // Reset form
      setName('');
      setSelectedCampaignId(campaign?.id || null);
      setGameSystem(preselectedGameSystem || playedGameSystem(campaign?.gameSystem));
      setSelectedTemplate('blank');

      // Notify parent
      if (templateFailure) {
        onSuccess(response.character, templateFailure);
      } else {
        onSuccess(response.character);
      }

      // Close modal
      onClose();
    } catch (err) {
      // Show detailed validation errors if available
      const issues = apiValidationIssues(err);
      if (issues) {
        const errorList = issues
          .map((e) => `• ${e.path}: ${e.message}`)
          .join('\n');
        setError(`${apiErrorMessage(err)}\n\n${errorList}`);
        console.error('Validation errors:', issues);
      } else {
        setError(apiErrorMessage(err) || errorMessage(err) || 'Failed to create character.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) {
      setName('');
      setSelectedCampaignId(campaign?.id || null);
      setGameSystem(preselectedGameSystem || playedGameSystem(campaign?.gameSystem));
      setSelectedTemplate('blank');
      setError('');
      onClose();
    }
  };

  const unsaved = useUnsaved(isOpen && name.trim() !== '', handleClose, { busy: loading });

  const isFormValid = name.trim().length >= 2;

  const nameField = (
    <>
      <FieldLabel htmlFor="characterName">Character name</FieldLabel>
      <input
        type="text"
        id="characterName"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Aria Moonshadow"
        disabled={loading}
        maxLength={SHEET_NAME_MAX}
        className="input-field w-full disabled:opacity-50 disabled:cursor-not-allowed"
        data-autofocus
        required
      />
      <Hint>Give your character a memorable name (2-{SHEET_NAME_MAX} characters).</Hint>
    </>
  );
  const campaignField = !campaign && (
    <Block>
      <FieldLabel htmlFor="campaign">Campaign <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
      <Select
        id="campaign"
        value={selectedCampaignId || ''}
        onChange={(e) => chooseCampaign(e.target.value || null)}
        disabled={loading || loadingCampaigns}
        className={SELECT_BOX}
      >
        <option value="">Unassigned character</option>
        {availableCampaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.gameSystem && ` (${gameSystemName(c.gameSystem)})`}
          </option>
        ))}
      </Select>
      <Hint>Assign to a campaign now, or leave unassigned for later.</Hint>
    </Block>
  );
  const systemField = (
    <Block>
      <FieldLabel htmlFor="gameSystem">
        Game system{' '}
        <span className="font-normal text-ink-muted">{isGameSystemLocked() ? '(from campaign)' : '(optional)'}</span>
      </FieldLabel>
      <Select
        id="gameSystem"
        value={gameSystem || ''}
        onChange={(e) => {
          setGameSystem((e.target.value as GameSystem) || null);
          setSelectedTemplate('blank'); // Reset template when game system changes
        }}
        disabled={loading || isGameSystemLocked()}
        className={SELECT_BOX}
      >
        <option value="">Flexible (No System)</option>
        {GAME_SYSTEM_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
      <Hint>{isGameSystemLocked()
          ? 'Game system is inherited from the selected campaign.'
          : 'Select a game system to use pre-built templates.'}</Hint>
    </Block>
  );
  const templateList = (
    <RadioList label="Character template">
      {getTemplateOptions().map((template) => (
        <RadioRow
          key={template.value}
          name="template"
          value={template.value}
          checked={selectedTemplate === template.value}
          onChange={() => setSelectedTemplate(template.value)}
          disabled={loading}
          title={template.label}
          line={template.description}
          trailing={template.value !== 'blank' && <Sparkles className="size-5 text-accent-ink" aria-hidden="true" />}
        />
      ))}
    </RadioList>
  );
  const note = (
    <Hint className="text-center">
      After creation its sheet opens. Choose Edit in its menu to fill in the rest.
    </Hint>
  );

  return (
    <Modal mid
      open={isOpen}
      onClose={unsaved.close}
      title="Create new character"
      icon={User}
      size="md"
      closeDisabled={loading}
      // The last button of the form belongs to the footer's row: 8 px between them, as between two buttons.
      footClassName="pt-u8!"
      footer={
        <>
          <Button type="button" onClick={unsaved.close} disabled={loading} variant="secondary" className="disabled:opacity-50 disabled:cursor-not-allowed">
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} disabled={loading || !isFormValid}>
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin inline-block mr-2" />
                Creating.
              </>
            ) : (
              'Create character'
            )}
          </Button>
        </>
      }
    >
      {unsaved.dialog}
      {/* Error Alert */}
      {error && (
                <div className="mb-4 bg-spirit-red/10 border border-spirit-red/30 rounded-lg p-4 max-h-60 overflow-y-auto">
                  <p className="text-sm text-danger-ink font-medium whitespace-pre-wrap font-mono">
                    {error}
                  </p>
                </div>
              )}

              {/* Form */}
              <form id={FORM_ID} ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-6">
                {/* Two groups under accent sub-headers with a hairline between (Robin 19.12., decided B). The name and the system fields share one head: a head over a single setting repeats its label (rules §1). */}
                <BlockStack>
                  <Block>
                    <BlockHeader tone="sub">Basics</BlockHeader>
                    <div className="flex flex-col gap-6"><Block>{nameField}</Block>{campaignField}{systemField}</div>
                  </Block>
                  {gameSystem && (
                    <RowGroup title="Template" note="Templates pre-fill the character sheet with example data.">{templateList}</RowGroup>
                  )}
                </BlockStack>
                {note}
                {/* Publish the same sheet for others to copy, in one step. Not a submit button: Enter must only create. It stands here, so Cancel and the main action share the footer. */}
                <Button
                  type="button"
                  variant="soft"
                  disabled={loading || !isFormValid}
                  onClick={publishAndCreate}
                  title="Create this character and also publish it as a template others can copy."
                  className="disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Create &amp; publish as template
                </Button>
              </form>
    </Modal>
  );
}
