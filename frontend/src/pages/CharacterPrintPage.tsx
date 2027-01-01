// ============================================
// Character Print Page (/characters/:id/print)
// A 5E character's sheet, spellbook or both as paper; the browser's own
// print dialog saves it as a PDF (on an iPad: Share, Print, then share the
// preview again). Anyone the server lets read the character may print it.
// ============================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ChevronDown, Ellipsis, FileText, Loader2, Printer } from 'lucide-react';
import characterService from '@/services/character.service';
import type { Character } from '@/types';
import { GameSystem } from '@/types';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import Button, { SOFT_LINK } from '@/components/ui/Button';
import { MORE_BUTTON } from '@/components/ui/menu';
import { PanelHeader } from '@/components/ui/PanelHeader';
import { Row, RowGroup } from '@/components/ui/Row';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { isAppleTouch } from '@/components/campaign/map/mapPictureLevel';
import { TABLE_CARD } from '@/constants/layout';
import { sheetClassLevels } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { OnOff, SEG, SettingsRow } from '@/components/ui/SettingsBlocks';
import { Hint } from '@/components/ui/Block';
import { useQuery } from '@tanstack/react-query';
import { EditionContext } from '@/hooks/useOriginWords';
import campaignService from '@/services/campaign.service';
import { BlankSheet } from '@/components/character-sheets/fifth-edition/print/BlankSheet';
import { PrintSheet } from '@/components/character-sheets/fifth-edition/print/PrintSheet';
import { PrintSpellbook, usePrintSpells } from '@/components/character-sheets/fifth-edition/print/PrintSpellbook';
import { PAPERS, pageInView, paperZoom, typeLift, defaultPaper, type PaperSize } from '@/utils/printSpells';
import { SheetCharacterContext } from '@/hooks/useHeldEntries';
import { InstanceLibraryContext, useItemTexts, useLinkedItems } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import type { DerivedAttack } from '@/utils/rules/effects';
import { apiErrorMessage, errorMessage } from '@/utils/errors';
import { paperText, useOriginTexts, usePointerTexts, type Found } from '@/components/character-sheets/fifth-edition/components/FeaturePointer';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { toldBySpellcasting } from '@/utils/printFeatures';
import { useCampaignItemsQuery, useServerConfigQuery } from '@/hooks/queries';
import { api } from '@/services/api';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems';
import '@/styles/print.css';

/** Parts set apart by short hairlines; one that does not fit wraps whole and no hairline starts a line (index.css). */
const Parts = ({ parts }: { parts: readonly string[] }) => (
  <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{i > 0 && <span className="sr-only">, </span>}{part}</span>)}</span>
);

type Part = 'sheet' | 'spells' | 'both' | 'blank';
const PARTS = [['sheet', 'Sheet'], ['spells', 'Spellbook'], ['both', 'Both'], ['blank', 'Blank']] as const;
const SIZES = [['a4', 'A4'], ['letter', 'Letter']] as const;
const NOTES = [['0', '0'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] as const;

/** Below this the column stands over the paper, with the settings folded away; a phone on its side is too low for that. */
// A phone held sideways: the column too, but wider, with its head on one line.
const LOW = '(orientation: landscape) and (max-height: 499.98px)';
const WIDE = `(min-width: 900px), ${LOW}`;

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
  // As on the play page: a sheet in no campaign reads the instance's library, or its book features would print as "See Halfling in the character options.".
  return <InstanceLibraryContext.Provider value={!character.campaignId}><SheetCharacterContext.Provider value={character.id}><PrintView character={character} /></SheetCharacterContext.Provider></InstanceLibraryContext.Provider>;
}

/** What stands in place of the board: loading, no 5E sheet, nothing to load. */
function Notice({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" className="min-h-page flex items-center justify-center bg-canvas p-4 text-ink">
      <div role="status" className={cn(TABLE_CARD, 'flex items-center gap-2 p-4 text-sm text-ink-secondary')}>{children}</div>
    </main>
  );
}

/** The character with the library's kind, price and weight on what was typed or built by its plain name ("Quarterstaff"): links nothing, for the paper alone. */
function usePricedByName(character: Character): { character: Character; loading: boolean } {
  const data = character.data as FifthEditionCharacterData;
  const bare = (row: FifthEditionInventoryItem) => !!row.name && !row.libraryItemId && !row.libraryAppliedId && !(row.value && row.weight);
  const { data: items, isLoading } = useCampaignItemsQuery(character.campaignId ?? null, !!data.inventory?.some(bare));
  if (!items || !data.inventory) return { character, loading: isLoading };
  // A magic item is never told by its name alone.
  const plain = new Map(items.filter((item) => !item.rarity && !item.requiresAttunement).map((item) => [item.name.toLowerCase(), item]));
  const inventory = data.inventory.map((row) => {
    const item = bare(row) ? plain.get(row.name.trim().toLowerCase()) : undefined;
    return item ? { ...row, kind: row.kind ?? item.kind, value: row.value || (item.costCp ?? 0) / 100, weight: row.weight || (item.weightLb ?? undefined) } : row;
  });
  return { character: { ...character, data: { ...data, inventory } } as Character, loading: false };
}

function PrintView({ character }: { character: Character }) {
  const [params, setParams] = useSearchParams();
  const art = params.get('art') !== 'off';
  const write = params.get('room') !== 'off';
  const size = pick<PaperSize>(params.get('paper'), SIZES, defaultPaper());
  const measures = PAPERS[size];
  const { spells, ready: spellsReady } = usePrintSpells(character);
  // Everything the table needs is on the paper unless one asks for less: a caster's spells come with the sheet.
  const part = pick<Part>(params.get('show'), PARTS, spells.length > 0 ? 'both' : 'sheet');
  // One page for notes with the room to write, unless a number was chosen.
  const notes = Number(pick(params.get('notes'), NOTES, part === 'blank' || write ? '1' : '0'));
  // The worked-out attacks, with the weapons' library items as the sheet reads them: printed and filled into the form as the Actions list shows them.
  const data = character.data as FifthEditionCharacterData;
  const { linked, loading: itemsLoading } = useLinkedItems(character.campaignId ?? null, data.inventory ?? []);
  const { character: priced, loading: pricesLoading } = usePricedByName(character);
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
  const ready = part === 'blank' ? !campaignLoading : spellsReady && !itemsLoading && !pricesLoading && !itemTextsLoading && !textsLoading && !rulesLoading && !campaignLoading;
  const set = (key: string, value: string) => setParams((p) => { p.set(key, value); return p; }, { replace: true });
  const formAvailable = useServerConfigQuery().data?.sheetForm?.available === true;

  useEffect(() => {
    const before = document.title;
    document.title = part === 'blank' ? 'Blank sheet' : `${character.name} – ${part === 'sheet' ? 'Sheet' : part === 'spells' ? 'Spellbook' : 'Sheet and spellbook'}`;
    return () => { document.title = before; };
  }, [character.name, part]);

  const form = useFormPdf(character, derived, texts);
  const preview = useRef<HTMLDivElement>(null);
  const wide = useMediaQuery(WIDE);
  const low = useMediaQuery(LOW);
  // From 1920 px the app grows by its root size (rules §7), and the paper with it; below that real size is the most.
  const large = useMediaQuery('(min-width: 1920px)');
  const settings = useScrollMore<HTMLDivElement>(undefined, 'y');
  const [open, setOpen] = useState(false);
  // A narrow screen shows the whole page smaller, never cut off: the preview's room, less its 16 px on each side.
  const [room, setRoom] = useState(0);
  const [lift, setLift] = useState(1);
  const [at, setAt] = useState({ page: 1, of: 0 });
  const track = useCallback(() => {
    const box = preview.current;
    if (!box) return;
    const { top } = box.getBoundingClientRect();
    const tops = [...box.querySelectorAll('.print-page')].map((page) => page.getBoundingClientRect().top);
    const page = pageInView(tops, top + box.clientHeight / 2, box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 1);
    setAt((old) => (old.page === page && old.of === tops.length ? old : { page, of: tops.length }));
  }, []);
  useEffect(() => {
    const box = preview.current;
    if (!box) return;
    const measure = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(box);
      setRoom(box.clientWidth - (parseFloat(paddingLeft) || 0) - (parseFloat(paddingRight) || 0));
      // The window's page zoom changes the box's width as well.
      setLift(typeLift(box));
      track();
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // The pages come and go as the texts load and the choice changes.
    observer.observe(box.querySelector('.print-root')!);
    return () => observer.disconnect();
  }, [track]);
  const classLevels = sheetClassLevels(data);
  const classes = classLevels.map((c) => `${c.name} ${c.level}`).join(' / ');

  const sheetShown = part === 'sheet' || part === 'both';
  const chosen = [PARTS.find(([v]) => v === part)![1], SIZES.find(([v]) => v === size)![1], ...(art ? ['Artwork'] : []), ...(sheetShown && write ? ['Room to write'] : []), ...(part !== 'spells' && notes > 0 ? [`${notes} notes ${notes === 1 ? 'page' : 'pages'}`] : [])];

  // A column with what to print beside the paper, which alone scrolls; on a narrow screen the column stands over it.
  // In print the column is gone and the boxes round the paper are too (print:contents), so nothing clips a page.
  return (
    <main id="main-content" data-page-frame="" data-print-page="" className={cn('flex min-h-0 flex-1 flex-col bg-canvas text-ink md:gap-2 md:p-2 print:contents', wide && 'flex-row gap-2 p-2')}>
      <div data-print-hide className={cn(TABLE_CARD, 'flex min-h-0 shrink-0 flex-col overflow-hidden', wide ? (low ? 'w-[min(25rem,50%)]' : 'w-72') : 'max-h-[85%] max-md:rounded-none max-md:border-x-0 max-md:border-t-0 max-md:shadow-none')}>
        <PanelHeader
          page
          icon={Printer}
          title="Print"
          className={low ? '[&>div:has(h1)]:flex-row [&>div:has(h1)]:items-center [&>div:has(h1)]:justify-start [&>div:has(h1)]:gap-2 [&_p]:min-w-0 [&_p]:border-l [&_p]:border-hairline [&_p]:pl-2' : undefined}
          // From four classes on the level alone: the paper beside it names them all. The page in view stands here too:
          // over the paper it would cover what it counts.
          subtitle={
            <span className="parts-line block">
              <Parts parts={[character.name, low ? '' : classLevels.length > 3 ? `Level ${classLevels.reduce((sum, c) => sum + c.level, 0)}` : classes, at.of > 1 ? `Page ${at.page} of ${at.of}` : ''].filter(Boolean)} />
            </span>
          }
          actions={formAvailable && (
            <ScenesMenu
              label="More"
              title="More."
              asPanel
              buttonClassName={MORE_BUTTON}
              items={[{ kind: 'command', id: 'form', label: 'Form PDF', icon: FileText, note: 'The server\'s fillable sheet form, filled with this character.', busy: { active: form.busy || textsLoading, label: form.busy ? 'Filling' : 'Loading' }, run: form.fill }]}
            >
              <Ellipsis className="size-5" aria-hidden="true" />
            </ScenesMenu>
          )}
        />
        {!wide && (
          <Row
            as="button"
            aria-expanded={open}
            aria-controls="print-settings"
            onClick={() => setOpen(!open)}
            title="Settings"
            line={<Parts parts={chosen} />}
            trailing={<ChevronDown aria-hidden="true" className={cn('size-5 text-ink-muted transition-transform', open && 'rotate-180')} />}
            // 24 px of ink from the head's line to the first row (rules §3): the row brings 12.
            className="mt-3 shrink-0 px-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          />
        )}
        <div ref={settings.ref} id="print-settings" className={cn('min-h-0 flex-1 overflow-y-auto px-4 pb-3', scrollFade(settings.more, { axis: 'y' }), !wide && 'border-t border-hairline', !wide && !open && 'hidden')}>
          <RowGroup title="What to print">
            <ChoiceSegments hideLabel label="Print" value={part} options={PARTS} onChange={(v) => set('show', v)} className={cn(SEG, wide && !low && '[&_[role=radiogroup]]:grid-flow-row [&_[role=radiogroup]]:grid-cols-2')} />
          </RowGroup>
          <RowGroup title="Paper">
            <ChoiceSegments hideLabel label="Paper" value={size} options={SIZES} onChange={(v) => set('paper', v)} className={SEG} />
          </RowGroup>
          <RowGroup title="Options">
            <SettingsRow label="Artwork" hint="Scene and frame.">
              <OnOff label="Artwork" checked={art} onChange={(on) => set('art', on ? 'on' : 'off')} />
            </SettingsRow>
            {sheetShown && (
              <SettingsRow label="Room to write" hint="Empty rows.">
                <OnOff label="Room to write" checked={write} onChange={(on) => set('room', on ? 'on' : 'off')} />
              </SettingsRow>
            )}
          </RowGroup>
          {part !== 'spells' && (
            <RowGroup title="Notes pages">
              <ChoiceSegments hideLabel label="Notes pages" value={String(notes) as (typeof NOTES)[number][0]} options={NOTES} onChange={(v) => set('notes', v)} className={SEG} />
            </RowGroup>
          )}
          {form.url && (
            <div className="flex flex-wrap gap-2 py-3">
              <a href={form.url} target="_blank" rel="noopener" className={SOFT_LINK}>Open the filled form</a>
              <a href={form.url} download={form.fileName} className={SOFT_LINK}>Download</a>
            </div>
          )}
          {form.error && <p role="alert" className="my-3 rounded-xl border border-hairline p-4 text-sm text-danger-ink">{form.error}</p>}
        </div>
        {/* A wide card keeps its button at the right, a narrow one fills the row (rules §4). */}
        <div className={cn('flex shrink-0 flex-col gap-3 p-4', wide ? 'mt-auto' : 'md:flex-row md:items-center', !wide && (open ? 'border-t border-hairline' : 'pt-1'))}>
          <Hint className={wide ? undefined : 'md:flex-1'}>{isAppleTouch() ? 'Share, then Print. In the print preview, Share again to save the PDF.' : 'Choose “Save as PDF” as the printer.'}</Hint>
          <Button type="button" variant="soft-accent" icon={Printer} onClick={() => window.print()} disabled={!ready} className={cn('w-full', !wide && 'md:w-40')}>
            {ready ? 'Print' : 'Loading'}
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col print:contents">
        <div
          ref={preview}
          role="region"
          aria-label="Preview"
          // Reached by Tab so that the keyboard can scroll the paper (Safari gives a scrolling box no focus of its own).
          tabIndex={0}
          onScroll={track}
          // Beside the column the gaps of the frame are the paper's: none of its own.
          className={cn('relative min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand print:contents', !wide && 'px-4 max-md:pt-2')}
        >
          {/* The paper's size; the white round it is the paper's own padding (print.css), as Safari moves a page margin by the window's page zoom. */}
          <style>{`@page { size: ${size === 'a4' ? 'A4' : 'letter'}; margin: 0; }`}</style>
          <div
            className="print-root"
            data-art={art || undefined}
            style={{ '--pp-sheet': `${measures.sheet}mm`, '--pp-margin': measures.margin, '--pp-page': `${measures.page}mm`, '--pp-top': measures.margin.split(' ')[0], '--pp-width': `${measures.width}mm`, '--pp-height': `${measures.height}mm`, '--pp-lift': lift, '--pp-zoom': paperZoom(room, measures.sheet, large ? parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1 : 1) } as React.CSSProperties}
          >
            {/* With both, the spells flow on in the sheet's pages. */}
            {ready && part === 'blank' && <EditionContext.Provider value={campaign?.edition}><BlankSheet notes={notes} art={art} paper={size} grappleSave={campaign?.rules?.grapple === '2024-save'} /></EditionContext.Provider>}
            {/* Drawn once everything is read: drawn anew for every text that arrives, a full caster's pages could stop the browser. */}
            {!ready && <p role="status" className="print-paper">Loading the pages.</p>}
            {ready && sheetShown && <PrintSheet character={priced} grappleSave={campaign?.rules?.grapple === '2024-save'} derived={derived} linked={linked} texts={texts} rulesTexts={rulesTexts} itemTexts={itemTexts} art={art} paper={size} spells={part === 'both' ? spells : undefined} write={write} notes={notes} />}
            {ready && part === 'spells' && <PrintSpellbook character={character} spells={spells} art={art} paper={size} />}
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
function useFormPdf(character: Character, derived: DerivedAttack[], texts: ReadonlyArray<Found | null | undefined>) {
  const [state, setState] = useState<{ busy: boolean; url?: string; error?: string }>({ busy: false });
  useEffect(() => () => { if (state.url) URL.revokeObjectURL(state.url); }, [state.url]);
  const fileName = `${(character.name || 'character').replace(/[^\w\- ]+/g, '').trim() || 'character'} - form.pdf`;

  const fill = async () => {
    const tab = window.open('', '_blank');
    setState({ busy: true });
    try {
      const [{ fillSheetForm }, form] = await Promise.all([import('@/utils/sheetForm/fillSheetForm'), api.getSheetForm()]);
      const { bytes } = await fillSheetForm(form, character.data as FifthEditionCharacterData, derived, texts.map((t) => t && (t.short || paperText(t, ''))));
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
