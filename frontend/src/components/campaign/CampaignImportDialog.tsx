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
  Map as MapIcon,
  Stamp,
  Loader2,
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
import { Block, BlockStack, FactTile, FactTiles, Hint } from '@/components/ui/Block';
import { ListGroup, PictureGroup, RingSymbol } from '@/components/common/ChangeList';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus, errorMessage as thrownMessage } from '@/utils/errors';
import { readArchiveManifest } from '@/utils/archiveManifest';
import { formatFileSize } from '@/utils/format';
import { groupThousands } from '@/utils/itemCost';
import { FIELD, FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Input } from '@/components/ui/Input';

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

const counted = (n: number, one: string) => `${groupThousands(n)} ${one}${n === 1 ? '' : 's'}`;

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
        <Button onClick={handleClose} disabled={importing} variant="soft">
          Cancel
        </Button>
        <Button variant="soft-accent" onClick={handleImport} disabled={!campaignName.trim()} loading={importing} className={main}>
          Import campaign
        </Button>
      </>
    ) : step === 'done' && result ? (
      <>
        <Button onClick={handleClose} variant="soft">
          Close
        </Button>
        <Button
          variant="soft-accent"
          className={main}
          onClick={() => {
            handleClose();
            navigate(`/campaigns/${result.campaignId}`);
          }}
        >
          Open campaign
        </Button>
      </>
    ) : step === 'error' ? (
      <>
        <Button onClick={handleClose} variant="soft">
          Close
        </Button>
        <Button variant="soft-accent" onClick={resetState} className={main}>
          Try again
        </Button>
      </>
    ) : (
      <Button onClick={handleClose} variant="soft">
        Cancel
      </Button>
    );

  // The shared dialog: announced to a screen reader by its title, keeping
  // keyboard focus inside it, and closed by Escape, the backdrop or its X,
  // none of which work while the import runs: the request carries on without
  // the window, and closing would leave no sign of whether a campaign was made.
  return (
    <Modal mid
      open={isOpen}
      onClose={handleClose}
      title={step === 'done' ? 'Import complete' : step === 'error' ? 'Import failed' : 'Import campaign'}
      icon={Upload}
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
              className="cursor-pointer rounded-xl border border-dashed border-ink/30 p-8 text-center transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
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
                  <p className="text-sm text-ink-muted">Reading archive</p>
                </div>
              ) : (
                <Block className="items-center">
                  <Upload className="w-10 h-10 text-ink-muted" aria-hidden="true" />
                  <p className="text-sm font-semibold text-ink">Drop a .mistwarden file here</p>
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
            <Block>
              <FactTiles>
                <FactTile label="Scenes" value={groupThousands(preview.mapCount)} />
                <FactTile label="Creatures" value={groupThousands(preview.creatureCount)} />
                <FactTile label="Templates" value={groupThousands(preview.tokenTemplateCount)} />
                <FactTile label="Audio" value={preview.includesAudio ? 'Yes' : 'No'} />
              </FactTiles>
              <Hint>
                {counted(preview.tokenCount, 'token')}, {counted(preview.assetCount, 'file')}, {formatFileSize(preview.totalSizeBytes, { largest: 'MB' })}. Exported from{' '}
                {preview.exportedFrom} on {new Date(preview.exportedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.
              </Hint>
            </Block>

            {/* Options */}
            <Block>
              <FieldLabel htmlFor="import-name">Campaign name</FieldLabel>
              <Input
                id="import-name"
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                maxLength={200}
                placeholder={preview.campaignName}
                className={FIELD}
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
            <Block>
              <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">“{result.campaignName}” is ready.</p>
              <FactTiles>
                <FactTile label="Maps" value={groupThousands(result.mapCount)} />
                <FactTile label="Tokens" value={groupThousands(result.tokenCount)} />
                <FactTile label="Creatures" value={groupThousands(result.creatureCount)} />
                <FactTile label="Templates" value={groupThousands(result.tokenTemplateCount)} />
              </FactTiles>
            </Block>

            <ImportReport skipped={result.skipped ?? []} warnings={result.warnings ?? []} />
          </BlockStack>
        )}

        {/* ── ERROR STEP ── */}
        {step === 'error' && (
          <p role="alert" className="text-sm text-danger-ink">{errorMessage}</p>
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
