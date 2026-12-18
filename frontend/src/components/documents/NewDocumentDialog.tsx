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

import { useEffect, useState } from 'react';
import { FilePlus, Loader2 } from 'lucide-react';
import { Modal, Button, Input, Textarea } from '@/components/ui';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { useAuth } from '@/contexts/AuthContext';
import { PlatformRole, AssetScope, type Asset } from '@/types';
import { assetScopeLabel } from '@/utils/assetUrl';
import { MAX_DOCUMENT_NAME_LENGTH, MAX_TYPED_DOCUMENT_BYTES } from '@/utils/documentLimits';
import { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';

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

  return (
    <>
    <Modal
      open={isOpen}
      onClose={requestClose}
      title="New document"
      icon={FilePlus}
      size="lg"
      closeDisabled={saving}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={requestClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" onClick={handleSave} disabled={!canSave} className="flex items-center gap-2">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus className="w-4 h-4" />}
            Create
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <p className="text-xs text-danger-ink" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name, e.g. Session 3 notes"
            aria-label="Document name"
            className="flex-1"
            maxLength={MAX_DOCUMENT_NAME_LENGTH}
          />
          <div className={`grid grid-flow-col auto-cols-fr shrink-0 ${SEGMENT_TRACK}`} role="radiogroup" aria-label="Format">
            {(['md', 'txt'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={format === f}
                onClick={() => setFormat(f)}
                className={`flex h-9 pointer-coarse:h-11 items-center justify-center rounded-lg px-3 text-sm pointer-coarse:text-[1rem] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${format === f ? SEGMENT_ON : SEGMENT_OFF}`}
              >
                {f === 'md' ? 'Markdown' : 'Plain text'}
              </button>
            ))}
          </div>
        </div>

        {!lockedScope && (
          <div className="space-y-1">
            <span className="text-xs text-ink-secondary">Who can read it</span>
            <div className="flex flex-wrap gap-2 mt-1" role="radiogroup" aria-label="Scope">
              {(
                [
                  { value: AssetScope.USER, label: assetScopeLabel(AssetScope.USER), help: 'Yours alone until a DM shares it.' },
                  ...(campaignId ? [{ value: AssetScope.CAMPAIGN, label: assetScopeLabel(AssetScope.CAMPAIGN), help: 'Members of this campaign' }] : []),
                  ...(canUploadGlobal ? [{ value: AssetScope.GLOBAL, label: assetScopeLabel(AssetScope.GLOBAL), help: 'Everyone on this instance' }] : []),
                ]
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={scope === opt.value}
                  onClick={() => setScope(opt.value)}
                  title={opt.help}
                  className={`px-3 py-1.5 rounded-full border text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                    scope === opt.value
                      ? 'border-brand bg-brand/15 text-brand-ink font-medium'
                      : 'border-ink-muted/30 text-ink-secondary hover:bg-ink/5'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={format === 'md' ? '# Heading\n\nWrite in Markdown…' : 'Write here…'}
          aria-label="Document content"
          rows={14}
          className="w-full font-mono text-sm"
        />
        <p className="text-[11px] text-ink-secondary">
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
      variant="danger"
      onConfirm={() => {
        setConfirmingDiscard(false);
        onClose();
      }}
      onCancel={() => setConfirmingDiscard(false)}
    />
    </>
  );
}
