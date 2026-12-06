// ============================================
// MapManager: the Scenes panel (the Scenes tab)
//
// A campaign's maps are its scenes. Shown in the page's panel slot, or a
// sheet on a compact layout (InPanelContext). The search with Create scene
// (+) and Import UVTT beside it at the top (LibraryActions), a card per scene, and below them the scene templates, a section
// that folds (kept per device). A scene's card: Set active | Open to
// prepare, Set active | Back to the table on the scene being prepared, none
// on the active scene; ⋯ holds Duplicate…, Save as template…, Edit…,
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
// Scenes tab up to six pinned scenes come first as tiles, each with Show
// (Set active) and its pin, which unpins it; the pins are stored on the
// server (Map.pinnedAt, in pin order) and every GM page hears of a change
// (map:pinned). Then every scene as a compact card: picture, name, size and
// ⋯, which holds Set active, Open to prepare or Back to the table, and Pin
// or Unpin. Tapping a card opens its scene to prepare, or on the active
// scene while preparing another goes back to the table.
// ============================================

import { useState, useEffect, useCallback, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import {
  MapPin,
  Loader2,
  Pencil,
  Trash2,
  CheckCircle,
  AlertTriangle,
  Download,
  Eye,
  Copy,
  BookmarkPlus,
  LayoutTemplate,
  Ellipsis,
  ChevronDown,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Folder,
  FolderInput,
  List,
  Search,
  Pin,
  PinOff,
  Map as MapIcon,
  Play,
  Undo2,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useCompactLayout } from '@/contexts/LayoutContext';
import { useTableSwitch } from '@/hooks/useTableSwitch';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { api } from '@/services/api';
import mapService from '@/services/map.service';
import type { Asset, CampaignMap } from '@/types';
import type { MenuItem } from '@/components/ui/menu';
import CreateMapModal from './CreateMapModal';
import TokenTransferConfirmation from './TokenTransferConfirmation';
import EditMapModal from './EditMapModal';
import ScenesMenu from './ScenesMenu';
import { LibraryActions } from './LibraryScroll';
import IconButton from '@/components/ui/IconButton';
import SceneCopyDialog, { SCENE_BUTTON_SECONDARY, type SceneCopyKind } from './SceneCopyDialog';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import MoveToFolderDialog from './MoveToFolderDialog';
import { Input } from '@/components/ui';
import { folderName, folderOrderAfterMove, matchesSearch, positionAfterMove } from '@/utils/folders';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import SlideOver, { PanelTabsContext, SlideOverHeader } from '@/components/ui/SlideOver';
import { SectionHeader } from '@/components/ui/PanelHeader';
import { tabKeyTarget } from '@/utils/tabKeys';
import StatusPill from '@/components/ui/StatusPill';
import { optionalStorage } from '@/utils/optionalStorage';
import { assetAddressVersion, extractAssetId } from '@/utils/assetUrl';
import { pictureIsDrawn, rememberPictureAsset } from './map/paint/mapPicture';
import { usePaintStore } from '@/stores/paintStore';
import { dropDrafts, paintDraftStore } from './map/paint/paintDrafts';
import { apiErrorCode, apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import {
  uvttImportDecision,
  uvttImportMessage,
  uvttImportTitle,
  hasOutOfBounds,
} from '@/utils/uvttImport';
import type { UvttImportDecision } from '@/utils/uvttImport';
import { lightsDecidingPeriod } from '@/utils/lightsDecide';
import { wideTabSubtitle } from './sessionTabs';

interface MapManagerProps {
  isOpen: boolean;
  onClose: () => void;
}

/** How many scenes can be pinned; the server holds to it too. */
export const MAX_PINNED_SCENES = 6;

/** The Scenes panel's tall header, as the Library's (SlideOver's PanelTabsContext). */
const SCENES_HEADER = { title: 'Scenes', subtitle: wideTabSubtitle('scenes', true), icon: MapIcon, tabs: null };

/** The Scenes tab's view, kept per device: 'all' is one list of every scene, else the folders. */
export const SCENE_VIEW_KEY = 'mistwarden.sceneView';

/** The scene folders folded in a campaign, kept per device. */
const foldedFoldersKey = (campaignId: string) => `mistwarden.sceneFolders.${campaignId}`;

/** A scene's grid in short: "24×18 · 70 px". */
export const sceneGridInfo = (map: CampaignMap) => `${map.width}×${map.height} · ${map.gridSize} px`;

// ============================================
// Scene card
// ============================================

/** A scene's picture, or a map pin where it has none. */
function SceneThumb({ map, className }: { map: CampaignMap; className: string }) {
  const thumbnailId = extractAssetId(map.imageUrl);
  return (
    <div className={cn('shrink-0 overflow-hidden bg-canvas', className)}>
      {thumbnailId ? (
        <img
          src={api.getAssetThumbnailUrl(thumbnailId, 'maps') + assetAddressVersion(map.imageUrl)}
          alt=""
          className="h-full w-full object-cover"
          onError={(e) => {
            const t = e.target as HTMLImageElement;
            t.onerror = null;
            t.style.display = 'none';
          }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <MapPin className="w-6 h-6 text-ink-muted/40" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

interface SceneCardProps {
  map: CampaignMap;
  /** active: the table's scene; preparing: open on the GM's screen only; template: a scene template. */
  state: 'active' | 'preparing' | 'template' | 'other';
  menu: MenuItem[];
  /** What tapping the card does; none on the scene already on screen. */
  tap?: { label: string; title: string; run: () => void; busy: boolean };
  /** A spinner beside the name: its scene is being opened or made active. */
  busy?: boolean;
  /** A row of actions under the card (a template's Use template). */
  children?: React.ReactNode;
  /** Shows the folder it is in, as a search hit does. */
  showFolder?: boolean;
}

/** A compact card: picture, name, size and ⋯; the whole card is its tap, the ⋯ over it. */
function SceneCard({ map, state, menu, tap, busy, children, showFolder }: SceneCardProps) {
  const cardExit = useMotionExit({ opacity: 0, scale: 0.95 });
  const headingId = useId();

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={cardExit}
      className={cn('relative flex shrink-0 flex-col gap-2 rounded-xl border bg-paper p-2', state === 'active' ? 'border-brand' : 'border-ink/10')}
    >
      <div className="flex items-center gap-2.5">
        <SceneThumb map={map} className="h-[54px] w-[84px] rounded-lg" />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          <div className="flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1">
            {/* Wrapped, never cut short: the card grows with a long name. */}
            <h3 id={headingId} className="min-w-0 font-body text-sm leading-5 font-medium text-ink [overflow-wrap:anywhere]">{map.name}</h3>
            {state === 'active' && <StatusPill tone="accent">Active</StatusPill>}
            {state === 'preparing' && <StatusPill tone="info">Preparing</StatusPill>}
            {busy && <Loader2 className="w-4 h-4 animate-spin text-ink-muted" aria-label="Opening" />}
          </div>
          <p className="whitespace-nowrap text-xs text-ink-muted">{sceneGridInfo(map)}</p>
          {showFolder && map.folder && (
            <p className="flex max-w-full items-center gap-1 text-xs text-ink-muted">
              <Folder className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">In folder</span>
              <span className="[overflow-wrap:anywhere]">{map.folder}</span>
            </p>
          )}
        </div>
        {tap && (
          <button
            type="button"
            onClick={tap.run}
            disabled={tap.busy}
            aria-label={tap.label}
            aria-describedby={headingId}
            title={tap.title}
            className="absolute inset-0 rounded-xl hover:bg-ink/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-progress"
          />
        )}
        <ScenesMenu
          label={`More for ${map.name}`}
          sheetTitle={map.name}
          title={`More for ${map.name}`}
          items={menu}
          buttonClassName={cn(
            'relative -mr-1 inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-ink/5 hover:text-ink',
            'focus-visible:outline-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink aria-expanded:shadow-[inset_0_0_0_1px_var(--color-brand)]',
          )}
        >
          <Ellipsis className="w-5 h-5" aria-hidden="true" />
        </ScenesMenu>
      </div>
      {children && <div className="grid grid-cols-2 gap-2">{children}</div>}
    </motion.div>
  );
}

interface PinnedTileProps {
  map: CampaignMap;
  active: boolean;
  showing: boolean;
  onShow: () => void;
  onUnpin: () => void;
}

/** A pinned scene: its picture with the pin (which unpins it), its name, and Show, which makes it the active scene. */
function PinnedTile({ map, active, showing, onShow, onUnpin }: PinnedTileProps) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-brand/30 bg-paper">
      <div className="relative h-[70px]">
        <SceneThumb map={map} className="h-full w-full" />
        {/* The 22-px badge 6 px in from the corner; the button around it a finger's size. */}
        <span className="absolute top-0 right-0">
          <button
            type="button"
            onClick={onUnpin}
            aria-label={`Unpin ${map.name}`}
            title="Unpin"
            className="group inline-flex size-[34px] pointer-coarse:size-11 items-start justify-end rounded-bl-xl p-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
          >
            <span className="inline-flex size-[22px] items-center justify-center rounded-[7px] bg-black/55 text-white group-hover:bg-black/75">
              <Pin className="w-3.5 h-3.5" fill="currentColor" aria-hidden="true" />
            </span>
          </button>
        </span>
      </div>
      <p className="truncate px-2 pt-1.5 pb-0.5 text-[13px] font-medium text-ink" title={map.name}>{map.name}</p>
      <button
        type="button"
        onClick={onShow}
        disabled={active || showing}
        title={active ? 'The active scene' : `Make ${map.name} the active scene`}
        aria-label={active ? `${map.name} is active` : `Show ${map.name}`}
        className="mx-2 mt-1 mb-2 inline-flex h-8 pointer-coarse:h-11 items-center justify-center gap-1.5 rounded-lg bg-brand/16 text-[13px] text-brand-ink hover:bg-brand/24 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default disabled:hover:bg-brand/16"
      >
        {showing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        {active ? 'Active' : 'Show'}
      </button>
    </div>
  );
}

// ============================================
// MapManager (main component)
// ============================================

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
  // The Scenes or the Templates tab; the search applies to the one shown.
  const [tab, setTab] = useState<'scenes' | 'templates'>('scenes');
  const tabsId = useId();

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

  // Fetch maps when the panel opens; `quiet` after a change, without the spinner.
  const fetchMaps = useCallback(async (quiet = false) => {
    if (!campaign?.id) return;
    if (!quiet) setIsLoading(true);
    setError(null);
    try {
      const fetched = await mapService.getMaps(campaign.id);
      setMaps(fetched.maps);
      setFolders(fetched.folders);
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
    if (isOpen) {
      fetchMaps();
    }
  }, [isOpen, fetchMaps]);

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
        : `${map.name} is deleted. Its picture could not be deleted; delete it in the Asset Library.`);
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
      setError(apiErrorMessage(err) || 'Failed to import UVTT file.');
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
  const spinner = <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />;

  /** Move up and Move down, each disabled at its end. */
  const moveRows = (up: (() => void) | null, down: (() => void) | null): MenuItem[] => [
    { kind: 'command', id: 'move-up', label: 'Move up', icon: ArrowUp, run: () => up?.(), busy: { active: !up, label: 'Move up (already first)' } },
    { kind: 'command', id: 'move-down', label: 'Move down', icon: ArrowDown, run: () => down?.(), busy: { active: !down, label: 'Move down (already last)' } },
  ];
  const sceneMoves = (map: CampaignMap): MenuItem[] => {
    // One list by name has no folders or order to move a scene in.
    if (flat) return [];
    const at = (dir: -1 | 1) => {
      const position = positionAfterMove(scenes, map, dir);
      return position === null ? null : () => { void placeMap(map, { position }).then((refused) => refused && setError(refused)); };
    };
    return [
      { kind: 'command', id: 'move-to-folder', label: 'Move to folder…', icon: FolderInput, run: () => setMoving(map) },
      ...moveRows(at(-1), at(1)),
    ];
  };
  /** Show this scene to the table (Set active); the token question comes under its card, or under the pins. */
  const setActive = (map: CampaignMap) => { setError(null); void tableSwitch.requestSwitch(map); };
  const sceneMenu = (map: CampaignMap, active: boolean): MenuItem[] => {
    const preparing = map.id === preparedMapId;
    const shown: MenuItem[] = active ? [] : [
      { kind: 'command', id: 'set-active', label: 'Set active', icon: Play, title: 'Set as active scene', run: () => setActive(map), busy: { active: switchingToId === map.id, label: 'Setting active…' } },
      preparing
        ? { kind: 'command', id: 'back-to-table', label: 'Back to the table', icon: Undo2, title: 'Stop preparing and return to the scene the table is on', run: () => { void handleBackToTable(); } }
        : { kind: 'command', id: 'prepare', label: 'Open to prepare', icon: Eye, title: 'Open on your screen only, while the players stay on the active scene', run: () => { void handleOpenToPrepare(map); }, busy: { active: openingId === map.id, label: 'Opening…' } },
    ];
    const pin: MenuItem = map.pinnedAt
      ? { kind: 'command', id: 'pin', label: 'Unpin', icon: PinOff, run: () => { void togglePin(map); } }
      : { kind: 'command', id: 'pin', label: 'Pin', icon: Pin, title: 'Pin to the top of the Scenes tab', run: () => { void togglePin(map); }, busy: { active: pins.length >= MAX_PINNED_SCENES, label: `Pin (${MAX_PINNED_SCENES} pinned already)` } };
    return [...shown, pin, { kind: 'separator', id: 'sep-show' }, ...sceneRows(map, active)];
  };
  const sceneRows = (map: CampaignMap, active: boolean): MenuItem[] => [
    ...(flat ? [] : [...sceneMoves(map), { kind: 'separator', id: 'sep-move' } as const]),
    { kind: 'command', id: 'duplicate', label: 'Duplicate…', icon: Copy, run: () => setCopying({ kind: 'duplicate', map }) },
    { kind: 'command', id: 'save-as-template', label: 'Save as template…', icon: BookmarkPlus, run: () => setCopying({ kind: 'saveAsTemplate', map }) },
    { kind: 'command', id: 'edit', label: 'Edit…', icon: Pencil, run: () => setEditingMap(map) },
    { kind: 'command', id: 'export', label: 'Export as .uvtt file', icon: Download, run: () => { void handleExport(map); } },
    { kind: 'separator', id: 'sep' },
    {
      kind: 'command', id: 'delete', label: 'Delete…', icon: Trash2, tone: 'danger', run: () => handleDeleteClick(map),
      busy: { active, label: "Can't delete active scene" },
    },
  ];
  const templateMenu = (map: CampaignMap): MenuItem[] => [
    { kind: 'command', id: 'move-to-folder', label: 'Move to folder…', icon: FolderInput, run: () => setMoving(map) },
    { kind: 'command', id: 'edit', label: 'Edit…', icon: Pencil, run: () => setEditingMap(map) },
    { kind: 'command', id: 'duplicate', label: 'Duplicate…', icon: Copy, run: () => setCopying({ kind: 'duplicateTemplate', map }) },
    { kind: 'separator', id: 'sep' },
    { kind: 'command', id: 'delete', label: 'Delete…', icon: Trash2, tone: 'danger', run: () => handleDeleteClick(map) },
  ];
  /** The token question, under the card or tile of the scene being switched to. */
  const switchQuestion = (map: CampaignMap) => tableSwitch.pending?.id === map.id && (
    <TokenTransferConfirmation
      tokens={tableSwitch.tableTokens}
      fromMap={currentMap}
      targetMap={map}
      onConfirm={(ids) => { void tableSwitch.confirm(ids); }}
      onCancel={tableSwitch.cancel}
      isSwitching={tableSwitch.switching}
    />
  );

  const query = search.trim();
  // The pins head the Scenes tab while it is not searched; a pinned scene's token question is asked there.
  const pinsShown = tab === 'scenes' && !query && !isLoading && pins.length > 0;
  /** The heading over the scenes in no folder, where pins or folders stand beside them. */
  const noFolderShown = scenes.some((m) => !m.folder) && (pinsShown || scenes.some((m) => m.folder));

  /**
   * A scene's card and, under the card being switched to, the token question.
   * Its tap opens it to prepare, or, on the active scene while another is
   * prepared, goes back to the table; the scene on screen has none.
   */
  const renderScene = (map: CampaignMap, showFolder = false) => {
    const active = map.id === activeMapId;
    const preparing = map.id === preparedMapId;
    const tap = active
      ? (preparedMapId ? { label: 'Back to the table', title: 'Stop preparing and return to the scene the table is on', run: () => { void handleBackToTable(); }, busy: false } : undefined)
      : preparing
        ? undefined
        : { label: 'Open to prepare', title: 'Open on your screen only, while the players stay on the active scene', run: () => { void handleOpenToPrepare(map); }, busy: openingId === map.id };
    return (
      <div key={map.id} className="flex shrink-0 flex-col gap-2">
        <SceneCard
          map={map}
          state={active ? 'active' : preparing ? 'preparing' : 'other'}
          menu={sceneMenu(map, active)}
          tap={tap}
          busy={openingId === map.id || switchingToId === map.id}
          showFolder={showFolder}
        />
        {!(pinsShown && map.pinnedAt) && switchQuestion(map)}
      </div>
    );
  };

  const hits = query ? (tab === 'scenes' ? scenes : templates).filter((m) => matchesSearch(m.name, query)) : [];
  const countIn = (path: string) => scenes.filter((m) => m.folder === path || m.folder?.startsWith(`${path}/`)).length;
  const folderMenu = (path: string): MenuItem[] => {
    const at = (dir: -1 | 1) => (folderOrderAfterMove(folders, path, dir) ? () => { void moveFolder(path, dir); } : null);
    return moveRows(at(-1), at(1));
  };
  /** A folder's row: it folds and unfolds, and its ⋯ moves it among its siblings. */
  const folderRow = (path: string) => {
    const open = !folded.has(path);
    const name = folderName(path);
    const count = countIn(path);
    return (
      // pr-[5px]: the card's border and padding less its button's -mr-1, so every ⋯ sits in one column.
      <div key={`folder:${path}`} className="flex shrink-0 items-center gap-1 pr-[5px]">
        <button
          type="button"
          onClick={() => toggleFolder(path)}
          aria-expanded={open}
          aria-label={`${name}, ${count} scene${count === 1 ? '' : 's'}`}
          title={open ? `Fold ${name}` : `Show ${name}`}
          // The chevron 4 px in from the cards' edge at the top level, as the section labels.
          className="flex min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-transparent px-1 text-left text-sm font-medium text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          {open ? <ChevronDown className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />}
          <Folder className="w-[18px] h-[18px] shrink-0 text-brand-ink" strokeWidth={1.8} aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
          <span className="shrink-0 rounded-full bg-ink/10 px-u8 py-0.5 text-xs font-medium tabular-nums text-warm-gray">{count}</span>
        </button>
        <ScenesMenu
          label={`More for folder ${name}`}
          sheetTitle={name}
          title={`More for folder ${name}`}
          items={folderMenu(path)}
          buttonClassName={cn(
            'inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink aria-expanded:border-brand',
          )}
        >
          <Ellipsis className="w-5 h-5" aria-hidden="true" />
        </ScenesMenu>
      </div>
    );
  };

  /**
   * A folder's row, then one block under its line with its scenes and its
   * subfolders, so a subfolder sits at its sibling cards' edge and every
   * level has one unbroken line.
   */
  const folderTree = (parent: string | null): ReactNode[] =>
    folders
      .filter((path) => (parent === null ? !path.includes('/') : path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes('/')))
      .flatMap((path) => {
        if (folded.has(path)) return [folderRow(path)];
        const inside = scenes.filter((m) => m.folder === path);
        const sub = folderTree(path);
        if (inside.length === 0 && sub.length === 0) return [folderRow(path)];
        return [
          folderRow(path),
          <div key={`in:${path}`} className="ml-[7px] flex shrink-0 flex-col gap-2 border-l border-ink/10 pl-2">
            {inside.map((map) => renderScene(map))}
            {sub}
          </div>,
        ];
      });

  const templateButton = (map: CampaignMap) => (
    <button
      type="button"
      onClick={() => { void handleUseTemplate(map); }}
      disabled={openingId === map.id}
      title="Makes a fresh copy of this template and opens it on your screen only, to prepare"
      className={cn(SCENE_BUTTON_SECONDARY, 'col-span-2')}
    >
      {openingId === map.id && spinner}
      Use template
    </button>
  );

  const tabs = [
    { id: 'scenes', label: 'Scenes', icon: MapIcon },
    { id: 'templates', label: 'Templates', icon: LayoutTemplate, count: templates.length },
  ] as const;
  const tabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = tabKeyTarget(e.key, tabs.findIndex((t) => t.id === tab), tabs.length);
    if (next === null) return;
    e.preventDefault();
    setTab(tabs[next].id);
    document.getElementById(`${tabsId}-${tabs[next].id}`)?.focus();
  };
  /** A group's label in the list: 16 px in, as the folder rows' chevrons. */
  const listLabel = (title: string, icon?: ReactNode) => (
    <h3 className="flex items-center gap-1.5 px-1 font-body pt-2.5 pb-1.5 text-xs font-medium text-ink-muted">{icon}{title}</h3>
  );

  return (
    <>
      <SlideOver
        open={isOpen}
        onClose={onClose}
        className="flex h-full max-w-xl flex-col overflow-hidden bg-paper-white shadow-2xl"
      >
        {/* The head stays put, the list scrolling under its shadow. */}
        <div className="relative z-10 shrink-0 pb-2.5 shadow-[0_6px_10px_-6px_rgb(0_0_0/0.6)]">
          <PanelTabsContext.Provider value={SCENES_HEADER}>
            <SlideOverHeader title="Scenes" count={scenes.length} countLabel={`${scenes.length} scenes`} />
          </PanelTabsContext.Provider>

          {/* As the Library's Tokens · Creatures · Spells · Items tiles (LibraryTabs), the line 14 px under them. */}
          <div className="border-b border-ink/10 pb-3.5">
            <div role="tablist" aria-label="Scenes or templates" onKeyDown={tabKey} className="mx-3 grid grid-cols-2 gap-2">
              {tabs.map((t) => {
                const on = t.id === tab;
                return (
                  <button
                    key={t.id}
                    id={`${tabsId}-${t.id}`}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    aria-controls={`${tabsId}-panel`}
                    tabIndex={on ? 0 : -1}
                    onClick={() => setTab(t.id)}
                    className={cn(
                      'flex h-[62px] min-w-0 flex-col items-center justify-center gap-[5px] whitespace-nowrap rounded-[14px] border text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                      on ? 'border-brand bg-brand/18 font-semibold text-brand-ink' : 'border-ink/14 bg-ink/4 font-medium text-ink-secondary hover:bg-ink/8 hover:text-ink',
                    )}
                  >
                    <t.icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="flex items-center">
                      {t.label}
                      {'count' in t && <span className="ml-1.5 rounded-full bg-ink/10 px-1.5 text-[11px] font-medium leading-4 tabular-nums text-warm-gray">{t.count}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2 px-3 pt-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 w-[18px] h-[18px] text-ink-muted" aria-hidden="true" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tab === 'scenes' ? 'Search scenes' : 'Search templates'}
                aria-label={tab === 'scenes' ? 'Search scenes' : 'Search templates'}
                className="h-10 pl-10 text-sm"
              />
            </div>
            <LibraryActions
              add={{ label: 'Create scene', run: () => setCreateStart('either') }}
              imports={[{
                kind: 'command', id: 'uvtt', label: 'Import UVTT', run: () => uvttInputRef.current?.click(),
                title: 'Import UVTT: a .uvtt or .dd2vtt file (Dungeondraft, DunGen, Dungeon Alchemist, etc.)',
                busy: { active: isImportingUVTT, label: 'Importing UVTT...' },
              }]}
            />
            {tab === 'scenes' && (
              <IconButton
                icon={flat ? List : Folder}
                label="All scenes"
                title={flat ? 'All scenes in one list: press for the folders' : 'Folders: press for all scenes in one list'}
                aria-pressed={flat}
                active={flat}
                onClick={toggleFlat}
                className="h-auto! w-[38px]! self-stretch pointer-coarse:w-11!"
              />
            )}
            <input
              ref={uvttInputRef}
              type="file"
              accept=".uvtt,.dd2vtt,.df2vtt"
              onChange={handleUVTTImport}
              className="hidden"
            />
          </div>

        </div>

        {(error ?? tableSwitch.error ?? notice ?? importSuccess) && (
          <div className="shrink-0 space-y-2 px-3 pt-3">
            {(error ?? tableSwitch.error) && (
              <div className="p-3 bg-danger/10 border border-danger/20 rounded-lg text-danger-ink text-sm flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                {error ?? tableSwitch.error}
              </div>
            )}
            {notice && (
              <div role="status" className="p-3 bg-brand/10 border border-brand/30 rounded-lg text-brand-ink text-sm flex items-start gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                {notice}
              </div>
            )}
            {importSuccess && (
              <div className="p-3 bg-brand/10 border border-brand/30 rounded-lg text-brand-ink text-sm flex items-start gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                {importSuccess}
              </div>
            )}
          </div>
        )}

        <div
          id={`${tabsId}-panel`}
          role="tabpanel"
          aria-label={tab === 'scenes' ? 'Scenes' : 'Templates'}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain scroll-py-u8 px-3 pb-4"
        >
          {query ? (
            <section aria-label="Search results" className="flex shrink-0 flex-col gap-2 pt-2.5">
              <SectionHeader title="Results" count={hits.length} className="px-1" />
              {hits.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">{tab === 'scenes' ? 'No scene is named like that.' : 'No template is named like that.'}</p>}
              <AnimatePresence>
                {hits.map((map) => (map.isTemplate
                  ? (
                    <SceneCard key={map.id} map={map} state="template" menu={templateMenu(map)} showFolder>
                      {templateButton(map)}
                    </SceneCard>
                  )
                  : renderScene(map, true)))}
              </AnimatePresence>
            </section>
          ) : tab === 'templates' ? (
            <div className="flex shrink-0 flex-col gap-2 pt-2.5">
              {templates.length === 0 && (
                <p className="px-1 text-[0.8125rem] leading-[18px] text-ink-muted">No templates yet. Save as template… in a scene’s ⋯ keeps one for this campaign.</p>
              )}
              <AnimatePresence>
                {templates.map((map) => (
                  <SceneCard key={map.id} map={map} state="template" menu={templateMenu(map)}>
                    {templateButton(map)}
                  </SceneCard>
                ))}
              </AnimatePresence>
              <p className="px-1 text-[0.8125rem] leading-[18px] text-ink-muted">Templates are never active and never reach players.</p>
            </div>
          ) : isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-label="Loading scenes" />
            </div>
          ) : scenes.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-muted">No scenes yet. Create scene (+) or Import UVTT makes the first.</p>
          ) : (
            <>
              {pinsShown && (
                <section aria-label="Pinned" className="flex shrink-0 flex-col pb-2">
                  {listLabel('Pinned', <Pin className="w-[13px] h-[13px]" fill="currentColor" aria-hidden="true" />)}
                  <div className="flex flex-col gap-2">
                    <div className="grid grid-cols-2 gap-2">
                      {pins.map((map) => (
                        <PinnedTile
                          key={map.id}
                          map={map}
                          active={map.id === activeMapId}
                          showing={switchingToId === map.id}
                          onShow={() => setActive(map)}
                          onUnpin={() => { void togglePin(map); }}
                        />
                      ))}
                    </div>
                    {pins.map((map) => switchQuestion(map))}
                  </div>
                </section>
              )}
              {flat ? (
                <>
                  {pinsShown && listLabel('All scenes')}
                  <div className={cn('flex shrink-0 flex-col gap-2', !pinsShown && 'pt-2.5')}>
                    <AnimatePresence>
                      {[...scenes].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })).map((map) => renderScene(map, true))}
                    </AnimatePresence>
                  </div>
                </>
              ) : (
                <>
                  {noFolderShown && listLabel('No folder')}
                  <div className={cn('flex shrink-0 flex-col gap-2', !pinsShown && !noFolderShown && 'pt-2.5')}>
                    <AnimatePresence>
                      {scenes.filter((m) => !m.folder).map((map) => renderScene(map))}
                      {folderTree(null)}
                    </AnimatePresence>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </SlideOver>

      {/* Create scene: blank or from a picture */}
      {createStart && (
        <CreateMapModal
          isOpen
          start={createStart === 'either' ? undefined : createStart}
          campaignId={campaign.id}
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
        message={uvttImportMessage(uvttToConfirm?.decision)}
        confirmLabel={
          uvttToConfirm && !hasOutOfBounds(uvttToConfirm.decision.outOfBounds)
            ? 'Import'
            : 'Import anyway'
        }
        variant="warning"
        onConfirm={handleConfirmUVTTImport}
        onCancel={() => setUvttToConfirm(null)}
      >
        {uvttToConfirm && uvttToConfirm.decision.objectWalls > 0 && (
          <ChoiceSegments
            label="Furniture"
            value={includeObjectWalls ? 'block' : 'through'}
            onChange={(v) => setIncludeObjectWalls(v === 'block')}
            options={[['through', 'Sight passes'], ['block', 'Blocks sight']]}
          />
        )}
      </ConfirmDialog>
      <ConfirmDialog
        isOpen={!!mapToDelete}
        title={mapToDelete?.isTemplate ? 'Delete template' : 'Delete scene'}
        message={`Delete "${mapToDelete?.name}"? This cannot be undone.`}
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
          />
        )}
      </ConfirmDialog>
    </>
  );
}
