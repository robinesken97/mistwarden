// This file holds material under the ORC License, beside CozyVTT's own code under the AGPL-3.0.
// See GAME_CONTENT_NOTICES.md for the notice and credits.
// Modified for Mistwarden on 2026-12-26: comments and test wording name the app Mistwarden.

/**
 * CreatureLibrary
 * GM slide-over panel for browsing, searching, and placing creatures from the library.
 * Supports SRD creatures (global, read-only) and campaign-specific custom creatures.
 * Creatures are placed on the map via a "Place on Map" button that creates a token
 * with the creature's stats copied into the token's statBlock field.
 */

import { DISPOSITION_PICKED, DISPOSITION_WORDS } from '@/utils/tokenColours';
import { elementSymbol } from '@/components/ui/nameSymbol';
import { creatureParts } from './identityParts';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { creatureTypeIcon, statBlockIcon } from '@/utils/tokenIcons';
import TokenSymbol from './TokenSymbol';
import { hiddenPart, FilterSelect, LibrarySortSelect, SourceFilter, useLibrarySort, useLibrarySources } from './LibraryRow';
import { creatureKind, creatureLine, dmOnlyNote, itemSourceTitle } from '@/utils/libraryRowContent';
import { RowGroup } from '@/components/ui/Row';
import Unfold from '@/components/ui/Unfold';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import LibraryBlock from './map/creature/LibraryBlock';
import ScenesMenu from './ScenesMenu';
import { shownCommand, useShownEntry } from './useShownEntry';
import { memo, useState, useEffect, useEffectEvent, useCallback, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { replaceEqualDeep } from '@tanstack/react-query';
import {
  BookOpen,
  Image,
  Footprints,
  Heart,
  Shield,
  Skull,
  Plus,
  Copy,
  Star,
  StarOff,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { STAT_BLOCK_LIMITS, statBlockNumberBounds } from '@/constants/statBlockLimits';
import type { CreatureTemplate, NpcStatBlock } from '@/types';
import { TokenType, GameSystem, AssetType, TokenDisposition } from '@/types';
import {
  StatBlockViewer,
  buildCreatureStatBlock,
  ProficiencyEditor,
  FantasyD20ProficiencyEditor,
} from './npc-stat-blocks';
import { changeAbilitiesOrRating } from './npc-stat-blocks/statBlockProficiency';
import { FANTASY_D20_ATTRIBUTE_LABELS, readAttributeModifiers } from './npc-stat-blocks/fantasyD20StatBlock';
import PrintedSkillsEditor from './npc-stat-blocks/PrintedSkillsEditor';
import { creatureModel, scoreLabel, withGameSystem } from './npc-stat-blocks/creatureModel';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import type { Ability } from '@/utils/levelUp';
import NumberField from '@/components/ui/NumberField';
import { ABILITY_KEYS, ABILITY_LABELS, CHALLENGE_RATINGS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { GAME_SYSTEM_SHORT_LABELS, isGameSystem, playedGameSystem } from '@/constants/game-systems';
import Button from '@/components/ui/Button';
import Later from '@/components/ui/Later';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { LibraryScroll } from './LibraryScroll';
import { LibraryFilterRow, LibrarySearch, LibraryStatus, OpenedRowActions } from './LibraryControls';
import { FolderHead, LIST_SCROLL, NONE, RowMore, useRowMenu } from './panelList';
import type { MenuAction } from '@/components/ui/menu';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import SrdCredit from '@/components/common/SrdCredit';
import AssetPicker from '@/components/assets/AssetPicker';
import { extractAssetId } from '@/utils/assetUrl';
import { useAutofocusMark } from '@/hooks/useFocusTrap';
import { cn } from '@/utils/cn';
import { showHpBarByDefault } from '@/utils/tokenFlags';
import { sizeOnMap } from '@/utils/tokenSize';
import { EditorField, EditorHead, EditorWindow } from './EditorWindow';
import GrowthFields from './GrowthFields';
import PlaceHiddenRow, { placedHidden, placedNotice } from './PlaceHidden';
import { spotOnScreen } from './map/placeSpot';
import { useOptionalToast } from '@/contexts/ToastContext';
import { printedStatBlock } from '@/utils/companionPrinted';
import { GROWTH_FIELDS, growthDrafts, growthFromDrafts } from '@/utils/growthDrafts';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX, SELECT_BOX } from './npcEditor/shared';
import FoldHead from './npcEditor/FoldHead';
import { FieldLabel, SCENE_SEG } from '@/components/ui/SettingsBlocks';
import FramedPicture from '@/components/assets/FramedPicture';
import { Select } from '@/components/ui/Input';
import { Block } from '@/components/ui/Block';

// ============================================
// Constants
// ============================================

// Challenge ratings come from the shared rules module so the filter dropdown
// and the creature form cannot drift apart — and so a CR the form offers is
// always one the proficiency-bonus table recognises.
const CR_OPTIONS = CHALLENGE_RATINGS;

/** A type in the closed filter: "Swarm" for "Swarm of beasts", which does not fit between its neighbours on a phone. */
const shortKind = (kind: string) => kind.replace(/^Swarm of .*/i, 'Swarm');

/** The game system the SRD import seeds, whatever the campaign's. */
const SRD_SYSTEM_LABEL = GAME_SYSTEM_SHORT_LABELS[GameSystem.FIFTH_EDITION];

// ============================================
// Props
// ============================================

interface CreatureLibraryProps {
  isOpen: boolean;
  onClose: () => void;
}

// ============================================
// Component
// ============================================

export default function CreatureLibrary({ isOpen, onClose }: CreatureLibraryProps) {
  const { campaign, viewedMap } = useCampaign();
  const showToast = useOptionalToast();
  // A campaign stored with a system the app no longer supports is one with none here.
  const campaignSystem = playedGameSystem(campaign?.gameSystem);

  // ── Search & filter state ──
  const [searchQuery, setSearchQuery] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  /** As the server takes them: one value or several separated by commas, any of which a creature may be from. */
  const sourceFilter = sources.join(',');
  const [crFilter, setCrFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  /** Every type this campaign's creatures have (the server's, not just the loaded pages'), for the type filter. */
  const [kinds, setKinds] = useState<string[]>([]);
  // By CR the server sorts, as the list comes a page at a time.
  const [sort, pickSort] = useLibrarySort('creatures');
  /** Every import's source this campaign may list, for the source filter (the list's own pages may not hold them all). */
  const [importedSources, setImportedSources] = useState<string[]>([]);

  // ── Data state ──
  const [creatures, setCreatures] = useState<CreatureTemplate[]>([]);
  const [total, setTotal] = useState(0);
  // As the last request without a search or filter answered: a filtered "nothing" says nothing about the library.
  const [noneAtAll, setNoneAtAll] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const LIMIT = 30;

  // ── UI state ──
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingCreature, setEditingCreature] = useState<CreatureTemplate | null>(null);
  // The creature whose Delete button was clicked, until it is confirmed or cancelled.
  const [creatureToDelete, setCreatureToDelete] = useState<CreatureTemplate | null>(null);

  // What the last copy made; one is made at a time.
  const [notice, setNotice] = useState<string | null>(null);
  const { toggle: toggleShown } = useShownEntry(campaign?.id ?? null);
  const duplicating = useRef(false);

  // ── Favorites state ──
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [favoriteCreatures, setFavoriteCreatures] = useState<CreatureTemplate[]>([]);
  const [showFavorites, setShowFavorites] = useState(true);
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu();

  // ── SRD seed state ──
  const [srdCount, setSrdCount] = useState<number | null>(null);
  // Only an administrator may import the SRD creatures; the server says who.
  const [canSeed, setCanSeed] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [seedResult, setSeedResult] = useState<string | null>(null);
  // Kept apart from `error`, which every list load clears, so a failed
  // import's reason stays up when the list loads again.
  const [seedError, setSeedError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The search the list last loaded with. Opening the library loads the list
  // (the effect below); the search box's wait reloads it only for a search
  // that differs, where it used to fire on opening too and load it twice.
  const searchedFor = useRef(searchQuery);

  /** The campaign and system whose filter menus' entries are in: a search or the next page does not ask for them again. */
  const menusOf = useRef('');
  /** The newest list asked for: the Source menu stays open, so a second pick can overtake the first one's answer. */
  const asked = useRef(0);

  // ── Fetch creatures ──
  const fetchCreatures = useCallback(async (resetOffset = false, menus = true) => {
    if (!campaign) return;
    const ask = ++asked.current;
    setIsLoading(true);
    setError(null);

    const menusFor = `${campaign.id} ${campaignSystem}`;
    const withMenus = menus || menusOf.current !== menusFor;
    const newOffset = resetOffset ? 0 : offset;
    if (resetOffset) setOffset(0);

    try {
      const result = await api.listCreatures(campaign.id, {
        search: searchQuery || undefined,
        source: sourceFilter || undefined,
        cr: crFilter || undefined,
        type: typeFilter || undefined,
        sort: creatureModel(campaignSystem) === 'printed' || sort === 'name' ? undefined : sort === 'up' ? 'cr' : '-cr',
        // Only this campaign's system, and creatures with none recorded (the server adds those): no table mixes systems.
        // A campaign with no system set has nothing to match against, so it sees everything.
        gameSystem: campaignSystem ?? undefined,
        limit: LIMIT,
        offset: newOffset,
        ...(!withMenus && { menus: '0' as const }),
      });
      if (ask !== asked.current) return;
      if (resetOffset) {
        // What the server says again stays the same object, so its row is not drawn again.
        setCreatures((prev) => replaceEqualDeep(prev, result.creatures));
      } else {
        setCreatures((prev) => newOffset === 0 ? result.creatures : [...prev, ...result.creatures]);
      }
      setTotal(result.total);
      if (withMenus) {
        setImportedSources(result.importedSources ?? []);
        if (!searchQuery && !sourceFilter && !crFilter && !typeFilter) setNoneAtAll(result.total === 0 && !result.importedSources?.length);
        setKinds(result.creatureKinds ?? []);
        menusOf.current = menusFor;
      }
    } catch {
      if (ask === asked.current) setError('Failed to load creature library.');
    } finally {
      if (ask === asked.current) setIsLoading(false);
    }
  }, [campaign, campaignSystem, searchQuery, sourceFilter, crFilter, typeFilter, sort, offset]);

  // Fetch on open and when filters change
  useEffect(() => {
    if (!isOpen || !campaign) return;
    searchedFor.current = searchQuery;
    fetchCreatures(true);
    // Also check seed status and load favorites
    api.getSeedStatus(campaign.id)
      .then((s) => { setSrdCount(s.srdCount); setCanSeed(s.canSeed === true); })
      .catch(() => {}); // non-critical
    api.listCreatureFavorites(campaign.id)
      .then((res) => {
        setFavoriteIds(new Set(res.favoriteIds));
        setFavoriteCreatures((prev) => replaceEqualDeep(prev, res.creatures));
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetches on opening and on a filter change; typing searches through the debounce below
  }, [isOpen, campaign?.id, campaignSystem, sourceFilter, crFilter, typeFilter, sort]);

  // Debounced search
  useEffect(() => {
    if (!isOpen || searchQuery === searchedFor.current) return;
    clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      searchedFor.current = searchQuery;
      fetchCreatures(true, false);
    }, 300);
    return () => clearTimeout(searchTimeoutRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the search text changes, after a pause in typing
  }, [searchQuery]);

  // ── Seed SRD creatures ──
  const handleSeedSrd = useCallback(async () => {
    if (!campaign || isSeeding) return;
    setIsSeeding(true);
    setSeedResult(null);
    setSeedError(null);

    try {
      const result = await api.seedSrdCreatures(campaign.id);
      setSeedResult(`Imported the SRD creatures: ${result.created} new, ${result.updated} brought up to date.`);
      setSrdCount((result.alreadyExisted || 0) + result.created);
      // Refresh the list
      fetchCreatures(true);
    } catch (err) {
      setSeedError(apiErrorMessage(err) || 'Failed to import the SRD creatures. Check that the server can reach api.open5e.com.');
    } finally {
      setIsSeeding(false);
    }
  }, [campaign, isSeeding, fetchCreatures]);

  // Books are imported in Administration › Library; giving their creatures the server's token pictures stays here.
  const handleMatchPictures = useCallback(async () => {
    setIsSeeding(true);
    setSeedResult(null);
    setSeedError(null);
    try {
      const { matched, withoutPicture } = await api.matchCreatureTokenPictures();
      setSeedResult(`Gave ${matched.length} imported creature${matched.length === 1 ? '' : 's'} the token picture of their name. ${withoutPicture} without one show their type's symbol.`);
      fetchCreatures(true);
    } catch (err) {
      setSeedError(apiErrorMessage(err) || 'The pictures could not be matched.');
    } finally {
      setIsSeeding(false);
    }
  }, [fetchCreatures]);

  // ── Place creature on map ──
  const handlePlace = useCallback(async (creature: CreatureTemplate) => {
    if (!campaign || !viewedMap) return;
    setPlacingId(creature.id);

    const hidden = placedHidden(creature.disposition);
    // The stat block's size only when the campaign says so (Use creature size from stat block).
    // Its footprint in feet over the map's feet per square (utils/tokenSize.ts).
    const size = campaign.useCreatureSize && creature.size ? sizeOnMap(creature.size, viewedMap.feetPerSquare) : { width: 1, height: 1 };

    // HP from the creature's stat block; creatures saved before HP was tracked
    // fall back to 10, which the GM can adjust via NpcQuickEditor
    const hpMax = creature.statBlock?.hpMax ?? 10;

    try {
      const tokenPayload = {
        name: creature.name,
        imageUrl: creature.imageUrl || '',
        position: spotOnScreen(viewedMap, size),
        size,
        type: TokenType.NPC,
        displayMode: creature.displayMode || 'pog',
        disposition: creature.disposition,
        hp: { current: hpMax, max: hpMax, temp: 0 },
        showHpBar: showHpBarByDefault(creature.disposition),
        visible: !hidden,
        controlledBy: null,
        conditions: [],
        notes: '',
        initiative: null,
        statBlock: creature.statBlock,
        creatureTemplateId: creature.id,
      };

      const result = await api.addToken(
        campaign.id,
        viewedMap.id,
        tokenPayload
      );
      useGameStore.getState().addToken(result.token, viewedMap.id);
      showToast?.(placedNotice(creature.name, hidden), 'success');
    } catch (err) {
      setError(apiErrorMessage(err) || 'Could not place that creature on the map.');
    } finally {
      setPlacingId(null);
    }
  }, [campaign, viewedMap, showToast]);

  // ── Duplicate creature ──
  const handleDuplicate = useCallback(async (creatureId: string) => {
    if (!campaign || duplicating.current) return;
    duplicating.current = true;
    setNotice(null);
    setError(null);
    try {
      const duplicate = await api.duplicateCreature(campaign.id, creatureId);
      setCreatures((prev) => [duplicate, ...prev]);
      setTotal((prev) => prev + 1);
      setNotice(`Made ${duplicate.name}, a copy for this campaign.`);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to duplicate creature.');
    } finally {
      duplicating.current = false;
    }
  }, [campaign]);

  // ── Delete creature ──
  const handleDelete = useCallback(async (creatureId: string) => {
    if (!campaign) return;
    setCreatureToDelete(null);
    try {
      await api.deleteCreature(campaign.id, creatureId);
      setCreatures((prev) => prev.filter((c) => c.id !== creatureId));
      // A favourite goes from Favorites too, whichever list it was deleted from.
      setFavoriteCreatures((prev) => prev.filter((c) => c.id !== creatureId));
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        next.delete(creatureId);
        return next;
      });
      setTotal((prev) => prev - 1);
      if (expandedId === creatureId) setExpandedId(null);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to delete creature.');
    }
  }, [campaign, expandedId]);

  // ── Edit creature (opens the form's window with its data) ──
  const handleEdit = useCallback((creature: CreatureTemplate) => {
    setEditingCreature(creature);
    setShowCreateForm(true);
  }, []);

  const closeForm = useCallback(() => {
    setShowCreateForm(false);
    setEditingCreature(null);
  }, []);

  // ── Handle edit completion ──
  const handleEdited = useCallback((updated: CreatureTemplate) => {
    setCreatures((prev) => prev.map((c) => c.id === updated.id ? updated : c));
    setFavoriteCreatures((prev) => prev.map((c) => c.id === updated.id ? updated : c));
    closeForm();
  }, [closeForm]);

  // ── Toggle favorite ──
  /** A DM only creature, which a player sees as a shape to take, shown to them or hidden again. */
  const handleShown = async (creature: CreatureTemplate) => {
    try {
      setNotice(await toggleShown('creatures', creature));
      const change = (list: CreatureTemplate[]) => list.map((c) => (c.id === creature.id ? { ...c, shownToPlayers: !creature.shownToPlayers } : c));
      setCreatures(change);
      setFavoriteCreatures(change);
    } catch (err) {
      setNotice(apiErrorMessage(err) ?? 'Could not change who sees the creature.');
    }
  };

  const handleToggleFavorite = useCallback(async (creatureId: string) => {
    if (!campaign) return;
    try {
      const { favorited } = await api.toggleCreatureFavorite(campaign.id, creatureId);
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (favorited) {
          next.add(creatureId);
        } else {
          next.delete(creatureId);
        }
        return next;
      });
      if (favorited) {
        // Add to favorites list — find from main list or fetch
        const creature = creatures.find((c) => c.id === creatureId);
        if (creature) {
          setFavoriteCreatures((prev) => [...prev, creature].sort((a, b) => a.name.localeCompare(b.name)));
        } else {
          // Creature might not be loaded yet — fetch it
          try {
            const fetched = await api.getCreature(campaign.id, creatureId);
            setFavoriteCreatures((prev) => [...prev, fetched].sort((a, b) => a.name.localeCompare(b.name)));
          } catch { /* non-critical */ }
        }
      } else {
        setFavoriteCreatures((prev) => prev.filter((c) => c.id !== creatureId));
      }
    } catch (err) {
      setError(apiErrorMessage(err) || 'Could not change your favourites.');
    }
  }, [campaign, creatures]);

  // ── Load more ──
  const handleLoadMore = () => {
    const newOffset = offset + LIMIT;
    setOffset(newOffset);
  };

  const loadNextPage = useEffectEvent(() => fetchCreatures(false, false));
  useEffect(() => {
    if (offset > 0) loadNextPage();
  }, [offset]);

  const hasMore = creatures.length < total;
  const ofType = (list: CreatureTemplate[]) => (typeFilter === '' ? list : list.filter((c) => creatureKind(c) === typeFilter));

  // The search row's import: an administrator's.
  const imports: MenuAction[] = [
    ...(canSeed ? [{ kind: 'command' as const, id: 'srd', label: (srdCount ?? 0) > 0 ? 'Update SRD creatures' : 'Import SRD creatures', icon: BookOpen, run: () => void handleSeedSrd(), busy: { active: isSeeding, label: 'Importing.' } }] : []),
    ...(canSeed ? [{ kind: 'command' as const, id: 'pictures', label: 'Match token pictures', icon: Image, run: () => void handleMatchPictures(), busy: { active: isSeeding, label: 'Matching.' } }] : []),
  ];

  const rated = creatureModel(campaignSystem) !== 'printed';
  // A search or a CR or source filter is the server's, which the favourites (their own list) have not been through.
  const favorites = searchQuery || crFilter || sources.length ? [] : ofType(favoriteCreatures);
  // Sorted by CR the list stands in one group a rating; the server's order keeps a rating's rows together.
  const byRating = rated && sort !== 'name';
  const groups: { title: string; rows: CreatureTemplate[] }[] = [];
  for (const creature of creatures) {
    const title = byRating ? creatureLine(creature).value : searchQuery ? 'Results' : 'All creatures';
    const last = groups[groups.length - 1];
    if (last?.title === title) last.rows.push(creature);
    else groups.push({ title, rows: [creature] });
  }
  // Nothing to search or filter: the filters would only offer empty lists.
  const bare = noneAtAll && total === 0 && !searchQuery && !crFilter && !typeFilter && sources.length === 0;
  const filtered = !!(searchQuery || crFilter || typeFilter || sources.length);
  const menuCreature = menu ? [...creatures, ...favoriteCreatures].find((c) => c.id === menu.key) : undefined;
  // The campaign's own: the SRD's and the server's imported ones are shared, so the server refuses changing them.
  const own = ownCreature;

  // The same functions for the list's whole life: a row is drawn again only when something of its own changes.
  const placeNow = useRef(handlePlace);
  useLayoutEffect(() => { placeNow.current = handlePlace; });
  const onPlace = useCallback((creature: CreatureTemplate) => void placeNow.current(creature), []);
  const onToggle = useCallback((id: string) => setExpandedId((open) => (open === id ? null : id)), []);
  /** `index`: its place among the rows that show, for those under the screen to come after the first (Later). */
  const row = (creature: CreatureTemplate, key: string, index: number) => (
    <Later key={key} index={index}>
      <CreatureRow
        creature={creature}
        open={expandedId === creature.id}
        onToggle={onToggle}
        placing={placingId === creature.id}
        onPlace={onPlace}
        gameSystem={campaignSystem}
        menuOpen={menu?.key === creature.id}
        toggleMenu={toggleMenu}
      />
    </Later>
  );
  /** A page that Load more adds stands on the screen from its own first row. */
  const placeOf = (at: number) => (at < LIMIT && showFavorites ? favorites.length : 0) + (at % LIMIT);

  // The SRD 5.1 is credited wherever its material may be shown: an SRD
  // creature in the list or under Favorites, or a custom one on an instance
  // that holds SRD creatures, as a copy of one is custom and nothing on it
  // says where it came from.
  const listed = [...creatures, ...favoriteCreatures];
  const mayListSrdCreature = listed.some((c) => c.source === 'srd') || ((srdCount ?? 0) > 0 && listed.length > 0);

  return (
    <>
    <SlideOver
      open={isOpen}
      onClose={onClose}
      side="left"
      backdropClassName="bg-black/40"
      className="max-w-md bg-paper-white shadow-2xl flex flex-col"
    >
      {/* ── Header ── */}
      <SlideOverHeader icon={Skull} title="Creature Library" />

      <LibraryStatus message={seedResult ? { ok: true, text: seedResult } : null} />
      <LibraryStatus message={notice ? { ok: true, text: notice } : null} />
      {[error, seedError].map((message) => message && <LibraryStatus key={message} message={{ ok: false, text: message }} />)}

      {/* ── Search & Filters ── */}
      {/* Filters: CR and source side by side, as on Spells. The campaign's game system alone, with no choice of another. */}
      <LibraryScroll ref={scrollRef} className={LIST_SCROLL} head={(
        <LibrarySearch
          noun="creatures"
          value={searchQuery}
          onChange={setSearchQuery}
          add={{ label: 'New creature', run: () => { setEditingCreature(null); setShowCreateForm(true); } }}
          imports={imports}
          filters={bare ? undefined : (
            <LibraryFilterRow>
            <FilterSelect widest={['CR 1/8', 'CR 30']} short={crFilter ? `CR ${crFilter}` : 'CR'} value={crFilter} onChange={(e) => setCrFilter(e.target.value)} aria-label="Challenge rating">
              <option value="">All CRs</option>
              {CR_OPTIONS.map((cr) => (
                <option key={cr} value={cr}>CR {cr}</option>
              ))}
            </FilterSelect>
            <FilterSelect widest={['Monstrosity', ...kinds.map(shortKind)]} short={shortKind(typeFilter) || 'Type'} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Creature type">
              <option value="">All types</option>
              {(kinds.includes(typeFilter) || typeFilter === '' ? kinds : [...kinds, typeFilter]).map((k) => <option key={k} value={k}>{k}</option>)}
            </FilterSelect>
            <SourceFilter campaignId={campaign?.id ?? null} sources={importedSources} picks={sources} onPicks={setSources} />
            </LibraryFilterRow>
          )}
        />
      )}>
      <div {...menuHandlers}>
        {creatures.length + favorites.length > 0 && <PlaceHiddenRow />}
        {favorites.length > 0 && (
          <RowGroup as="div">
            <FolderHead title="Favorites" count={favorites.length} unit="creature" open={showFavorites} onToggle={() => setShowFavorites(!showFavorites)} />
            {showFavorites && favorites.map((creature, i) => row(creature, `fav-${creature.id}`, i))}
          </RowGroup>
        )}
        {isLoading && creatures.length === 0 ? (
          <p className={NONE}>Loading creatures.</p>
        ) : creatures.length === 0 ? (
          filtered ? (
            <p className={NONE}>No creatures match your search.</p>
          ) : srdCount === 0 && canSeed ? (
            <div className="flex flex-col items-center">
              <p className={NONE}>No creatures in the library yet. Import about 320 {SRD_SYSTEM_LABEL} SRD creatures with full stat blocks, for every campaign on this server.</p>
              <Button onClick={handleSeedSrd} disabled={isSeeding}>
                <Upload className="size-5" aria-hidden="true" />
                {isSeeding ? 'Importing from Open5e.' : `Import ${SRD_SYSTEM_LABEL} SRD creatures`}
              </Button>
              <SrdCredit className="px-4 pt-4" />
            </div>
          ) : srdCount === 0 ? (
            <p className={NONE}>The {SRD_SYSTEM_LABEL} SRD creatures have not been imported on this server. Only an administrator can import them, since every campaign shares them. Ask an administrator.</p>
          ) : (
            <p className={NONE}>No creatures in the library yet.</p>
          )
        ) : (
          <>
          {/* By rating the heads count one group each, so the whole is said on its own. */}
          {byRating && <p className="group-note px-4 pt-3 text-sm text-ink-muted">{total} {total === 1 ? 'creature' : 'creatures'} in all</p>}
          {groups.map((group, i) => (
            <RowGroup
              as="div"
              // A duplicate stands first until the next load, so a rating can have two groups.
              key={`${i}:${group.title}`}
              title={group.title}
              // A rating cut off by the page has no count yet.
              count={!byRating ? total : hasMore && i === groups.length - 1 ? undefined : group.rows.length}
              end={i === 0 && rated ? <LibrarySortSelect sort={sort} onPick={pickSort} value="CR" /> : undefined}
            >
              {group.rows.map((creature) => row(creature, creature.id, placeOf(creatures.indexOf(creature))))}
            </RowGroup>
          ))}
          </>
        )}
        {creatures.length > 0 && hasMore && (
          <div className="flex justify-center p-4">
            <Button variant="soft" onClick={handleLoadMore} disabled={isLoading}>{isLoading ? 'Loading.' : byRating ? `Load more, ${total - creatures.length} left` : 'Load more'}</Button>
          </div>
        )}
      </div>
      {mayListSrdCreature && (
        <SrdCredit />
      )}
      </LibraryScroll>
    </SlideOver>
    {showCreateForm && (
      // Keyed on the creature, so another one starts from its own values.
      <CreatureForm
        key={editingCreature?.id ?? 'new'}
        campaignId={campaign?.id || ''}
        campaignName={campaign?.name}
        gameSystem={campaignSystem}
        editingCreature={editingCreature}
        onCreated={(creature) => {
          setCreatures((prev) => [creature, ...prev]);
          setTotal((prev) => prev + 1);
          setNotice(editingCreature ? `Saved ${creature.name}, a copy for this campaign.` : null);
          closeForm();
        }}
        onEdited={handleEdited}
        onCancel={closeForm}
      />
    )}
    {menu && menuCreature && (
      <ScenesMenu
        key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
        label={`More for ${menuCreature.name}`}
        sheetTitle={menuCreature.name}
        asPanel
        opened={menu}
        align={menu.align}
        onClose={() => setMenu(null)}
        items={[
          own(menuCreature)
            ? { kind: 'command' as const, id: 'edit', label: 'Edit', icon: Pencil, run: () => handleEdit(menuCreature) }
            // The shared ones are not the campaign's to change: what is saved is a copy, and nothing is made before.
            : { kind: 'command' as const, id: 'edit', label: 'Edit', note: 'Saving makes a copy for this campaign.', icon: Pencil, run: () => handleEdit(menuCreature) },
          { kind: 'command' as const, id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => void handleDuplicate(menuCreature.id) },
          favoriteIds.has(menuCreature.id)
            ? { kind: 'command' as const, id: 'favorite', label: 'Remove from favorites', icon: StarOff, run: () => void handleToggleFavorite(menuCreature.id) }
            : { kind: 'command' as const, id: 'favorite', label: 'Add to favorites', icon: Star, run: () => void handleToggleFavorite(menuCreature.id) },
          ...shownCommand(menuCreature, () => void handleShown(menuCreature)),
          ...(own(menuCreature) ? [
            { kind: 'separator' as const, id: 'sep' },
            { kind: 'command' as const, id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger' as const, run: () => setCreatureToDelete(menuCreature) },
          ] : []),
        ]}
      />
    )}
    <ConfirmDialog
      isOpen={creatureToDelete !== null}
      title="Delete creature"
      icon={Trash2}
      subtitle={creatureToDelete?.name}
      message="Delete it from this campaign's creature library? Tokens already on a map keep their own copy of its stats. This cannot be undone."
      confirmLabel="Delete"
      variant="danger"
      onConfirm={() => creatureToDelete && handleDelete(creatureToDelete.id)}
      onCancel={() => setCreatureToDelete(null)}
    />
    </>
  );
}

// ============================================
// Creature Row
// ============================================

interface CreatureRowProps {
  creature: CreatureTemplate;
  open: boolean;
  onToggle: (id: string) => void;
  placing: boolean;
  onPlace: (creature: CreatureTemplate) => void;
  gameSystem: GameSystem | null;
  /** Its "..." menu is open. */
  menuOpen: boolean;
  toggleMenu: (from: HTMLElement) => void;
}

/** A listed creature: the sheet's row with its token's disc; opened it reads its block. */
const CreatureRow = memo(function CreatureRow({ creature, open, onToggle, placing, onPlace, gameSystem, menuOpen, toggleMenu }: CreatureRowProps) {
  const statBlock = creature.statBlock as NpcStatBlock;
  const { titles } = useLibrarySources(useCampaign().campaign?.id ?? null);
  // A rating kept from before on a creature of a system with none (creatureModel) stays stored, unshown.
  const line = creatureLine(creature, creatureModel(creature.gameSystem) !== 'printed');
  return (
    <SheetRow
      menuKey={creature.id}
      bare
      symbol={creature.imageUrl ? (
        <FramedPicture src={creature.imageUrl} alt={creature.name} className="size-10 rounded-full object-cover" />
      ) : (
        <TokenSymbol
          icon={creatureTypeIcon(creature.creatureType) ?? statBlockIcon(creature.statBlock)}
          name={creature.name}
          type="npc"
          disposition={creature.disposition}
          className="size-10"
        />
      )}
      title={creature.name}
      parts={[...creatureParts([line.value, ...line.facts].filter(Boolean).map(String)), ...hiddenPart(creature)]}
      trailing={open ? (
        <OpenedRowActions>
          <SheetRowButton onClick={() => onPlace(creature)} disabled={placing} aria-label="Place on map">Place</SheetRowButton>
          <RowMore name={creature.name} menuKey={creature.id} open={menuOpen} onPress={toggleMenu} />
        </OpenedRowActions>
      ) : undefined}
      open={open}
      onToggle={() => onToggle(creature.id)}
      details={{ source: creature.source === 'srd' ? 'SRD 5.1' : itemSourceTitle(creature, titles), note: dmOnlyNote(creature) }}
    >
      <Unfold open={open}>
        {open && (
          // The creature block's own parts draw a 5E creature; the other systems keep their viewer.
          creatureModel(creature.gameSystem ?? gameSystem) === 'derived'
            ? <LibraryBlock statBlock={statBlock} />
            : <StatBlockViewer statBlock={statBlock} tokenName={creature.name} gameSystem={gameSystem} />
        )}
      </Unfold>
    </SheetRow>
  );
});

// ============================================
// Name/Description pair list — reusable for traits, actions, etc.
// ============================================

function NameDescriptionList({
  label,
  add,
  items,
  onChange,
}: {
  label: string;
  /** The add button's words ("Add trait"). */
  add: string;
  items: Array<{ name: string; description: string }>;
  onChange: (items: Array<{ name: string; description: string }>) => void;
}) {
  const change = (i: number, field: 'name' | 'description', value: string) =>
    onChange(items.map((item, idx) => idx === i ? { ...item, [field]: value } : item));
  return (
    <Block className="min-w-0">
      <FieldLabel as="div">{label}</FieldLabel>
      <div className="space-y-2">
        {items.map((item, i) => (
          <div key={i} className="space-y-2">
            <div className="flex items-center gap-2">
              <input type="text" value={item.name} onChange={(e) => change(i, 'name', e.target.value)} placeholder="Name" aria-label={`${label}: name`} maxLength={STAT_BLOCK_LIMITS.maxEntryNameLength} className={cn(FIELD_BOX, 'flex-1')} />
              <Button type="button" variant="soft" onClick={() => onChange(items.filter((_, idx) => idx !== i))} title="Remove" aria-label="Remove" className="size-11 shrink-0 p-0!">
                <Trash2 aria-hidden="true" className="size-4.5 text-danger-ink" />
              </Button>
            </div>
            <textarea value={item.description} onChange={(e) => change(i, 'description', e.target.value)} placeholder="Description" aria-label={`${label}: description`} maxLength={STAT_BLOCK_LIMITS.maxEntryDescriptionLength} rows={2} className={AREA_BOX} />
          </div>
        ))}
        <Button type="button" variant="soft" onClick={() => onChange([...items, { name: '', description: '' }])} disabled={items.length >= STAT_BLOCK_LIMITS.maxListEntries} className="w-full">
          <Plus aria-hidden="true" className="size-4" /> {add}
        </Button>
      </div>
    </Block>
  );
}

// ============================================
// Creature Form — Create & Edit
// ============================================

/** What the server's Duplicate adds to a copy's name, and a shared creature's saved copy too. */
const COPY_MARK = ' (Custom)';

const ownCreature = (c: CreatureTemplate) => c.source !== 'srd' && c.campaignId !== null;

interface CreatureFormProps {
  campaignId: string;
  gameSystem: GameSystem | null;
  editingCreature: CreatureTemplate | null;
  /** The second line of a new creature's window: where it goes. */
  campaignName?: string;
  onCreated: (creature: CreatureTemplate) => void;
  onEdited: (creature: CreatureTemplate) => void;
  onCancel: () => void;
}

export function CreatureForm({ campaignId, gameSystem, editingCreature, campaignName, onCreated, onEdited, onCancel }: CreatureFormProps) {
  const id = useId();
  const nameFocus = useAutofocusMark();
  const isEdit = !!editingCreature;
  // An SRD or server creature is every campaign's: saving makes this campaign's own copy, and the original stays.
  const asCopy = isEdit && !ownCreature(editingCreature);
  // As printed: one made from a grown companion's token is edited as the token is.
  const sb = printedStatBlock(editingCreature?.statBlock);

  // ── Basic fields ──
  const [name, setName] = useState(asCopy ? editingCreature.name.slice(0, STAT_BLOCK_LIMITS.maxNameLength - COPY_MARK.length) + COPY_MARK : editingCreature?.name ?? '');
  const [creatureType, setCreatureType] = useState(editingCreature?.creatureType ?? sb?.creatureType ?? '');
  const [alignment, setAlignment] = useState(editingCreature?.alignment ?? sb?.alignment ?? '');
  const [cr, setCr] = useState(editingCreature?.challengeRating ?? sb?.challengeRating ?? '');
  const [ac, setAc] = useState(sb?.ac ?? 10);
  const [speed, setSpeed] = useState(sb?.speed ?? '30 ft.');
  const [hpMax, setHpMax] = useState(sb?.hpMax ?? 10);
  const [str, setStr] = useState(sb?.abilities?.str ?? 10);
  const [dex, setDex] = useState(sb?.abilities?.dex ?? 10);
  const [con, setCon] = useState(sb?.abilities?.con ?? 10);
  const [int, setInt] = useState(sb?.abilities?.int ?? 10);
  const [wis, setWis] = useState(sb?.abilities?.wis ?? 10);
  const [cha, setCha] = useState(sb?.abilities?.cha ?? 10);
  const [disposition, setDisposition] = useState<TokenDisposition>(
    editingCreature?.disposition ?? TokenDisposition.HOSTILE
  );

  // ── Image field ──
  const [imageUrl, setImageUrl] = useState(editingCreature?.imageUrl ?? '');

  // ── Advanced stat block fields ──
  const [traits, setTraits] = useState<Array<{ name: string; description: string }>>(sb?.traits ?? []);
  const [actions, setActions] = useState<Array<{ name: string; description: string }>>(sb?.actions ?? []);
  const [bonusActions, setBonusActions] = useState<Array<{ name: string; description: string }>>(sb?.bonusActions ?? []);
  const [reactions, setReactions] = useState<Array<{ name: string; description: string }>>(sb?.reactions ?? []);
  const [legendaryActions, setLegendaryActions] = useState<Array<{ name: string; description: string }>>(sb?.legendaryActions ?? []);
  const [damageVulnerabilities, setDamageVulnerabilities] = useState(sb?.damageVulnerabilities ?? '');
  const [damageResistances, setDamageResistances] = useState(sb?.damageResistances ?? '');
  const [damageImmunities, setDamageImmunities] = useState(sb?.damageImmunities ?? '');
  const [conditionImmunities, setConditionImmunities] = useState(sb?.conditionImmunities ?? '');
  const [senses, setSenses] = useState(sb?.senses ?? '');
  const [languages, setLanguages] = useState(sb?.languages ?? '');
  const [description, setDescription] = useState(sb?.description ?? '');

  // Saves, skills and their proficiency metadata are edited together by
  // ProficiencyEditor, which works on a whole stat block. Holding just those
  // three fields here keeps the rest of the form's flat state untouched.
  const [proficiencyFields, setProficiencyFields] = useState<
    Pick<NpcStatBlock, 'savingThrows' | 'skills' | 'proficiencies'>
  >({
    savingThrows: sb?.savingThrows,
    skills: sb?.skills,
    proficiencies: sb?.proficiencies,
  });

  const [growth, setGrowth] = useState(() => growthDrafts(sb?.growth));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Fantasy d20 rates creatures by Level rather than Challenge Rating, and
  // stores printed modifiers instead of deriving them; Horror d100 has no
  // rating at all, and stores what is typed.
  const model = creatureModel(gameSystem);
  const isFantasyD20 = model === 'fantasyD20';
  const { minScore, maxScore } = statBlockNumberBounds(gameSystem);
  const [level, setLevel] = useState<number | undefined>(sb?.level);

  // The stat block the proficiency editor sees: live ability scores and CR from
  // this form (both feed the derived bonuses) plus the proficiency state above.
  const workingStatBlock: NpcStatBlock = {
    ac,
    hpMax,
    speed,
    abilities: { str, dex, con, int, wis, cha },
    challengeRating: cr || undefined,
    level,
    ...proficiencyFields,
  };

  // Ability scores and CR feed every derived save and skill, so a change
  // moves them, as in the token editor: the form used to show the new totals
  // and save the old ones. Only 5E works anything out from them.
  const changeNumbers = (changes: Partial<Pick<NpcStatBlock, 'abilities' | 'challengeRating'>>) => {
    if (model !== 'derived') return;
    const next = changeAbilitiesOrRating(workingStatBlock, changes);
    setProficiencyFields({ savingThrows: next.savingThrows, skills: next.skills, proficiencies: next.proficiencies });
  };
  const scoreSetters: Record<AbilityKey, (value: number) => void> = {
    str: setStr, dex: setDex, con: setCon, int: setInt, wis: setWis, cha: setCha,
  };
  const changeScore = (ability: AbilityKey, value: number) => {
    scoreSetters[ability](value);
    changeNumbers({ abilities: { ...workingStatBlock.abilities, [ability]: value } });
  };

  // A Fantasy d20 stat block holds attribute modifiers (the token editor writes
  // them, and rolls and the viewer read them); there is no score behind them.
  const [attributeModifiers, setAttributeModifiers] = useState<Record<AbilityKey, number>>(() =>
    readAttributeModifiers(sb ?? workingStatBlock)
  );


  const handleSubmit = async () => {
    if (!name.trim()) {
      setFormError('Name is required.');
      return;
    }
    // Sent by Enter the box is not left, so it has not settled on its lowest value yet.
    if (hpMax < 1) {
      setFormError('Hit points are at least 1.');
      return;
    }
    const grown = growthFromDrafts(sb?.growth, growth);
    if ('unread' in grown) {
      setFormError(`Grows with its owner: ${grown.unread} is no number that can be read.`);
      return;
    }
    setIsSubmitting(true);
    setFormError(null);

    // Merge the proficiency edits over the source before assembling, so the
    // carry-forward below sees the current saves and skills. The stat block is
    // named for the campaign's game system, as the creature is.
    const source = withGameSystem({ ...sb, ...proficiencyFields, ...(grown.growth !== sb?.growth && { growth: grown.growth }) }, gameSystem);
    const statBlock = buildCreatureStatBlock({ ...source, level, ...(isFantasyD20 ? { attributeModifiers } : {}) }, {
      ac,
      hpMax,
      speed,
      abilities: { str, dex, con, int, wis, cha },
      creatureType,
      alignment,
      challengeRating: cr,
      traits,
      actions,
      bonusActions,
      reactions,
      legendaryActions,
      damageVulnerabilities,
      damageResistances,
      damageImmunities,
      conditionImmunities,
      senses,
      languages,
      description,
    });

    // A creature stored with a system this build does not know keeps it. The
    // form plays it as none, and sending that would store none in its place.
    const keepStoredSystem = editingCreature?.gameSystem != null && !isGameSystem(editingCreature.gameSystem);
    const payload = {
      name: name.trim(),
      ...(keepStoredSystem ? {} : { gameSystem }),
      challengeRating: cr || null,
      creatureType: creatureType || null,
      alignment: alignment || null,
      imageUrl: imageUrl || null,
      statBlock,
      size: editingCreature?.size ?? { width: 1, height: 1 },
      disposition,
      displayMode: editingCreature?.displayMode ?? 'pog' as const,
    };

    try {
      if (editingCreature && !asCopy) {
        const updated = await api.updateCreature(campaignId, editingCreature.id, payload);
        onEdited(updated);
      } else {
        const creature = await api.createCreature(campaignId, payload);
        onCreated(creature);
      }
    } catch (err) {
      setFormError(apiErrorMessage(err) || (isEdit ? 'Failed to update creature.' : 'Failed to create creature.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const grownCount = GROWTH_FIELDS.filter(([key]) => growth[key]).length;
  const entries = [traits, actions, bonusActions, reactions, legendaryActions].reduce((n, list) => n + list.length, 0);
  const text = (key: string, label: string, value: string, set: (value: string) => void, placeholder: string, maxLength: number, icon?: ReactNode) => (
    <EditorField label={label} icon={icon} htmlFor={`${id}-${key}`}>
      <input id={`${id}-${key}`} type="text" {...(key === 'name' && nameFocus)} value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} maxLength={maxLength} className={cn(FIELD_BOX, 'w-full')} />
    </EditorField>
  );
  const applyProficiencies = (updated: NpcStatBlock) =>
    setProficiencyFields({ savingThrows: updated.savingThrows, skills: updated.skills, proficiencies: updated.proficiencies });

  return (
    <EditorWindow icon={Skull} title={isEdit ? 'Edit creature' : 'New creature'} subtitle={editingCreature?.name ?? campaignName} verb={isEdit ? 'Save' : 'Create'}
      values={{ name, imageUrl, creatureType, alignment, cr, level, ac, hpMax, speed, abilities: workingStatBlock.abilities, attributeModifiers, proficiencyFields, disposition,
        traits, actions, bonusActions, reactions, legendaryActions, damageVulnerabilities, damageResistances, damageImmunities, conditionImmunities, senses, languages, description, growth }}
      canSubmit={!!name.trim()} busy={isSubmitting} onSubmit={() => void handleSubmit()} error={formError} onClose={onCancel}>
      <EditorHead>Basics</EditorHead>
      {text('name', 'Name', name, setName, 'e.g. Hobgoblin', STAT_BLOCK_LIMITS.maxNameLength)}
      {/* Browse the campaign's token assets or upload a new one. */}
      <Block className="min-w-0">
        <AssetPicker
          label="Token image"
          type={AssetType.TOKEN}
          campaignId={campaignId}
          selectedAssetId={extractAssetId(imageUrl)}
          onSelect={(asset) => setImageUrl(asset ? asset.id : '')}
          columns={5}
          searchPlaceholder="Search token images"
          emptyMessage="No token images yet. Upload one to get started."
        />
      </Block>
      <div className="field-row grid grid-cols-2 gap-x-2">
        {text('type', 'Creature type', creatureType, setCreatureType, 'Small humanoid', STAT_BLOCK_LIMITS.maxCreatureTypeLength)}
        {text('alignment', 'Alignment', alignment, setAlignment, 'Neutral Evil', STAT_BLOCK_LIMITS.maxAlignmentLength)}
      </div>
      <div className="field-row grid auto-cols-fr grid-flow-col gap-x-2">
        <EditorField label="AC" icon={<Shield />} htmlFor={`${id}-ac`}>
          <NumberField id={`${id}-ac`} value={ac} onChange={setAc} className={cn(NUMBER_BOX, 'w-full')} />
        </EditorField>
        <EditorField label="Max HP" icon={<Heart />} htmlFor={`${id}-hp`}>
          <NumberField id={`${id}-hp`} value={hpMax} onChange={setHpMax} min={1} className={cn(NUMBER_BOX, 'w-full')} />
        </EditorField>
        {isFantasyD20 ? (
          <EditorField label="Level" htmlFor="creature-level">
            <input
              id="creature-level"
              type="number"
              min={-1}
              max={30}
              value={level ?? ''}
              onChange={(e) => {
                const parsed = parseInt(e.target.value, 10);
                setLevel(Number.isFinite(parsed) ? parsed : undefined);
              }}
              placeholder="5"
              className={cn(NUMBER_BOX, 'w-full')}
            />
          </EditorField>
        ) : model === 'derived' ? (
          <EditorField label="CR" icon={elementSymbol('challenge')} htmlFor="creature-cr">
            {/* A select, not free text: CR determines the proficiency bonus, so a
                typo would silently change every derived save and skill. */}
            <Select
              id="creature-cr"
              value={cr}
              onChange={(e) => {
                setCr(e.target.value);
                changeNumbers({ challengeRating: e.target.value || undefined });
              }}
              className={SELECT_BOX}
            >
              <option value="">—</option>
              {CR_OPTIONS.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </Select>
          </EditorField>
        ) : null}
      </div>
      {text('speed', 'Speed', speed, setSpeed, '30 ft.', STAT_BLOCK_LIMITS.maxSpeedLength, <Footprints />)}
      <Block>
        <ChoiceSegments
          label="Disposition"
          value={disposition}
          options={[[TokenDisposition.FRIENDLY, 'Friendly'], [TokenDisposition.NEUTRAL, DISPOSITION_WORDS.neutral], [TokenDisposition.HOSTILE, 'Hostile']]}
          onChange={setDisposition}
          chosenClass={DISPOSITION_PICKED}
          className={SCENE_SEG}
        />
      </Block>

      {/* Ability scores, or a Fantasy d20 creature's attribute modifiers */}
      <EditorHead>{isFantasyD20 ? 'Attribute modifiers' : 'Ability scores'}</EditorHead>
      <Block className="grid grid-cols-6 gap-x-2">
        {ABILITY_KEYS.map((ability) => (
          <div key={ability} className="min-w-0 text-center">
            <FieldLabel as="div" className="mb-3 justify-center!">{isFantasyD20 ? FANTASY_D20_ATTRIBUTE_LABELS[ability] : <><AbilityIcon ability={ABILITY_LABELS[ability].toLowerCase() as Ability} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{scoreLabel(gameSystem, ability)}</>}</FieldLabel>
            {isFantasyD20 ? (
              <NumberField
                aria-label={FANTASY_D20_ATTRIBUTE_LABELS[ability]}
                value={attributeModifiers[ability]}
                onChange={(value) => setAttributeModifiers((prev) => ({ ...prev, [ability]: value }))}
                className={cn(NUMBER_BOX, 'w-full px-1')}
              />
            ) : (
              <NumberField
                aria-label={scoreLabel(gameSystem, ability)}
                min={minScore}
                max={maxScore}
                fallback={null}
                value={workingStatBlock.abilities[ability]}
                onChange={(value) => changeScore(ability, value)}
                className={cn(NUMBER_BOX, 'w-full px-1')}
              />
            )}
          </div>
        ))}
      </Block>

      {model === 'derived' && (
        <FoldHead title="Grows with its owner" className="[--sub-above:1.5rem] [--sub-has:1.5rem]" value={grownCount ? `${grownCount} ${grownCount === 1 ? 'number' : 'numbers'}` : ''}>
          <GrowthFields campaignId={campaignId} drafts={growth} onChange={setGrowth} />
        </FoldHead>
      )}

      <FoldHead title="Traits, actions and more" startOpen={!isEdit} className="[--sub-above:1.5rem] [--sub-has:1.5rem]" value={entries ? `${entries} ${entries === 1 ? 'entry' : 'entries'}` : ''}>
        {/* Saves & skills: in 5E derived from the ability scores and CR
            above, elsewhere typed as printed. */}
        {/* Its first head stands under the fold's own head, which gives 16 of its 28. */}
        <Block className="min-w-0 [&>div>.group-head:first-child]:[--sub-above:1rem]">
          {/* The 5E editor has heads of its own; a title over them would be a second one. */}
          {(model === 'printed' || isFantasyD20) && <FieldLabel as="div">{model === 'printed' ? 'Skills' : <>Saving Throws &amp; Skills</>}</FieldLabel>}
          {model === 'printed' ? (
            <PrintedSkillsEditor statBlock={workingStatBlock} gameSystem={gameSystem} onChange={applyProficiencies} />
          ) : isFantasyD20 ? (
            <FantasyD20ProficiencyEditor statBlock={workingStatBlock} onChange={applyProficiencies} />
          ) : (
            <ProficiencyEditor statBlock={workingStatBlock} onChange={applyProficiencies} />
          )}
        </Block>
        {text('vulnerable', 'Damage vulnerabilities', damageVulnerabilities, setDamageVulnerabilities, 'fire', STAT_BLOCK_LIMITS.maxDetailLength)}
        {text('resistant', 'Damage resistances', damageResistances, setDamageResistances, 'cold, bludgeoning', STAT_BLOCK_LIMITS.maxDetailLength)}
        {text('immune', 'Damage immunities', damageImmunities, setDamageImmunities, 'poison', STAT_BLOCK_LIMITS.maxDetailLength)}
        {text('conditions', 'Condition immunities', conditionImmunities, setConditionImmunities, 'charmed, frightened', STAT_BLOCK_LIMITS.maxDetailLength)}
        {text('senses', 'Senses', senses, setSenses, 'darkvision 60 ft.', STAT_BLOCK_LIMITS.maxDetailLength)}
        {text('languages', 'Languages', languages, setLanguages, 'Common, Goblin', STAT_BLOCK_LIMITS.maxDetailLength)}
        <NameDescriptionList label="Traits" add="Add trait" items={traits} onChange={setTraits} />
        <NameDescriptionList label="Actions" add="Add action" items={actions} onChange={setActions} />
        <NameDescriptionList label="Bonus actions" add="Add bonus action" items={bonusActions} onChange={setBonusActions} />
        <NameDescriptionList label="Reactions" add="Add reaction" items={reactions} onChange={setReactions} />
        <NameDescriptionList label="Legendary actions" add="Add legendary action" items={legendaryActions} onChange={setLegendaryActions} />
        <EditorField label="Description" htmlFor={`${id}-description`}>
          <textarea id={`${id}-description`} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={STAT_BLOCK_LIMITS.maxCreatureDescriptionLength} rows={6} className={AREA_BOX} />
        </EditorField>
      </FoldHead>
    </EditorWindow>
  );
}
