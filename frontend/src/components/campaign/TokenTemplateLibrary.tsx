/**
 * TokenTemplateLibrary
 * GM slide-over panel for browsing, creating, editing, and placing saved token templates.
 * Tokens saved here can be reused across maps and copied to other campaigns.
 */

import { statBlockIcon } from '@/utils/tokenIcons';
import TokenSymbol from './TokenSymbol';
import { useState, useEffect, useCallback, useId, useRef, type ReactNode } from 'react';
import {
  Stamp,
  Pencil,
  Trash2,
  Copy,
  ChevronDown,
  ChevronRight,
  Upload,
  Shield,
  Heart,
  Footprints,
  Loader2,
  CircleUserRound,
  Image as ImageIcon,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import api from '@/services/api';
import { apiErrorMessage } from '@/utils/errors';
import { STAT_BLOCK_LIMITS } from '@/constants/statBlockLimits';
import { playedGameSystem } from '@/constants/game-systems';
import type { TokenTemplate, NpcStatBlock, Campaign } from '@/types';
import { TokenType, AssetType, AssetScope, CampaignRole } from '@/types';
import type { TokenDisplayMode } from '@/types';
import StatBlockEditor, { type StatSection } from './npc-stat-blocks/StatBlockEditor';
import Button from '@/components/ui/Button';
import SlideOver, { SlideOverHeader } from '@/components/ui/SlideOver';
import { LibraryScroll } from './LibraryScroll';
import { LibraryFilterRow, LibrarySearch, LibraryStatus, OpenedRowActions } from './LibraryControls';
import ScenesMenu from './ScenesMenu';
import { LIST_SCROLL, NONE, RowMore, useRowMenu } from './panelList';
import { RowGroup } from '@/components/ui/Row';
import SheetRow, { SheetRowButton } from '@/components/sheet/SheetRow';
import { FilterSelect } from './LibraryRow';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { useServerConfigQuery } from '@/hooks/queries';
import { getUploadLimit, formatUploadLimit } from '@/utils/uploadLimits';
import { printedStatBlock } from '@/utils/companionPrinted';
import { assetNameFrom } from '@/utils/assetName';
import { useAutofocusMark } from '@/hooks/useFocusTrap';
import { cn } from '@/utils/cn';
import NumberField from '@/components/ui/NumberField';
import { toQuarter } from '@/utils/tokenSize';
import { DISPOSITION_WORDS } from '@/utils/tokenColours';
import { EditorField, EditorHead, EditorSwitch, EditorWindow } from './EditorWindow';
import { AREA_BOX, FIELD_BOX, NUMBER_BOX } from './npcEditor/shared';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { SCENE_SEG } from '@/components/ui/SettingsBlocks';
import FramedPicture from '@/components/assets/FramedPicture';
import { Block, Hint } from '@/components/ui/Block';

function defaultStatBlockForNpc(): NpcStatBlock {
  return {
    ac: 10,
    speed: '30 ft.',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  };
}

// ============================================
// Props
// ============================================

interface TokenTemplateLibraryProps {
  isOpen: boolean;
  onClose: () => void;
}

// ============================================
// Component
// ============================================

export default function TokenTemplateLibrary({ isOpen, onClose }: TokenTemplateLibraryProps) {
  const { campaign, viewedMap } = useCampaign();

  // ── Data state ──
  const [templates, setTemplates] = useState<TokenTemplate[]>([]);
  const [total, setTotal] = useState(0);
  // The last request without search or filter found nothing: then there is nothing to filter.
  const [noneAtAll, setNoneAtAll] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── Search ──
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The search the list was last asked for, so opening is not a change to search for. */
  const searchedFor = useRef('');

  // ── UI state ──
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<TokenTemplate | null>(null);
  // The template whose Delete button was clicked, until it is confirmed or cancelled.
  const [templateToDelete, setTemplateToDelete] = useState<TokenTemplate | null>(null);
  const { menu, setMenu, toggleMenu, handlers: menuHandlers } = useRowMenu();
  // The template being copied, while the copy is on its way: one at a time.
  const [copyingId, setCopyingId] = useState<string | null>(null);
  // What the last copy did, named for the campaign it went to.
  const [notice, setNotice] = useState<string | null>(null);
  const [gmCampaigns, setGmCampaigns] = useState<Campaign[]>([]);

  // ── Fetch templates ──
  const fetchTemplates = useCallback(async () => {
    if (!campaign) return;
    setIsLoading(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.listTokenTemplates(campaign.id, {
        search: searchQuery || undefined,
        type: typeFilter || undefined,
        limit: 100,
        offset: 0,
      });
      setTemplates(result.templates);
      setTotal(result.total);
      if (!searchQuery && !typeFilter) setNoneAtAll(result.total === 0);
    } catch {
      setError('Failed to load token templates.');
    } finally {
      setIsLoading(false);
    }
  }, [campaign, searchQuery, typeFilter]);

  useEffect(() => {
    if (!isOpen || !campaign) return;
    fetchTemplates();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fetches on opening and on a type change; typing searches through the debounce below
  }, [isOpen, campaign?.id, typeFilter]);

  // Debounced search, once the text has changed: opening loads the list
  // already, and a second load would clear a message just shown.
  useEffect(() => {
    if (!isOpen || searchQuery === searchedFor.current) return;
    searchedFor.current = searchQuery;
    clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => fetchTemplates(), 300);
    return () => clearTimeout(searchTimeoutRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the search text changes, after a pause in typing
  }, [searchQuery]);

  // Fetch campaigns user is GM of (for copy-to feature)
  useEffect(() => {
    if (!isOpen) return;
    api.listCampaigns().then(({ campaigns }) => {
      setGmCampaigns(
        campaigns.filter(
          (c) => c.userRole === CampaignRole.GM && c.id !== campaign?.id
        )
      );
    }).catch(() => {});
  }, [isOpen, campaign?.id]);

  // ── Place template on map ──
  const handlePlace = useCallback(async (template: TokenTemplate) => {
    if (!campaign || !viewedMap) return;
    setPlacingId(template.id);

    const position = {
      x: Math.floor(viewedMap.width / 2),
      y: Math.floor(viewedMap.height / 2),
    };

    try {
      const tokenPayload = {
        name: template.name,
        imageUrl: template.imageUrl || '',
        position,
        size: template.size || { width: 1, height: 1 },
        type: template.type || TokenType.OBJECT,
        displayMode: template.displayMode || 'pog',
        disposition: template.disposition || null,
        hp: template.hp || null,
        showHpBar: template.showHpBar || false,
        visible: true,
        controlledBy: null,
        conditions: [],
        notes: template.notes || '',
        initiative: null,
        statBlock: template.statBlock || null,
        sightRadius: template.sightRadius ?? 0,
      };

      const result = await api.addToken(
        campaign.id,
        viewedMap.id,
        tokenPayload
      );
      useGameStore.getState().addToken(result.token, viewedMap.id);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to place token on map.');
    } finally {
      setPlacingId(null);
    }
  }, [campaign, viewedMap]);

  // ── Delete template ──
  const handleDelete = useCallback(async (id: string) => {
    if (!campaign) return;
    setTemplateToDelete(null);
    try {
      await api.deleteTokenTemplate(campaign.id, id);
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      setTotal((prev) => prev - 1);
      if (expandedId === id) setExpandedId(null);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to delete template.');
    }
  }, [campaign, expandedId]);

  // ── Edit ──
  const handleEdit = useCallback((template: TokenTemplate) => {
    setEditingTemplate(template);
    setShowForm(true);
  }, []);

  const closeForm = useCallback(() => {
    setShowForm(false);
    setEditingTemplate(null);
  }, []);

  // ── Copy to campaign ──
  const handleCopyToCampaign = useCallback(async (template: TokenTemplate, target: Campaign) => {
    if (!campaign || copyingId) return;
    setCopyingId(template.id);
    setNotice(null);
    setError(null);
    try {
      await api.copyTokenTemplateToCampaign(campaign.id, template.id, target.id);
      setNotice(`Copied “${template.name}” to ${target.name}.`);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to copy template.');
    } finally {
      setCopyingId(null);
    }
  }, [campaign, copyingId]);

  const bare = noneAtAll && total === 0 && !searchQuery && !typeFilter;
  const menuTemplate = menu ? templates.find((t) => t.id === menu.key) : undefined;

  return (
    <>
    <SlideOver
      open={isOpen}
      onClose={onClose}
      side="left"
      backdropClassName="bg-black/40"
      className="max-w-md bg-paper-white shadow-2xl flex flex-col"
    >
      {/* Header */}
      <SlideOverHeader icon={Stamp} title="Token Templates" />

      {/* Search & Filters */}
      <LibrarySearch
        noun="templates"
        value={searchQuery}
        onChange={setSearchQuery}
        add={{ label: 'New template', run: () => { setEditingTemplate(null); setShowForm(true); } }}
        filters={bare ? undefined : (
          <LibraryFilterRow>
          <FilterSelect
            widest={['Objects', 'NPCs', 'Players']}
            short={typeFilter === '' ? 'Type' : typeFilter === 'npc' ? 'NPCs' : `${typeFilter.charAt(0).toUpperCase()}${typeFilter.slice(1)}s`}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Token type"
          >
            <option value="">All types</option>
            <option value="object">Objects</option>
            <option value="npc">NPCs</option>
            <option value="player">Players</option>
          </FilterSelect>
          </LibraryFilterRow>
        )}
      />

      <LibraryScroll className={LIST_SCROLL}>
        <div {...menuHandlers}>
          <LibraryStatus message={notice ? { ok: true, text: notice } : null} />
          <LibraryStatus message={error ? { ok: false, text: error } : null} />
          {isLoading && templates.length === 0 ? (
            <p className={NONE}>Loading templates.</p>
          ) : templates.length === 0 ? (
            <p className={NONE}>{searchQuery || typeFilter ? 'No templates match.' : 'No saved token templates yet. Save tokens from the map or create a new template.'}</p>
          ) : (
            <RowGroup as="div" title={searchQuery.trim() ? 'Results' : 'All templates'} count={total}>
              {templates.map((template) => (
                <TemplateRow
                  key={template.id}
                  template={template}
                  open={expandedId === template.id}
                  placing={placingId === template.id}
                  onToggle={() => setExpandedId(expandedId === template.id ? null : template.id)}
                  onPlace={() => handlePlace(template)}
                  more={<RowMore name={template.name} menuKey={template.id} open={menu?.key === template.id} onPress={toggleMenu} />}
                />
              ))}
            </RowGroup>
          )}
        </div>
      </LibraryScroll>
    </SlideOver>
    {showForm && (
      // Keyed on the template, so another one starts from its own values.
      <TemplateForm
        key={editingTemplate?.id ?? 'new'}
        campaignId={campaign?.id || ''}
        editingTemplate={editingTemplate}
        onCreated={(t) => {
          setTemplates((prev) => [t, ...prev]);
          setTotal((prev) => prev + 1);
          closeForm();
        }}
        onEdited={(t) => {
          setTemplates((prev) => prev.map((x) => x.id === t.id ? t : x));
          closeForm();
        }}
        onCancel={closeForm}
      />
    )}
    {menu && menuTemplate && (
      <ScenesMenu
        key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
        label={`More for ${menuTemplate.name}`}
        sheetTitle={menuTemplate.name}
        asPanel
        opened={menu}
        align={menu.align}
        onClose={() => setMenu(null)}
        items={[
          { kind: 'command' as const, id: 'edit', label: 'Edit', icon: Pencil, run: () => handleEdit(menuTemplate) },
          gmCampaigns.length > 0
            ? { kind: 'command' as const, id: 'copy', label: 'Copy to campaign', icon: Copy, disabled: copyingId !== null, children: gmCampaigns.map((c) => ({ id: c.id, label: c.name, run: () => void handleCopyToCampaign(menuTemplate, c) })) }
            : { kind: 'command' as const, id: 'copy', label: 'Copy to campaign', icon: Copy, note: 'No other campaigns where you are DM.', disabled: true, run: () => {} },
          { kind: 'separator' as const, id: 'sep' },
          { kind: 'command' as const, id: 'delete', label: 'Delete', icon: Trash2, tone: 'danger' as const, run: () => setTemplateToDelete(menuTemplate) },
        ]}
      />
    )}
    <ConfirmDialog
      isOpen={templateToDelete !== null}
      title="Delete token template"
      icon={Trash2}
      subtitle={templateToDelete?.name}
      message="Delete it from this campaign? Tokens already on a map stay. This cannot be undone."
      confirmLabel="Delete"
      variant="danger"
      onConfirm={() => templateToDelete && handleDelete(templateToDelete.id)}
      onCancel={() => setTemplateToDelete(null)}
    />
    </>
  );
}

// ============================================
// Template Row
// ============================================

const TYPE_WORDS: Record<string, string> = { object: 'Object', npc: 'NPC', player: 'Player' };

/** A template on the sheet's row: its token in the ring, type, footprint and note; opened, "Place" and the row's "...". */
function TemplateRow({ template, open, placing, onToggle, onPlace, more }: {
  template: TokenTemplate;
  open: boolean;
  placing: boolean;
  onToggle: () => void;
  onPlace: () => void;
  more: ReactNode;
}) {
  const stats = template.statBlock as NpcStatBlock | null;
  const facts = [
    ...(stats?.ac != null ? [{ icon: <Shield aria-hidden="true" />, label: 'AC', value: stats.ac }] : []),
    ...(template.hp ? [{ icon: <Heart aria-hidden="true" />, label: 'Hit points', value: `${template.hp.current} / ${template.hp.max}${template.hp.temp > 0 ? ` +${template.hp.temp} temporary` : ''}` }] : []),
    ...(stats?.speed ? [{ icon: <Footprints aria-hidden="true" />, label: 'Speed', value: stats.speed }] : []),
  ];
  return (
    <SheetRow
      menuKey={template.id}
      bare
      symbol={template.imageUrl ? (
        <FramedPicture src={api.storedAssetSrc(template.imageUrl, 'tokens')} alt={template.name} className="size-10 rounded-full object-cover" />
      ) : (
        <TokenSymbol icon={statBlockIcon(template.statBlock)} name={template.name} type={template.type} disposition={template.disposition} className="size-10" />
      )}
      title={template.name}
      parts={[TYPE_WORDS[template.type] ?? TYPE_WORDS.object, `${template.size.width} × ${template.size.height}`, ...(template.notes ? [template.notes] : [])]}
      trailing={open ? (
        <OpenedRowActions>
          <SheetRowButton onClick={onPlace} disabled={placing} aria-label="Place on map">Place</SheetRowButton>
          {more}
        </OpenedRowActions>
      ) : undefined}
      open={open}
      onToggle={onToggle}
      details={{ facts }}
    />
  );
}

// ============================================
// Template Form — Create & Edit
// ============================================

/** The most hit points a token can have, as the server allows. */
const MAX_TEMPLATE_HP = 99999;

/**
 * The Max HP box as a number: null when it is empty, meaning no hit points,
 * and undefined when it holds something that is not a valid maximum.
 */
function readTemplateHpMax(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > MAX_TEMPLATE_HP) return undefined;
  return value;
}

/**
 * The fields of an edited template that differ from what is stored, so an
 * update sends only what the GM changed and leaves the rest as it is: a
 * template's current hit points, a stat block on a template that is not an
 * NPC, and anything the form does not show.
 */
function changedTemplateFields(
  original: TokenTemplate,
  form: Partial<TokenTemplate>,
  hpMax: number | null
): Partial<TokenTemplate> {
  const changes: Partial<TokenTemplate> = {};
  if (form.name !== original.name) changes.name = form.name;
  if ((form.imageUrl ?? null) !== (original.imageUrl ?? null)) changes.imageUrl = form.imageUrl;
  if (form.type !== original.type) changes.type = form.type;
  if ((form.disposition ?? null) !== (original.disposition ?? null)) changes.disposition = form.disposition;
  if (form.displayMode !== original.displayMode) changes.displayMode = form.displayMode;
  if (form.size?.width !== original.size?.width || form.size?.height !== original.size?.height) {
    changes.size = form.size;
  }
  if ((form.notes ?? null) !== (original.notes ?? null)) changes.notes = form.notes;
  if (form.showHpBar !== original.showHpBar) changes.showHpBar = form.showHpBar;

  // A new maximum keeps the template's damage and temporary hit points: full
  // stays full, and anything less is kept, capped at the new maximum.
  const stored = original.hp ?? null;
  if (hpMax !== (stored?.max ?? null)) {
    if (hpMax === null) {
      changes.hp = null;
    } else if (stored) {
      const full = stored.current >= stored.max;
      changes.hp = { current: full ? hpMax : Math.min(stored.current, hpMax), max: hpMax, temp: stored.temp ?? 0 };
    } else {
      changes.hp = { current: hpMax, max: hpMax, temp: 0 };
    }
  }

  // The stat block editor is offered for NPCs only. One kept on another kind
  // of template is left alone; turning an NPC into something else clears it,
  // as the form always has.
  if (form.type === TokenType.NPC) {
    if (form.statBlock !== original.statBlock) changes.statBlock = form.statBlock;
  } else if (original.type === TokenType.NPC && original.statBlock) {
    changes.statBlock = null;
  }

  return changes;
}

interface TemplateFormProps {
  campaignId: string;
  editingTemplate: TokenTemplate | null;
  onCreated: (t: TokenTemplate) => void;
  onEdited: (t: TokenTemplate) => void;
  onCancel: () => void;
}

export function TemplateForm({ campaignId, editingTemplate, onCreated, onEdited, onCancel }: TemplateFormProps) {
  const id = useId();
  const nameFocus = useAutofocusMark();
  const isEdit = !!editingTemplate;
  const { data: serverConfig } = useServerConfigQuery();
  // The stat block editor interprets a template differently per game system,
  // so this form needs the campaign's system as well as its id.
  const { campaign } = useCampaign();

  const [name, setName] = useState(editingTemplate?.name ?? '');
  const [type, setType] = useState<string>(editingTemplate?.type ?? 'object');
  const [disposition, setDisposition] = useState<string>(editingTemplate?.disposition ?? '');
  const [displayMode, setDisplayMode] = useState<TokenDisplayMode>(editingTemplate?.displayMode ?? 'pog');
  const [width, setWidth] = useState(editingTemplate?.size?.width ?? 1);
  const [height, setHeight] = useState(editingTemplate?.size?.height ?? 1);
  const [notes, setNotes] = useState(editingTemplate?.notes ?? '');
  const [imageUrl, setImageUrl] = useState(editingTemplate?.imageUrl ?? '');
  const [showHpBar, setShowHpBar] = useState(editingTemplate?.showHpBar ?? false);
  // The template's hit points, as typed. Separate from Show HP Bar, which only
  // decides whether players see the bar: a goblin with its bar hidden still
  // has hit points. Empty means the template has none.
  const [hpMaxText, setHpMaxText] = useState(
    editingTemplate?.hp?.max !== undefined ? String(editingTemplate.hp.max) : ''
  );
  const [statBlock, setStatBlock] = useState<NpcStatBlock | null>(
    // As printed: a template made of a grown companion's token is edited as the token is.
    printedStatBlock((editingTemplate?.statBlock as NpcStatBlock | null) ?? null)
  );
  const [showStatBlock, setShowStatBlock] = useState(false);
  const statSection = useState<StatSection>('stats');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const tokenLimit = getUploadLimit(serverConfig, AssetType.TOKEN);
    if (file.size > tokenLimit) { setFormError(`Image must be under ${formatUploadLimit(tokenLimit)}`); return; }

    setIsUploading(true);
    setFormError(null);
    try {
      // Fields before the file so the server can name the type if it rejects an
      // oversize upload mid-stream.
      const formData = new FormData();
      formData.append('type', AssetType.TOKEN);
      formData.append('scope', AssetScope.CAMPAIGN);
      formData.append('campaignId', campaignId);
      formData.append('name', assetNameFrom(file.name.replace(/\.[^.]+$/, '')));
      formData.append('file', file);
      const { asset } = await api.uploadAsset(formData);
      setImageUrl(asset.id);
    } catch (err) {
      setFormError(apiErrorMessage(err) || 'Failed to upload image.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) { setFormError('Name is required.'); return; }
    const hpMax = readTemplateHpMax(hpMaxText);
    if (hpMax === undefined) {
      setFormError(`Max HP must be a whole number from 1 to ${MAX_TEMPLATE_HP.toLocaleString()}, or empty for no hit points`);
      return;
    }
    setIsSubmitting(true);
    setFormError(null);

    const payload: Partial<TokenTemplate> = {
      name: name.trim(),
      imageUrl: imageUrl || null,
      type: type as TokenTemplate['type'],
      disposition: disposition ? (disposition as TokenTemplate['disposition']) : null,
      displayMode: displayMode as TokenTemplate['displayMode'],
      size: { width: toQuarter(width), height: toQuarter(height) },
      notes: notes || null,
      hp: hpMax === null ? null : { current: hpMax, max: hpMax, temp: 0 },
      showHpBar,
      statBlock: type === 'npc' ? statBlock : null,
    };

    try {
      if (isEdit && editingTemplate) {
        const changes = changedTemplateFields(editingTemplate, payload, hpMax);
        // Nothing to send, and the server refuses an empty update.
        if (Object.keys(changes).length === 0) {
          onEdited(editingTemplate);
          return;
        }
        const updated = await api.updateTokenTemplate(campaignId, editingTemplate.id, changes);
        onEdited(updated);
      } else {
        const created = await api.createTokenTemplate(campaignId, payload);
        onCreated(created);
      }
    } catch (err) {
      setFormError(apiErrorMessage(err) || (isEdit ? 'Failed to update template.' : 'Failed to create template.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <EditorWindow icon={CircleUserRound} title={isEdit ? 'Edit template' : 'New token template'} subtitle={editingTemplate?.name ?? campaign?.name} verb={isEdit ? 'Save' : 'Create'}
      values={{ name, type, disposition, displayMode, width, height, notes, imageUrl, showHpBar, hpMaxText, statBlock }}
      canSubmit={!!name.trim()} busy={isSubmitting} error={formError} onSubmit={() => void handleSubmit()} onClose={onCancel}>
      <EditorHead>Basics</EditorHead>
      <EditorField label="Name" htmlFor={`${id}-name`}>
        <input id={`${id}-name`} type="text" {...nameFocus} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Treasure Chest" maxLength={STAT_BLOCK_LIMITS.maxNameLength} className={cn(FIELD_BOX, 'w-full')} />
      </EditorField>
      <EditorField label="Image">
        <div className="flex items-center gap-4">
          {imageUrl ? (
            <FramedPicture src={api.storedAssetSrc(imageUrl, 'tokens')} alt="Token" className="size-24 shrink-0 rounded-full object-cover border border-ink/20" />
          ) : (
            <div className="flex size-24 shrink-0 items-center justify-center rounded-full border border-dashed border-ink/20 bg-fill">
              <ImageIcon aria-hidden="true" className="size-5 text-ink-muted" />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleImageUpload} className="hidden" />
            <Button type="button" variant="soft" onClick={() => fileInputRef.current?.click()} disabled={isUploading} className="w-full">
              {isUploading ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Upload aria-hidden="true" className="size-4" />}
              {imageUrl ? 'Change' : 'Upload'}
            </Button>
            {imageUrl && <Button type="button" variant="soft" onClick={() => setImageUrl('')} className="w-full text-danger-ink!">Remove</Button>}
          </div>
        </div>
      </EditorField>
      <Block>
        <ChoiceSegments label="Token type" value={type} onChange={setType} options={[['object', 'Object'], ['npc', 'NPC'], ['player', 'Player']]} className={SCENE_SEG} />
      </Block>
      <Block>
        <ChoiceSegments label="Display mode" value={displayMode} onChange={setDisplayMode} options={[['pog', 'Pog'], ['top-down', 'Top-down'], ['full-art', 'Full art']]} className={SCENE_SEG}
          describedBy={displayMode === 'pog' ? `${id}-pog` : undefined} />
        {displayMode === 'pog' && <Hint id={`${id}-pog`}>Pog is a round token.</Hint>}
      </Block>

      <EditorHead>On the map</EditorHead>
      <div className="field-row grid auto-cols-fr grid-flow-col gap-x-2">
        <EditorField label="Width">
          <NumberField value={width} onChange={setWidth} min={0.25} max={10} step={0.25} integer={false} fallback={1} aria-label="Width in squares" className={cn(NUMBER_BOX, 'w-full')} />
        </EditorField>
        <EditorField label="Height">
          <NumberField value={height} onChange={setHeight} min={0.25} max={10} step={0.25} integer={false} fallback={1} aria-label="Height in squares" className={cn(NUMBER_BOX, 'w-full')} />
        </EditorField>
        <EditorField label="Max HP" icon={<Heart />} htmlFor="template-hp-max">
          <input
            id="template-hp-max"
            type="number"
            inputMode="numeric"
            value={hpMaxText}
            onChange={(e) => setHpMaxText(e.target.value)}
            min={1}
            max={MAX_TEMPLATE_HP}
            className={cn(NUMBER_BOX, 'w-full placeholder:font-bold')}
            placeholder="None"
          />
        </EditorField>
      </div>
      <Block>
        <ChoiceSegments label="Disposition" value={disposition} onChange={setDisposition} className={cn(SCENE_SEG, '[&_[role=radio]]:px-1 max-[389px]:[&_[role=radiogroup]]:auto-cols-auto pointer-coarse:[&_[role=radiogroup]]:auto-cols-auto')}
          options={[['', 'None'], ['friendly', 'Friendly'], ['neutral', DISPOSITION_WORDS.neutral], ['hostile', 'Hostile']]} />
      </Block>
      <Block>
        <EditorSwitch label="Show HP bar" hint="The bar under the token." checked={showHpBar}
          onChange={(on) => {
            setShowHpBar(on);
            // A bar needs hit points to show; start from 10 as the form always has.
            if (on && hpMaxText.trim() === '') setHpMaxText('10');
          }}
        />
      </Block>

      {/* Stat Block (NPC only) */}
      {type === 'npc' && (
        <Block className="min-w-0">
          <Button
            type="button"
            variant="soft"
            className="w-full"
            aria-expanded={showStatBlock}
            onClick={() => {
              if (!statBlock) setStatBlock(defaultStatBlockForNpc());
              setShowStatBlock((prev) => !prev);
            }}
          >
            {showStatBlock ? <ChevronDown aria-hidden="true" className="size-4" /> : <ChevronRight aria-hidden="true" className="size-4" />}
            Stat block{!statBlock && <span className="font-normal text-ink-muted">(none)</span>}
          </Button>
          {showStatBlock && statBlock && (
            <div className="pt-3">
              <StatBlockEditor statBlock={statBlock} onChange={setStatBlock} gameSystem={playedGameSystem(campaign?.gameSystem)} sectionState={statSection} />
              <Button type="button" variant="soft" className="mt-2 w-full text-danger-ink!" onClick={() => { setStatBlock(null); setShowStatBlock(false); }}>
                <Trash2 aria-hidden="true" className="size-4" /> Clear stat block
              </Button>
            </div>
          )}
        </Block>
      )}

      <EditorHead>Notes</EditorHead>
      <textarea aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={AREA_BOX} placeholder="Only you see these notes." maxLength={STAT_BLOCK_LIMITS.maxNotesLength} />
    </EditorWindow>
  );
}
