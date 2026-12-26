/**
 * Your documents: rulebooks, house rules, handouts.
 *
 * Kept apart from the Asset Library on purpose. That page is maps and tokens,
 * things you look at as pictures; a rulebook among them is the clutter this
 * page exists to avoid, and the asset list leaves documents out unless asked
 * for them by type.
 *
 * What you see here is what you may read: your own uploads, anything global,
 * and campaign documents you belong to. Sharing one with a campaign happens
 * from that campaign's settings, where the GM decides.
 */

import { SCOPE_SYMBOL } from '@/components/assets/assetTile';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, FilePlus, FileText, Trash2, Upload } from 'lucide-react';
import Button from '@/components/ui/Button';
import PageFrame from '@/components/ui/PageFrame';
import { Row, RowGroup } from '@/components/ui/Row';
import OpenRow from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import type { MenuItem } from '@/components/ui/menu';
import AssetUploadModal from '@/components/assets/AssetUploadModal';
import DocumentReader, { documentFormat, FORMAT_LABEL } from '@/components/documents/DocumentReader';
import NewDocumentDialog from '@/components/documents/NewDocumentDialog';
import { useAssetsQuery } from '@/hooks/queries';
import { useAssetDelete } from '@/hooks/useAssetDelete';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import { AssetScope, AssetType, type Asset, PlatformRole } from '@/types';
import { assetScopeLabel } from '@/utils/assetUrl';
import { formatFileSize, formatRelativeTime } from '@/utils/format';

/** A group of the list: a scope, and who may read what stands in it. */
const GROUPS = [
  [AssetScope.USER, 'Yours alone until a DM shares it with a campaign.'],
  [AssetScope.CAMPAIGN, 'Members of that table can read it.'],
  [AssetScope.GLOBAL, 'Everyone on this instance can read it.'],
] as const;

const PER_PAGE = 24;

/** One scope's documents, a page of them: the list can be asked for a scope, not sorted by it. */
function useScope(scope: AssetScope) {
  const [page, setPage] = useState(1);
  const query = useAssetsQuery({ page, limit: PER_PAGE, type: AssetType.DOCUMENT, scope }, { keepPrevious: true });
  // The last document of the last page is gone: back to the last page there is.
  const last = Math.max(1, Math.ceil((query.data?.pagination.total ?? 0) / PER_PAGE));
  if (query.data && page > last) setPage(last);
  return { query, page, setPage, documents: query.data?.assets ?? [], total: query.data?.pagination.total ?? 0 };
}

export default function DocumentsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { user } = useAuth();
  const { mascotUrl } = useTheme();

  const [showUpload, setShowUpload] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [reading, setReading] = useState<Asset | null>(null);
  const [toDelete, setToDelete] = useState<Asset | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);

  const scopes = [useScope(GROUPS[0][0]), useScope(GROUPS[1][0]), useScope(GROUPS[2][0])];
  const loading = scopes.some((s) => s.query.isLoading);
  const failed = scopes.some((s) => s.query.isError);
  const empty = !loading && !failed && scopes.every((s) => s.total === 0);

  /**
   * Whether Delete and Edit are offered: exactly when the server will take
   * them, as the asset list says of each document (canChange). The rule turns
   * on facts this page does not have, such as whether the uploader still
   * manages global assets, or who runs the document's campaign.
   */
  const canChange = (doc: Asset) => doc.canChange === true;

  // The page asks "delete this?" itself; if the server then says something still
  // uses the document, this shows where and asks again.
  const documentDelete = useAssetDelete({
    onDeleted: (doc) => {
      queryClient.invalidateQueries({ queryKey: ['assets'] });
      showToast(`"${doc.name}" deleted`, 'success');
    },
    onError: (message) => showToast(message, 'error'),
    failureMessage: 'Could not delete that document.',
  });

  const handleDelete = async () => {
    if (!toDelete) return;
    const doomed = toDelete;
    setToDelete(null);
    setDeletingId(doomed.id);
    try {
      await documentDelete.deleteAsset(doomed);
    } finally {
      setDeletingId(null);
    }
  };

  const menuDoc = scopes.flatMap((s) => s.documents).find((doc) => doc.id === menu?.key);
  const menuItems: MenuItem[] = menuDoc
    ? [
      { kind: 'command', id: 'open', label: 'Open in a new tab', run: () => { window.open(api.getDocumentUrl(menuDoc.id), '_blank', 'noopener,noreferrer'); } },
      ...(canChange(menuDoc) ? [{
        kind: 'command' as const, id: 'delete', label: 'Delete', tone: 'danger' as const,
        busy: { active: deletingId === menuDoc.id, label: 'Deleting' },
        run: () => setToDelete(menuDoc),
      }] : []),
    ]
    : [];

  const writeAndUpload = (
    <>
      <Button type="button" variant="soft" icon={FilePlus} className="flex-auto" onClick={() => setShowNew(true)}>Write one</Button>
      <Button type="button" variant="soft-accent" icon={Upload} className="flex-auto" onClick={() => setShowUpload(true)}>Upload a document</Button>
    </>
  );

  /** The one group that stands for the whole list while it loads or when it cannot be read. */
  const plain = (children: ReactNode) => <RowGroup title="Documents" headAs="h2">{children}</RowGroup>;

  return (
    <PageFrame
      icon={BookOpen}
      title="Documents"
      subtitle="Rulebooks, house rules and handouts"
      name="Dashboard"
      back={{ label: 'Dashboard', onClick: () => navigate('/dashboard') }}
    >
      {empty ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <img src={mascotUrl} alt="" className="size-24 object-contain" />
          <p className="text-base font-bold text-ink [text-box:trim-both_cap_alphabetic]">No documents yet</p>
          <p className="max-w-105 text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">
            Upload a rulebook or a page of house rules and it will be readable from here and from any campaign it is shared with.
          </p>
          <div className="mt-3 flex w-full max-w-105 gap-2">{writeAndUpload}</div>
        </div>
      ) : (
        <div className="pb-1" {...handlers}>
          <div className="flex flex-wrap items-center gap-3 pt-4">
            <p className="flex-1 text-sm text-ink-muted max-sm:flex-none max-sm:basis-full">PDF, plain text and Markdown.</p>
            <div className="flex gap-2 max-sm:w-full">{writeAndUpload}</div>
          </div>

          {loading && plain(
            <>
              <span role="status" data-page-loading="" className="sr-only">Loading your documents</span>
              {[0, 1, 2].map((i) => (
                <Row
                  key={i}
                  aria-hidden="true"
                  lead={<span className="size-10 rounded-full bg-fill" />}
                  title={<span className="block h-2.5 w-[52%] rounded-[5px] bg-fill" />}
                  line={<span className="block h-2.5 w-[74%] rounded-[5px] bg-fill" />}
                />
              ))}
            </>,
          )}
          {failed && plain(<p role="alert" className="pb-3 text-sm text-danger-ink">Could not load your documents.</p>)}

          {!loading && GROUPS.map(([scope, note], at) => {
            const { documents, total, page, setPage } = scopes[at];
            // A group whose last page was just emptied keeps its pager, so the way back stays.
            if (total === 0) return null;
            const pages = Math.ceil(total / PER_PAGE);
            return (
              <RowGroup key={scope} icon={SCOPE_SYMBOL[scope]} title={assetScopeLabel(scope)} count={total} headAs="h2"
                // An administrator's list holds everyone's personal documents, so "Yours alone" would not be true there.
                note={scope === AssetScope.USER && user?.platformRole === PlatformRole.ADMIN ? 'Their owner and administrators only, until a DM shares them with a campaign.' : note}>
                {documents.map((doc) => {
                  const who = doc.uploadedById === user?.id ? 'You' : doc.uploadedBy?.displayName;
                  return (
                    <OpenRow
                      key={doc.id}
                      data-menu={doc.id}
                      lead={<RingSymbol><FileText /></RingSymbol>}
                      title={doc.name}
                      line={(
                        <>
                          <span className="library-row-parts">
                            {who && <span>{who}</span>}
                            <span>{FORMAT_LABEL[documentFormat(doc.filename)]}</span>
                            <span>{formatFileSize(doc.fileSize, { kbDecimals: 0, largest: 'MB' })}</span>
                            <span>{formatRelativeTime(doc.createdAt, { words: true, dateAfterDays: 30 })}</span>
                          </span>
                          {doc.description && <span className="mt-3 block break-words">{doc.description}</span>}
                        </>
                      )}
                      label={`Read ${doc.name}`}
                      onOpen={() => setReading(doc)}
                      trailing={(
                        <span className="relative z-10 -my-2 -mr-3.5 flex">
                          <RowMore name={doc.name} menuKey={doc.id} open={menu?.key === doc.id} onPress={toggleMenu} />
                        </span>
                      )}
                    />
                  );
                })}
                {pages > 1 && (
                  <div className="flex items-center justify-center gap-3 py-3 text-sm">
                    <Button type="button" variant="soft" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                    <span className="text-ink-secondary">Page {page} of {pages}</span>
                    <Button type="button" variant="soft" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
                  </div>
                )}
              </RowGroup>
            );
          })}
        </div>
      )}

      {menu && menuDoc && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menuDoc.name}`}
          sheetTitle={menuDoc.name}
          asPanel
          items={menuItems}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      <AssetUploadModal
        isOpen={showUpload}
        onClose={() => setShowUpload(false)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['assets'] });
          showToast('Document uploaded', 'success');
        }}
        defaultType={AssetType.DOCUMENT}
      />

      <DocumentReader
        isOpen={reading !== null}
        onClose={() => setReading(null)}
        documentId={reading?.id ?? null}
        name={reading?.name ?? ''}
        filename={reading?.filename ?? ''}
        facts={reading ? [FORMAT_LABEL[documentFormat(reading.filename)], formatFileSize(reading.fileSize, { kbDecimals: 0, largest: 'MB' }), assetScopeLabel(reading.scope)] : undefined}
        canEdit={reading !== null && canChange(reading)}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ['assets'] })}
      />

      <NewDocumentDialog
        isOpen={showNew}
        onClose={() => setShowNew(false)}
        onCreated={(asset) => {
          queryClient.invalidateQueries({ queryKey: ['assets'] });
          showToast(`"${asset.name}" created`, 'success');
        }}
      />

      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete document"
        thing={toDelete ? { symbol: <FileText aria-hidden="true" />, title: toDelete.name } : undefined}
        icon={Trash2}
        message="Any campaign it was shared with loses it. This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setToDelete(null)}
      />
      {documentDelete.inUseDialog}
    </PageFrame>
  );
}
