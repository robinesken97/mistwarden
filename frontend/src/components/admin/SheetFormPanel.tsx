// Added for Mistwarden on 2026-12-06.
/**
 * Admin settings: the instance's sheet form PDF, a fillable 5E character
 * sheet form a 5E sheet's print view fills with the character. One per
 * instance; uploading replaces it. The server checks the file is a PDF with
 * form fields; this panel then says how many of its fields Mistwarden fills,
 * so a form with other field names shows it fills in part.
 */
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Trash2, Upload } from 'lucide-react';
import { api } from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import { apiErrorMessage } from '@/utils/errors';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { Row, RowGroup } from '@/components/ui/Row';

type State =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'present'; matched: number; total: number }
  | { kind: 'unreadable' };

async function readState(): Promise<State> {
  try {
    // Asked first, as the form itself answers 404 where there is none.
    if ((await api.getServerConfig()).sheetForm?.available === false) return { kind: 'none' };
    const bytes = await api.getSheetForm();
    const { countMatchedFields } = await import('@/utils/sheetForm/fillSheetForm');
    return { kind: 'present', ...(await countMatchedFields(bytes)) };
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status;
    return status === 404 ? { kind: 'none' } : { kind: 'unreadable' };
  }
}

export default function SheetFormPanel() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    void readState().then((s) => { if (!cancelled) setState(s); });
    return () => { cancelled = true; };
  }, []);

  const changed = async () => {
    setState(await readState());
    void queryClient.invalidateQueries({ queryKey: queryKeys.serverConfig });
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const { fieldCount } = await api.uploadSheetForm(file);
      setMessage({ error: false, text: `Uploaded: a form with ${fieldCount} fields.` });
      await changed();
    } catch (error) {
      setMessage({ error: true, text: apiErrorMessage(error) ?? 'The form could not be uploaded.' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setAsking(false);
    setBusy(true);
    setMessage(null);
    try {
      await api.deleteSheetForm();
      setMessage({ error: false, text: 'Removed. Print / PDF offers the print view only.' });
      await changed();
    } catch (error) {
      setMessage({ error: true, text: apiErrorMessage(error) ?? 'The form could not be removed.' });
    } finally {
      setBusy(false);
    }
  };

  const uploaded = state.kind === 'present' || state.kind === 'unreadable';
  const words = state.kind === 'present' ? `Mistwarden fills ${state.matched} of its ${state.total} fields.`
    : state.kind === 'unreadable' ? 'It could not be read here.' : undefined;

  return (
    <RowGroup title="Sheet form PDF" icon={FileText} headAs="h2" note={<>A fillable 5E character sheet form (a PDF with form fields). When one is uploaded, a 5E character's print view offers <strong>Form PDF</strong>: the form filled with the character. One per server, a new upload replaces it.</>}>
      <Row aria-live="polite" title={state.kind === 'loading' ? 'Checking the form' : uploaded ? 'A form is uploaded' : 'No form uploaded'} line={words} />
      {message && <p className={`mt-3 text-sm ${message.error ? 'text-danger-ink' : 'text-success-ink'}`} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        aria-label="Sheet form PDF file"
        className="hidden"
        onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }}
      />
      <Button variant="soft" icon={Upload} className="mt-3 h-11 w-full" loading={busy} disabled={busy || state.kind === 'loading'} onClick={() => input.current?.click()}>
        {uploaded ? 'Replace form' : 'Upload form'}
      </Button>
      {uploaded && (
        <Button variant="soft" icon={Trash2} className="mt-2 h-11 w-full text-danger-ink!" disabled={busy} onClick={() => setAsking(true)}>Remove</Button>
      )}
      <ConfirmDialog
        isOpen={asking}
        title="Remove the form?"
        icon={Trash2}
        subtitle="Sheet form PDF"
        message="Print / PDF then offers the print view only. The file is deleted for good."
        confirmLabel="Remove"
        onConfirm={() => void remove()}
        onCancel={() => setAsking(false)}
      />
    </RowGroup>
  );
}
