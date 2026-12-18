// Added for Mistwarden on 2026-12-06.
/**
 * Admin settings: the instance's sheet form PDF, a fillable 5E character
 * sheet form a 5E sheet's print view fills with the character. One per
 * instance; uploading replaces it. The server checks the file is a PDF with
 * form fields; this panel then says how many of its fields Mistwarden fills,
 * so a form with other field names shows it fills in part.
 */
import { useEffect, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { api } from '@/services/api';
import { queryKeys } from '@/hooks/queries';
import { apiErrorMessage } from '@/utils/errors';
import Button from '@/components/ui/Button';

type State =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'present'; matched: number; total: number }
  | { kind: 'unreadable' };

async function readState(): Promise<State> {
  try {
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
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const inputId = useId();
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

  return (
    <section className="space-y-3" aria-labelledby={`${inputId}-title`}>
      <h3 id={`${inputId}-title`} className="flex items-center gap-2 font-body text-base font-semibold leading-6 text-ink">
        <FileText className="w-4 h-4 text-accent-ink" aria-hidden="true" />
        Sheet form PDF
      </h3>
      <p className="text-sm text-ink-secondary">
        A fillable 5E character sheet form (a PDF with form fields). When one is uploaded, a 5E character's print view
        offers <strong>Form PDF</strong>: the form filled with the character. One per server; a new upload replaces it.
      </p>
      <p className="text-sm text-ink" aria-live="polite">
        {state.kind === 'loading' && <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Checking…</span>}
        {state.kind === 'none' && 'No form uploaded.'}
        {state.kind === 'unreadable' && 'A form is uploaded, but it could not be read here.'}
        {state.kind === 'present' && `A form is uploaded: Mistwarden fills ${state.matched} of its ${state.total} fields.`}
      </p>
      {message && <p className={`text-sm ${message.error ? 'text-danger-ink' : 'text-success-ink'}`} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      <div className="flex flex-wrap gap-2">
        <label htmlFor={inputId} className={`btn-primary inline-flex min-h-11 cursor-pointer items-center gap-2 focus-within:outline-2 focus-within:outline-brand ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          <Upload className="w-4 h-4" aria-hidden="true" />
          {state.kind === 'present' || state.kind === 'unreadable' ? 'Replace form…' : 'Upload form…'}
          <input
            id={inputId}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            disabled={busy}
            onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }}
          />
        </label>
        {(state.kind === 'present' || state.kind === 'unreadable') && (
          <Button type="button" variant="secondary" icon={Trash2} onClick={() => void remove()} disabled={busy} className="min-h-11">
            Remove
          </Button>
        )}
      </div>
    </section>
  );
}
