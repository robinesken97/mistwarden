// ============================================
// Character Print Page (/characters/:id/print)
// A 5E character's sheet, spellbook or both as paper; the browser's own
// print dialog saves it as a PDF (on an iPad: Share, Print, then share the
// preview again). Anyone the server lets read the character may print it.
// ============================================

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Loader2, Printer } from 'lucide-react';
import characterService from '@/services/character.service';
import type { Character } from '@/types';
import { GameSystem } from '@/types';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { PrintSheet } from '@/components/character-sheets/fifth-edition/print/PrintSheet';
import { PrintSpellbook, usePrintSpells, type SpellbookLayout } from '@/components/character-sheets/fifth-edition/print/PrintSpellbook';
import { errorMessage } from '@/utils/errors';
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
  const { spells, ready } = usePrintSpells(character);
  const set = (key: string, value: string) => setParams((p) => { p.set(key, value); return p; }, { replace: true });

  useEffect(() => {
    const before = document.title;
    document.title = `${character.name} – ${part === 'sheet' ? 'Sheet' : part === 'spells' ? 'Spellbook' : 'Sheet and spellbook'}`;
    return () => { document.title = before; };
  }, [character.name, part]);

  return (
    <main id="main-content" className="min-h-page px-3 py-4 sm:px-6">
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
          <Button type="button" onClick={() => window.print()} disabled={!ready} className="min-h-11">
            <Printer className="w-4 h-4" aria-hidden="true" />
            {ready ? 'Print / Save as PDF' : 'Loading spells…'}
          </Button>
        </div>
        <p className="mt-2 text-xs text-ink-secondary">
          Choose “Save as PDF” as the printer. On an iPad: Share, then Print; in the print preview, Share again to save the PDF.
        </p>
      </div>
      <div className="print-root">
        {part !== 'spells' && <PrintSheet character={character} />}
        {part !== 'sheet' && <PrintSpellbook character={character} spells={spells} layout={layout} />}
      </div>
    </main>
  );
}
