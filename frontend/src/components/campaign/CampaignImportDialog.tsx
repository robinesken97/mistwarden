// Modified for Mistwarden on 2026-12-13: Import tokens is the shared switch (OnOff, style B).
// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
// ============================================
// CampaignImportDialog
// Multi-step modal: Upload → Preview → Options → Importing → Done
// ============================================

import { useState, useRef, useCallback, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  Upload,
  FileArchive,
  Map as MapIcon,
  Skull,
  Stamp,
  Music,
  Loader2,
  AlertCircle,
  CircleUser,
  File as FileIcon,
  PawPrint,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import api from '@/services/api';
import type { CampaignImportPreview, CampaignImportResult, CampaignImportSkipped } from '@/types';
import Button from '@/components/ui/Button';
import Modal, { SCROLL_TO_EDGE } from '@/components/ui/Modal';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { ListGroup, PictureGroup, RingSymbol, Value, type ListRow } from '@/components/common/ChangeList';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus, errorMessage as thrownMessage } from '@/utils/errors';
import { readArchiveManifest } from '@/utils/archiveManifest';
import { formatFileSize } from '@/utils/format';
import { groupThousands } from '@/utils/itemCost';
import { FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Input } from '@/components/ui/Input';
import { LIBRARY_ICONS } from './libraryIcons';

interface CampaignImportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

type ImportStep = 'upload' | 'preview' | 'importing' | 'done' | 'error';

/**
 * A web proxy in front of CozyVTT refuses a body over its own size limit
 * with 413 and a page of HTML, before the server has seen it, so there is no
 * message of the server's to show.
 */
const TOO_LARGE_FOR_SERVER =
  'This archive is larger than the server accepts. Whoever runs the server can raise the size limit for campaign imports on the web proxy in front of Mistwarden; the deployment guide explains how.';

/** Each kind of thing an import can leave out, as the done screen names it. */
const SKIPPED_KIND: Record<CampaignImportSkipped['kind'], string> = {
  map: 'Map',
  token: 'Token',
  creature: 'Creature',
  tokenTemplate: 'Token template',
  spell: 'Spell',
  asset: 'File',
};

const SKIPPED_SYMBOL: Record<CampaignImportSkipped['kind'], ReactNode> = {
  map: <MapIcon />,
  token: <CircleUser />,
  creature: <PawPrint />,
  tokenTemplate: <Stamp />,
  spell: <Sparkles />,
  asset: <FileIcon />,
};

/** A count, or a word, per kind of thing, as rows with their values in one column. */
function countRows(rows: readonly (readonly [string, ReactNode, number | string, string?])[]): ListRow[] {
  return rows.map(([title, symbol, value, part]) => ({
    id: title, symbol, title, parts: part ? [part] : undefined,
    trailing: <Value words>{typeof value === 'number' ? groupThousands(value) : value}</Value>,
  }));
}

/** What to tell the user about a refused preview or import. */
function refusalMessage(err: unknown, fallback: string): string {
  const message = apiErrorMessage(err);
  if (message) return message;
  if (apiErrorStatus(err) === 413) return TOO_LARGE_FOR_SERVER;
  return thrownMessage(err) || fallback;
}

export default function CampaignImportDialog({
  isOpen,
  onClose,
  onSuccess,
}: CampaignImportDialogProps) {
  const navigate = useNavigate();
  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<ImportStep>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CampaignImportPreview | null>(null);
  const [result, setResult] = useState<CampaignImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);

  // Options
  const [campaignName, setCampaignName] = useState('');
  const [importTokens, setImportTokens] = useState(true);

  const resetState = useCallback(() => {
    setStep('upload');
    setFile(null);
    setPreview(null);
    setResult(null);
    setErrorMessage('');
    setLoading(false);
    setCampaignName('');
    setImportTokens(true);
  }, []);

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileSelect = async (selectedFile: File) => {
    setFile(selectedFile);
    setLoading(true);
    setErrorMessage('');

    try {
      // Read here, the archive is sent once, to be imported. The server is
      // asked only about one this cannot read, and says what is wrong with it.
      let previewData = await readArchiveManifest(selectedFile);
      if (!previewData) {
        const formData = new FormData();
        formData.append('file', selectedFile);
        previewData = await api.previewCampaignImport(formData);
      }
      setPreview(previewData);
      setCampaignName(previewData.campaignName);
      setStep('preview');
    } catch (err) {
      setErrorMessage(refusalMessage(err, 'Failed to read archive.'));
      setStep('error');
    } finally {
      setLoading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) handleFileSelect(droppedFile);
  };

  const handleImport = async () => {
    if (!file) return;

    setStep('importing');
    setErrorMessage('');

    try {
      const formData = new FormData();
      formData.append('file', file);
      if (campaignName.trim()) {
        formData.append('campaignName', campaignName.trim());
      }
      formData.append('importTokens', String(importTokens));

      const importResult = await api.importCampaign(formData);
      setResult(importResult);
      setStep('done');
      onSuccess?.();
    } catch (err) {
      setErrorMessage(refusalMessage(err, 'Import failed.'));
      setStep('error');
    }
  };

  const importing = step === 'importing';

  // The footer's buttons, by step: the main one last. [C] 11.75rem from sm on: as wide as "Import Campaign" in every step, so Cancel / Close stays where it is. Below sm the two share the width.
  const main = 'sm:min-w-47!';
  const footer =
    // The same two buttons while it imports, Cancel off and the main one busy: the footer does not leave when it is pressed.
    (step === 'preview' || step === 'importing') && preview ? (
      <>
        <Button onClick={handleClose} disabled={importing} variant="secondary">
          Cancel
        </Button>
        <Button onClick={handleImport} disabled={!campaignName.trim()} loading={importing} icon={Upload} className={main}>
          Import Campaign
        </Button>
      </>
    ) : step === 'done' && result ? (
      <>
        <Button onClick={handleClose} variant="secondary">
          Close
        </Button>
        <Button
          className={main}
          onClick={() => {
            handleClose();
            navigate(`/campaigns/${result.campaignId}`);
          }}
        >
          Open Campaign
        </Button>
      </>
    ) : step === 'error' ? (
      <>
        <Button onClick={handleClose} variant="secondary">
          Close
        </Button>
        <Button onClick={resetState} className={main}>
          Try Again
        </Button>
      </>
    ) : undefined;

  // The shared dialog: announced to a screen reader by its title, keeping
  // keyboard focus inside it, and closed by Escape, the backdrop or its X,
  // none of which work while the import runs: the request carries on without
  // the window, and closing would leave no sign of whether a campaign was made.
  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title="Import Campaign"
      icon={FileArchive}
      size="md"
      closeDisabled={step === 'importing'}
      footer={footer}
      fitContent
      phoneSheet
    >
      {/* fitContent keeps the buttons in sight while the archive's rows scroll, and the body fades where there is more; the room round it (-m-1 p-1) is for the focus rings the scrolling box would cut, and for the tops of a trimmed first line. */}
      {/* 8 px of room: the last row's switch has a 44 px hit area that reaches 6 px past its words, which would read as more to scroll. */}
      <div ref={bodyRef} className={cn('min-h-0 flex-1 scroll-py-12 overflow-y-auto -ml-1 -my-2 pl-1 py-2', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
        {/* ── UPLOAD STEP ── */}
        {step === 'upload' && (
          <div>
            <div
              role="button"
              tabIndex={0}
              aria-label="Choose a campaign archive"
              className="border-2 border-dashed border-moss-green/30 rounded-xl p-8 text-center
                         hover:border-moss-green/50 hover:bg-moss-green/5 transition-colors cursor-pointer
                         focus:outline-hidden focus:ring-2 focus:ring-brand"
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
            >
              {loading ? (
                <div className="flex flex-col items-center gap-3">
                  <Loader2 className="w-10 h-10 text-brand-ink animate-spin" />
                  <p className="text-sm text-stone-gray">Reading archive</p>
                </div>
              ) : (
                <Block className="items-center">
                  <Upload className="w-10 h-10 text-brand-ink/50" />
                  <p className="text-sm font-medium text-stone-gray">
                    Drop a <span className="font-mono text-brand-ink">.mistwarden</span> file here
                  </p>
                  <Hint>or click to browse</Hint>
                </Block>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".mistwarden,.cozyvtt,.zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelect(f);
              }}
            />
          </div>
        )}

        {/* ── PREVIEW STEP ── */}
        {step === 'preview' && preview && (
          <BlockStack>
            <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">Exported from {preview.exportedFrom} on {new Date(preview.exportedAt).toLocaleDateString()}.</p>

            <ListGroup
              name="In the archive"
              rows={countRows([
                ['Scenes', <MapIcon />, preview.mapCount],
                ['Tokens', <LIBRARY_ICONS.tokens />, preview.tokenCount],
                ['Creatures', <Skull />, preview.creatureCount],
                ['Templates', <Stamp />, preview.tokenTemplateCount],
                ['Assets', <FileIcon />, preview.assetCount, formatFileSize(preview.totalSizeBytes, { largest: 'MB' })],
                ['Audio', <Music />, preview.includesAudio ? 'Yes' : 'No'],
              ])}
            />

            {/* Options */}
            <Block className="block-group">
              <FieldLabel htmlFor="import-name">Campaign Name</FieldLabel>
              <Input
                id="import-name"
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                maxLength={200}
                placeholder={preview.campaignName}
              />
              <SettingsRow bare label="Import tokens" hint="Include tokens placed on maps.">
                <OnOff label="Import tokens" checked={importTokens} onChange={setImportTokens} />
              </SettingsRow>
            </Block>
          </BlockStack>
        )}

        {/* ── IMPORTING STEP ── */}
        {step === 'importing' && (
          <Block className="items-center py-8 text-center">
            <Loader2 className="w-12 h-12 text-brand-ink animate-spin" />
            <p className="text-sm font-medium text-stone-gray">Importing campaign</p>
            <Hint>This may take a moment for large archives.</Hint>
          </Block>
        )}

        {/* ── DONE STEP ── */}
        {step === 'done' && result && (
          <BlockStack>
            <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">
              Import complete. <span className="font-semibold text-ink">{result.campaignName}</span> is ready.
            </p>

            <ListGroup
              name="Imported"
              rows={countRows([
                ['Maps', <MapIcon />, result.mapCount],
                ['Tokens', <LIBRARY_ICONS.tokens />, result.tokenCount],
                ['Creatures', <Skull />, result.creatureCount],
                ['Templates', <Stamp />, result.tokenTemplateCount],
              ])}
            />

            <ImportReport skipped={result.skipped ?? []} warnings={result.warnings ?? []} />
          </BlockStack>
        )}

        {/* ── ERROR STEP ── */}
        {step === 'error' && (
          <div className="text-center space-y-4">
            <AlertCircle className="w-12 h-12 text-danger-ink mx-auto" />
            <div>
              <p className="text-lg font-bold text-danger-ink mb-1">Import Failed</p>
              <p className="text-sm text-stone-gray">{errorMessage}</p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ── What the import left out or changed ────────
function ImportReport({ skipped, warnings }: { skipped: CampaignImportSkipped[]; warnings: string[] }) {
  if (skipped.length === 0 && warnings.length === 0) return null;
  // Said once, under the head of the first group it explains.
  const note = 'Some of the archive could not be imported as it was.';
  // A fragment: both groups stand in the dialog's stack themselves, so their heads keep the one head gap.
  return (
    <>
      <ListGroup
        name="Left out"
        count={skipped.length}
        note={note}
        rows={skipped.map((item, i) => ({ id: String(i), symbol: SKIPPED_SYMBOL[item.kind], title: item.name, parts: [SKIPPED_KIND[item.kind], item.reason] }))}
      />
      <PictureGroup
        name="Changed to fit"
        count={warnings.length}
        note={skipped.length === 0 ? note : undefined}
        rows={warnings.map((warning, i) => ({ id: String(i), lead: <RingSymbol><TriangleAlert /></RingSymbol>, title: warning }))}
      />
    </>
  );
}
