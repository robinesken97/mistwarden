/**
 * The documents shared with this campaign, from inside the campaign: the
 * table's Documents tab, a Library panel (tableChromeStore's `library`) in
 * the side panel or, on a compact layout, a sheet.
 *
 * Every member sees the same list and can read any of it; that is what sharing
 * means. The GM also shares and unshares here, choosing from documents they can
 * already read: their own uploads and anything global. The server checks that
 * again on its own, so this picker cannot offer a document the GM has no right
 * to hand out.
 *
 * The one place in a session a player can open a file at all. Every other asset
 * surface is the GM's, which is right for maps and tokens and wrong for a
 * rulebook the whole table is meant to read.
 */

import { useCallback, useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FilePlus, Link2, Loader2, Trash2, Unlink, Upload } from 'lucide-react';
import { Button, IconButton, SectionHeader } from '@/components/ui';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DocumentReader, { documentFormat, FORMAT_LABEL } from './DocumentReader';
import NewDocumentDialog from './NewDocumentDialog';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import { useAuth } from '@/contexts/AuthContext';
import { useAssetDelete } from '@/hooks/useAssetDelete';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { AssetType, AssetScope, type Asset, type CampaignDocument } from '@/types';
import { listEveryAsset } from '@/services/assetPages';

interface CampaignDocumentsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
  /** Whether the viewer may share and unshare. The server decides for real. */
  isGM: boolean;
}

export default function CampaignDocumentsPanel({ isOpen, onClose, campaignId, isGM }: CampaignDocumentsPanelProps) {
  const [shared, setShared] = useState<CampaignDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [reading, setReading] = useState<CampaignDocument | null>(null);
  const [toUnshare, setToUnshare] = useState<CampaignDocument | null>(null);
  const [toDelete, setToDelete] = useState<CampaignDocument | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // GM only: what could be shared.
  const [mine, setMine] = useState<Asset[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const { user } = useAuth();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { documents } = await api.listCampaignDocuments(campaignId);
      setShared(documents);
      if (isGM) {
        setMine(await listEveryAsset({ type: AssetType.DOCUMENT }));
      }
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not load the documents.');
    } finally {
      setLoading(false);
    }
  }, [campaignId, isGM]);

  useEffect(() => {
    if (!isOpen) return;
    void load();
    setPickerOpen(false);
  }, [isOpen, load]);

  // The asset list includes documents from other campaigns the GM belongs to
  // and documents other people uploaded, and for an admin everyone's. The
  // server only lets a GM share their own or a global one, admin or not, so
  // only those are offered.
  const ownOrGlobal = mine.filter(
    (a) => a.scope === AssetScope.GLOBAL || a.uploadedById === user?.id
  );
  const sharedIds = new Set(shared.map((d) => d.id));
  const shareable = ownOrGlobal.filter((a) => !sharedIds.has(a.id));

  const handleShare = async (asset: Asset) => {
    setBusyId(asset.id);
    setError(null);
    try {
      await api.linkCampaignDocument(campaignId, asset.id);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not share that document.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUnshare = async () => {
    if (!toUnshare) return;
    const doc = toUnshare;
    setToUnshare(null);
    setBusyId(doc.id);
    setError(null);
    try {
      await api.unlinkCampaignDocument(campaignId, doc.id);
      setShared((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not unshare that document.');
    } finally {
      setBusyId(null);
    }
  };

  const documentDelete = useAssetDelete({
    onDeleted: (deleted) => setShared((prev) => prev.filter((d) => d.id !== deleted.id)),
    onError: setError,
    failureMessage: 'Could not delete that document.',
  });

  /**
   * Delete one of the campaign's own documents. The server lets the campaign's
   * GM delete its campaign assets, and this is where the GM sees them; it is
   * also the only way to remove one whose uploader has deleted their account.
   */
  const handleDelete = async () => {
    if (!toDelete) return;
    const doc = toDelete;
    setToDelete(null);
    setBusyId(doc.id);
    setError(null);
    try {
      await documentDelete.deleteAsset(doc);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <SlideOver open={isOpen} onClose={onClose} side="left" backdropClassName="bg-black/40" className="max-w-md bg-paper-white shadow-2xl flex flex-col">
        <SlideOverHeader title="Documents" count={loading ? undefined : shared.length} countLabel={`${shared.length} document${shared.length === 1 ? '' : 's'}`} />
        <div className="min-h-0 flex-1 overflow-y-auto scroll-py-u8 p-u16 space-y-u16">
          <p className="text-xs text-ink-secondary">
            {isGM
              ? 'Everyone in the campaign can read what is shared here. Share from your own documents or any global one.'
              : 'Rulebooks and handouts your GM has shared with this campaign.'}
          </p>

          {error && (
            <p className="text-xs text-danger-ink" role="alert">
              {error}
            </p>
          )}

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-ink-secondary">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading…
            </div>
          ) : shared.length === 0 ? (
            <p className="text-xs text-ink-secondary italic">
              {isGM ? 'Nothing shared yet.' : 'Nothing has been shared with this campaign yet.'}
            </p>
          ) : (
            <ul className="space-y-u8">
              {shared.map((doc) => (
                <li
                  key={doc.id}
                  className="flex items-start gap-u8 rounded-lg border border-moss-green/20 bg-surface/40 py-u8 pl-u12 pr-u8"
                >
                  {/* Nothing cut: a long name wraps. */}
                  <div className="min-w-0 flex-1 self-center">
                    <button
                      type="button"
                      onClick={() => setReading(doc)}
                      className="touch-hit block max-w-full text-left text-sm text-ink break-words hover:underline"
                    >
                      {doc.name}
                    </button>
                    <p className="text-xs text-ink-secondary break-words">
                      {FORMAT_LABEL[documentFormat(doc.filename)]} · shared by {doc.linkedBy?.displayName ?? 'a deleted account'}
                    </p>
                  </div>
                  <IconButton icon={BookOpen} label={`Read ${doc.name}`} title="Read" onClick={() => setReading(doc)} />
                  <a
                    href={api.getDocumentUrl(doc.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    // IconButton's look, as a link.
                    className="touch-hit inline-flex size-8 pointer-coarse:size-9 shrink-0 items-center justify-center rounded-[10px] border border-ink/20 text-warm-gray hover:bg-warm-amber/10 hover:text-accent-ink"
                    aria-label={`Open ${doc.name} in a new tab`}
                    title="Open in a new tab"
                  >
                    <ExternalLink className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
                  </a>
                  {isGM && doc.shared && (
                    <IconButton
                      icon={busyId === doc.id ? Loader2 : Unlink}
                      tone="danger"
                      onClick={() => setToUnshare(doc)}
                      disabled={busyId === doc.id}
                      label={`Stop sharing ${doc.name}`}
                      title="Stop sharing"
                    />
                  )}
                  {isGM && !doc.shared && (
                    <IconButton
                      icon={busyId === doc.id ? Loader2 : Trash2}
                      tone="danger"
                      onClick={() => setToDelete(doc)}
                      disabled={busyId === doc.id}
                      label={`Delete ${doc.name}`}
                      title="Delete"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          {isGM && (
            <div className="pt-u16 border-t border-moss-green/20 space-y-u8">
              <SectionHeader title="Add to this campaign" />
              {/* Two equal columns, Share existing under both: flush at both edges at any panel width. */}
              <div className="grid grid-cols-2 gap-u8">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowNew(true)}
                  className="flex items-center justify-center gap-1.5"
                  title="Write a text or Markdown document for this campaign"
                >
                  <FilePlus className="w-4 h-4" aria-hidden="true" />
                  Write
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowUpload(true)}
                  className="flex items-center justify-center gap-1.5"
                  title="Upload a file for this campaign"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  Upload
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setPickerOpen((v) => !v)}
                  className="col-span-2 flex items-center justify-center gap-1.5"
                  title="Share one of your existing documents"
                >
                  <Link2 className="w-4 h-4" aria-hidden="true" />
                  {pickerOpen ? 'Hide' : 'Share existing'}
                </Button>
              </div>
              {pickerOpen &&
                (shareable.length === 0 ? (
                  <p className="text-xs text-ink-secondary italic">
                    {ownOrGlobal.length === 0
                      ? 'You have no documents yet. Upload one from Documents on your dashboard.'
                      : 'Everything you can share is already shared.'}
                  </p>
                ) : (
                  <ul className="space-y-u8">
                    {shareable.map((asset) => (
                      <li
                        key={asset.id}
                        className="flex items-center gap-u8 py-u8 pl-u12 pr-u8 rounded-lg border border-dashed border-moss-green/30"
                      >
                        <span className="flex-1 min-w-0 break-words text-sm text-ink">{asset.name}</span>
                        <span className="text-xs text-ink-secondary shrink-0">
                          {FORMAT_LABEL[documentFormat(asset.filename)]}
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => handleShare(asset)}
                          disabled={busyId === asset.id}
                          className="text-xs"
                        >
                          {busyId === asset.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Share'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ))}
            </div>
          )}
        </div>
      </SlideOver>

      <DocumentReader
        isOpen={reading !== null}
        onClose={() => setReading(null)}
        documentId={reading?.id ?? null}
        name={reading?.name ?? ''}
        filename={reading?.filename ?? ''}
        layer="overlay"
        // Edit rights follow the rule for deleting, which turns on facts this
        // page does not have, so the list says, per document, whether the
        // server will take an edit from this user.
        canEdit={reading?.canEdit === true}
        onSaved={(id, fileSize) => setShared((prev) => prev.map((d) => (d.id === id ? { ...d, fileSize } : d)))}
      />

      {isGM && (
        <>
          <AssetUploadModal
            isOpen={showUpload}
            onClose={() => setShowUpload(false)}
            onSuccess={() => {
              // Uploaded at CAMPAIGN scope, so it is the campaign's own and
              // appears in the list with no share step.
              void load();
            }}
            defaultType={AssetType.DOCUMENT}
            defaultScope={AssetScope.CAMPAIGN}
            defaultCampaignId={campaignId}
          />
          <NewDocumentDialog
            isOpen={showNew}
            onClose={() => setShowNew(false)}
            onCreated={() => void load()}
            lockedScope={AssetScope.CAMPAIGN}
            campaignId={campaignId}
          />
        </>
      )}

      <ConfirmDialog
        isOpen={toUnshare !== null}
        title="Stop sharing"
        message={`Stop sharing "${toUnshare?.name ?? ''}" with this campaign? Players will no longer be able to read it. The document itself is not deleted.`}
        confirmLabel="Stop sharing"
        cancelLabel="Cancel"
        variant="warning"
        onConfirm={handleUnshare}
        onCancel={() => setToUnshare(null)}
      />

      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete document"
        message={`Delete "${toDelete?.name ?? ''}"? It belongs to this campaign, so it is deleted for everyone: it leaves this list and the asset library, and cannot be brought back.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setToDelete(null)}
      />
      {documentDelete.inUseDialog}
    </>
  );
}
