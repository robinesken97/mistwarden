// ============================================
// Character Print Page (/characters/:id/print)
// A 5E character's sheet, spellbook or both as paper; the browser's own
// print dialog saves it as a PDF (on an iPad: Share, Print, then share the
// preview again). Anyone the server lets read the character may print it.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Ellipsis, FileText, Loader2, Printer } from 'lucide-react';
import characterService from '@/services/character.service';
import type { Character } from '@/types';
import { GameSystem } from '@/types';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import Button, { SOFT_LINK } from '@/components/ui/Button';
import { MORE_BUTTON } from '@/components/ui/menu';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { TABLE_CARD } from '@/constants/layout';
import { sheetClassLevels } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { FieldLabel, OnOff } from '@/components/ui/SettingsBlocks';
import { Hint } from '@/components/ui/Block';
import { useQuery } from '@tanstack/react-query';
import campaignService from '@/services/campaign.service';
import { BlankSheet } from '@/components/character-sheets/fifth-edition/print/BlankSheet';
import { PrintSheet } from '@/components/character-sheets/fifth-edition/print/PrintSheet';
import { PrintSpellbook, usePrintSpells } from '@/components/character-sheets/fifth-edition/print/PrintSpellbook';
import { PAPERS, paperZoom, defaultPaper, type PaperSize } from '@/utils/printSpells';
import { useItemTexts, useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { DerivedAttack } from '@/utils/rules/effects';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import { useOriginTexts, usePointerTexts } from '@/components/character-sheets/fifth-edition/components/FeaturePointer';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { toldBySpellcasting } from '@/utils/printFeatures';
import { useServerConfigQuery } from '@/hooks/queries';
import { api } from '@/services/api';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import '@/styles/print.css';

/** Two parts of one line, set apart by a short vertical hairline as tall as the capitals; a screen reader hears a comma. */
const Sep = () => (<><span className="sr-only">, </span><span aria-hidden="true" className="mx-2 inline-block h-[1cap] w-px bg-hairline" /></>);

type Part = 'sheet' | 'spells' | 'both' | 'blank';
const PARTS = [['sheet', 'Sheet'], ['spells', 'Spellbook'], ['both', 'Both'], ['blank', 'Blank']] as const;
const SIZES = [['a4', 'A4'], ['letter', 'Letter']] as const;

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
      .catch((err: unknown) => { if (!cancelled) setError(errorMessage(err) || 'Failed to load character.'); });
    return () => { cancelled = true; };
  }, [id]);

  if (error) return <Notice>{error}</Notice>;
  if (!character) {
    return (
      <Notice><Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> <span>Loading character.</span></Notice>
    );
  }
  if (character.gameSystem !== GameSystem.FIFTH_EDITION) return <Notice>Printing is available for 5E characters.</Notice>;
  return <PrintView character={character} />;
}

/** What stands in place of the board: loading, no 5E sheet, nothing to load. */
function Notice({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" className="min-h-page flex items-center justify-center bg-canvas p-4 text-ink">
      <div role="status" className={cn(TABLE_CARD, 'flex items-center gap-2 p-4 text-sm text-ink-secondary')}>{children}</div>
    </main>
  );
}

/** A switch of the toolbar: label over the switch with its hint beside it, on a phone the hint under the label and the switch at the right. */
function PrintSwitch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 md:grid-cols-[auto_auto] md:gap-x-2 md:gap-y-3">
      <FieldLabel as="div" className="md:col-span-2">{label}</FieldLabel>
      <div className="col-start-2 row-span-2 row-start-1 flex h-10 items-center pointer-coarse:h-12 md:col-start-1 md:row-span-1 md:row-start-2">
        <OnOff label={label} checked={checked} onChange={onChange} />
      </div>
      <Hint className="col-start-1 row-start-2 whitespace-nowrap max-md:whitespace-normal md:col-start-2">{hint}</Hint>
    </div>
  );
}

function PrintView({ character }: { character: Character }) {
  const [params, setParams] = useSearchParams();
  const part = pick<Part>(params.get('show'), PARTS, 'sheet');
  const art = params.get('art') !== 'off';
  const write = params.get('room') !== 'off';
  const size = pick<PaperSize>(params.get('paper'), SIZES, defaultPaper());
  const measures = PAPERS[size];
  const { spells, ready: spellsReady } = usePrintSpells(character);
  // The worked-out attacks, with the weapons' library items as the sheet reads them: printed and filled into the form as the Actions list shows them.
  const data = character.data as FifthEditionCharacterData;
  const { linked, loading: itemsLoading } = useLinkedItems(character.campaignId ?? null, data.inventory ?? []);
  const { texts: itemTexts, loading: itemTextsLoading } = useItemTexts(character.campaignId ?? null, linked);
  const derived = sheetDerivedAttacks(data, linked);
  // A feature an imported book gave stands on the sheet as a pointer: paper takes its text from the library, as the sheet does.
  const { found: texts, loading: textsLoading } = usePointerTexts(character.campaignId ?? null, collectSheetFeatures(data));
  // The rules' own Spellcasting text is left to the Spellcasting block; one the player wrote over it is printed.
  // An entry that records no origin is known by its name and the sheet's one class.
  const lone = data.classes?.length === 1 ? data.classes[0]!.name : undefined;
  const { texts: rulesTexts, loading: rulesLoading } = useOriginTexts(character.campaignId ?? null, collectSheetFeatures(data).map((f) => (f.origin || !lone ? f : { ...f, origin: { kind: 'class' as const, owner: lone } })), (name) => toldBySpellcasting(data, name));
  // The table's own grapple rule; a campaign that cannot be read prints the 2014 one.
  const { data: campaign, isLoading: campaignLoading } = useQuery({ queryKey: ['print-campaign', character.campaignId], queryFn: () => campaignService.getCampaign(character.campaignId!), enabled: !!character.campaignId, retry: false });
  // The blank sheet prints nothing of the character: only the table's grapple rule.
  const ready = part === 'blank' ? !campaignLoading : spellsReady && !itemsLoading && !itemTextsLoading && !textsLoading && !rulesLoading && !campaignLoading;
  const set = (key: string, value: string) => setParams((p) => { p.set(key, value); return p; }, { replace: true });
  const formAvailable = useServerConfigQuery().data?.sheetForm?.available === true;

  useEffect(() => {
    const before = document.title;
    document.title = part === 'blank' ? 'Blank sheet' : `${character.name} – ${part === 'sheet' ? 'Sheet' : part === 'spells' ? 'Spellbook' : 'Sheet and spellbook'}`;
    return () => { document.title = before; };
  }, [character.name, part]);

  const form = useFormPdf(character, derived);
  const preview = useRef<HTMLDivElement>(null);
  const paper = useScrollMore<HTMLDivElement>(preview, 'y');
  // A phone shows the whole page smaller, never cut off: the preview's room, less its 16 px on each side.
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const box = preview.current;
    if (!box) return;
    const measure = () => setRoom(box.clientWidth - 32);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const classes = sheetClassLevels(data).map((c) => `${c.name} ${c.level}`).join(' / ');

  // One board: what to print on top, the paper under it, which alone scrolls from a tablet up.
  // In print the board's boxes are gone (print:contents), so nothing clips a page.
  return (
    <main id="main-content" data-page-frame="" data-print-page="" className="flex min-h-0 flex-1 flex-col bg-canvas p-2 text-ink max-md:overflow-y-auto max-md:p-0 print:contents">
      <div className={cn(TABLE_CARD, 'mx-auto flex w-full max-w-[65rem] flex-col md:min-h-0 md:flex-1 md:overflow-hidden max-md:rounded-none max-md:border-0 max-md:shadow-none print:contents')}>
        <div data-print-hide>
          <PanelHeader
            page
            icon={Printer}
            title="Print"
            subtitle={<>{character.name}{classes && <><Sep />{classes}</>}</>}
            actions={formAvailable && (
              <ScenesMenu
                label="More"
                title="More."
                asPanel
                buttonClassName={MORE_BUTTON}
                items={[{ kind: 'command', id: 'form', label: 'Form PDF', icon: FileText, note: 'The server\'s fillable sheet form, filled with this character.', busy: { active: form.busy, label: 'Filling' }, run: form.fill }]}
              >
                <Ellipsis className="size-5" aria-hidden="true" />
              </ScenesMenu>
            )}
          />
          <div className="flex flex-col gap-6 px-4 pt-4 md:flex-row md:flex-wrap md:items-end md:gap-x-4">
            <div className="md:w-96">
              <ChoiceSegments className="fields-mid" label="Print" value={part} options={PARTS} onChange={(v) => set('show', v)} />
            </div>
            <div className="md:w-40">
              <ChoiceSegments className="fields-mid" label="Paper" value={size} options={SIZES} onChange={(v) => set('paper', v)} />
            </div>
            <PrintSwitch label="Artwork" hint="Scene and frame." checked={art} onChange={(on) => set('art', on ? 'on' : 'off')} />
            {(part === 'sheet' || part === 'both') && <PrintSwitch label="Room to write" hint="Empty rows." checked={write} onChange={(on) => set('room', on ? 'on' : 'off')} />}
            <Button type="button" variant="soft-accent" icon={Printer} onClick={() => window.print()} disabled={!ready} className="md:ml-auto">
              {ready ? 'Print' : 'Loading'}
            </Button>
          </div>
          <p className="mt-3 px-4 text-sm leading-5 text-ink-secondary">
            Choose “Save as PDF” as the printer. On an iPad: Share, then Print. In the print preview, Share again to save the PDF.
          </p>
          {form.url && (
            <div className="flex flex-wrap gap-2 px-4 pt-4">
              <a href={form.url} target="_blank" rel="noopener" className={SOFT_LINK}>Open the filled form</a>
              <a href={form.url} download={form.fileName} className={SOFT_LINK}>Download</a>
            </div>
          )}
          {form.error && <p role="alert" className="mx-4 mt-4 rounded-xl border border-hairline p-4 text-sm text-danger-ink">{form.error}</p>}
        </div>
        <div ref={paper.ref} className={cn('mt-4 bg-surface-dark p-4 md:min-h-0 md:flex-1 md:overflow-y-auto print:contents', scrollFade(paper.more, { axis: 'y' }))}>
          {/* The paper's size and the white round it: a @page rule takes no class or variable. */}
          <style>{`@page { size: ${size === 'a4' ? 'A4' : 'letter'}; margin: ${measures.margin}; }`}</style>
          <div
            className="print-root"
            data-art={art || undefined}
            style={{ '--pp-sheet': `${measures.sheet}mm`, '--pp-margin': measures.margin, '--pp-width': `${measures.width}mm`, '--pp-height': `${measures.height}mm`, '--pp-zoom': paperZoom(room, measures.sheet) } as React.CSSProperties}
          >
            {/* With both, the spells flow on in the sheet's pages. */}
            {part === 'blank' && <BlankSheet art={art} paper={size} grappleSave={campaign?.rules?.grapple === '2024-save'} />}
            {(part === 'sheet' || part === 'both') && <PrintSheet character={character} grappleSave={campaign?.rules?.grapple === '2024-save'} derived={derived} linked={linked} texts={texts} rulesTexts={rulesTexts} itemTexts={itemTexts} art={art} paper={size} spells={part === 'both' ? spells : undefined} write={write} />}
            {part === 'spells' && <PrintSpellbook character={character} spells={spells} art={art} paper={size} />}
          </div>
        </div>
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
function useFormPdf(character: Character, derived: DerivedAttack[]) {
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

  return { ...state, fileName, fill: () => void fill() };
}
