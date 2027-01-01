// Added for Mistwarden on 2026-12-25: the Assets tab of the Admin page, out of pages/AdminPage.
/** Every file the instance holds: search and filter them, change who sees one, delete one, and find leftover files. */

import { useState, useEffect, useCallback, useRef } from 'react';
import { Image as ImageIcon, Layers } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { useDebounce } from '@/hooks/useDebounce';
import { useAssetDelete } from '@/hooks/useAssetDelete';
import { api } from '@/services/api';
import { AssetScope, AssetType, type Asset, type Campaign } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { formatFileSize } from '@/utils/format';
import { assetScopeLabel } from '@/utils/assetUrl';
import Button from '@/components/ui/Button';
import { Select } from '@/components/ui/Input';
import { Row, RowGroup } from '@/components/ui/Row';
import { FilterSelect } from '@/components/campaign/LibraryRow';
import { LibraryFilterRow } from '@/components/campaign/LibraryControls';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import { SearchBox } from '@/components/ui/SearchBox';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { AssetDeleteDialog } from './AdminDialogs';
import OrphanedFilesPanel from './OrphanedFilesPanel';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/utils/cn';
import { ADMIN_SIZES, HeadRefresh, LoadError, LoadingRows, MORE_SLOT, TYPE_ICONS, facts } from './adminShared';

const SCOPES: [string, string][] = [['', 'All scopes'], [AssetScope.GLOBAL, 'Global'], [AssetScope.USER, 'Personal'], [AssetScope.CAMPAIGN, 'Campaign']];
const TYPES: [string, string][] = [['', 'All types'], ['MAP', 'Map'], ['TOKEN', 'Token'], ['AUDIO', 'Audio'], ['AVATAR', 'Avatar'], ['DOCUMENT', 'Document']];
const OWNERS: [string, string][] = [['', 'Any uploader'], ['none', 'No uploader (account deleted)']];

/** An asset's picture, or its type's symbol where it has none (or it does not load). */
function Thumb({ asset }: { asset: Asset }) {
  const [broken, setBroken] = useState(false);
  const url = asset.type === AssetType.AVATAR ? (asset.uploadedById ? api.getAssetUrl(asset.uploadedById, 'avatars') : '')
    : asset.type === AssetType.MAP ? api.getAssetUrl(asset.id, 'maps')
      : asset.type === AssetType.TOKEN ? api.getAssetUrl(asset.id, 'tokens') : '';
  const Icon = TYPE_ICONS[asset.type as keyof typeof TYPE_ICONS] ?? ImageIcon;
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-fill text-ink-secondary">
      {url && !broken
        ? <img src={url} alt="" className="size-10 object-cover" onError={() => setBroken(true)} />
        : <Icon className="size-5" aria-hidden="true" />}
    </span>
  );
}

export default function AssetsTab({ active, headSlot }: { active: boolean; headSlot: HTMLElement | null }) {
  const { showToast } = useToast();
  const phone = useMediaQuery('(max-width: 639px)');
  const [adminAssets, setAdminAssets] = useState<Asset[]>([]);
  const [adminAssetsLoading, setAdminAssetsLoading] = useState(false);
  const [adminAssetsError, setAdminAssetsError] = useState('');
  const [adminAssetsTotal, setAdminAssetsTotal] = useState(0);
  const [adminAssetsTotalPages, setAdminAssetsTotalPages] = useState(0);
  const [adminAssetsPage, setAdminAssetsPage] = useState(1);
  const [adminAssetsScope, setAdminAssetsScope] = useState('');
  const [adminAssetsType, setAdminAssetsType] = useState('');
  // 'none': only assets whose uploader's account was deleted.
  const [adminAssetsOwner, setAdminAssetsOwner] = useState('');
  const [adminAssetsSearch, setAdminAssetsSearch] = useState('');
  const debouncedAdminAssetsSearch = useDebounce(adminAssetsSearch, 300);
  const [adminCampaigns, setAdminCampaigns] = useState<Campaign[]>([]);
  // Which asset list request is the newest: an older answer is ignored.
  const adminAssetsRequestRef = useRef(0);
  // Per-row scope change: if set, this asset's row shows the campaign picker
  const [assetScopePicker, setAssetScopePicker] = useState<{ assetId: string; campaignId: string } | null>(null);
  const [assetScopeChanging, setAssetScopeChanging] = useState<string | null>(null);
  const [assetDeleting, setAssetDeleting] = useState<string | null>(null);
  // The asset whose bin was clicked, until the delete is confirmed or cancelled.
  const [assetToDelete, setAssetToDelete] = useState<Asset | null>(null);


  const loadAdminAssets = useCallback(async (
    page: number,
    scope: string,
    type: string,
    search: string,
    owner: string,
  ) => {
    const request = ++adminAssetsRequestRef.current;
    setAdminAssetsLoading(true);
    setAdminAssetsError('');
    try {
      const resp = await api.listAssets({
        page,
        limit: 25,
        scope: scope || undefined,
        type: type || undefined,
        search: search || undefined,
        uploadedBy: owner || undefined,
      });
      if (request !== adminAssetsRequestRef.current) return;
      setAdminAssets(resp.assets);
      setAdminAssetsTotal(resp.pagination.total);
      setAdminAssetsTotalPages(resp.pagination.totalPages);
    } catch (err: unknown) {
      if (request !== adminAssetsRequestRef.current) return;
      setAdminAssetsError(apiErrorMessage(err) ?? (err instanceof Error ? err.message : 'Failed to load assets.'));
    } finally {
      if (request === adminAssetsRequestRef.current) setAdminAssetsLoading(false);
    }
  }, []);

  const loadAdminCampaigns = useCallback(async () => {
    try {
      const { campaigns } = await api.adminListAllCampaigns();
      setAdminCampaigns(campaigns);
    } catch {
      // non-fatal
    }
  }, []);

  // Loads as the tab opens, with the filters it still shows, and again when one of them or the page changes.
  useEffect(() => {
    if (!active) return;
    loadAdminAssets(adminAssetsPage, adminAssetsScope, adminAssetsType, debouncedAdminAssetsSearch, adminAssetsOwner);
    if (adminCampaigns.length === 0) loadAdminCampaigns();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- as above; the campaigns are asked for on opening only
  }, [active]);
  useEffect(() => {
    if (!active) return;
    loadAdminAssets(adminAssetsPage, adminAssetsScope, adminAssetsType, debouncedAdminAssetsSearch, adminAssetsOwner);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reloads the assets when a filter or the page changes; opening the tab loads them above
  }, [adminAssetsPage, adminAssetsScope, adminAssetsType, debouncedAdminAssetsSearch, adminAssetsOwner]);

  // Reset page when filters change
  useEffect(() => {
    setAdminAssetsPage(1);
  }, [adminAssetsScope, adminAssetsType, debouncedAdminAssetsSearch, adminAssetsOwner]);

  // ============================================

  const handleAdminAssetScopeChange = async (asset: Asset, newScope: string, campaignId?: string) => {
    if (newScope === AssetScope.CAMPAIGN && !campaignId) return;
    setAssetScopeChanging(asset.id);
    try {
      const result = await api.patchAssetScope(asset.id, newScope, campaignId);
      setAdminAssets(prev => prev.map(a => a.id === asset.id ? result.asset : a));
      setAssetScopePicker(null);
      showToast('Asset scope updated', 'success');
    } catch (err: unknown) {
      showToast(apiErrorMessage(err) ?? 'Failed to update scope.', 'error');
    } finally {
      setAssetScopeChanging(null);
    }
  };

  // Deleting an asset takes two questions: this tab asks "delete this?", and if
  // the server says something still uses it, the hook's dialog shows where and
  // asks again before forcing it.
  const assetDelete = useAssetDelete({
    onDeleted: ({ id: assetId }) => {
      setAdminAssets(prev => prev.filter(a => a.id !== assetId));
      setAdminAssetsTotal(prev => prev - 1);
    },
    onError: (message) => showToast(message, 'error'),
  });

  const handleAdminDeleteAsset = async () => {
    const asset = assetToDelete;
    if (!asset) return;
    setAssetToDelete(null);
    setAssetDeleting(asset.id);
    try {
      await assetDelete.deleteAsset(asset);
    } finally {
      setAssetDeleting(null);
    }
  };

  // ============================================

  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  if (!active) return <>{assetDelete.inUseDialog}</>;

  const reload = () => loadAdminAssets(adminAssetsPage, adminAssetsScope, adminAssetsType, debouncedAdminAssetsSearch, adminAssetsOwner);
  const filtered = !!(adminAssetsScope || adminAssetsType || adminAssetsSearch || adminAssetsOwner);
  // `words`: what the closed filter shows and keeps room for, where the menu's own words are too long for a third of the row.
  const filter = (label: string, value: string, options: [string, string][], set: (value: string) => void, title?: string, words?: { short: string; widest: string[] }) => (
    <FilterSelect
      aria-label={label}
      title={title}
      value={value}
      onChange={(e) => set(e.target.value)}
      short={words?.short ?? options.find(([v]) => v === value)?.[1] ?? ''}
      widest={words?.widest ?? options.map(([, label]) => label)}
    >
      {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </FilterSelect>
  );
  const menuAsset = menu && adminAssets.find((a) => a.id === menu.key);

  const assetRow = (asset: Asset) => {
    const isScopePickerOpen = assetScopePicker?.assetId === asset.id;
    const busy = assetScopeChanging === asset.id || assetDeleting === asset.id;
    const scopeSelect = (
      <Select
        aria-label={`Scope of ${asset.name}`}
        title="Change scope"
        value={asset.scope}
        disabled={busy}
        display={<span className="whitespace-nowrap">{assetScopeLabel(asset.scope)}</span>}
        onChange={(e) => {
          const newScope = e.target.value;
          if (newScope === AssetScope.CAMPAIGN) setAssetScopePicker({ assetId: asset.id, campaignId: '' });
          else if (newScope !== asset.scope) void handleAdminAssetScopeChange(asset, newScope);
        }}
        className={cn('relative z-10 w-auto', phone && '-ml-3 self-start')}
      >
        <option value={AssetScope.GLOBAL}>Global</option>
        <option value={AssetScope.USER}>Personal</option>
        <option value={AssetScope.CAMPAIGN}>Campaign</option>
      </Select>
    );
    return (
      <Row
        key={asset.id}
        data-menu={asset.id}
        lead={<Thumb asset={asset} />}
        title={<span className="break-words" title={asset.description ?? undefined}>{asset.name}</span>}
        line={(
          <>
            {facts(asset.type.charAt(0) + asset.type.slice(1).toLowerCase(), asset.uploadedBy?.displayName ?? 'No one', asset.campaign?.name, formatFileSize(asset.fileSize, ADMIN_SIZES))}
            {asset.description && <span className="mt-3 block">{asset.description}</span>}
            {/* No room for a column of its own on a phone: the scope stands under the facts. */}
            {phone && <span className={`-mt-2.5 flex ${isScopePickerOpen ? '' : '-mb-[1.0625rem]'}`}>{scopeSelect}</span>}
            {isScopePickerOpen && (
              <span className="relative z-10 mt-3 flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Move to campaign"
                  value={assetScopePicker?.campaignId ?? ''}
                  onChange={(e) => setAssetScopePicker((p) => (p ? { ...p, campaignId: e.target.value } : null))}
                  autoFocus
                  className="w-auto min-w-48"
                >
                  <option value="">Select a campaign</option>
                  {adminCampaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Button
                  variant="primary"
                  className="h-10"
                  loading={busy}
                  disabled={!assetScopePicker?.campaignId || busy}
                  onClick={() => { if (assetScopePicker?.campaignId) void handleAdminAssetScopeChange(asset, AssetScope.CAMPAIGN, assetScopePicker.campaignId); }}
                >
                  Move
                </Button>
                <Button variant="soft" className="h-10" onClick={() => setAssetScopePicker(null)}>Cancel</Button>
              </span>
            )}
          </>
        )}
        trailing={(
          <>
            {!phone && scopeSelect}
            <span className={MORE_SLOT}>
              <RowMore name={asset.name} menuKey={asset.id} open={menu?.key === asset.id} onPress={toggleMenu} />
            </span>
          </>
        )}
      />
    );
  };

  return (
    <>
      <HeadRefresh slot={headSlot} onRefresh={() => void reload()} busy={adminAssetsLoading} />
      <SearchBox well value={adminAssetsSearch} onChange={setAdminAssetsSearch} placeholder="Search by name" aria-label="Search assets by name" />
      {/* The Asset library's filled track. */}
      <div className="mt-3">
        <LibraryFilterRow>
          {filter('Scope', adminAssetsScope, SCOPES, setAdminAssetsScope)}
          {filter('Type', adminAssetsType, TYPES, setAdminAssetsType)}
          {/* An asset whose uploader was deleted, in no campaign, is readable by admins alone. */}
          {filter('Uploader', adminAssetsOwner, OWNERS, setAdminAssetsOwner, undefined, { short: adminAssetsOwner ? 'No uploader' : 'Any uploader', widest: ['Any uploader', 'No uploader'] })}
        </LibraryFilterRow>
      </div>

      <RowGroup title="Assets" icon={Layers} headAs="h2" count={adminAssetsTotal || undefined} {...handlers}>
        {adminAssetsError && <LoadError message={adminAssetsError} onRetry={() => void reload()} />}
        {adminAssetsLoading && adminAssets.length === 0 ? (
          <LoadingRows label="Loading assets" count={5} />
        ) : adminAssets.length === 0 ? (
          !adminAssetsError && <Row title="No assets found" line={filtered ? 'Try another search or filter.' : undefined} />
        ) : adminAssets.map(assetRow)}
      </RowGroup>
      {adminAssetsTotalPages > 1 && (
        <div className="mt-3 flex items-center justify-between gap-2 text-sm text-ink-muted tabular-nums">
          <Button variant="soft" className="h-10" disabled={adminAssetsPage <= 1 || adminAssetsLoading} onClick={() => setAdminAssetsPage((p) => Math.max(1, p - 1))}>Previous</Button>
          <span>Page {adminAssetsPage} of {adminAssetsTotalPages}</span>
          <Button variant="soft" className="h-10" disabled={adminAssetsPage >= adminAssetsTotalPages || adminAssetsLoading} onClick={() => setAdminAssetsPage((p) => Math.min(adminAssetsTotalPages, p + 1))}>Next</Button>
        </div>
      )}

      {menu && menuAsset && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menuAsset.name}`}
          sheetTitle={menuAsset.name}
          asPanel
          items={[{ kind: 'command', id: 'delete', label: 'Delete asset', tone: 'danger', disabled: assetDeleting === menuAsset.id || assetScopeChanging === menuAsset.id, run: () => setAssetToDelete(menuAsset) }]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      <OrphanedFilesPanel />

      {/* Delete asset confirmation; the in-use question follows if the server asks it */}
      <AssetDeleteDialog asset={assetToDelete} onConfirm={handleAdminDeleteAsset} onCancel={() => setAssetToDelete(null)} />
      {assetDelete.inUseDialog}
    </>
  );
}
