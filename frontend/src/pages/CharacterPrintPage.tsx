// ============================================
// Character Print Page (/characters/:id/print)
// A 5E character's sheet, spellbook or both as paper; the browser's own
// print dialog saves it as a PDF (on an iPad: Share, Print, then share the
// preview again). Anyone the server lets read the character may print it.
// ============================================

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { FileText, Loader2, Printer } from 'lucide-react';
import characterService from '@/services/character.service';
import type { Character } from '@/types';
import { GameSystem } from '@/types';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { PrintSheet } from '@/components/character-sheets/fifth-edition/print/PrintSheet';
import { PrintSpellbook, usePrintSpells, type SpellbookLayout } from '@/components/character-sheets/fifth-edition/print/PrintSpellbook';
import { useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { DerivedAttack } from '@/utils/rules/effects';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import { useServerConfigQuery } from '@/hooks/queries';
import { api } from '@/services/api';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import '@/styles/print.css';

type Part = 'sheet' | 'spells' | 'both';
const PARTS = [['sheet', 'Sheet'], ['spells', 'Spellbook'], ['both', 'Both']] as const;
const LAYOUTS = [['cards', 'Cards'], ['list', 'List']] as const;

const pick = <T extends string>(value: string | null, options: readonly (readonly [T, string])[], fallback: T): T =>
  (options.find(([v]) => v === value)?.[0] ?? fallback);

export default function CharacterPrintPage() {
  const { id } = useParams<{ id: string }>();
  const [character, setCharacter] = useState<Character | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    characterService.getCharacter(id)
      .then((c) => { if (!cancelled) setCharacter(c); })
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err) || 'Failed to load character'); });
    return () => { cancelled = true; };
  }, [id]);

  if (error) return <Notice>{error}</Notice>;
  if (!character) {
    return (
      <Notice><Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> <span>Loading character…</span></Notice>
    );
  }
  if (character.gameSystem !== GameSystem.FIFTH_EDITION) return <Notice>Printing is available for 5E characters.</Notice>;
  return <PrintView character={character} />;
}

function Notice({ children }: { children: React.ReactNode }) {
  return <main id="main-content" className="min-h-page flex items-center justify-center gap-2 p-6 text-ink">{children}</main>;
}

function PrintView({ character }: { character: Character }) {
  const [params, setParams] = useSearchParams();
  const part = pick<Part>(params.get('show'), PARTS, 'sheet');
  const layout = pick<SpellbookLayout>(params.get('layout'), LAYOUTS, 'cards');
  const { spells, ready: spellsReady } = usePrintSpells(character);
  // The worked-out attacks, with the weapons' library items as the sheet reads them: printed and filled into the form as the Actions list shows them.
  const data = character.data as FifthEditionCharacterData;
  const { linked, loading: itemsLoading } = useLinkedItems(character.campaignId ?? null, data.inventory ?? []);
  const derived = sheetDerivedAttacks(data, linked);
  const ready = spellsReady && !itemsLoading;
  const set = (key: string, value: string) => setParams((p) => { p.set(key, value); return p; }, { replace: true });
  const formAvailable = useServerConfigQuery().data?.sheetForm?.available === true;

  useEffect(() => {
    const before = document.title;
    document.title = `${character.name} – ${part === 'sheet' ? 'Sheet' : part === 'spells' ? 'Spellbook' : 'Sheet and spellbook'}`;
    return () => { document.title = before; };
  }, [character.name, part]);

  return (
    <main id="main-content" className="min-h-page px-3 py-4 sm:px-6 print:p-0">
      <div data-print-hide className="mx-auto mb-4 max-w-[210mm] rounded-xl bg-paper p-3 text-ink shadow-lg">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <ChoiceSegments label="Print" value={part} options={PARTS} onChange={(v) => set('show', v)} />
          <ChoiceSegments
            label="Spellbook layout"
            value={layout}
            options={LAYOUTS}
            onChange={(v) => set('layout', v)}
            disabled={part === 'sheet'}
          />
          <Button type="button" icon={Printer} onClick={() => window.print()} disabled={!ready} className="min-h-11">
            {ready ? 'Print / Save as PDF' : 'Loading spells…'}
          </Button>
        </div>
        <p className="mt-2 text-xs text-ink-secondary">
          Choose “Save as PDF” as the printer. On an iPad: Share, then Print; in the print preview, Share again to save the PDF.
        </p>
        {formAvailable && <FormPdf character={character} derived={derived} />}
      </div>
      <div className="print-root">
        {part !== 'spells' && <PrintSheet character={character} derived={derived} />}
        {part !== 'sheet' && <PrintSpellbook character={character} spells={spells} layout={layout} />}
      </div>
    </main>
  );
}

/**
 * The server's sheet form PDF filled with the character, opened in a new tab
 * (an iPad's Safari ignores a download link's name, and its viewer shares and
 * saves the PDF). The tab is opened at the tap, before the form is read, as
 * Safari blocks a tab a script opens later; links stay for opening it again.
 */
function FormPdf({ character, derived }: { character: Character; derived: DerivedAttack[] }) {
  const [state, setState] = useState<{ busy: boolean; url?: string; error?: string }>({ busy: false });
  useEffect(() => () => { if (state.url) URL.revokeObjectURL(state.url); }, [state.url]);
  const fileName = `${(character.name || 'character').replace(/[^\w\- ]+/g, '').trim() || 'character'} - form.pdf`;

  const fill = async () => {
    const tab = window.open('', '_blank');
    setState({ busy: true });
    try {
      const [{ fillSheetForm }, form] = await Promise.all([import('@/utils/sheetForm/fillSheetForm'), api.getSheetForm()]);
      const { bytes } = await fillSheetForm(form, character.data as FifthEditionCharacterData, derived);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
      if (tab) tab.location.href = url;
      setState({ busy: false, url });
    } catch (error) {
      tab?.close();
      setState({ busy: false, error: apiErrorMessage(error) ?? 'The form could not be filled.' });
    }
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/10 pt-3">
      <Button type="button" variant="secondary" icon={FileText} loading={state.busy} onClick={() => void fill()} className="min-h-11">
        Form PDF
      </Button>
      <span className="text-xs text-ink-secondary">The server&apos;s fillable sheet form, filled with this character.</span>
      {state.url && (
        <span className="flex gap-3 text-sm">
          <a href={state.url} target="_blank" rel="noopener" className="touch-target inline-flex items-center text-brand-ink underline">Open the filled form</a>
          <a href={state.url} download={fileName} className="touch-target inline-flex items-center text-brand-ink underline">Download</a>
        </span>
      )}
      {state.error && <p role="alert" className="w-full text-sm text-danger-ink">{state.error}</p>}
    </div>
  );
}
