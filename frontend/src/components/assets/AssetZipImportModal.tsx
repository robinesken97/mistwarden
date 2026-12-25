// Added for Mistwarden on 2026-11-27.
// ============================================
// AssetZipImportModal
// Imports a ZIP of pictures into the asset library, one asset each, named
// after the file and tagged with its folders (POST /api/assets/import-zip).
// Shows the upload's progress, then the import's, then what was imported,
// skipped and left out as already there.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import { Copy, FileArchive, FileX, Upload } from 'lucide-react';
import { ListGroup, ListScroll } from '@/components/common/ChangeList';
import { api } from '@/services/api';
import campaignService from '@/services/campaign.service';
import { useAuth } from '@/contexts/AuthContext';
import { Button, Input, Modal, Select } from '@/components/ui';
import { Hint } from '@/components/ui/Block';
import { CAP, FIELD, FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import ChoiceSegments, { SEGMENT_ON_LILAC } from '@/components/ui/ChoiceSegments';
import { OVER_FOOTER } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import { campaignsToPlaceAssetIn } from '@/utils/campaignRoles';
import { formatFileSize } from '@/utils/format';
import { AssetScope, AssetType, PlatformRole, type AssetZipImportJob, type Campaign } from '@/types';

interface AssetZipImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Told each time the import has stored pictures, so the library can be fetched again. */
  onImported: () => void;
}

/** The import's two kinds of asset. */
const TYPES = [[AssetType.TOKEN, 'Tokens'], [AssetType.MAP, 'Maps']] as const;

/** The chosen segment of both rows of choices (approved sketch bibliothek-fenster). */
const CHOSEN = { [AssetType.TOKEN]: SEGMENT_ON_LILAC, [AssetType.MAP]: SEGMENT_ON_LILAC, [AssetScope.USER]: SEGMENT_ON_LILAC, [AssetScope.CAMPAIGN]: SEGMENT_ON_LILAC, [AssetScope.GLOBAL]: SEGMENT_ON_LILAC };

/** How often the import's progress is asked for. */
const POLL_MS = 1000;

export default function AssetZipImportModal({ isOpen, onClose, onImported }: AssetZipImportModalProps) {
  const { user } = useAuth();
  const canImportGlobal = user?.platformRole === PlatformRole.ADMIN || user?.globalAssetManager === true;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState<AssetType.TOKEN | AssetType.MAP>(AssetType.TOKEN);
  const [scope, setScope] = useState<AssetScope>(AssetScope.USER);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [tags, setTags] = useState('');
  const [dropTopFolder, setDropTopFolder] = useState(true);
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [job, setJob] = useState<AssetZipImportJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Stops the progress requests once the dialog is closed.
  const polling = useRef(0);

  // The campaigns whose library a ZIP may fill: those the user runs.
  useEffect(() => {
    if (!isOpen) return;
    campaignService.getCampaigns().then((all) => {
      const run = campaignsToPlaceAssetIn(all, false, user?.id);
      setCampaigns(run);
      if (run.length === 1) setCampaignId(run[0].id);
    }).catch(() => setCampaigns([]));
  }, [isOpen, user?.id]);

  useEffect(() => () => { polling.current += 1; }, []);

  const uploading = uploadPercent !== null && job === null;
  const running = uploading || job?.status === 'running';

  const reset = () => {
    polling.current += 1;
    setFile(null);
    setUploadPercent(null);
    setJob(null);
    setError(null);
  };

  const handleClose = () => {
    if (uploading) return;
    reset();
    onClose();
  };

  const follow = async (jobId: string, turn: number) => {
    let stored = 0;
    while (polling.current === turn) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      if (polling.current !== turn) return;
      try {
        const { job: now } = await api.getAssetZipImport(jobId);
        if (polling.current !== turn) return;
        setJob(now);
        if (now.imported.length > stored) {
          stored = now.imported.length;
          onImported();
        }
        if (now.status !== 'running') return;
      } catch (err: unknown) {
        setError(apiErrorMessage(err) ?? 'Lost track of the import. The pictures imported so far are in the library.');
        return;
      }
    }
  };

  const start = async () => {
    if (!file) return;
    if (scope === AssetScope.CAMPAIGN && !campaignId) {
      setError('Choose the campaign to import into.');
      return;
    }
    setError(null);
    setUploadPercent(0);
    // The fields before the file, as the server reads them.
    const form = new FormData();
    form.append('type', type);
    form.append('scope', scope);
    if (scope === AssetScope.CAMPAIGN) form.append('campaignId', campaignId);
    if (tags.trim()) form.append('tags', tags);
    form.append('dropTopFolder', String(dropTopFolder));
    form.append('allowDuplicates', String(allowDuplicates));
    form.append('file', file);
    try {
      const { job: started } = await api.importAssetZip(form, setUploadPercent);
      setJob(started);
      polling.current += 1;
      void follow(started.id, polling.current);
    } catch (err: unknown) {
      setUploadPercent(null);
      setError(apiErrorMessage(err) ?? 'The archive could not be imported.');
    }
  };

  const scopes: [AssetScope, string][] = [
    [AssetScope.USER, 'Personal'],
    ...(campaigns.length > 0 ? [[AssetScope.CAMPAIGN, 'Campaign'] as [AssetScope, string]] : []),
    ...(canImportGlobal ? [[AssetScope.GLOBAL, 'Global'] as [AssetScope, string]] : []),
  ];
  const pick = () => fileInputRef.current?.click();

  const percent = job
    ? (job.total === 0 ? 100 : Math.round((job.processed / job.total) * 100))
    : uploadPercent ?? 0;
  const finished = job && job.status !== 'running';
  const progressLabel = finished
    ? 'Finished'
    : job
      ? `Importing ${job.processed.toLocaleString()} of ${job.total.toLocaleString()} pictures`
      : 'Uploading the archive';
  // What a screen reader hears once the import ends; the lists under it are read at will.
  const summary = finished
    ? [
      `${job.imported.length.toLocaleString()} imported`,
      job.duplicateCount > 0 && `${job.duplicateCount.toLocaleString()} already in the library`,
      job.skippedCount > 0 && `${job.skippedCount.toLocaleString()} skipped`,
    ].filter(Boolean).join(', ')
    : '';

  return (
    <Modal
      open={isOpen}
      onClose={handleClose}
      title="Import ZIP"
      icon={FileArchive}
      size="md"
      closeDisabled={uploading}
      fitContent
      phoneSheet
      footer={
        finished ? (
          <>
            <Button variant="secondary" onClick={reset}>Import another</Button>
            <Button onClick={handleClose}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={handleClose} disabled={uploading}>Cancel</Button>
            {file ? <Button onClick={start} disabled={running}>Import</Button> : <Button onClick={pick} icon={Upload}>Choose a ZIP file</Button>}
          </>
        )
      }
    >
      <ListScroll>
      <div className="flex flex-col gap-6">
        {!job && (
          <>
            <p className={cn('text-sm leading-5 text-ink-muted', CAP)}>
              Every picture becomes an asset, named after its file and tagged with the folders it is in: Beasts/Horses/brown_horse.png becomes “brown horse”, tagged Beasts and Horses.
            </p>

            <ChoiceSegments label="Import as" value={type} options={TYPES} onChange={setType} disabled={running} chosenClass={CHOSEN} />

            <ChoiceSegments label="Save to" value={scope} options={scopes} onChange={setScope} disabled={running} chosenClass={CHOSEN} />

            {scope === AssetScope.CAMPAIGN && (
              <div className="flex flex-col gap-3">
                <FieldLabel htmlFor={`${id}-campaign`}>Campaign</FieldLabel>
                <Select id={`${id}-campaign`} value={campaignId} onChange={(e) => setCampaignId(e.target.value)} disabled={running} className={FIELD}>
                  <option value="">Choose a campaign</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <FieldLabel htmlFor={`${id}-tags`}>Extra tags</FieldLabel>
              <Input
                id={`${id}-tags`}
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                disabled={running}
                placeholder="e.g. Token pack"
                aria-describedby={`${id}-tags-hint`}
                className={FIELD}
              />
              <Hint id={`${id}-tags-hint`}>For every picture, comma-separated.</Hint>
            </div>

            {/* The rows bring their own air: none over the first, none under the last. */}
            <div className="-mt-6 -mb-3">
              <SettingsRow label="Leave out the shared top folder">
                <OnOff label="Leave out the shared top folder" checked={dropTopFolder} onChange={setDropTopFolder} disabled={running} />
              </SettingsRow>
              <SettingsRow label="Import duplicates too">
                <OnOff label="Import duplicates too" checked={allowDuplicates} onChange={setAllowDuplicates} disabled={running} />
              </SettingsRow>
              {file && (
                <SettingsRow label={file.name} hint={formatFileSize(file.size, { largest: 'MB' })}>
                  <Button variant="soft" onClick={pick} disabled={running}>Change</Button>
                </SettingsRow>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </>
        )}

        {(uploadPercent !== null || job) && (
          <div className="flex flex-col gap-3">
            <div
              className="h-1 overflow-hidden rounded-full bg-fill"
              role="progressbar"
              aria-label={progressLabel}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <div className="h-full bg-brand transition-[width] duration-300" style={{ width: `${percent}%` }} />
            </div>
            <Hint>{progressLabel}, {percent}%.</Hint>
          </div>
        )}

        {job && (
          <div>
            <Hint role="status" className={summary ? '-mt-3' : 'sr-only'}>{summary && `${summary}.`}</Hint>
            {job.message && <p className="text-sm text-danger-ink" role="alert">{job.message}</p>}
            <ListGroup
              name="Already in the library"
              count={job.duplicateCount}
              note="Same name and tags."
              more={job.duplicateCount - job.duplicates.length}
              rows={job.duplicates.map((path) => ({ id: path, symbol: <Copy aria-hidden="true" />, title: path }))}
            />
            <ListGroup
              name="Skipped files"
              count={job.skippedCount}
              more={job.skippedCount - job.skipped.length}
              rows={job.skipped.map((skip) => ({ id: skip.file, symbol: <FileX aria-hidden="true" />, title: skip.file, parts: [skip.reason] }))}
            />
          </div>
        )}
      </div>
      </ListScroll>
      {error && <p className={cn(OVER_FOOTER, 'mt-3 shrink-0 text-sm text-danger-ink')} role="alert">{error}</p>}
    </Modal>
  );
}
