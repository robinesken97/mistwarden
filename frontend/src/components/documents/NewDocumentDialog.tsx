/**
 * Write a text or Markdown document without uploading a file.
 *
 * For the things a GM makes on the fly: session notes, a handout, a house rule
 * decided at the table. Opened from the Documents page, where the scope is
 * chosen like an upload's; opened from inside a campaign, the scope is locked
 * to that campaign so members can read it as soon as it exists.
 *
 * What is typed is stored as typed. The server checks it is text and bounds
 * its size, and never interprets it. Making it harmless is the reader's job,
 * which renders Markdown with raw HTML off, and the serving route's, which
 * sends it as plain text.
 */

import { useEffect, useId, useState } from 'react';
import { FilePlus } from 'lucide-react';
import { Modal, Button, Field, Input, Textarea } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { useAuth } from '@/contexts/AuthContext';
import { PlatformRole, AssetScope, type Asset } from '@/types';
import { assetScopeLabel } from '@/utils/assetUrl';
import { MAX_DOCUMENT_NAME_LENGTH, MAX_TYPED_DOCUMENT_BYTES } from '@/utils/documentLimits';
import ChoiceSegments from '@/components/ui/ChoiceSegments';

interface NewDocumentDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (asset: Asset) => void;
  /** Fix the scope, and hide the picker. Used from inside a campaign. */
  lockedScope?: AssetScope;
  campaignId?: string;
}

export default function NewDocumentDialog({
  isOpen,
  onClose,
  onCreated,
  lockedScope,
  campaignId,
}: NewDocumentDialogProps) {
  const { user } = useAuth();
  const canUploadGlobal = user?.platformRole === PlatformRole.ADMIN || user?.globalAssetManager === true;

  const [name, setName] = useState('');
  const [format, setFormat] = useState<'md' | 'txt'>('md');
  const [content, setContent] = useState('');
  const [scope, setScope] = useState<AssetScope>(lockedScope ?? AssetScope.USER);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmingDiscard(false);
    setName('');
    setFormat('md');
    setContent('');
    setScope(lockedScope ?? AssetScope.USER);
    setError(null);
  }, [isOpen, lockedScope]);

  const canSave = name.trim().length > 0 && !saving;

  // Closing from Escape, the X or Cancel throws away what was typed, so once
  // there is any, ask first. Saving closes through onClose directly.
  const hasText = name.trim().length > 0 || content.trim().length > 0;
  const requestClose = () => {
    if (hasText) setConfirmingDiscard(true);
    else onClose();
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const { asset } = await api.createDocument({
        name: name.trim(),
        format,
        content,
        scope,
        campaignId: scope === 'CAMPAIGN' ? campaignId : undefined,
      });
      onCreated(asset);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not create the document.');
    } finally {
      setSaving(false);
    }
  };

  const scopeHintId = useId();
  const scopes = [
    { value: AssetScope.USER, help: 'Yours alone until a DM shares it.' },
    ...(campaignId ? [{ value: AssetScope.CAMPAIGN, help: 'Members of this campaign.' }] : []),
    ...(canUploadGlobal ? [{ value: AssetScope.GLOBAL, help: 'Everyone on this instance.' }] : []),
  ];

  return (
    <>
    <Modal mid
      open={isOpen}
      onClose={requestClose}
      title="New document"
      icon={FilePlus}
      size="md"
      closeDisabled={saving}
      footer={
        <>
          <Button type="button" variant="soft" onClick={requestClose} disabled={saving} className="flex-auto">
            Cancel
          </Button>
          <Button type="button" variant="soft-accent" onClick={handleSave} disabled={!canSave} loading={saving} className="flex-auto">
            Create
          </Button>
        </>
      }
    >
      <div className="block-col flex flex-col gap-4">
        {error && (
          <p className="text-sm text-danger-ink" role="alert">
            {error}
          </p>
        )}

        <Field label="Name">
          {(field) => (
            <Input
              {...field}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Session 3 notes"
              aria-label="Document name"
              maxLength={MAX_DOCUMENT_NAME_LENGTH}
            />
          )}
        </Field>

        <ChoiceSegments label="Format" value={format} onChange={setFormat} options={[['md', 'Markdown'], ['txt', 'Plain text']]} />

        {!lockedScope && (
          <div className="flex flex-col gap-3">
            <ChoiceSegments
              label="Scope"
              value={scope}
              onChange={setScope}
              describedBy={scopeHintId}
              options={scopes.map((opt) => [opt.value, assetScopeLabel(opt.value)] as const)}
            />
            <p id={scopeHintId} className="text-sm leading-5 text-ink-muted">{scopes.find((opt) => opt.value === scope)?.help}</p>
          </div>
        )}

        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={format === 'md' ? '# Heading\n\nWrite in Markdown.' : 'Write here.'}
          aria-label="Document content"
          rows={4}
          className="w-full font-mono text-sm"
        />
        <p className="text-sm leading-5 text-ink-muted">
          Up to about {Math.round(MAX_TYPED_DOCUMENT_BYTES / 1024)} KB of text. Anything larger is a file to upload instead.
        </p>
      </div>
    </Modal>
    <ConfirmDialog
      isOpen={confirmingDiscard}
      title="Discard this document?"
      message={`What you have written${name.trim() ? ` in "${name.trim()}"` : ''} has not been saved. If you close now, it is lost.`}
      confirmLabel="Discard"
      cancelLabel="Keep writing"
      variant="quiet"
      onConfirm={() => {
        setConfirmingDiscard(false);
        onClose();
      }}
      onCancel={() => setConfirmingDiscard(false)}
    />
    </>
  );
}
