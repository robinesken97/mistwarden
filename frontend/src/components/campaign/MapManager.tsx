// ============================================
// MapManager: the Scenes panel (the Scenes tab)
//
// A campaign's maps are its scenes. Shown in the page's panel slot, or a
// sheet on a compact layout (InPanelContext). The search with Create scene
// (+) and the map file import beside it at the top (ListSearch), a card per scene, and below them the scene templates, a section
// that folds (kept per device). Every scene but the active one has Show to players; ⋯ holds Duplicate…, Save as template…, Edit…,
// Export as .uvtt file and Delete…. A template's: Use template, and ⋯ with
// Edit…, Duplicate… and Delete…. A template is never active and never
// reaches players.
//
// Mistwarden, 2026-12-05: scenes in folders. The top-level scenes, then
// each folder in the GM's order, folding (kept per device), its scenes in
// their order; the server sends both in order. A scene's ⋯ adds Move to
// folder…, Move up and Move down, a folder's ⋯ Move up and Move down. The
// search box over the list finds scenes and templates by name in every
// folder, each hit with its folder.
//
// Mistwarden, 2026-12-06: All scenes beside the search (kept per device)
// shows every scene once by name, without folders or moving; in the folder
// view the scenes in no folder are headed No folder.
//
// Mistwarden, 2026-12-05: the panel's head stays put and the list scrolls
// under it: the Library's tall header (map tile, Scenes and its count, a
// line about it, the back or fold button), Scenes | Templates as tiles like
// the Library's, and the search with + and Import beside it, which applies to the tab shown. On the
// Scenes tab up to six pinned scenes come first as tiles, each with its pin, which unpins it; the pins are stored on the
// server (Map.pinnedAt, in pin order) and every GM page hears of a change
// (map:pinned). Then every scene as a compact card: picture, name, size and
// ⋯, which holds Show to players, Open to prepare or Back to the table, and Pin
// or Unpin. Tapping a card opens its scene to prepare, or on the active
// scene while preparing another goes back to the table.
// ============================================

import Unfold from '@/components/ui/Unfold';
import { Fragment, useState, useEffect, useCallback, useRef } from 'react';
import {
  Armchair,
  ArrowDown,
  ArrowUp,
  BrickWall,
  CircleUserRound,
  Copy,
  CopyPlus,
  DoorOpen,
  Download,
  Eye,
  Folder,
  FolderInput,
  Lightbulb,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  FileUp,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { sharedRows, useRowsNear } from '@/hooks/useRowsNear';
import { replaceEqualDeep } from '@tanstack/react-query';
import { useTableSwitch } from '@/hooks/useTableSwitch';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useGameStore, useTokenListIgnoringMovement } from '@/stores/gameStore';
import { api } from '@/services/api';
import SceneThumb from '@/components/campaign/SceneThumb';
import { ListGroup, Value, type ListRow } from '@/components/common/ChangeList';
import mapService from '@/services/map.service';
import type { Asset, CampaignMap, Token } from '@/types';
import type { MenuItem } from '@/components/ui/menu';
import CreateMapModal from './CreateMapModal';
import TokenTransferConfirmation from './TokenTransferConfirmation';
import EditMapModal from './EditMapModal';
import ScenesMenu from './ScenesMenu';
import NpcQuickEditor from './NpcQuickEditor';
import TokenManager from './TokenManager';
import TokenRoster from './TokenRoster';
import { LibraryScroll } from './LibraryScroll';
import { FolderHead, LIST_SCROLL, ListSearch, NONE, PLUS_BUTTON, RowMore, useRowMenu } from './panelList';
import SceneCopyDialog, { type SceneCopyKind } from './SceneCopyDialog';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import MoveToFolderDialog from './MoveToFolderDialog';
import { folderOrderAfterMove, matchesSearch, positionAfterMove, shownFolders, withFolders } from '@/utils/folders';
import { isTravelMap } from '@/utils/travelRoute';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import SlideOver, { PanelTabsContext, SlideOverHeader } from '@/components/ui/SlideOver';
import { Row, RowGroup } from '@/components/ui/Row';
import type { HeadTab } from '@/components/sheet-head/HeadTabs';
import PressedTabs from '@/components/sheet-head/PressedTabs';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import { SheetRowButton } from '@/components/sheet/SheetRow';
import { optionalStorage } from '@/utils/optionalStorage';
import { extractAssetId } from '@/utils/assetUrl';
import { pictureIsDrawn, rememberPictureAsset } from './map/paint/mapPicture';
import { usePaintStore } from '@/stores/paintStore';
import { dropDrafts, paintDraftStore } from './map/paint/paintDrafts';
import { apiErrorCode, apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import {
  uvttImportDecision,
  uvttImportMessage, uvttImportNotes,
  uvttImportTitle,
  hasOutOfBounds,
} from '@/utils/uvttImport';
import type { UvttImportDecision } from '@/utils/uvttImport';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import { lightsDecidingPeriod } from '@/utils/lightsDecide';
import { tourAnchor } from './tour/tourSteps';

// The sketch's row button: as wide as its word, 40 px with a mouse.
const ROW_BUTTON = 'w-auto! px-3! h-10! pointer-coarse:h-11! pointer-coarse:min-w-11!';

interface MapManagerProps {
  isOpen: boolean;
  onClose: () => void;
}

/** What moves the players to a scene: on its row and in its menu. */
const SHOW = 'Show to players';
const BY_NAME = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** How many scenes can be pinned; the server holds to it too. */
export const MAX_PINNED_SCENES = 6;

type SceneTab = 'scenes' | 'tokens' | 'templates';

/** The Scenes tab's view, kept per device: 'all' is one list of every scene, else the folders. */
export const SCENE_VIEW_KEY = 'mistwarden.sceneView';

/** The scene folders folded in a campaign, kept per device. */
const foldedFoldersKey = (campaignId: string) => `mistwarden.sceneFolders.${campaignId}`;

// ============================================
// Scene card
// ============================================

/** The counts of an import's geometry outside its picture, as rows. */
function uvttOutsideRows({ outOfBounds }: UvttImportDecision): ListRow[] {
  return ([['Walls', outOfBounds.walls, BrickWall], ['Doors', outOfBounds.doors, DoorOpen], ['Lights', outOfBounds.lights, Lightbulb]] as const)
    .filter(([, n]) => n > 0)
    .map(([title, n, Icon]) => ({ id: title, symbol: <Icon aria-hidden="true" />, title, trailing: <Value>{n}</Value> }));
}

export default function MapManager({ isOpen, onClose }: MapManagerProps) {
  const { campaign, currentMap, viewedMap, isPreparing, updateMap, upsertCampaignMap, removeCampaignMap, openToPrepare, backToTable, mayChangeViewedMap } = useCampaign();
  const tableSwitch = useTableSwitch();
  const { socket, joinedEpoch } = useWebSocket();
  // On a compact layout the panel is a sheet over the map: it makes way for a scene opened to prepare.
  const compact = useCompactLayout();

  const [maps, setMaps] = useState<CampaignMap[]>([]);
  /** The scenes' folders in order, parents before their children. */
  const [folders, setFolders] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  /** One list of every scene by name, without folders (kept per device). */
  const [flat, setFlat] = useState(() => optionalStorage.getItem(SCENE_VIEW_KEY) === 'all');
  const toggleFlat = () => {
    optionalStorage.setItem(SCENE_VIEW_KEY, flat ? 'folders' : 'all');
    setFlat(!flat);
  };
  const [moving, setMoving] = useState<CampaignMap | null>(null);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create scene: from a picture or blank (drawn), chosen in its menu.
  // 'either': the dialog asks for a picture or a drawing itself.
  const [createStart, setCreateStart] = useState<'picture' | 'drawing' | 'either' | null>(null);
  const [editingMap, setEditingMap] = useState<CampaignMap | null>(null);
  // Duplicate…, Save as template…: the dialog and what it copies.
  const [copying, setCopying] = useState<{ kind: SceneCopyKind; map: CampaignMap } | null>(null);
  // The tab shown; the search applies to it.
  const [tab, setTab] = useState<SceneTab>('scenes');
  const tokens = useTokenListIgnoringMovement();
  const [addingToken, setAddingToken] = useState(false);
  // The token with the map it was opened on, which its saves name: the map on screen can change under it (CampaignPage).
  const [quickEdit, setQuickEdit] = useState<{ token: Token; mapId: string } | null>(null);
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu();

  // The map being opened to prepare, while it loads.
  const [openingId, setOpeningId] = useState<string | null>(null);

  // The active map comes straight from the campaign: setCurrentMap keeps
  // campaign.currentMapId in step with every switch, so there is no separate
  // copy here to fall out of date.
  const activeMapId = campaign?.currentMapId ?? null;

  const preparedMapId = isPreparing ? viewedMap?.id ?? null : null;
  const scenes = maps.filter((m) => !m.isTemplate);
  const templates = maps.filter((m) => m.isTemplate);
  // In the order they were pinned (ISO times sort as text).
  const pins = scenes.filter((m) => m.pinnedAt).sort((a, b) => (a.pinnedAt! < b.pinnedAt! ? -1 : 1));

  // Confirm delete
  const [mapToDelete, setMapToDelete] = useState<CampaignMap | null>(null);
  /**
   * For a drawn map: its picture can go with it, if the GM says so
   * (null while it is not a drawn map, or not yet known to be one).
   */
  const [deletePicture, setDeletePicture] = useState<boolean | null>(null);
  /** What a delete left to say: a picture kept because it is in use. */
  const [notice, setNotice] = useState<string | null>(null);
  /** The map the question about its picture was asked for: a late answer about another map is dropped. */
  const askedAboutRef = useRef<string | null>(null);

  // UVTT import
  const uvttInputRef = useRef<HTMLInputElement>(null);
  const [isImportingUVTT, setIsImportingUVTT] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  /**
   * A UVTT the server would not import without being asked: its walls reach
   * outside its picture, or it carries walls for its furniture, or both. Held
   * here so the same file can be sent again with the answer.
   */
  const [uvttToConfirm, setUvttToConfirm] = useState<{
    file: File;
    decision: UvttImportDecision;
  } | null>(null);
  const [includeObjectWalls, setIncludeObjectWalls] = useState(false);

  /** The scenes near the part on screen, over all folders. */
  const near = useRowsNear(Infinity, JSON.stringify([tab, search, flat]));

  // Fetch maps when the panel opens; `quiet` where a list stands already, without the spinner. What the server says again stays
  // the same object, so a list that did not change is not drawn again.
  const listedFor = useRef<string | null>(null);
  const fetchMaps = useCallback(async (quiet = false) => {
    if (!campaign?.id) return;
    if (!quiet) setIsLoading(true);
    setError(null);
    try {
      const fetched = await mapService.getMaps(campaign.id);
      listedFor.current = campaign.id;
      setMaps((prev) => replaceEqualDeep(prev, fetched.maps));
      setFolders((prev) => replaceEqualDeep(prev, fetched.folders));
    } catch {
      setError('Failed to load scenes.');
    } finally {
      if (!quiet) setIsLoading(false);
    }
  }, [campaign?.id]);

  useEffect(() => {
    if (!campaign?.id) return;
    try {
      const stored: unknown = JSON.parse(optionalStorage.getItem(foldedFoldersKey(campaign.id)) ?? '[]');
      setFolded(new Set(Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : []));
    } catch {
      setFolded(new Set());
    }
  }, [campaign?.id]);

  const toggleFolder = (path: string) => {
    const next = new Set(folded);
    if (!next.delete(path)) next.add(path);
    setFolded(next);
    if (campaign?.id) optionalStorage.setItem(foldedFoldersKey(campaign.id), JSON.stringify([...next]));
  };

  /** Moves a scene or template to a folder, or to a place in its folder; answers a refusal's message. */
  const placeMap = async (map: CampaignMap, place: { folder?: string | null; position?: number }): Promise<string | null> => {
    if (!campaign?.id) return null;
    try {
      await mapService.updateMap(campaign.id, map.id, place);
      await fetchMaps(true);
      return null;
    } catch (err: unknown) {
      return apiErrorMessage(err) || 'Could not move it. Try again.';
    }
  };

  const moveFolder = async (path: string, dir: -1 | 1) => {
    const next = folderOrderAfterMove(folders, path, dir);
    if (!campaign?.id || !next) return;
    setError(null);
    try {
      setFolders((await api.orderSceneFolders(campaign.id, next)).folders);
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || 'Could not move that folder. Try again.');
    }
  };

  useEffect(() => {
    if (isOpen) void fetchMaps(listedFor.current === campaign?.id);
  }, [isOpen, fetchMaps, campaign?.id]);

  // A pin changed on another GM page (or this one), told live; after a
  // reconnect the list is read again, as a pin may have changed meanwhile.
  useEffect(() => {
    if (!socket) return;
    const onPinned = ({ mapId, pinnedAt }: { mapId: string; pinnedAt: string | null }) =>
      setMaps((prev) => prev.map((m) => (m.id === mapId ? { ...m, pinnedAt } : m)));
    socket.on('map:pinned', onPinned);
    return () => socket.off('map:pinned', onPinned);
  }, [socket]);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  useEffect(() => {
    if (joinedEpoch > 1 && isOpenRef.current) void fetchMaps(true);
  }, [joinedEpoch, fetchMaps]);

  /** Pin or unpin a scene: stored on the server, which holds to the limit and tells the other GM pages. */
  const togglePin = async (map: CampaignMap) => {
    if (!campaign?.id) return;
    setError(null);
    try {
      const updated = await mapService.updateMap(campaign.id, map.id, { pinned: !map.pinnedAt });
      setMaps((prev) => prev.map((m) => (m.id === map.id ? { ...m, pinnedAt: updated.pinnedAt ?? null } : m)));
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || (map.pinnedAt ? 'Could not unpin it. Try again.' : 'Could not pin it. Try again.'));
    }
  };

  // ---- CRUD handlers ----

  /** A copy or a new scene, shown at once and then in its place; campaign.maps holds templates too, as the server sends them. */
  const addMap = (map: CampaignMap) => {
    setMaps((prev) => [map, ...prev]);
    upsertCampaignMap(map);
    void fetchMaps(true);
  };

  const handleCreated = (map: CampaignMap, drawnPicture?: Asset) => {
    addMap(map);
    // A drawn map opens on this screen with Paint on, the players staying
    // where they are; its picture is known to be drawn without asking.
    if (drawnPicture) {
      rememberPictureAsset(drawnPicture);
      usePaintStore.getState().openWhenShown(map.id);
      // Not opened (Not now kept paint on the map on screen, or it failed):
      // Paint does not turn on by itself when the map is shown later.
      void handleOpenToPrepare(map).then((opened) => {
        if (!opened && usePaintStore.getState().openOnMapId === map.id) usePaintStore.getState().openWhenShown(null);
      });
    }
  };

  const handleUpdated = (updated: CampaignMap) => {
    setMaps((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    // A new name can move it in its folder.
    void fetchMaps(true);
    upsertCampaignMap(updated);
    // The table's map or the one being prepared, whichever this is. A map
    // being prepared is told of its edit by nothing else: the server sends
    // map.changed for the table's map alone.
    updateMap(updated.id, updated);
  };

  const handleExport = async (map: CampaignMap) => {
    if (!campaign?.id) return;
    setError(null);
    try {
      await api.downloadUVTTExport(campaign.id, map.id, `${map.name}.uvtt`);
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || 'Failed to export scene.');
    }
  };

  /**
   * Duplicate…, Save as template…: the copy the dialog asked for, with all
   * three of its choices. A copy of a scene opens to prepare; a template's
   * copy is a template, and a template stays in its list, shown.
   */
  const handleCopy = async (kind: SceneCopyKind, source: CampaignMap, request: { name: string; tokens: boolean; fog: boolean; drawings: boolean }): Promise<string | null> => {
    if (!campaign?.id) return null;
    try {
      const { map } = kind === 'saveAsTemplate'
        ? await api.saveMapAsTemplate(campaign.id, source.id, request)
        : await api.duplicateMap(campaign.id, source.id, request);
      addMap(map);
      setCopying(null);
      if (map.isTemplate) setTab('templates');
      else void handleOpenToPrepare(map);
      return null;
    } catch (err: unknown) {
      return apiErrorMessage(err) || 'Could not copy it. Try again.';
    }
  };

  /** Use template: a fresh scene from it, opened to prepare; the table stays where it is. */
  const handleUseTemplate = async (template: CampaignMap) => {
    if (!campaign?.id) return;
    setError(null);
    setOpeningId(template.id);
    try {
      const { map } = await api.createMapFromTemplate(campaign.id, template.id);
      addMap(map);
      await handleOpenToPrepare(map);
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || 'Could not make a scene from that template.');
    } finally {
      setOpeningId((opening) => (opening === template.id ? null : opening));
    }
  };

  const handleDeleteClick = (map: CampaignMap) => {
    setMapToDelete(map);
    setDeletePicture(null);
    setNotice(null);
    askedAboutRef.current = map.id;
    // Only a picture Paint made is offered; it starts as Keep. The answer
    // counts only while the question is still about this map.
    void pictureIsDrawn(map.imageUrl, campaign?.id).then((drawn) => {
      if (drawn && askedAboutRef.current === map.id) setDeletePicture((now) => now ?? false);
    });
  };

  const handleConfirmDelete = async () => {
    if (!campaign?.id || !mapToDelete) return;
    const map = mapToDelete;
    const alsoPicture = deletePicture === true;
    setMapToDelete(null);
    setDeletePicture(null);
    askedAboutRef.current = null;
    // The map on screen, being prepared: whatever holds it is asked first.
    // Deleting it ends preparing (removeCampaignMap).
    if (map.id === preparedMapId && !(await mayChangeViewedMap({ kind: 'delete', toMapId: activeMapId }))) return;
    try {
      await mapService.deleteMap(campaign.id, map.id);
      setMaps((prev) => prev.filter((m) => m.id !== map.id));
      removeCampaignMap(map.id);
      // A draft of painting on it, kept in this browser, has no map to go back to.
      const campaignId = campaign.id;
      void dropDrafts(paintDraftStore(), (draft) => draft.campaignId === campaignId && draft.mapId === map.id);
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || 'Failed to delete scene.');
      return;
    }
    // Without force: a picture something else still uses stays.
    const pictureId = alsoPicture ? extractAssetId(map.imageUrl) : null;
    if (!pictureId) return;
    try {
      await api.deleteAsset(pictureId);
    } catch (err: unknown) {
      setNotice(apiErrorCode(err) === 'ASSET_IN_USE'
        ? `${map.name} is deleted. Its picture is used elsewhere, so it stays in the Asset Library.`
        : `${map.name} is deleted. Its picture could not be deleted. Delete it in the Asset Library.`);
    }
  };

  // ---- UVTT import ----

  const runUVTTImport = async (
    file: File,
    opts: { confirm?: boolean; includeObjectWalls?: boolean } = {}
  ) => {
    if (!campaign?.id) return;
    setIsImportingUVTT(true);
    setError(null);
    setImportSuccess(null);
    try {
      const result = await mapService.importUVTT(campaign.id, file, undefined, undefined, opts);
      addMap(result.map);
      const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
      const parts = [count(result.totalSegments, 'wall segment')];
      if (result.portalCount > 0) parts.push(count(result.portalCount, 'door'));
      if (result.lightCount > 0) parts.push(count(result.lightCount, 'light'));
      setImportSuccess(`Imported "${result.map.name}" with ${parts.join(', ')}`);
      // Auto-clear success message after 5 seconds
      setTimeout(() => setImportSuccess(null), 5000);
    } catch (err: unknown) {
      // The file needs an answer before it can become a map. Nothing has been
      // created; ask, then send the same file again with the decision.
      if (apiErrorCode(err) === 'UVTT_IMPORT_NEEDS_CONFIRMATION') {
        const decision = uvttImportDecision(err);
        if (decision) {
          setIncludeObjectWalls(false);
          setUvttToConfirm({ file, decision });
          return;
        }
      }
      setError(apiErrorMessage(err) || 'Failed to import the map file.');
    } finally {
      setIsImportingUVTT(false);
    }
  };

  const handleUVTTImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !campaign?.id) return;
    // Reset input so the same file can be re-selected
    e.target.value = '';
    await runUVTTImport(file);
  };

  const handleConfirmUVTTImport = async () => {
    const pending = uvttToConfirm;
    setUvttToConfirm(null);
    if (pending) await runUVTTImport(pending.file, { confirm: true, includeObjectWalls });
  };

  // ---- Map switching ----

  /** Open the map to prepare, answering whether it opened. */
  const handleOpenToPrepare = async (map: CampaignMap): Promise<boolean> => {
    setError(null);
    setOpeningId(map.id);
    try {
      // On this page only. Beside the map the panel stays; a sheet over it makes way.
      const opened = await openToPrepare(map.id);
      if (opened && compact) onClose();
      return opened;
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || 'Could not open that scene. Try again.');
      return false;
    } finally {
      // Only this card's: a second card opened meanwhile keeps its spinner.
      setOpeningId((opening) => (opening === map.id ? null : opening));
    }
  };

  const handleBackToTable = async () => {
    setError(null);
    try {
      await backToTable();
    } catch (err: unknown) {
      setError(apiErrorMessage(err) || 'Could not go back to the table. Try again.');
    }
  };

  if (!campaign) return null;

  const switchingToId = tableSwitch.switching ? tableSwitch.pending?.id ?? null : null;
  const spinner = <Loader2 className="size-5 animate-spin text-ink-secondary" aria-label="Opening" />;

  /** Move up and Move down, each disabled at its end. */
  const moveRows = (up: (() => void) | null, down: (() => void) | null): MenuItem[] => [
    { kind: 'command', id: 'move-up', label: 'Move up', icon: ArrowUp, run: () => up?.(), busy: { active: !up, label: 'Move up (already first)' } },
    { kind: 'command', id: 'move-down', label: 'Move down', icon: ArrowDown, run: () => down?.(), busy: { active: !down, label: 'Move down (already last)' } },
  ];
  const sceneMoves = (map: CampaignMap, active: boolean): MenuItem[] => {
    // One list by name has no folders or order to move a scene in; the live scene stands in its own group.
    if (flat) return [];
    const move: MenuItem = { kind: 'command', id: 'move-to-folder', label: 'Move to folder', icon: FolderInput, run: () => setMoving(map) };
    if (active || map.id === preparedMapId) return [move];
    const at = (dir: -1 | 1) => {
      const position = positionAfterMove(scenes, map, dir, listed);
      return position === null ? null : () => { void placeMap(map, { position }).then((refused) => refused && setError(refused)); };
    };
    return [move, ...moveRows(at(-1), at(1))];
  };
  /** Show this scene to the players: it becomes the table's. */
  const setActive = (map: CampaignMap) => { setError(null); void tableSwitch.requestSwitch(map); };
  const sceneMenu = (map: CampaignMap): MenuItem[] => {
    const active = map.id === activeMapId;
    const preparing = map.id === preparedMapId;
    const shown: MenuItem[] = [];
    if (map.id === viewedMap?.id) shown.push({ kind: 'command', id: 'tokens', label: 'Show tokens', icon: CircleUserRound, run: () => setTab('tokens') });
    if (!active) {
      shown.push(
        { kind: 'command', id: 'set-active', label: SHOW, icon: Play, title: 'The players move to this scene.', run: () => setActive(map), busy: { active: switchingToId === map.id, label: 'Showing.' } },
        preparing
          ? { kind: 'command', id: 'back-to-table', label: 'Back to the table', icon: Undo2, title: 'Stop preparing and return to the scene the table is on.', run: () => { void handleBackToTable(); } }
          : { kind: 'command', id: 'prepare', label: 'Open to prepare', icon: Eye, title: 'Open on your screen only, while the players stay on the active scene.', run: () => { void handleOpenToPrepare(map); }, busy: { active: openingId === map.id, label: 'Opening.' } },
      );
    }
    const pin: MenuItem = map.pinnedAt
      ? { kind: 'command', id: 'pin', label: 'Unpin', icon: PinOff, run: () => { void togglePin(map); } }
      : { kind: 'command', id: 'pin', label: 'Pin', icon: Pin, title: 'Pin to the top of the Scenes tab', run: () => { void togglePin(map); }, busy: { active: pins.length >= MAX_PINNED_SCENES, label: `Pin (${MAX_PINNED_SCENES} pinned already)` } };
    if (active && shown.length > 0) shown.push({ kind: 'separator', id: 'sep-tokens' });
    const moves = sceneMoves(map, active);
    return [
      ...shown,
      pin,
      ...(moves.length > 0 && !active ? [{ kind: 'separator', id: 'sep-pin' } as const] : []),
      ...moves,
      ...(moves.length > 0 && !active ? [{ kind: 'separator', id: 'sep-move' } as const] : []),
      { kind: 'command', id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => setCopying({ kind: 'duplicate', map }) },
      { kind: 'command', id: 'save-as-template', label: 'Save as template', icon: CopyPlus, run: () => setCopying({ kind: 'saveAsTemplate', map }) },
      { kind: 'command', id: 'edit', label: 'Edit', icon: Pencil, run: () => setEditingMap(map) },
      { kind: 'command', id: 'export', label: 'Export as .uvtt file', icon: Download, run: () => { void handleExport(map); } },
      // The live scene cannot be deleted: no dead entry.
      ...(active ? [] : [
        { kind: 'separator', id: 'sep' } as const,
        { kind: 'command', id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger', run: () => handleDeleteClick(map) } as const,
      ]),
    ];
  };
  const templateMenu = (map: CampaignMap): MenuItem[] => [
    { kind: 'command', id: 'move-to-folder', label: 'Move to folder', icon: FolderInput, run: () => setMoving(map) },
    { kind: 'command', id: 'edit', label: 'Edit', icon: Pencil, run: () => setEditingMap(map) },
    { kind: 'command', id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => setCopying({ kind: 'duplicateTemplate', map }) },
    { kind: 'separator', id: 'sep' },
    { kind: 'command', id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger', run: () => handleDeleteClick(map) },
  ];
  const folderMenu = (path: string): MenuItem[] => {
    const at = (dir: -1 | 1) => (folderOrderAfterMove(folders, path, dir) ? () => { void moveFolder(path, dir); } : null);
    return moveRows(at(-1), at(1));
  };
  const query = search.trim();

  /**
   * One scene: picture, name, size and "...". Its tap opens it to prepare, or, on
   * the active scene while another is prepared, goes back to the table. A template
   * has no tap: "Use" makes a scene of it.
   */
  const sceneRow = (map: CampaignMap) => {
    const active = map.id === activeMapId;
    const preparing = map.id === preparedMapId;
    const tap = map.isTemplate || preparing ? undefined : active
      ? (preparedMapId ? { label: 'Back to the table', title: 'Stop preparing and return to the scene the table is on.', run: () => { void handleBackToTable(); }, busy: false } : undefined)
      : { label: 'Open to prepare', title: 'Open on your screen only, while the players stay on the active scene.', run: () => { void handleOpenToPrepare(map); }, busy: openingId === map.id };
    // A narrow panel leaves the room to the name: the button says Show there.
    const end = map.isTemplate
      ? <SheetRowButton className={ROW_BUTTON} aria-label={`Use template ${map.name}`} title="Use template: a fresh copy, opened on your screen only." disabled={openingId === map.id} onClick={() => { void handleUseTemplate(map); }}>Use</SheetRowButton>
      : !active && <SheetRowButton className={cn(ROW_BUTTON, 'px-2.5! text-sm! whitespace-nowrap')} aria-label={`${SHOW}: ${map.name}`} title={`${SHOW}.`} disabled={switchingToId === map.id} onClick={() => setActive(map)}><span>Show<span className="@max-[30rem]:hidden"> to players</span></span></SheetRowButton>;
    return (
      <Fragment key={map.id}>
        <Row
          data-menu={map.id}
          data-scene-row
          data-tour={tourAnchor('scene', map.name)}
          lead={<SceneThumb map={map} className="size-10 rounded-lg" />}
          title={map.name}
          // The flat list and a search have no Live or Preparing group, so the row says it.
          tag={(flat || query !== '') && (active ? 'Live' : preparing && 'Preparing')}
          line={(
            <span className="library-row-parts text-sm">
              {isTravelMap(map) && <span>Travel map</span>}
              <span>{map.width} × {map.height}</span>
              <span>{map.gridSize} px</span>
              {/* A search hit says where it stands. */}
              {query && map.folder && <span><Folder className="-my-1 mr-1.5 inline-block size-4.5 align-middle" aria-hidden="true" /><span className="sr-only">In folder </span>{map.folder}</span>}
            </span>
          )}
          fill={menu?.key === map.id ? 'before:bg-fill' : 'hover:before:bg-ink/[.06]'}
          trailing={(
            <span className={cn('relative z-10 flex items-center gap-1', !end && '-my-0.5')}>
              {end}
              {openingId === map.id || switchingToId === map.id
                ? <span className="grid size-11 place-items-center">{spinner}</span>
                : <RowMore name={map.name} menuKey={map.id} open={menu?.key === map.id} onPress={toggleMenu} />}
            </span>
          )}
        >
          {tap && <button type="button" aria-label={tap.label} aria-description={map.name} title={tap.title} disabled={tap.busy} onClick={tap.run} className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-progress" />}
        </Row>
      </Fragment>
    );
  };
  const shared = sharedRows(near.drawn);
  const rows = (list: CampaignMap[]) => <div className="row-list @container">{shared.take(list).map(sceneRow)}</div>;
  const group = (title: string, list: CampaignMap[], { count = true } = {}) => list.length > 0 && (
    <RowGroup key={title} title={title} count={count ? list.length : undefined}>{rows(list)}</RowGroup>
  );

  // Scenes and templates fold apart: a template folder's key leads with a slash, which no path does.
  const foldKey = (path: string, unit: string) => (unit === 'template' ? `/${path}` : path);
  /** What stands in no folder; a group that folds like a folder where there are folders. */
  const loose = (list: CampaignMap[], unit: string, all: string[]) => {
    const none = list.filter((m) => !m.folder);
    if (!all.length || !none.length) return group(unit === 'scene' ? 'Scenes' : 'Templates', none);
    const open = !folded.has(foldKey('', unit));
    return (
      <RowGroup as="div" key="no-folder">
        <FolderHead title="No folder" count={none.length} unit={unit} open={open} onToggle={() => toggleFolder(foldKey('', unit))} />
        <Unfold open={open}>{open && rows(none)}</Unfold>
      </RowGroup>
    );
  };
  const countIn = (path: string, list: CampaignMap[]) => list.filter((m) => m.folder === path || m.folder?.startsWith(`${path}/`)).length;
  /** What stands in no folder, then the folders' groups over `list`, each under its path. */
  const byFolder = (list: CampaignMap[], unit: string) => {
    const all = unit === 'template' ? withFolders(folders, list.map((m) => m.folder)) : folders;
    return [
      loose(list, unit, all),
      ...shownFolders(all, new Set(all.filter((path) => folded.has(foldKey(path, unit))))).map((path) => {
        const count = countIn(path, list);
        // A template folder with no template in it is a scene folder.
        if (unit === 'template' && count === 0) return null;
        const open = !folded.has(foldKey(path, unit));
        return (
          <RowGroup as="div" key={`folder:${path}`}>
            <FolderHead title={path.split('/').join(' / ')} count={count} unit={unit} open={open} menuKey={`f:${path}`} menuOpen={menu?.key === `f:${path}`} onToggle={() => toggleFolder(foldKey(path, unit))} />
            <Unfold open={open}>{open && rows(list.filter((m) => m.folder === path))}</Unfold>
          </RowGroup>
        );
      }),
    ];
  };

  const live = scenes.filter((m) => m.id === activeMapId);
  const prepared = scenes.filter((m) => m.id === preparedMapId);
  // The live and the prepared scene head the list in their own groups and stand nowhere else in it.
  const listed = scenes.filter((m) => m.id !== activeMapId && m.id !== preparedMapId);
  const byName = () => [...scenes].sort((a, b) => BY_NAME.compare(a.name, b.name));
  const hits = query ? (tab === 'templates' ? templates : scenes).filter((m) => matchesSearch(m.name, query)) : [];

  const sceneList = () => {
    if (isLoading) return <p role="status" className={cn(NONE, 'flex items-center justify-center gap-2')}><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading scenes.</p>;
    if (query) {
      return hits.length
        ? <RowGroup title="Results" count={hits.length}>{rows(hits)}</RowGroup>
        : <p className={NONE}>{tab === 'scenes' ? 'No scene is named like that.' : 'No template is named like that.'}</p>;
    }
    if (tab === 'templates') {
      return templates.length
        ? byFolder(templates, 'template')
        : <p className={NONE}>No templates yet. Save as template in a scene’s menu keeps one for this campaign.</p>;
    }
    if (!scenes.length) return <p className={NONE}>No scenes yet. New scene or Import map file, in the + menu, makes the first.</p>;
    if (flat) return <RowGroup title="All scenes" count={scenes.length}>{rows(byName())}</RowGroup>;
    return [
      group('Preparing', prepared, { count: false }),
      group('Live', live, { count: false }),
      group('Pinned', pins.filter((m) => m.id !== activeMapId && m.id !== preparedMapId)),
      ...byFolder(listed, 'scene'),
    ];
  };

  const menuMap = menu && !menu.key.startsWith('f:') ? maps.find((m) => m.id === menu.key) : undefined;
  const menuFolder = menu?.key.startsWith('f:') ? menu.key.slice(2) : null;
  const menuName = menuMap?.name ?? (menuFolder ? `folder ${menuFolder}` : '');
  const menuItems = menuMap ? (menuMap.isTemplate ? templateMenu(menuMap) : sceneMenu(menuMap)) : menuFolder ? folderMenu(menuFolder) : [];

  const tabs: HeadTab<SceneTab>[] = [
    { id: 'scenes', label: 'Scenes', icon: MapIcon },
    { id: 'tokens', label: 'Tokens', icon: CircleUserRound, count: tokens.length },
    { id: 'templates', label: 'Templates', icon: CopyPlus, count: templates.length },
  ];
  const header = {
    title: 'Scenes',
    subtitle: tab === 'tokens' ? viewedMap?.name ?? 'No scene on screen.' : `${scenes.length} scene${scenes.length === 1 ? '' : 's'}`,
    icon: MapIcon,
    tabs: <PressedTabs id="scenes" label="Scenes" tabs={tabs} active={tab} onSelect={(to) => { if (to === 'tokens' || tab === 'tokens') setSearch(''); setTab(to); setMenu(null); }} flush />,
  };
  const shownError = error ?? tableSwitch.error;

  return (
    <>
      <SlideOver
        open={isOpen}
        onClose={onClose}
        className="flex h-full max-w-xl flex-col overflow-hidden bg-paper-white shadow-2xl"
      >
        {/* The header and the tabs fold away together on a compact layout (SlideOver's PanelCollapseContext); the search row scrolls with the list, as in the Library. */}
        <PanelTabsContext.Provider value={header}>
          <SlideOverHeader title="Scenes" />
        </PanelTabsContext.Provider>

        <div {...sheetTabPanel('scenes', tab)} className="flex min-h-0 flex-1 flex-col">
          {(shownError ?? notice ?? importSuccess) && (
            <div className="shrink-0 px-4 pt-3 text-sm">
              {shownError && <p role="alert" className="text-danger-ink">{shownError}</p>}
              {notice && <p role="status" className="text-ink-secondary">{notice}</p>}
              {importSuccess && <p role="status" className="text-ink-secondary">{importSuccess}</p>}
            </div>
          )}

          <LibraryScroll className={LIST_SCROLL} of={tab} head={(
            <ListSearch
              label={`Search ${tab}`}
              value={search}
              onChange={setSearch}
              buttons={tab === 'tokens' ? (
                <button type="button" aria-label="New token" title="New token." disabled={!viewedMap} onClick={() => setAddingToken(true)} className={PLUS_BUTTON}>
                  <Plus className="size-5" aria-hidden="true" />
                </button>
              ) : (
                <>
                  {tab === 'scenes' && (
                    <button type="button" className={cn(PLUS_BUTTON, 'aria-pressed:bg-brand-ink/22')} aria-label="All scenes in one list" title={flat ? 'All scenes in one list: press for the folders.' : 'Folders: press for all scenes in one list.'} aria-pressed={flat} onClick={toggleFlat}>
                      <List className="size-5" aria-hidden="true" />
                    </button>
                  )}
                  <ScenesMenu label="New scene" title="New scene." asPanel items={[
                    { kind: 'command', id: 'new', label: 'New scene', icon: MapPin, run: () => setCreateStart('either') },
                    {
                      kind: 'command', id: 'uvtt', label: 'Import map file (.uvtt)', icon: Upload, run: () => uvttInputRef.current?.click(),
                      note: 'A map with its walls, doors and lights, saved by a map drawing program.',
                      busy: { active: isImportingUVTT, label: 'Importing the map file' },
                    },
                  ]} buttonClassName={PLUS_BUTTON}>
                    <Plus className="size-5" aria-hidden="true" />
                  </ScenesMenu>
                </>
              )}
            />
          )}>
            {tab === 'tokens' ? (
              <TokenRoster bare query={query} onEditToken={(token) => { if (viewedMap) setQuickEdit({ token, mapId: viewedMap.id }); }} />
            ) : (
              <div {...menuHandlers}>
                {tab === 'templates' && <p className="hint mt-6! text-sm text-ink-muted">Templates are never active and never reach players.</p>}
                {sceneList()}
                {shared.more() && <div ref={near.end} />}
              </div>
            )}
          </LibraryScroll>
          {/* After the list, which looks at what stands between it and the header. */}
          <input ref={uvttInputRef} type="file" accept=".uvtt,.dd2vtt,.df2vtt" onChange={handleUVTTImport} className="hidden" />
        </div>
      </SlideOver>

      {menu && menuItems.length > 0 && (
        <ScenesMenu key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`} label={`More for ${menuName}`} sheetTitle={menuName} asPanel items={menuItems} opened={menu} align={menu.align} onClose={() => setMenu(null)} />
      )}

      {addingToken && <TokenManager isOpen addOnly onClose={() => setAddingToken(false)} />}
      {quickEdit && (
        <NpcQuickEditor
          token={quickEdit.token}
          campaignId={campaign.id}
          mapId={quickEdit.mapId}
          onClose={() => setQuickEdit(null)}
          onTokenUpdate={(updated) => {
            setQuickEdit((open) => (open?.token.id === updated.id ? { ...open, token: updated } : open));
            useGameStore.getState().replaceToken(updated, quickEdit.mapId);
          }}
        />
      )}

      {/* Create scene: blank or from a picture */}
      {createStart && (
        <CreateMapModal
          isOpen
          start={createStart === 'either' ? undefined : createStart}
          campaignId={campaign.id}
          campaignName={campaign.name}
          onClose={() => setCreateStart(null)}
          onCreated={handleCreated}
        />
      )}

      {copying && (
        <SceneCopyDialog
          kind={copying.kind}
          sourceName={copying.map.name}
          tableName={currentMap?.name}
          onSubmit={(request) => handleCopy(copying.kind, copying.map, request)}
          onClose={() => setCopying(null)}
        />
      )}

      {/* The token question, a dialog of its own, asked once here: the rows move between groups while it is open, and its ticks stay. */}
      {tableSwitch.pending && (
        <TokenTransferConfirmation
          title={SHOW}
          tokens={tableSwitch.tableTokens}
          fromMap={currentMap}
          targetMap={tableSwitch.pending}
          onConfirm={(ids) => { void tableSwitch.confirm(ids); }}
          onCancel={tableSwitch.cancel}
          isSwitching={tableSwitch.switching}
        />
      )}

      {moving && (
        <MoveToFolderDialog
          itemName={moving.name}
          current={moving.folder ?? null}
          folders={folders}
          onSubmit={async (folder) => {
            const refused = await placeMap(moving, { folder });
            if (!refused) setMoving(null);
            return refused;
          }}
          onClose={() => setMoving(null)}
        />
      )}

      {/* Edit scene */}
      {editingMap && (
        <EditMapModal
          isOpen={!!editingMap}
          map={editingMap}
          campaignId={campaign.id}
          onClose={() => setEditingMap(null)}
          onUpdated={handleUpdated}
          lightsDecideBy={lightsDecidingPeriod(campaign)}
        />
      )}
      <ConfirmDialog
        isOpen={!!uvttToConfirm}
        title={uvttImportTitle(uvttToConfirm?.decision)}
        icon={uvttToConfirm && !hasOutOfBounds(uvttToConfirm.decision.outOfBounds) ? FileUp : undefined}
        subtitle={uvttToConfirm?.file.name}
        message={uvttImportMessage(uvttToConfirm?.decision)}
        confirmLabel={
          uvttToConfirm && !hasOutOfBounds(uvttToConfirm.decision.outOfBounds)
            ? 'Import'
            : 'Import anyway'
        }
        variant="warning"
        onConfirm={handleConfirmUVTTImport}
        onCancel={() => setUvttToConfirm(null)}
        list={!!uvttToConfirm}
      >
        {uvttToConfirm && (
          <>
            <ListGroup name="Outside the picture" note={uvttImportNotes(uvttToConfirm.decision).outside} rows={uvttOutsideRows(uvttToConfirm.decision)} />
            {uvttToConfirm.decision.objectWalls > 0 && (
              <>
                <ListGroup name="Furniture" note={uvttImportNotes(uvttToConfirm.decision).furniture} rows={[{ id: 'furniture', symbol: <Armchair aria-hidden="true" />, title: 'Walls', trailing: <Value>{uvttToConfirm.decision.objectWalls}</Value> }]} />
                <ChoiceSegments
                  label="Furniture"
                  hideLabel
                  value={includeObjectWalls ? 'block' : 'through'}
                  onChange={(v) => setIncludeObjectWalls(v === 'block')}
                  options={[['through', 'Sight passes'], ['block', 'Blocks sight']]}
                  className={cn(SCENE_SEG, 'mt-3')}
                />
              </>
            )}
          </>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={!!mapToDelete}
        title={mapToDelete?.isTemplate ? 'Delete template' : 'Delete scene'}
        icon={Trash2}
        message="This cannot be undone."
        thing={mapToDelete ? { symbol: <MapIcon aria-hidden="true" />, title: mapToDelete.name } : undefined}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setMapToDelete(null);
          setDeletePicture(null);
          askedAboutRef.current = null;
        }}
      >
        {deletePicture !== null && (
          <ChoiceSegments
            label="Its picture in the Asset Library"
            value={deletePicture ? 'delete' : 'keep'}
            onChange={(v) => setDeletePicture(v === 'delete')}
            options={[['keep', 'Keep'], ['delete', 'Delete']]}
            className={SCENE_SEG}
          />
        )}
      </ConfirmDialog>
    </>
  );
}
