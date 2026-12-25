/**
 * TokenTemplateLibrary
 * GM slide-over panel for browsing, creating, editing, and placing saved token templates.
 * Tokens saved here can be reused across maps and copied to other campaigns.
 */

import { statBlockIcon } from '@/utils/tokenIcons';
import TokenSymbol from './TokenSymbol';
import { useState, useEffect, useCallback, useRef, type ReactNode, type RefObject } from 'react';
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
import StatBlockEditor from './npc-stat-blocks/StatBlockEditor';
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
import { assetNameFrom } from '@/utils/assetName';
import { cn } from '@/utils/cn';
import NumberField from '@/components/ui/NumberField';
import { toQuarter } from '@/utils/tokenSize';
import { DISPOSITION_WORDS } from '@/utils/tokenColours';
import { BackToList, useLibraryFormStep } from './libraryFormStep';
import FramedPicture from '@/components/assets/FramedPicture';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { BlockHeader } from '@/components/ui/Block';
import { Select } from '@/components/ui/Input';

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
  // On a narrow screen the form is a step of its own, in place of the list.
  const {
    asStep: formAsStep,
    compact,
    headingRef: formHeadingRef,
    createButtonRef: formCreateButtonRef,
    opened: formOpened,
    closed: formClosed,
  } = useLibraryFormStep(showForm);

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
  // A wide screen folds the row away to make room for the form under the
  // list. On a narrow one the list is out of sight while the form is open,
  // and the row stays open so its Edit button can take focus back.
  const handleEdit = useCallback((template: TokenTemplate, opener: HTMLElement) => {
    setEditingTemplate(template);
    setShowForm(true);
    if (!compact) setExpandedId(null);
    formOpened(opener);
  }, [compact, formOpened]);

  const closeForm = useCallback(() => {
    setShowForm(false);
    setEditingTemplate(null);
    formClosed();
  }, [formClosed]);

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
      <SlideOverHeader icon={Stamp} title="Token Templates" count={total} countLabel={`${total} template${total !== 1 ? 's' : ''}`} />

      {/* The list, with its search and filters: out of sight while the form
          is a step of its own, and kept mounted, so the control that opened
          the form is there to take focus back. Hidden by its class, which
          needs no help from the base styles' [hidden] rule against
          `contents`, and by the attribute, for assistive technology */}
      <div hidden={formAsStep} className={formAsStep ? 'hidden' : 'contents'}>
      {/* Search & Filters */}
      <LibrarySearch
        noun="templates"
        value={searchQuery}
        onChange={setSearchQuery}
        add={{ label: 'New template', buttonRef: formCreateButtonRef, run: (button) => { setEditingTemplate(null); setShowForm(true); formOpened(button); } }}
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
      </div>{/* the list */}

      {formAsStep && <BackToList onClick={closeForm} />}

      {/* Create / Edit Form: under the list, or in its place on a narrow screen */}
      {showForm && (
        // Keyed so switching straight from one template to another
        // remounts the form — handleEdit leaves showForm true, so
        // otherwise the previous template's field state carried over and
        // saving wrote it onto the newly selected template.
        <TemplateForm
          key={editingTemplate?.id ?? 'new'}
          campaignId={campaign?.id || ''}
          editingTemplate={editingTemplate}
          asStep={formAsStep}
          headingRef={formHeadingRef}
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
    </SlideOver>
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
          { kind: 'command' as const, id: 'edit', label: 'Edit', icon: Pencil, run: () => handleEdit(menuTemplate, menu.from.matches('button') ? menu.from : menu.from.querySelector<HTMLElement>('button')!) },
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
      message={`Delete the token template "${templateToDelete?.name ?? ''}"? Tokens already placed from it stay on their maps. This cannot be undone.`}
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
    ...(stats ? [{ icon: <Shield aria-hidden="true" />, label: 'AC', value: stats.ac }] : []),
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
  /** The form is a step of its own, in the list's place: it fills the panel. */
  asStep: boolean;
  /** For the heading, which takes focus as the step opens. */
  headingRef: RefObject<HTMLHeadingElement | null>;
  onCreated: (t: TokenTemplate) => void;
  onEdited: (t: TokenTemplate) => void;
  onCancel: () => void;
}

function TemplateForm({ campaignId, editingTemplate, asStep, headingRef, onCreated, onEdited, onCancel }: TemplateFormProps) {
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
    (editingTemplate?.statBlock as NpcStatBlock | null) ?? null
  );
  const [showStatBlock, setShowStatBlock] = useState(false);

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
    <div
      className={cn(
        'bg-parchment/40 p-4 space-y-3 overflow-y-auto',
        asStep ? 'flex-1 min-h-0' : 'border-t border-hairline max-h-[60vh]'
      )}
    >
      <BlockHeader tone="sub" ref={headingRef} tabIndex={-1} className="[--sub-above:1rem]">{isEdit ? 'Edit Template' : 'New Token Template'}</BlockHeader>

      {formError && (
        <div className="text-xs text-danger-ink bg-danger/10 rounded-sm px-2 py-1">{formError}</div>
      )}

      {/* Name */}
      <div>
        <label className="text-[10px] text-stone-gray block mb-0.5">Name *</label>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Treasure Chest" maxLength={STAT_BLOCK_LIMITS.maxNameLength} className="input-field w-full text-sm" />
      </div>

      {/* Image */}
      <div>
        <label className="text-[10px] text-stone-gray block mb-0.5">Image</label>
        <div className="flex items-center gap-2">
          {imageUrl ? (
            <FramedPicture
              src={api.storedAssetSrc(imageUrl, 'tokens')}
              alt="Token" className="w-10 h-10 rounded-full object-cover border border-moss-green/20"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-stone-gray/10 flex items-center justify-center border border-dashed border-stone-gray/30">
              <Upload className="w-4 h-4 text-stone-gray" />
            </div>
          )}
          <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleImageUpload} className="hidden" />
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploading} className="text-[10px] text-brand-ink hover:underline flex items-center gap-1">
            {isUploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
            {imageUrl ? 'Change' : 'Upload'}
          </button>
          {imageUrl && <button type="button" onClick={() => setImageUrl('')} className="text-[10px] text-danger-ink hover:text-danger-ink">Remove</button>}
        </div>
      </div>

      {/* Type & Display Mode */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] text-stone-gray block mb-0.5">Token Type</label>
          <Select value={type} onChange={(e) => setType(e.target.value)} className="w-full text-xs">
            <option value="object">Object</option>
            <option value="npc">NPC</option>
            <option value="player">Player</option>
          </Select>
        </div>
        <div>
          <label className="text-[10px] text-stone-gray block mb-0.5">Display Mode</label>
          <Select value={displayMode} onChange={(e) => setDisplayMode(e.target.value as TokenDisplayMode)} className="w-full text-xs">
            <option value="pog">Pog (circular)</option>
            <option value="top-down">Top-Down</option>
            <option value="full-art">Full Art</option>
          </Select>
        </div>
      </div>

      {/* Size & Disposition */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] text-stone-gray block mb-0.5">Width</label>
          <NumberField value={width} onChange={setWidth} min={0.25} max={10} step={0.25} integer={false} fallback={1} aria-label="Width in squares" className="input-field input-field-number w-full text-xs text-center" />
        </div>
        <div>
          <label className="text-[10px] text-stone-gray block mb-0.5">Height</label>
          <NumberField value={height} onChange={setHeight} min={0.25} max={10} step={0.25} integer={false} fallback={1} aria-label="Height in squares" className="input-field input-field-number w-full text-xs text-center" />
        </div>
        <div>
          <label className="text-[10px] text-stone-gray block mb-0.5">Disposition</label>
          <Select value={disposition} onChange={(e) => setDisposition(e.target.value)} className="w-full text-xs">
            <option value="">None</option>
            <option value="friendly">Friendly</option>
            <option value="neutral">{DISPOSITION_WORDS.neutral}</option>
            <option value="hostile">Hostile</option>
          </Select>
        </div>
      </div>

      {/* Hit points, and whether players see them */}
      <div className="flex items-center gap-2">
        <label htmlFor="template-hp-max" className="text-[10px] text-stone-gray">Max HP</label>
        <input
          id="template-hp-max"
          type="number"
          inputMode="numeric"
          value={hpMaxText}
          onChange={(e) => setHpMaxText(e.target.value)}
          min={1}
          max={MAX_TEMPLATE_HP}
          className="input-field input-field-number w-16 text-xs text-center"
          placeholder="None"
        />
        <span className="ml-2 text-sm text-ink">Show HP Bar</span>
        <OnOff
          label="Show HP Bar"
          checked={showHpBar}
          onChange={(on) => {
            setShowHpBar(on);
            // A bar needs hit points to show; start from 10 as the form always has.
            if (on && hpMaxText.trim() === '') setHpMaxText('10');
          }}
        />
      </div>

      {/* Stat Block (NPC only) */}
      {type === 'npc' && (
        <div className="border-t border-hairline pt-2">
          <button
            type="button"
            onClick={() => {
              if (!statBlock) setStatBlock(defaultStatBlockForNpc());
              setShowStatBlock((prev) => !prev);
            }}
            className="flex items-center gap-1 w-full text-left py-1 text-[10px] font-semibold text-brand-ink uppercase tracking-wide hover:underline transition-colors"
          >
            {showStatBlock ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            Stat Block
            {!statBlock && <span className="ml-1 text-stone-gray normal-case font-normal">(none)</span>}
          </button>
          {showStatBlock && statBlock && (
            <div className="pl-1 pt-1">
              <StatBlockEditor
                statBlock={statBlock}
                onChange={setStatBlock}
                gameSystem={playedGameSystem(campaign?.gameSystem)}
              />
              <button
                type="button"
                onClick={() => { setStatBlock(null); setShowStatBlock(false); }}
                className="mt-2 text-[10px] text-danger-ink hover:text-danger-ink flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Clear stat block
              </button>
            </div>
          )}
        </div>
      )}

      {/* Notes */}
      <div>
        <label className="text-[10px] text-stone-gray block mb-0.5">Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="input-field w-full text-xs resize-y" placeholder="Optional description or notes" maxLength={STAT_BLOCK_LIMITS.maxNotesLength} />
      </div>

      {/* Submit */}
      <div className="flex gap-2 pt-1">
        <Button onClick={handleSubmit} disabled={isSubmitting || !name.trim()} className="flex-1 text-xs py-2">
          {isSubmitting ? (
            <><Loader2 className="w-3 h-3 animate-spin inline mr-1" />{isEdit ? 'Saving...' : 'Creating...'}</>
          ) : (
            isEdit ? 'Save Changes' : 'Create Template'
          )}
        </Button>
        <Button onClick={onCancel} variant="secondary" className="text-xs py-2 px-4">Cancel</Button>
      </div>
    </div>
  );
}
