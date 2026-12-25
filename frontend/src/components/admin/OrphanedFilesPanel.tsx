// Modified for Mistwarden on 2026-11-24: messages name Mistwarden.
/**
 * Files in the uploads folder that no asset names, for an admin to find and
 * delete. Such a file is left when an asset's file could not be removed with
 * it, or when a restored backup brings back files its database does not know.
 * Nothing in CozyVTT can show or reach one, so without this it stays on disk
 * until someone looks through the folder by hand.
 *
 * Checking lists them and changes nothing. Deleting asks first and sends the
 * files listed; the server deletes each one only if no asset names it then.
 */
import { useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import { api } from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { formatFileSize } from '@/utils/format';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import type { OrphanedFilesDeletion, OrphanedFilesReport } from '@/types';
import { Row, RowGroup } from '@/components/ui/Row';
import { facts, formatDate } from './adminShared';

const plural = (count: number, one: string, many: string) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function deletionSummary(result: OrphanedFilesDeletion): string {
  const parts = [`Deleted ${plural(result.deleted.length, 'file', 'files')}.`];
  if (result.skipped.length > 0) {
    parts.push(
      `${result.skipped.length.toLocaleString()} ${result.skipped.length === 1 ? 'was' : 'were'} kept because ${result.skipped.length === 1 ? 'it is' : 'they are'} no longer a leftover file.`
    );
  }
  if (result.failed.length > 0) {
    parts.push(
      `${plural(result.failed.length, 'file', 'files')} could not be deleted; the server log says why.`
    );
  }
  return parts.join(' ');
}

export default function OrphanedFilesPanel() {
  const [report, setReport] = useState<OrphanedFilesReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  const check = async () => {
    setChecking(true);
    setError('');
    setResult('');
    try {
      setReport(await api.listOrphanedFiles());
    } catch (err: unknown) {
      setError(apiErrorMessage(err) ?? 'Failed to check the uploads folder.');
    } finally {
      setChecking(false);
    }
  };

  const remove = async () => {
    if (!report) return;
    setDeleting(true);
    setError('');
    try {
      const outcome = await api.deleteOrphanedFiles(report.files.map((f) => f.path));
      // Deleted, or no longer leftover files: either way not listed any more.
      const gone = new Set([...outcome.deleted, ...outcome.skipped]);
      const removed = report.files.filter((f) => gone.has(f.path));
      setReport({
        ...report,
        files: report.files.filter((f) => !gone.has(f.path)),
        total: report.total - removed.length,
        totalBytes: report.totalBytes - removed.reduce((sum, f) => sum + f.size, 0),
      });
      setResult(deletionSummary(outcome));
    } catch (err: unknown) {
      setError(apiErrorMessage(err) ?? 'Failed to delete the files.');
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };

  const listed = report?.files.length ?? 0;

  return (
    <RowGroup
      title="Leftover files"
      icon={Trash2}
      headAs="h2"
      count={report?.total || undefined}
      note="Files in the uploads folder that no asset names, such as a file that could not be removed when its asset was deleted, or one a restored backup brought back. Nothing in Mistwarden uses them. Checking only lists them. Nothing is deleted until you confirm."
    >
      {error && <p role="alert" className="text-sm text-danger-ink">{error}</p>}
      {result && <p role="status" className="mb-3 text-sm text-success-ink">{result}</p>}
      {report?.total === 0 && <p className="mb-3 text-sm text-ink-muted">No leftover files. Every file in the uploads folder belongs to an asset.</p>}
      {listed > 0 && (
        <div className="max-h-96 overflow-auto">
          {report!.files.map((f) => (
            <Row
              key={f.path}
              title={<span className="break-all">{f.path}</span>}
              line={facts(formatFileSize(f.size), `Last changed ${formatDate(f.modifiedAt)}`)}
            />
          ))}
        </div>
      )}
      {report && report.total > 0 && (
        <p className="mt-3 text-sm text-ink-muted">
          {plural(report.total, 'leftover file', 'leftover files')}, {formatFileSize(report.totalBytes)} in all.
          {report.total > listed && ` The first ${listed.toLocaleString()} are listed; delete them, then check again for the rest.`}
        </p>
      )}
      <Button onClick={() => void check()} disabled={checking || deleting} loading={checking} variant="soft" icon={Search} className={cn('h-11 w-full', listed > 0 ? 'mt-3' : 'mt-1')}>
        {report ? 'Check again' : 'Check for leftover files'}
      </Button>
      {listed > 0 && (
        <Button onClick={() => setConfirming(true)} disabled={checking || deleting} variant="soft" icon={Trash2} className="mt-2 h-11 w-full text-danger-ink">
          {`Delete ${plural(listed, 'file', 'files')}`}
        </Button>
      )}
      {!!report?.recent && (
        <p className="mt-3 text-sm text-ink-muted">
          {report.recent.toLocaleString()} more changed in the last {report.minimumAgeMinutes} minutes and{' '}
          {report.recent === 1 ? 'is' : 'are'} not listed, since an upload may still be finishing. Check again later.
        </p>
      )}

      <ConfirmDialog
        isOpen={confirming}
        title="Delete leftover files"
        icon={Trash2}
        message={`Delete the ${plural(listed, 'listed file', 'listed files')} from the server? No asset names them, so nothing in Mistwarden uses them, but a deleted file cannot be brought back without a backup of the uploads folder. Each file is checked again first, and kept if an asset names it by then.`}
        confirmLabel="Delete files"
        variant="danger"
        isLoading={deleting}
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </RowGroup>
  );
}
