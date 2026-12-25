import { useState, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useDebounce } from '@/hooks/useDebounce';
import { useAssetDelete } from '@/hooks/useAssetDelete';
import { useNavigate } from 'react-router';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload, Search, LayoutGrid, List, X, FileArchive, Image as ImageIcon, Layers, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useAssetsQuery, type AssetListParams } from '@/hooks/queries';
import { Asset, AssetType, AssetScope, PlatformRole } from '../types';
import AssetCard from '../components/assets/AssetCard';
import AssetUploadModal from '../components/assets/AssetUploadModal';
import AssetZipImportModal from '../components/assets/AssetZipImportModal';
import AssetDetailPanel from '../components/assets/AssetDetailPanel';
import Toast from '../components/Toast';
import AssetCardSkeleton from '../components/skeletons/AssetCardSkeleton';
import Button from '@/components/ui/Button';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import { RowGroup } from '@/components/ui/Row';
import PageFrame from '@/components/ui/PageFrame';
import { LibraryFilterRow } from '@/components/campaign/LibraryControls';
import { FilterSelect } from '@/components/campaign/LibraryRow';
import { useTheme } from '@/contexts/ThemeContext';
import { cn } from '@/utils/cn';

type ViewMode = 'grid' | 'list';
type FolderScope = 'all' | 'global' | 'user' | 'campaign';

const FOLDERS: [FolderScope, string][] = [['all', 'All'], ['global', 'Global'], ['user', 'Personal'], ['campaign', 'Campaign']];
const TYPES: [AssetType | 'all', string][] = [['all', 'All types'], [AssetType.MAP, 'Maps'], [AssetType.TOKEN, 'Tokens'], [AssetType.AUDIO, 'Audio'], [AssetType.AVATAR, 'Avatars']];
const SORTS = [['date', 'By date'], ['name', 'By name'], ['size', 'By size']] as const;
/** From this many tags on the menu has a search field. */
const TAG_SEARCH_FROM = 8;

/** One empty list for every render with no page loaded, so the memos below hold. */
const NO_ASSETS: Asset[] = [];

/**
 * Asset Library Page
 * Asset Library Refactor — three-scope model, tag filtering, search UX
 */
export default function AssetLibraryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { mascotUrl } = useTheme();
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [folderScope, setFolderScope] = useState<FolderScope>('all');
  const [selectedType, setSelectedType] = useState<AssetType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 300);
  const [sortBy, setSortBy] = useState<'name' | 'date' | 'size'>('date');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isZipImportOpen, setIsZipImportOpen] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);

  const isAdmin = user?.platformRole === PlatformRole.ADMIN;
  const canUploadGlobal = isAdmin || user?.globalAssetManager === true;

  // Server-side page of assets via react-query — one cache entry per
  // (page, scope, type) combination.
  const queryClient = useQueryClient();
  const scopeParam =
    folderScope === 'global' ? AssetScope.GLOBAL
    : folderScope === 'user' ? AssetScope.USER
    : folderScope === 'campaign' ? AssetScope.CAMPAIGN
    : undefined;
  // Search and sort are the server's, so they cover every page.
  const search = debouncedSearch.trim();
  const assetParams: AssetListParams = {
    page: currentPage,
    limit: 24,
    ...(selectedType !== 'all' ? { type: selectedType } : {}),
    ...(scopeParam ? { scope: scopeParam } : {}),
    ...(search ? { search } : {}),
    ...(sortBy !== 'date' ? { sort: sortBy } : {}),
  };
  const assetsQuery = useAssetsQuery(assetParams);

  const assets = assetsQuery.data?.assets ?? NO_ASSETS;
  const totalPages = assetsQuery.data?.pagination.totalPages ?? 1;
  // The last asset of the last page is gone: back to the last page there is.
  if (assetsQuery.data && currentPage > Math.max(1, totalPages)) setCurrentPage(Math.max(1, totalPages));
  const totalCount = assetsQuery.data?.pagination.total ?? 0;
  const loading = assetsQuery.isPending;

  useEffect(() => {
    if (assetsQuery.isError) {
      setToast({ message: 'Failed to load assets.', type: 'error' });
    }
  }, [assetsQuery.isError]);

  // Back to the first page, with no tags chosen, when what is asked for changes
  useEffect(() => {
    setCurrentPage(1);
    setSelectedTags([]);
  }, [folderScope, selectedType, search, sortBy]);

  // All unique tags from the current result set
  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    assets.forEach((asset) => asset.tags.forEach((t) => tagSet.add(t)));
    return Array.from(tagSet).sort();
  }, [assets]);

  // The tag chips filter the page on screen, as they say; the server has
  // already searched and sorted it.
  const filteredAssets = useMemo(
    () => (selectedTags.length === 0 ? assets : assets.filter((asset) => selectedTags.every((t) => asset.tags.includes(t)))),
    [assets, selectedTags]
  );

  // Uploads/deletes change page counts, so invalidate every cached asset
  // page rather than splicing one page's array locally.
  const handleUploadSuccess = (_newAsset: Asset) => {
    queryClient.invalidateQueries({ queryKey: ['assets'] });
    setIsUploadModalOpen(false);
    setToast({ message: 'Asset uploaded successfully!', type: 'success' });
  };

  // A move changes which scope filter and campaign list the asset is in, so
  // the library is fetched again, as after an upload or a delete.
  const handleAssetMoved = (moved: Asset) => {
    queryClient.invalidateQueries({ queryKey: ['assets'] });
    setSelectedAsset(moved);
  };

  // The card and the detail panel each ask "delete this?" first. If the server
  // then says something still uses the asset, this shows where and asks again.
  const assetDelete = useAssetDelete({
    onDeleted: () => {
      queryClient.invalidateQueries({ queryKey: ['assets'] });
      setSelectedAsset(null);
      setToast({ message: 'Asset deleted successfully', type: 'success' });
    },
    onError: (message) => setToast({ message, type: 'error' }),
  });
  const handleDeleteAsset = assetDelete.deleteAsset;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };
  // The tags menu's choices: this page's, and any chosen one that is not on it.
  const tagChoices = [...new Set([...availableTags, ...selectedTags])];
  const tagWord = selectedTags.length === 0 ? 'Tags' : selectedTags.length === 1 && selectedTags[0].length <= 9 ? selectedTags[0] : `${selectedTags.length} ${selectedTags.length === 1 ? 'tag' : 'tags'}`;

  // Whether to show the upload button in the current scope context
  const showUploadButton = folderScope !== 'global' || canUploadGlobal;

  const gridClass = viewMode === 'grid' ? 'grid grid-cols-2 items-start gap-x-3 gap-y-6 md:grid-cols-4 md:gap-x-4' : 'row-list';
  const filtered = !!search || selectedTags.length > 0 || selectedType !== 'all';
  const managed = folderScope === 'global' && !canUploadGlobal;
  const uploadButton = (
    <Button type="button" variant="soft-accent" icon={Upload} className="w-full max-w-105" onClick={() => setIsUploadModalOpen(true)}>Upload asset</Button>
  );

  return (
    <PageFrame
      icon={ImageIcon}
      title="Asset Library"
      subtitle="Manage your maps, tokens, audio, and avatars."
      name="Dashboard"
      back={{ label: 'Dashboard', onClick: () => navigate('/dashboard') }}
    >
      <div className="touch-fingers pb-4">
        <div className="flex flex-wrap items-center gap-2 pt-4">
          <div className="relative min-w-0 flex-1 max-sm:basis-[calc(100%_-_8rem)]">
            <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-stone-gray" aria-hidden="true" />
            <Input type="search" aria-label="Search assets" placeholder="Search by name or tag" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className={cn('border-transparent pl-10', searchQuery ? 'pr-10' : 'pr-2')} />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search" className="touch-target absolute right-2 top-1/2 z-10 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-fill-on hover:text-ink">
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <div role="group" aria-label="View mode" className={`grid grid-cols-2 ${SEGMENT_TRACK}`}>
            {([['grid', 'Grid view', LayoutGrid], ['list', 'List view', List]] as const).map(([mode, name, Glyph]) => (
              <button key={mode} type="button" onClick={() => setViewMode(mode)} aria-label={name} title={`${name}.`} aria-pressed={viewMode === mode} className={cn(SEGMENT_BUTTON, 'min-w-11', viewMode === mode ? SEGMENT_ON : SEGMENT_OFF)}>
                <Glyph className="size-5" aria-hidden="true" />
              </button>
            ))}
          </div>
          {/* No uploads into Global for one who does not manage it. */}
          {showUploadButton ? (
            <div className="flex gap-2 max-sm:w-full">
              <Button type="button" variant="soft" icon={FileArchive} className="flex-auto" onClick={() => setIsZipImportOpen(true)}>Import ZIP</Button>
              <Button type="button" variant="soft-accent" icon={Upload} className="flex-auto" onClick={() => setIsUploadModalOpen(true)}>Upload asset</Button>
            </div>
          ) : (
            <p className="text-sm text-ink-muted max-sm:w-full">Managed by administrators.</p>
          )}
        </div>

        <div role="group" aria-label="Folder" className={`mt-3 grid grid-cols-4 ${SEGMENT_TRACK}`}>
          {FOLDERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={folderScope === key} onClick={() => setFolderScope(key)} className={cn(SEGMENT_BUTTON, 'whitespace-nowrap', folderScope === key ? SEGMENT_ON : SEGMENT_OFF)}>
              <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
            </button>
          ))}
        </div>

        <div className="pt-2">
          <LibraryFilterRow inline>
            <FilterSelect aria-label="Type" short={TYPES.find(([value]) => value === selectedType)![1]} widest={TYPES.map(([, label]) => label)} value={selectedType === 'all' ? '' : selectedType} onChange={(e) => setSelectedType((e.target.value || 'all') as AssetType | 'all')}>
              {TYPES.map(([value, label]) => <option key={value} value={value === 'all' ? '' : value}>{label}</option>)}
            </FilterSelect>
            {tagChoices.length > 0 && (
              <FilterSelect
                aria-label="Tags on this page"
                multiple
                short={tagWord}
                widest={['00 tags']}
                value={selectedTags}
                onChange={(e) => {
                  const pressed = Array.from(e.target.options).find((o) => o.selected !== selectedTags.includes(o.value));
                  if (pressed?.value) toggleTag(pressed.value);
                  else if (pressed) setSelectedTags([]);
                }}
                menuLook={{ ...(tagChoices.length >= TAG_SEARCH_FROM && { search: { label: 'Search tags', air: 12 } }) }}
              >
                {tagChoices.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
                {selectedTags.length > 0 && <option value="">Clear tags</option>}
              </FilterSelect>
            )}
            <FilterSelect aria-label="Sort" short={SORTS.find(([value]) => value === sortBy)![1]} widest={SORTS.map(([, label]) => label)} value={sortBy === 'date' ? '' : sortBy} onChange={(e) => setSortBy((e.target.value || 'date') as 'name' | 'date' | 'size')}>
              {SORTS.map(([value, label]) => <option key={value} value={value === 'date' ? '' : value}>{label}</option>)}
            </FilterSelect>
          </LibraryFilterRow>
        </div>

        {/* The filter row's own box already holds 16 px under its words, of the head's 28. */}
        <RowGroup className="[&>.group-head]:[--sub-above:1rem]" title="Assets" icon={Layers} headAs="h2" count={loading || assetsQuery.isError ? undefined : selectedTags.length > 0 ? `${filteredAssets.length} of ${totalCount}` : totalCount}>
          {loading ? (
            <>
              <span role="status" className="sr-only">Loading assets</span>
              <div className={gridClass}>
                {[0, 1, 2, 3].map((i) => <AssetCardSkeleton key={i} viewMode={viewMode} />)}
              </div>
            </>
          ) : assetsQuery.isError && filteredAssets.length === 0 ? (
            <div className="flex flex-col items-center gap-4">
              <p role="alert" className="text-sm text-danger-ink">Failed to load assets. Check your connection and try again.</p>
              <Button type="button" variant="soft" icon={RefreshCw} className="w-full max-w-105" onClick={() => assetsQuery.refetch()}>Try again</Button>
            </div>
          ) : filteredAssets.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-2 text-center">
              <img src={mascotUrl} alt="" className="size-24 object-contain" />
              <p className="text-base font-bold text-ink [text-box:trim-both_cap_alphabetic]">{filtered || managed ? 'No assets found' : 'No assets yet.'}</p>
              <p className="max-w-105 text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">
                {filtered ? 'Try adjusting your search or filters.' : managed ? 'No global assets have been uploaded yet.' : 'Upload your first asset to get started.'}
              </p>
              {managed && !filtered && <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">Managed by administrators.</p>}
              {!searchQuery && selectedTags.length === 0 && showUploadButton && <div className="mt-2 flex w-full justify-center">{uploadButton}</div>}
            </div>
          ) : (
            <>
              <motion.div layout className={gridClass}>
                <AnimatePresence>
                  {filteredAssets.map((asset) => (
                    <AssetCard key={asset.id} asset={asset} viewMode={viewMode} onView={() => setSelectedAsset(asset)} onDelete={handleDeleteAsset} />
                  ))}
                </AnimatePresence>
              </motion.div>

              {totalPages > 1 && (
                <>
                  <hr className="mt-4 border-hairline" />
                  <div className="flex items-center justify-between gap-3 pt-4 text-sm">
                    <Button type="button" variant="soft" disabled={currentPage === 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>Previous</Button>
                    <span className="text-ink-muted">Page {currentPage} of {totalPages}</span>
                    <Button type="button" variant="soft" disabled={currentPage === totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>Next</Button>
                  </div>
                </>
              )}
            </>
          )}
        </RowGroup>
      </div>

      <AssetZipImportModal
        isOpen={isZipImportOpen}
        onClose={() => setIsZipImportOpen(false)}
        onImported={() => queryClient.invalidateQueries({ queryKey: ['assets'] })}
      />

      {/* Upload Modal */}
      <AssetUploadModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSuccess={handleUploadSuccess}
      />

      {/* Detail Panel, inside AnimatePresence so it slides out as it slides in */}
      <AnimatePresence>
        {selectedAsset && (
          <AssetDetailPanel
            key="asset-detail"
            asset={selectedAsset}
            onClose={() => setSelectedAsset(null)}
            onDelete={handleDeleteAsset}
            onUpdate={handleAssetMoved}
          />
        )}
      </AnimatePresence>

      {assetDelete.inUseDialog}

      {/* Toast Notifications */}
      <Toast
        message={toast?.message || ''}
        type={toast?.type || 'info'}
        show={!!toast}
        onClose={() => setToast(null)}
      />
    </PageFrame>
  );
}
