// Added for Mistwarden on 2026-12-25: the Backups tab of the Admin page, out of pages/AdminPage.
/** Copies of the whole instance: make one, download or delete one, restore from one. */

import WarningCard from '@/components/admin/WarningCard';
import { useState, useEffect, useCallback, useRef } from 'react';
import { HardDrive, Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { adminService } from '@/services/admin.service';
import type { AdminBackup } from '@/types';
import type { RestoreReply } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { formatFileSize, formatRelativeTime } from '@/utils/format';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Row, RowGroup } from '@/components/ui/Row';
import { RingSymbol } from '@/components/common/ChangeList';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { RestoreDialog } from './AdminDialogs';
import { ADMIN_SIZES, HeadRefresh, LoadError, LoadingRows, MORE_SLOT, facts } from './adminShared';

/** How long a new backup's warning that the restore would refuse it stays up: long enough to read. */
const BACKUP_WARNING_MS = 20_000;

export default function BackupsTab({ active, headSlot }: { active: boolean; headSlot: HTMLElement | null }) {
  const { showToast } = useToast();
  const [backups, setBackups] = useState<AdminBackup[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupsError, setBackupsError] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [backupCreateError, setBackupCreateError] = useState('');
  const [deletingBackupFile, setDeletingBackupFile] = useState<string | null>(null);
  // The backup whose bin was clicked, until the delete is confirmed or cancelled.
  const [backupToDelete, setBackupToDelete] = useState<string | null>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [restoreResult, setRestoreResult] = useState<RestoreReply | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const loadBackups = useCallback(async () => {
    setBackupsLoading(true);
    setBackupsError('');
    try {
      setBackups(await adminService.listBackups());
    } catch (err: unknown) {
      setBackupsError(apiErrorMessage(err) ?? 'Failed to load backups.');
    } finally {
      setBackupsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active && backups.length === 0 && !backupsLoading) loadBackups();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- loads what the tab needs as it is opened, not as its data arrives
  }, [active]);

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    setBackupCreateError('');
    try {
      const { warning, ...backup } = await adminService.createBackup();
      setBackups(prev => [backup, ...prev]);
      // Made and kept, but past what the restore takes: said now, not on the
      // day it is needed.
      if (warning) showToast(warning, 'warning', BACKUP_WARNING_MS);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setBackupCreateError(apiErrorMessage(e) ?? 'Failed to create backup.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    setBackupToDelete(null);
    setDeletingBackupFile(filename);
    try {
      await adminService.deleteBackup(filename);
      setBackups(prev => prev.filter(b => b.filename !== filename));
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      showToast(apiErrorMessage(e) ?? 'Failed to delete backup.', 'error');
    } finally {
      setDeletingBackupFile(null);
    }
  };

  const handleRestoreBackup = () => {
    if (!restoreFile) return;
    setShowRestoreConfirm(true);
  };

  const handleRestoreBackupConfirmed = async () => {
    setShowRestoreConfirm(false);
    if (!restoreFile) return;
    setRestoring(true);
    setRestoreError('');
    try {
      setRestoreResult(await adminService.restoreBackup(restoreFile));
      setRestoreFile(null);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setRestoreError(apiErrorMessage(e) ?? 'Restore failed. Check server logs for details.');
    } finally {
      setRestoring(false);
    }
  };


  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  if (!active) return null;

  const download = (filename: string) => {
    const link = document.createElement('a');
    link.href = adminService.getBackupDownloadUrl(filename);
    link.download = filename;
    link.click();
  };

  return (
    <>
      <HeadRefresh slot={headSlot} onRefresh={() => void loadBackups()} busy={backupsLoading} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="min-w-0 flex-1 basis-56 text-sm text-ink-muted">Copies of the whole instance: database, files and settings.</p>
        <Button variant="primary" className="h-11 max-sm:w-full" icon={Plus} onClick={() => void handleCreateBackup()} loading={creatingBackup} disabled={creatingBackup}>Create backup</Button>
      </div>
      {backupCreateError && <p role="alert" className="mt-3 text-sm text-danger-ink">{backupCreateError}</p>}

      <RowGroup title="Available backups" icon={HardDrive} headAs="h2" count={backups.length || undefined} {...handlers}>
        {backupsError && <LoadError message={backupsError} onRetry={() => void loadBackups()} />}
        {backupsLoading && backups.length === 0 ? (
          <LoadingRows label="Loading backups" />
        ) : backups.length === 0 ? (
          !backupsError && <Row title="No backups yet" line="Click Create backup to make your first one." />
        ) : backups.map((b) => (
          <Row
            key={b.filename}
            data-menu={b.filename}
            lead={<RingSymbol grey><HardDrive aria-hidden="true" /></RingSymbol>}
            title={<span className="break-words">{b.filename}</span>}
            line={facts(formatFileSize(b.sizeBytes, ADMIN_SIZES), formatRelativeTime(b.createdAt, { words: true }))}
            trailing={(
              <>
                <a
                  href={adminService.getBackupDownloadUrl(b.filename)}
                  download={b.filename}
                  className="hidden h-10 items-center rounded-ui bg-fill px-4 text-sm font-semibold text-ink hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-brand sm:inline-flex"
                >
                  Download
                </a>
                <span className={MORE_SLOT}>
                  <RowMore name={b.filename} menuKey={b.filename} open={menu?.key === b.filename} onPress={toggleMenu} />
                </span>
              </>
            )}
          />
        ))}
      </RowGroup>
      {menu && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menu.key}`}
          sheetTitle={menu.key}
          asPanel
          items={[
            { kind: 'command', id: 'download', label: 'Download', run: () => download(menu.key) },
            { kind: 'separator', id: 'sep' },
            { kind: 'command', id: 'delete', label: 'Delete backup', tone: 'danger', disabled: deletingBackupFile === menu.key, run: () => setBackupToDelete(menu.key) },
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      <RowGroup title="Restore from backup" icon={RotateCcw} headAs="h2">
        {restoreResult ? (
          <div role="status">
            <p className="text-base font-semibold text-success-ink">Restore complete!</p>
            <p className="mt-3 text-sm text-ink-muted">
              The database and files have been restored. The database as it was before is saved as{' '}
              <span className="font-mono text-xs break-all">{restoreResult.safetyBackup}</span> in the backup list, in case this was
              the wrong file. Your current session is no longer valid.
            </p>
            {/* A full page load: this session went with the old database. */}
            <a
              href="/auth/login"
              className="mt-4 flex h-11 items-center justify-center rounded-ui bg-fill text-sm font-semibold text-ink hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-brand"
            >
              Go to sign in
            </a>
          </div>
        ) : (
          <>
            <WarningCard className="mb-1" icon={TriangleAlert} title="Restoring replaces the current database.">
              It copies the backup's uploaded files over yours. A backup of the database as it is now is saved to the backup list first,
              so the database can be put back if this turns out to be the wrong file.{' '}
              <strong>Restore only backups made by this dashboard or the backup script, on an instance you trust:</strong>{' '}
              the database carries out the file's instructions with full rights.
            </WarningCard>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                setRestoreFile(e.target.files?.[0] ?? null);
                setRestoreError('');
              }}
            />
            <Row
              title="Backup file"
              line={restoreFile ? <span className="break-all">{restoreFile.name} ({formatFileSize(restoreFile.size, ADMIN_SIZES)})</span> : 'A .zip made by this server.'}
              trailing={<Button variant="soft" className="h-10" onClick={() => restoreInputRef.current?.click()}>{restoreFile ? 'Change file' : 'Select file'}</Button>}
            />
            {restoreError && <p role="alert" className="mb-3 text-sm text-danger-ink">{restoreError}</p>}
            <Button variant="soft" className="mt-2 h-11 w-full text-danger-ink!" icon={RotateCcw} loading={restoring} disabled={!restoreFile || restoring} onClick={handleRestoreBackup}>
              {restoring ? 'Restoring.' : 'Restore instance'}
            </Button>
          </>
        )}
      </RowGroup>

      <ConfirmDialog
        isOpen={backupToDelete !== null}
        title="Delete backup"
        icon={Trash2}
        thing={backupToDelete ? { symbol: <HardDrive aria-hidden="true" />, title: backupToDelete } : undefined}
        message="The file is removed from the server and cannot be brought back."
        confirmLabel="Delete backup"
        variant="danger"
        onConfirm={() => { if (backupToDelete) void handleDeleteBackup(backupToDelete); }}
        onCancel={() => setBackupToDelete(null)}
      />
      <RestoreDialog isOpen={showRestoreConfirm} isLoading={restoring} onConfirm={handleRestoreBackupConfirmed} onCancel={() => setShowRestoreConfirm(false)} />
    </>
  );
}
