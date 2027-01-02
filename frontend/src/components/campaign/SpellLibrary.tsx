/**
 * SpellLibrary
 * Slide-over listing every spell a campaign may use: the SRD 5.1 spells an
 * administrator imported, the server's own, the server's imported from
 * Markdown and the campaign's own. Every member reads it, a player all of an
 * imported spell but its description; the GM adds, changes and deletes the
 * campaign's spells, an administrator the server's and runs the SRD and
 * Markdown imports. Where two share a
 * name both are listed with their source, and the campaign's is the one a
 * sheet's Place area uses (utils/spells.ts resolveSpellByName).
 */

import { originWords } from '@/utils/originWords';
import Markdown from '@/components/common/Markdown';
import '@/styles/note-markdown.css';
import { Fragment, memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CircleStar, Clock, Gem, Hand, Hourglass, Pencil, Ruler, Sparkles, Target, Trash2, type LucideIcon } from 'lucide-react';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import SheetRow, { type SheetDetails } from '@/components/sheet/SheetRow';
import { ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { markOf, type SpellsRow } from '@/components/sheet/tab-spells/model';
import { RowGroup } from '@/components/ui/Row';
import ScenesMenu from './ScenesMenu';
import { LIST_SCROLL, NONE, RowMore, useRowMenu } from './panelList';
import { ICON_ON_CAPS_14, VALUE_WORD } from '@/components/ui/AbilityWord';
import { useCampaign } from '@/contexts/CampaignContext';
import api from '@/services/api';
import { spellTextQuery } from '@/utils/spellTextQuery';
import { queryKeys, useCampaignSpellsQuery } from '@/hooks/queries';
import { apiErrorMessage } from '@/utils/errors';
import { AREA_ELEMENTS, AREA_LIMITS, AREA_SHAPES, type AreaElement, type AreaShape } from '@/constants/areaLimits';
import { AREA_ELEMENT_STYLES } from './map/layers/drawAreas';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import TogglePill from '@/components/ui/TogglePill';
import StateIcon from '@/components/ui/StateIcon';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { readDamageType } from '@/utils/rules/effects/res';
import { Block, Hint } from '@/components/ui/Block';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import { EditorField, EditorHead, EditorWindow } from './EditorWindow';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import { schoolIcon } from './schoolIcon';
import NoticeText from '@/components/common/NoticeText';
import { SRD_ATTRIBUTION, SRD_MODIFIED } from '@/constants/gameContentNotices';
import { areaInWords, levelInWords, spellRangeKind, spellScope, higherLevelsText, joinComponents, splitComponents, withoutHigherLevels } from '@/utils/spells';
import { dmOnlyNote, fromSources, itemSourceTitle, rangeInBrief, sortLibrary } from '@/utils/libraryRowContent';
import { FilterSelect, LibrarySortSelect, SourceFilter, useLibrarySort, useLibrarySources } from './LibraryRow';
import { LibraryScroll } from './LibraryScroll';
import { shownCommand, useShownEntry } from './useShownEntry';
import { LibraryFilterRow, LibrarySearch, LibraryStatus, OpenedRowActions } from './LibraryControls';
import type { MenuAction } from '@/components/ui/menu';
import type { SpellInput, SpellSummary } from '@/types/spells';
import { useAutofocusMark } from '@/hooks/useFocusTrap';
import { useRowsNear } from '@/hooks/useRowsNear';
import { cn } from '@/utils/cn';
import { Select } from '@/components/ui/Input';

interface SpellLibraryProps {
  isOpen: boolean;
  onClose: () => void;
}

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const SHAPE_LABELS: Record<AreaShape, string> = { sphere: 'Circle', cylinder: 'Cylinder', cone: 'Cone', line: 'Line', cube: 'Cube' };
export const ROW = 'touch-target min-h-11 w-full flex items-center gap-2 px-4 py-2 text-left hover:bg-moss-green/5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

/** The form's state: text fields as typed, numbers as text until saved. */
export interface SpellDraft {
  id: string | null;
  scope: 'campaign' | 'instance';
  name: string;
  level: string;
  school: string;
  castingTime: string;
  range: string;
  /** Without the material, which the stored line holds in parentheses (utils/spells.ts splitComponents). */
  components: string;
  material: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  description: string;
  shape: AreaShape | '';
  sizeFt: string;
  widthFt: string;
  element: AreaElement;
}

const EMPTY_DRAFT: SpellDraft = {
  id: null, scope: 'campaign', name: '', level: '0', school: '', castingTime: '', range: '', components: '', material: '', duration: '',
  concentration: false, ritual: false, description: '', shape: '', sizeFt: '20', widthFt: '5', element: 'none',
};

function draftInput(d: SpellDraft): SpellInput {
  const area = d.shape === ''
    ? null
    : { shape: d.shape, sizeFt: parseInt(d.sizeFt, 10) || 0, ...(d.shape === 'line' && { widthFt: parseInt(d.widthFt, 10) || 0 }) };
  return {
    name: d.name, level: parseInt(d.level, 10) || 0, school: d.school, castingTime: d.castingTime, range: d.range,
    components: joinComponents(d.components, d.material), duration: d.duration, concentration: d.concentration, ritual: d.ritual,
    description: d.description, area, element: d.element,
  };
}

export default function SpellLibrary({ isOpen, onClose }: SpellLibraryProps) {
  return (
    <SlideOver open={isOpen} onClose={onClose} side="left" backdropClassName="bg-black/40" className="max-w-md bg-paper-white shadow-2xl flex flex-col">
      <SpellLibraryContent />
    </SlideOver>
  );
}

/** The library while it is open: only then does it ask the server for anything. */
function SpellLibraryContent() {
  const { campaign, userRole } = useCampaign();
  const words = originWords(campaign?.edition);
  const campaignId = campaign?.id ?? null;
  const queryClient = useQueryClient();
  const spellsQuery = useCampaignSpellsQuery(campaignId);
  const status = useQuery({ queryKey: ['spell-seed-status'], queryFn: () => api.getSpellSeedStatus() });
  const isGM = userRole === 'GM';
  const isAdmin = status.data?.canSeed === true;
  // The class library's SRD import sits beside the spells', for an administrator (Mistwarden, 2026-12-06).
  const classStatus = useQuery({ queryKey: ['class-seed-status'], queryFn: () => api.getClassSeedStatus(), enabled: isAdmin });

  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('');
  /** Scopes (SpellScopeName) and imports' sources as stored; none for all. */
  const [sources, setSources] = useState<string[]>([]);
  /** 'touch', 'ranged', or '' for all (Self spells show only there). */
  const [range, setRange] = useState('');
  const [sort, pickSort] = useLibrarySort('spells');
  const [openId, setOpenId] = useState<string | null>(null);
  const toggleRow = useCallback((id: string) => setOpenId((was) => (was === id ? null : id)), []);
  const [editing, setEditing] = useState<SpellDraft | null>(null);
  const [deleting, setDeleting] = useState<SpellSummary | null>(null);
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Read again each time the library opens, so a spell the GM added reaches a player.
  useEffect(() => {
    if (campaignId) void queryClient.invalidateQueries({ queryKey: queryKeys.campaignSpells(campaignId) });
  }, [campaignId, queryClient]);

  const spells = useMemo(() => spellsQuery.data ?? [], [spellsQuery.data]);
  // Every value the columns may show, so a search leaves them where they are.
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase();
    return sortLibrary(spells.filter((s) =>
      (!wanted || s.name.toLowerCase().includes(wanted))
      && (level === '' || s.level === Number(level))
      && fromSources(s, sources)
      && (range === '' || spellRangeKind(s.range) === range)), sort, (s) => s.level);
  }, [spells, search, level, sources, range, sort]);
  const near = useRowsNear(shown.length, JSON.stringify([search, level, sources, range, sort]));
  const mayListSrd = spells.some((s) => s.source === 'srd') || (status.data?.srdCount ?? 0) > 0;

  // The search row's "+" and import: the GM's own spells, or an administrator's for the server; the imports an administrator's.
  const imports: MenuAction[] = isAdmin ? [
    { kind: 'command', id: 'srd', label: (status.data?.srdCount ?? 0) > 0 ? 'Update SRD spells' : 'Import SRD spells', icon: BookOpen, run: () => void seed(), busy: { active: busy, label: 'Importing.' } },
    { kind: 'command', id: 'srd-classes', label: (classStatus.data?.srdClasses ?? 0) > 0 ? 'Update SRD character options' : 'Import SRD character options', icon: BookOpen, run: () => void seedClasses(), busy: { active: busy, label: 'Importing.' } },
  ] : [];

  const mayEdit = (s: SpellSummary) => (spellScope(s) === 'campaign' ? isGM : spellScope(s) === 'instance' && isAdmin);
  // The menu also opens by right click, long press and key, on rows that show no "...".
  const hasMenu = (s: SpellSummary) => mayEdit(s) || (isGM && !!s.dmOnly);
  const menuSpell = menu ? spells.find((s) => s.id === menu.key && hasMenu(s)) : undefined;
  const { toggle: toggleShown } = useShownEntry(campaignId);
  const refresh = () => campaignId && queryClient.invalidateQueries({ queryKey: queryKeys.campaignSpells(campaignId) });

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await action() });
      await refresh();
    } catch (err) {
      setMessage({ ok: false, text: apiErrorMessage(err) ?? 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  const seed = () => run(async () => {
    const r = await api.seedSrdSpells();
    await queryClient.invalidateQueries({ queryKey: ['spell-seed-status'] });
    return `Imported the SRD spells: ${r.created} new, ${r.updated} brought up to date.`;
  });

  const seedClasses = () => run(async () => {
    const r = await api.seedSrdClasses();
    await queryClient.invalidateQueries({ queryKey: ['class-seed-status'] });
    return `Imported the SRD classes, ${words.many}, background and feat: ${r.created} new, ${r.updated} brought up to date.`;
  });

  // The window stays open and shows why where the server refuses (the throw).
  const save = async (draft: SpellDraft) => {
    if (!campaignId) return;
    const input = draftInput(draft);
    if (draft.scope === 'instance') {
      if (draft.id) await api.updateInstanceSpell(draft.id, input); else await api.createInstanceSpell(input);
    } else if (draft.id) await api.updateCampaignSpell(campaignId, draft.id, input);
    else await api.createCampaignSpell(campaignId, input);
    setEditing(null);
    setMessage({ ok: true, text: `Saved ${input.name}.` });
    await refresh();
  };

  const remove = (s: SpellSummary) => {
    setDeleting(null);
    void run(async () => {
      if (spellScope(s) === 'instance') await api.deleteInstanceSpell(s.id); else await api.deleteCampaignSpell(campaignId!, s.id);
      return `Deleted ${s.name}.`;
    });
  };

  async function edit(s: SpellSummary) {
    if (!campaignId) return;
    // Without its description the form would save over it with nothing.
    let full;
    try {
      full = await api.getCampaignSpell(campaignId, s.id);
    } catch (err) {
      setMessage({ ok: false, text: apiErrorMessage(err) ?? 'Could not open the spell. Try again.' });
      return;
    }
    setEditing({
      id: s.id, scope: spellScope(s) === 'instance' ? 'instance' : 'campaign', name: s.name, level: String(s.level),
      school: s.school ?? '', castingTime: s.castingTime ?? '', range: s.range ?? '', ...splitComponents(s.components),
      duration: s.duration ?? '', concentration: s.concentration, ritual: s.ritual, description: full.description ?? '',
      shape: s.area?.shape ?? '', sizeFt: String(s.area?.sizeFt ?? 20), widthFt: String(s.area?.widthFt ?? 5), element: s.element,
    });
  }

  return (
    <>
      <SlideOverHeader icon={Sparkles} title="Spell Library" />

      <LibraryStatus message={message} />

      <LibraryScroll ref={scrollRef} className={LIST_SCROLL} head={(
        <LibrarySearch
          noun="spells"
          value={search}
          onChange={setSearch}
          add={isGM || isAdmin ? { label: 'New spell', run: () => setEditing({ ...EMPTY_DRAFT, scope: isGM ? 'campaign' : 'instance' }) } : undefined}
          imports={imports}
          filters={(
            <LibraryFilterRow>
              <FilterSelect aria-label="Level" widest={['Level', 'Lv 9', 'Cantrip']} short={level === '' ? 'Level' : level === '0' ? 'Cantrip' : `Lv ${level}`} value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">All levels</option>
                {LEVELS.map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
              </FilterSelect>
              <FilterSelect aria-label="Range" widest={['Range', 'Touch', 'Ranged']} short={range === '' ? 'Range' : range === 'touch' ? 'Touch' : 'Ranged'} value={range} onChange={(e) => setRange(e.target.value)}>
                <option value="">All ranges</option>
                <option value="touch">Touch</option>
                <option value="ranged">Ranged</option>
              </FilterSelect>
              <SourceFilter campaignId={campaignId} sources={spells.map((s) => s.source)} picks={sources} onPicks={setSources} />
            </LibraryFilterRow>
          )}
        />
      )}>
        <div {...menuHandlers}>
        {spellsQuery.isLoading && <p className={NONE}>Loading spells.</p>}
        {spellsQuery.isError && <p className={cn(NONE, 'text-danger-ink')}>{apiErrorMessage(spellsQuery.error) ?? 'Could not load the spells.'}</p>}
        {spellsQuery.isSuccess && spells.length === 0 && (
          <p className={NONE}>{isAdmin ? 'No spells yet. Import the SRD spells or add one of your own.' : 'No spells yet. An administrator can import the SRD spells.'}</p>
        )}
        {spellsQuery.isSuccess && spells.length > 0 && shown.length === 0 && <p className={NONE}>No spells match.</p>}
        {shown.length > 0 && (
          <RowGroup as="div" title={search.trim() ? 'Results' : 'All spells'} count={shown.length} end={<LibrarySortSelect sort={sort} onPick={pickSort} value="Level" />}>
            {shown.slice(0, near.drawn).map((s) => (
              <SpellEntry
                key={s.id}
                campaignId={campaignId}
                spell={s}
                open={openId === s.id}
                onToggle={toggleRow}
                onMore={hasMenu(s) ? toggleMenu : undefined}
                menuOpen={menu?.key === s.id}
              />
            ))}
          </RowGroup>
        )}
        {near.drawn < shown.length && <div ref={near.end} />}
        </div>
      {mayListSrd && (
        // The credit the SRD's CC BY 4.0 licence asks for wherever its material is shown: under the list it credits.
        <div className="space-y-1 px-4 py-2 border-t border-hairline">
          <NoticeText text={SRD_ATTRIBUTION} className="text-xs text-ink-muted" />
          <NoticeText text={SRD_MODIFIED} className="text-xs text-ink-muted" />
        </div>
      )}
      </LibraryScroll>

      {menu && menuSpell && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menuSpell.name}`}
          sheetTitle={menuSpell.name}
          asPanel
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
          items={[
            ...(mayEdit(menuSpell) ? [{ kind: 'command' as const, id: 'edit', label: 'Edit', icon: Pencil, run: () => void edit(menuSpell) }] : []),
            ...(isGM ? shownCommand(menuSpell, () => void run(() => toggleShown('spells', menuSpell)), busy) : []),
            ...(mayEdit(menuSpell) ? [
              { kind: 'separator' as const, id: 'sep' },
              { kind: 'command' as const, id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger' as const, disabled: busy, run: () => setDeleting(menuSpell) },
            ] : []),
          ]}
        />
      )}
      {editing && <SpellForm initial={editing} campaignName={campaign?.name} isAdmin={isAdmin} isGM={isGM} onSave={save} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete spell"
        icon={Trash2}
        subtitle={deleting?.name}
        message={`Delete it from ${deleting && spellScope(deleting) === 'instance' ? 'every campaign on this server' : 'this campaign'}? Sheets that hold it keep their copy. This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => deleting && remove(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}

/** An opened spell's calm list, as the official entry gives it, in a row of the Library or the picker. */
export function spellFacts(spell: SpellSummary): NonNullable<SheetDetails['facts']> {
  const also = [spell.concentration && !/concentration/i.test(spell.duration ?? '') && 'Concentration', spell.ritual && 'Ritual'].filter(Boolean).join(', ');
  return [
    ...SPELL_FACTS.flatMap(([label, Icon, read]) => { const value = read(spell); return value ? [{ icon: <Icon aria-hidden="true" />, label, value }] : []; }),
    ...(also ? [{ icon: <span className="size-3.5" />, label: 'Also', value: also }] : []),
  ];
}

/** An opened row's "Source:" line. */
export function spellSourceLine(spell: SpellSummary, titles: Parameters<typeof itemSourceTitle>[1]): string {
  const source = spell.source === 'srd' ? 'SRD 5.1' : itemSourceTitle(spell, titles);
  return source === 'SRD' ? 'SRD 5.1' : source === 'Campaign' ? 'This campaign' : source;
}

/** An opened row's description and its "At Higher Levels", read from the server when the row opens. */
export function SpellText({ campaignId, spell }: { campaignId: string | null; spell: SpellSummary }) {
  const full = useQuery(spellTextQuery(campaignId, spell.id));
  const description = full.data?.description;
  const higher = description ? higherLevelsText(description) : null;
  const prose = 'prose-notes text-sm leading-5 text-ink-secondary! [&_p]:my-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0';
  return (
    <>
      {full.isLoading && <p>Loading description.</p>}
      {description && <div className={prose} data-spell-description=""><Markdown terms>{higher ? withoutHigherLevels(description) : description}</Markdown></div>}
      {higher && <><h4 className="mt-3 mb-1 font-body font-bold text-ink">At Higher Levels</h4><div className={prose}><Markdown terms>{higher}</Markdown></div></>}
      {full.data && description === null && <p>{campaignId ? 'Description available to the DM.' : 'Description available to an administrator.'}</p>}
    </>
  );
}

/** A listed spell: the sheet's row, ringed by what it does; opened it reads its description. Memoised: one press draws the rows it changes, not the list. */
const SpellEntry = memo(function SpellEntry({ campaignId, spell, open, onToggle, onMore, menuOpen }: { campaignId: string | null; spell: SpellSummary; open: boolean; onToggle: (id: string) => void; onMore?: (from: HTMLElement) => void; menuOpen: boolean }) {
  const { titles } = useLibrarySources(campaignId);
  const client = useQueryClient();
  const school = spell.school ? spell.school.charAt(0).toUpperCase() + spell.school.slice(1) : null;
  const facts: NonNullable<SheetDetails['facts']> = [
    ...spellFacts(spell),
    // The spell's map template (shape and look), the app's own setting, not a fact of the entry.
    ...(spell.area ? [{ icon: <Target aria-hidden="true" />, label: 'Map area', value: `${areaInWords(spell.area)}, ${AREA_ELEMENT_STYLES[spell.element].name}` }] : []),
  ];
  return (
    <SheetRow
      menuKey={spell.id}
      symbol={<SpellSymbol row={{ spell, linked: spell } as unknown as SpellsRow} />}
      tone={ringOf(spell)}
      mark={markOf(spell.castingTime)}
      title={spell.name}
      // Opened, the facts below say the range.
      parts={[levelInWords(spell.level), ...(school ? [school] : []), ...(open ? [] : [rangeInBrief(spell.range)])].filter(Boolean)}
      trailing={open && onMore ? <OpenedRowActions><RowMore name={spell.name} menuKey={spell.id} open={menuOpen} onPress={onMore} /></OpenedRowActions> : undefined}
      open={open}
      onToggle={() => onToggle(spell.id)}
      rowProps={{ onPointerDown: () => void client.prefetchQuery(spellTextQuery(campaignId, spell.id)) }}
      details={{
        facts,
        actions: <SpellText campaignId={campaignId} spell={spell} />,
        source: spellSourceLine(spell, titles),
        note: dmOnlyNote(spell),
      }}
    />
  );
});

/**
 * The head facts of a spell, as the official entry gives them (rules §5, Robin 16.12. "A"): the calm list, each fact with its symbol,
 * its label and its value in columns. The area is no fact of its own: it stands in the description.
 * shortcut: the symbols are lucide icons the app already uses (Clock, Ruler, Hand, Hourglass), until Robin has picked them.
 */
const SPELL_FACTS: ReadonlyArray<readonly [string, LucideIcon, (s: SpellSummary) => string | null | undefined]> = [
  ['Casting Time', Clock, (s) => s.castingTime], ['Range', Ruler, (s) => s.range], ['Components', Hand, (s) => s.components], ['Duration', Hourglass, (s) => s.duration],
];

/** Whether SpellDetails leaves the higher-level paragraph of `description` out (its withoutHigherLevelText). */
function leavesOut(rule: boolean | ((paragraph: string) => boolean), description: string): boolean {
  if (typeof rule === 'boolean') return rule;
  const paragraph = higherLevelsText(description);
  return paragraph !== null && rule(paragraph);
}

/** A listed spell opened (here, or a sheet's linked spell row): its particulars, and its description read from the server. */
export function SpellDetails({ campaignId, spell, children, withoutHigherLevelText = false, bare = false, aside }: {
  campaignId: string | null; spell: SpellSummary; children?: ReactNode;
  /**
   * A sheet that says the higher levels in a line of its own leaves the description's paragraph out: true always, or a test given the
   * paragraph's text (utils/spells.ts higherLevelsText) that says whether the line says all of it.
   */
  withoutHigherLevelText?: boolean | ((paragraph: string) => boolean);
  /** In a caller's own text column (the sheet's opened spell row): no inset of its own, its parts 12 px apart. */ bare?: boolean;
  /** What a caller shows between the facts and the description (the sheet's roll, its higher-levels line). */ aside?: ReactNode;
}) {
  const full = useQuery({ queryKey: ['campaign-spell', campaignId, spell.id], queryFn: () => api.getCampaignSpell(campaignId, spell.id) });
  const also = [spell.concentration && !/concentration/i.test(spell.duration ?? '') && 'Concentration', spell.ritual && 'Ritual'].filter(Boolean).join(', ');
  return (
    // Under a Library row (the one caller with children: its actions and source) in the row's text column; elsewhere the caller's box.
    // 14/20 throughout (rules §1: 12 px is for tooltips), the facts 12 px apart, the paragraphs 12 px apart.
    <div className={cn('text-sm leading-5', children ? 'library-row-details flex flex-col gap-4' : bare ? 'space-y-3' : 'space-y-4 px-4 pb-3')}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-3" data-spell-facts="">
        {SPELL_FACTS.map(([label, Icon, read]) => {
          const value = read(spell);
          return value ? (
            <Fragment key={label}>
              <dt className="whitespace-nowrap text-ink-muted"><Icon aria-hidden="true" strokeWidth={1.8} className={cn('mr-2 inline-block size-3.5 text-ink-secondary', ICON_ON_CAPS_14)} />{label}</dt>
              <dd className={VALUE_WORD}>{value}</dd>
            </Fragment>
          ) : null;
        })}
        {also && <><dt className="text-ink-muted"><span className="mr-[.28125rem] inline-block size-3.5" />Also</dt><dd className={VALUE_WORD}>{also}</dd></>}
        {/* The Library keeps the spell's map template (shape and look), the app's own setting, not a fact of the entry. */}
        {children && spell.area && <><dt className="text-ink-muted"><Target aria-hidden="true" strokeWidth={1.8} className={cn('mr-2 inline-block size-3.5 text-ink-secondary', ICON_ON_CAPS_14)} />Map area</dt><dd className={VALUE_WORD}>{areaInWords(spell.area)}, {AREA_ELEMENT_STYLES[spell.element].name}</dd></>}
      </dl>
      {aside && <div className="space-y-3">{aside}</div>}
      {full.isLoading && <p className="text-ink-muted">Loading description.</p>}
      {full.data?.description && <div className="prose-notes text-sm leading-5 text-ink! [&_p]:my-3" data-spell-description=""><Markdown terms>{leavesOut(withoutHigherLevelText, full.data.description) ? withoutHigherLevels(full.data.description) : full.data.description}</Markdown></div>}
      {full.data && full.data.description === null && <p className="text-ink-muted">{campaignId ? 'Description available to the DM' : 'Description available to an administrator'}</p>}
      {children}
    </div>
  );
}

const SCHOOLS = ['Abjuration', 'Conjuration', 'Divination', 'Enchantment', 'Evocation', 'Illusion', 'Necromancy', 'Transmutation'];

/** The Spell Library's editor (sketch bibliothek ed-spell). `initial` is what it opens with; `onSave` throws where the server refuses. */
export function SpellForm({ initial, campaignName, isAdmin, isGM, onSave, onClose }: {
  initial: SpellDraft;
  /** The second line of a new spell's window: where it goes. */
  campaignName?: string;
  isAdmin: boolean;
  isGM: boolean;
  onSave: (draft: SpellDraft) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameFocus = useAutofocusMark();
  const id = useId();
  const set = <K extends keyof SpellDraft>(key: K, value: SpellDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const text = (key: 'castingTime' | 'range' | 'components' | 'duration', label: string, Icon: LucideIcon) => (
    <EditorField label={label} icon={<Icon />} htmlFor={`${id}-${key}`}>
      <input id={`${id}-${key}`} type="text" value={draft[key]} onChange={(e) => set(key, e.target.value)} className={cn(FIELD_BOX, 'w-full')} />
    </EditorField>
  );
  const feet = (key: 'sizeFt' | 'widthFt', label: string, min: number, max: number) => (
    <EditorField label={label} icon={<Ruler />} htmlFor={`${id}-${key}`}>
      <input id={`${id}-${key}`} type="number" inputMode="numeric" min={min} max={max} step={5} value={draft[key]} onChange={(e) => set(key, e.target.value)} className={cn(NUMBER_BOX, 'w-full')} />
    </EditorField>
  );
  const pill = (key: 'concentration' | 'ritual', label: string, icon: ReactNode) => (
    <TogglePill on={draft[key]} onToggle={() => set(key, !draft[key])} className="font-semibold! aria-pressed:bg-brand/20 aria-pressed:text-ink!">
      <span className={cn('flex items-center gap-1.5', draft[key] ? 'text-brand-ink' : 'text-ink-muted')}>{icon}<span className={cn('[text-box:trim-both_cap_alphabetic]', draft[key] ? 'text-ink' : 'text-ink-muted')}>{label}</span></span>
    </TogglePill>
  );

  const submit = async () => {
    if (draft.name.trim() === '') return;
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
    } catch (err) {
      setError(apiErrorMessage(err) ?? 'Could not save the spell. Try again.');
      setSaving(false);
    }
  };

  return (
    <EditorWindow icon={Sparkles} title={initial.id ? 'Edit spell' : 'New spell'} subtitle={initial.id ? initial.name : campaignName} verb={initial.id ? 'Save' : 'Create'}
      values={draft} canSubmit={draft.name.trim() !== ''} busy={saving} onSubmit={() => void submit()} error={error} onClose={onClose}>
      <EditorHead>Basics</EditorHead>
      <EditorField label="Name" htmlFor={`${id}-name`}>
        <input id={`${id}-name`} type="text" required {...nameFocus} value={draft.name} onChange={(e) => set('name', e.target.value)} className={cn(FIELD_BOX, 'w-full')} />
      </EditorField>
      {/* Only a new spell may choose: an existing one stays where it is. */}
      {initial.id === null && isAdmin && isGM && (
        <Block>
          <ChoiceSegments label="For" value={draft.scope} onChange={(v) => set('scope', v)} className={SCENE_SEG} describedBy={`${id}-for`}
            options={[['campaign', 'This campaign'], ['instance', 'All campaigns']]} />
          <Hint id={`${id}-for`}>All campaigns means every campaign on this server.</Hint>
        </Block>
      )}
      <div className="field-row grid grid-cols-[2fr_3fr] gap-x-2">
        <EditorField label="Level">
          <Select aria-label="Level" value={draft.level} onChange={(e) => set('level', e.target.value)} className={SELECT_BOX}>
            {LEVELS.map((l) => <option key={l} value={l}>{levelInWords(l)}</option>)}
          </Select>
        </EditorField>
        <EditorField label="School">
          <Select aria-label="School" value={draft.school} onChange={(e) => set('school', e.target.value)} className={SELECT_BOX} optionIcon={schoolIcon}>
            <option value="">None</option>
            {/* A school of an import's own wording stays as it is. */}
            {[...SCHOOLS, ...(initial.school && !SCHOOLS.includes(initial.school) ? [initial.school] : [])].map((school) => <option key={school} value={school}>{school}</option>)}
          </Select>
        </EditorField>
      </div>
      <div className="field-row grid grid-cols-2 gap-x-2">{text('castingTime', 'Casting time', Clock)}{text('range', 'Range', Ruler)}</div>
      <div className="field-row grid grid-cols-2 gap-x-2">{text('components', 'Components', Hand)}{text('duration', 'Duration', Hourglass)}</div>
      <EditorField label="Material" icon={<Gem />} htmlFor={`${id}-material`} hint="With its price where it has one, as “a pearl worth 100 gp”." hintId={`${id}-material-hint`}>
        <input id={`${id}-material`} type="text" value={draft.material} onChange={(e) => set('material', e.target.value)} aria-describedby={`${id}-material-hint`} className={cn(FIELD_BOX, 'w-full')} />
      </EditorField>
      <div className="flex flex-wrap justify-center gap-2">
        {pill('concentration', 'Concentration', <StateIcon name="concentrating" size={16} />)}
        {pill('ritual', 'Ritual', <CircleStar aria-hidden="true" className="size-4" strokeWidth={1.8} />)}
      </div>

      <EditorHead>On the map</EditorHead>
      <div className="field-row grid auto-cols-fr grid-flow-col items-start gap-x-2">
        <div className="min-w-0">
          <EditorField label="Area">
            <Select aria-label="Area shape" value={draft.shape} onChange={(e) => set('shape', e.target.value as AreaShape | '')} className={SELECT_BOX}>
              <option value="">No area</option>
              {AREA_SHAPES.map((shape) => <option key={shape} value={shape}>{SHAPE_LABELS[shape]}</option>)}
            </Select>
          </EditorField>
        </div>
        {draft.shape !== '' && feet('sizeFt', `${draft.shape === 'sphere' || draft.shape === 'cylinder' ? 'Radius' : draft.shape === 'cube' ? 'Side' : 'Length'} (ft)`, AREA_LIMITS.minSizeFt, AREA_LIMITS.maxSizeFt)}
        {draft.shape === 'line' && feet('widthFt', 'Width (ft)', AREA_LIMITS.minWidthFt, AREA_LIMITS.maxWidthFt)}
      </div>
      <EditorField label="Look">
        <Select aria-label="Look" value={draft.element} onChange={(e) => set('element', e.target.value as AreaElement)} className={SELECT_BOX}
          optionIcon={(v, closed) => { const type = readDamageType(v); return type ? <DamageTypeIcon type={type} size={closed ? 14 : 16} /> : <span aria-hidden="true" className="size-4 shrink-0" />; }}>
          {AREA_ELEMENTS.map((el) => <option key={el} value={el}>{AREA_ELEMENT_STYLES[el].name}</option>)}
        </Select>
      </EditorField>

      <EditorHead>Description</EditorHead>
      <textarea aria-label="Description" value={draft.description} onChange={(e) => set('description', e.target.value)} rows={4} className={AREA_BOX} />
    </EditorWindow>
  );
}
