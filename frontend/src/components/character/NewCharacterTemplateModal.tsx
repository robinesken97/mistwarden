/**
 * NewCharacterTemplateModal
 * Publishes a new shareable starter sheet.
 *
 * The sheet itself starts from the same blank the character-creation flow uses,
 * fetched from the backend so it arrives with every field its game system
 * requires. The author then fills it in through the normal sheet editor.
 */

import { useState } from 'react';
import { FileText } from 'lucide-react';
import api from '@/services/api';
import { useToast } from '@/contexts/ToastContext';
import { GAME_SYSTEM_OPTIONS } from '@/constants/game-systems';
import Modal, { ModalLead } from '@/components/ui/Modal';
import { UnsavedDialog } from '@/components/common/ConfirmDialog';
import Button from '@/components/ui/Button';
import { BlockStack } from '@/components/ui/Block';
import Field from '@/components/ui/Field';
import { FIELD } from '@/components/ui/SettingsBlocks';
import { Input, Textarea, Select } from '@/components/ui/Input';
import { pictureForTemplate, TEMPLATE_PUBLISHED_WITHOUT_PICTURE } from '@/utils/templatePicture';

interface NewCharacterTemplateModalProps {
  onClose: () => void;
  onCreated: () => void;
  /** Prefill from an existing sheet — used by "Save as Template". */
  initial?: {
    name?: string;
    gameSystem?: string | null;
    data?: unknown;
    tokenImageUrl?: string | null;
  };
}

export default function NewCharacterTemplateModal({
  onClose,
  onCreated,
  initial,
}: NewCharacterTemplateModalProps) {
  const { showToast } = useToast();

  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState('');
  const [gameSystem, setGameSystem] = useState(initial?.gameSystem ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const changed = name !== (initial?.name ?? '') || description !== '' || gameSystem !== (initial?.gameSystem ?? '');
  const requestClose = () => (changed ? setAsking(true) : onClose());

  // When prefilled from an existing sheet the system is fixed — the data only
  // makes sense against the system it was written for.
  const systemLocked = initial?.data !== undefined;

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('A template name is required');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let data = initial?.data;

      // No sheet supplied: start from the backend's blank for this system so
      // every required field is present, exactly as character creation does.
      if (data === undefined) {
        const systemParam = gameSystem || 'null';
        const starter = await api.getStarterSheet(systemParam, 'blank');
        data = starter.data ?? {};
      }

      // A character's picture goes with it only when everyone can load it.
      const tokenImageUrl = await pictureForTemplate(initial?.tokenImageUrl);

      await api.createCharacterTemplate({
        name: name.trim(),
        description: description.trim() || null,
        gameSystem: gameSystem || null,
        tokenImageUrl,
        data,
      });

      if (initial?.tokenImageUrl && !tokenImageUrl) {
        showToast(TEMPLATE_PUBLISHED_WITHOUT_PICTURE, 'warning');
      } else {
        showToast('Template published', 'success');
      }
      onCreated();
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } } }).response?.data?.message ??
        'Failed to create the template.';
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <Modal mid
      open
      onClose={requestClose}
      title={initial?.data !== undefined ? 'Save as template' : 'New character template'}
      icon={FileText}
      closeDisabled={saving}
      footer={
        <>
          <Button variant="soft" onClick={requestClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="soft-accent" onClick={handleSubmit} loading={saving}>
            Publish template
          </Button>
        </>
      }
    >
      <ModalLead>
        Templates are visible to everyone on this server. Anyone can copy one into a character
        of their own. Only you can edit or remove it.
      </ModalLead>
      {/* Fields 24 px apart, a field's last ink to the next label (rules §1, Robin 16.12.). */}
      {/* pb-2: the last note stands 24 px of ink from the footer's buttons (its 16 and 8). */}
      <BlockStack className="pb-2">
          <Field label="Template name" required error={error}>
            {(props) => (
              <Input
                {...props}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Novice Fighter"
                maxLength={200}
                className={FIELD}
              />
            )}
          </Field>

          <Field
            label="Description"
            hint="What this template is for, and who it suits. It is shown in the list."
          >
            {(props) => (
              <Textarea
                {...props}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={2000}
                className={FIELD}
                placeholder="A straightforward melee character, good for a first session."
              />
            )}
          </Field>

          <Field
            label="Game system"
            hint={
              systemLocked
                ? 'Taken from the sheet this template was made from.'
                : 'Fixed once published, the same way a character works.'
            }
          >
            {(props) => (
              <Select
                {...props}
                className={`input-field ${FIELD}`}
                value={gameSystem ?? ''}
                disabled={systemLocked}
                onChange={(e) => setGameSystem(e.target.value)}
              >
                <option value="">Flexible (No System)</option>
                {GAME_SYSTEM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
      </BlockStack>
    </Modal>
    <UnsavedDialog isOpen={asking} onConfirm={onClose} onCancel={() => setAsking(false)} />
    </>
  );
}
