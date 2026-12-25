/**
 * CharacterTemplatesPage
 * Browse, publish and copy shareable starter sheets.
 *
 * Every template on the instance is visible to every user — that is the point
 * of the feature. What varies is who may *edit* one: its author, an admin, or
 * a user holding the templateEditor permission.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Copy, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useCharacterTemplatesQuery, storeCharacterInList } from '@/hooks/queries';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import type { CharacterTemplate, CharacterTemplateSummary } from '@/types';
import { canModifyTemplate } from '@/utils/templatePermissions';
import { apiErrorMessage } from '@/utils/errors';
import { GAME_SYSTEM_OPTIONS, GAME_SYSTEM_SHORT_LABELS, UNSUPPORTED_SYSTEM_LABEL, isGameSystem, isSupportedOrNoSystem } from '@/constants/game-systems';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/common/EmptyState';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import NewCharacterTemplateModal from '@/components/character/NewCharacterTemplateModal';
import CharacterTemplateEditorModal from '@/components/character/CharacterTemplateEditorModal';
import ImportCharacterModal from '@/components/character/ImportCharacterModal';
import { Select } from '@/components/ui/Input';
import PageFrame from '@/components/ui/PageFrame';
import { Row, RowGroup } from '@/components/ui/Row';
import { SearchBox, useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { EndMore, facts } from '@/components/common/rowParts';
import { characterRing, classFacts } from '@/components/character/characterFacts';

/**
 * A template's sheet as a new character starts from it. A Horror d100
 * template an older version stored carries the record of its own conversion:
 * those are the template's old values, so the character does not take them.
 */
function sheetForNewCharacter(template: CharacterTemplate): unknown {
  const sheet: unknown = template.data;
  if (template.gameSystem !== 'HORROR_D100' || typeof sheet !== 'object' || sheet === null || !('converted' in sheet)) return sheet;
  const { converted: _templates, ...rest } = sheet;
  return rest;
}

export default function CharacterTemplatesPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [systemFilter, setSystemFilter] = useState('');
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);

  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editing, setEditing] = useState<CharacterTemplate | null>(null);
  const [deleting, setDeleting] = useState<CharacterTemplateSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [usingId, setUsingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const templatesQuery = useCharacterTemplatesQuery({
    search: search || undefined,
    gameSystem: systemFilter || undefined,
  });

  const templates = templatesQuery.data?.templates ?? [];

  /** Mirrors the server rule — see utils/templatePermissions. */
  const canModify = (template: CharacterTemplateSummary) => canModifyTemplate(user, template);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['character-templates'] });

  /** Open the editor on a template, fetched with its sheet: the list carries none. */
  const handleEdit = async (summary: CharacterTemplateSummary) => {
    setOpeningId(summary.id);
    try {
      setEditing(await api.getCharacterTemplate(summary.id));
    } catch {
      showToast('Failed to open the template.', 'error');
    } finally {
      setOpeningId(null);
    }
  };

  /** Copy a template into a character owned by the current user. */
  const handleUse = async (summary: CharacterTemplateSummary) => {
    setUsingId(summary.id);
    try {
      // The list carries no sheets, so the template is fetched with its own.
      const template = await api.getCharacterTemplate(summary.id);
      const created = await api.createCharacter({
        name: template.name,
        gameSystem: template.gameSystem ?? undefined,
        data: sheetForNewCharacter(template) as never,
        tokenImageUrl: template.tokenImageUrl ?? undefined,
      });
      storeCharacterInList(queryClient, created.character);
      showToast(`Created "${created.character.name}" from this template`, 'success');
      navigate(`/characters/${created.character.id}/edit`);
    } catch (err) {
      // The server says why, such as an account already at its most characters.
      showToast(apiErrorMessage(err) || 'Failed to create a character from this template.', 'error');
    } finally {
      setUsingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await api.deleteCharacterTemplate(deleting.id);
      showToast('Template deleted', 'success');
      setDeleting(null);
      refresh();
    } catch {
      showToast('Failed to delete the template.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const groups = [
    { title: 'Yours', members: templates.filter((t) => t.createdById === user?.id) },
    { title: 'From others', members: templates.filter((t) => t.createdById !== user?.id) },
  ].filter((group) => group.members.length > 0);
  const filtered = Boolean(search || systemFilter);
  const menuTemplate = templates.find((t) => t.id === menu?.key);

  return (
    <PageFrame
      icon={Copy}
      title="Character Templates"
      subtitle="Starter sheets shared across this instance. Copy one, or publish your own."
      name="Dashboard"
      back={{ label: 'Dashboard', onClick: () => navigate('/dashboard') }}
    >
      <div className="flex flex-wrap gap-2 pt-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 max-md:basis-full">
          <SearchBox value={search} onChange={setSearch} placeholder="Search templates" aria-label="Search templates" />
          <Select value={systemFilter} onChange={(e) => setSystemFilter(e.target.value)} aria-label="Filter by game system" className="w-auto! shrink-0">
            <option value="">All systems</option>
            {GAME_SYSTEM_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
            <option value="flexible">Flexible (No System)</option>
          </Select>
        </div>
        <div className="flex gap-2 max-md:basis-full max-md:*:flex-1">
          {/* A character export is a sheet plus a game system, which is exactly what a template holds, one from another instance too. */}
          <Button variant="soft" icon={Upload} title="Publish a character JSON as a template." onClick={() => setShowImport(true)}>Import</Button>
          <Button variant="soft-accent" icon={Plus} onClick={() => setShowCreate(true)}>New template</Button>
        </div>
      </div>

      {templatesQuery.isPending ? (
        <RowGroup title="Templates" headAs="h2">
          <span role="status" className="sr-only">Loading templates</span>
          {[0, 1, 2].map((i) => (
            <Row
              key={i}
              aria-hidden="true"
              lead={<span className="size-10 rounded-full bg-fill" />}
              title={<span className="block h-2.5 w-[52%] rounded-[5px] bg-fill" />}
              line={<span className="block h-2.5 w-[74%] rounded-[5px] bg-fill" />}
            />
          ))}
        </RowGroup>
      ) : templatesQuery.error ? (
        <RowGroup title="Templates" headAs="h2">
          <p role="alert" className="text-sm text-danger-ink">Failed to load templates. Check your connection and try again.</p>
          <Button variant="soft" className="mt-4 mb-3 w-full" icon={RefreshCw} onClick={() => templatesQuery.refetch()}>Try again</Button>
        </RowGroup>
      ) : templates.length === 0 ? (
        <EmptyState
          icon={filtered ? <Search className="size-10 text-ink-muted" aria-hidden="true" /> : undefined}
          title={filtered ? 'No templates match your filters.' : 'No templates yet'}
          description={filtered
            ? 'Try clearing the search or filters.'
            : 'Publish a starter sheet so others can build a character from it. Useful for players who are new to the system, or who have not joined your campaign yet.'}
          action={!filtered && <Button variant="soft-accent" icon={Plus} onClick={() => setShowCreate(true)}>New template</Button>}
        />
      ) : (
        groups.map((group) => (
          <RowGroup key={group.title} title={group.title} count={group.members.length} headAs="h2" {...handlers}>
            {group.members.map((template) => {
              const mayChange = canModify(template);
              const system = !template.gameSystem ? 'Flexible'
                : isGameSystem(template.gameSystem) ? GAME_SYSTEM_SHORT_LABELS[template.gameSystem] : UNSUPPORTED_SYSTEM_LABEL;
              const maker = template.createdById !== user?.id && (template.createdBy?.displayName ?? 'Unknown author');
              return (
                <Row
                  key={template.id}
                  data-menu={mayChange ? template.id : undefined}
                  lead={characterRing(template)}
                  title={<span className="wrap-anywhere">{template.name}</span>}
                  line={(
                    <>
                      {facts(...classFacts(template.classes), system, maker)}
                      {template.description && <span className="row-line -mb-1 block pb-1 line-clamp-3">{template.description}</span>}
                    </>
                  )}
                  trailing={(
                    <>
                      {/* A template of a system CozyVTT no longer supports makes no character. */}
                      {isSupportedOrNoSystem(template.gameSystem) && (
                        <Button variant="soft" className="touch-hit h-10!" loading={usingId === template.id} onClick={() => handleUse(template)}>Use</Button>
                      )}
                      {mayChange
                        ? <EndMore tight name={template.name} menuKey={template.id} open={menu?.key === template.id} onPress={toggleMenu} />
                        : <EndMore tight />}
                    </>
                  )}
                />
              );
            })}
          </RowGroup>
        ))
      )}

      {menu && menuTemplate && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menuTemplate.name}`}
          sheetTitle={menuTemplate.name}
          asPanel
          items={[
            { kind: 'command', id: 'edit', label: 'Edit', disabled: openingId === menuTemplate.id, run: () => void handleEdit(menuTemplate) },
            { kind: 'command', id: 'delete', label: 'Delete template', tone: 'danger', run: () => setDeleting(menuTemplate) },
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      {showCreate && (
        <NewCharacterTemplateModal
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            refresh();
          }}
        />
      )}

      {showImport && (
        <ImportCharacterModal
          mode="template"
          existingCharacterNames={templates.map((t) => t.name)}
          onClose={() => setShowImport(false)}
          onImport={async ({ name, gameSystem, data, description }) => {
            await api.createCharacterTemplate({ name, gameSystem, data, description });
            showToast('Template published from the imported file.', 'success');
            refresh();
          }}
        />
      )}

      {editing && (
        <CharacterTemplateEditorModal
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}

      <ConfirmDialog
        isOpen={deleting !== null}
        title="Delete this template?"
        message={
          deleting
            ? `“${deleting.name}” will be removed for everyone. Characters already created from it are unaffected.`
            : ''
        }
        confirmLabel="Delete"
        variant="quiet"
        isLoading={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </PageFrame>
  );
}
