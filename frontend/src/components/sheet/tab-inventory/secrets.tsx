// Added for Mistwarden on 2026-12-25.
/**
 * The DM's side of an inventory: what an unidentified item truly is, the curses its player does not know of, and what the DM does
 * about them. Read from the server for the DM alone and kept no longer than the DM's sheet is open: a player's page never asks for
 * it, and nothing of it is written into the sheet, the page's storage or its console.
 */

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScanSearch, Skull, Trash2 } from 'lucide-react';
import { Field, Modal, StatusPill, Textarea } from '@/components/ui';
import Button from '@/components/ui/Button';
import IconButton from '@/components/ui/IconButton';
import { Hint } from '@/components/ui/Block';
import { Row, RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import { EditorSwitch } from '@/components/campaign/EditorWindow';
import { AREA_BOX, SELECT_BOX } from '@/components/campaign/npcEditor/shared';
import { useToast } from '@/contexts/ToastContext';
import type { socketClient } from '@/services/socket';
import { api } from '@/services/api';
import type { FifthEditionInventoryItem as InventoryItem } from '@/types/game-systems';
import { CampaignRole } from '@/types';
import type { CurseRef, IdentifyWay, ItemCurse, ItemSecretEntry, RowRef } from '@/types/itemSecrets';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { apiErrorMessage } from '@/utils/errors';
import { itemDisplayName } from '@/utils/libraryRowContent';
import { itemKey } from '@/utils/rules/itemUse';
import { sentence } from './gear';

const DM = CAMPAIGN_ROLE_SHORT[CampaignRole.GM];

/** The curse an entry holds, whatever its kind. */
export const hiddenCurse = (entry: ItemSecretEntry): ItemCurse | null => (entry.kind === 'curse' ? entry.curse : entry.trueRow.curse ?? null);
/** What the DM calls an entry: its true name, else the name on the sheet. */
export const entryName = (entry: ItemSecretEntry) => (entry.kind === 'unidentified' ? entry.trueRow.name ?? entry.trueName : itemDisplayName(entry.visibleName));

const SHOWS: Record<ItemCurse['revealOn'], string> = { attune: 'Shows itself when attuned.', equip: 'Shows itself when worn or held.', dm: `Shows itself when the ${DM} reveals it.` };

/** A name as the server compares it: the player may have changed its capitals, spaces or apostrophe. */
const nameKey = (name: string | undefined) => name !== undefined && itemKey(name, null);

/** The DM's list of a character's entries. `scope` null: a player's page, or no table. Nothing is asked then and nothing kept. */
export function useItemSecrets(scope: { campaignId: string; characterId: string } | null, socket: typeof socketClient | undefined, inventory: readonly InventoryItem[]) {
  const { data, refetch, isError } = useQuery({
    queryKey: ['item-secrets', scope?.campaignId ?? null, scope?.characterId ?? null],
    queryFn: () => api.listItemSecrets(scope!.campaignId, scope!.characterId),
    enabled: !!scope,
    staleTime: 0,
    gcTime: 0,
  });
  const characterId = scope?.characterId;
  useEffect(() => {
    if (!characterId || !socket) return;
    const changed = (event: { characterId: string }) => { if (event.characterId === characterId) void refetch(); };
    socket.onItemSecretsChanged(changed);
    return () => socket.off('item.secrets.changed', changed);
  }, [socket, characterId, refetch]);
  // The entries name rows by their place: another list of rows, and the places are read again.
  const read = useRef(inventory);
  useEffect(() => {
    if (read.current === inventory) return;
    read.current = inventory;
    if (characterId) void refetch();
  }, [inventory, characterId, refetch]);
  const entries = scope ? data ?? [] : [];
  return {
    failed: !!scope && isError,
    refetch,
    /** The entries that may be about the row there: by its place and its name, so a list read before a change names no other row. */
    of: (index: number) => entries.filter((e) => nameKey(e.visibleName) === nameKey(inventory[index]?.name) && e.rows.some((r) => r.inventoryIndex === index)),
    lost: entries.filter((e) => e.rows.length === 0),
  };
}

/** A curse the row shows, for everybody who reads the sheet. */
export function ShownCurse({ curse }: { curse: NonNullable<InventoryItem['curse']> }) {
  const binds = [...(curse.bindsAttunement ? ['the attunement'] : []), ...(curse.bindsWearing ? ['the item on its wearer'] : [])];
  return (
    <div data-curse="" className="flex flex-col items-start gap-2">
      <StatusPill size="md" tone={curse.lifted ? 'muted' : 'danger'} icon={Skull}>{curse.lifted ? 'Curse lifted' : 'Cursed'}</StatusPill>
      <p className="whitespace-pre-line text-ink">{curse.text}</p>
      {binds.length > 0 && <Hint>{curse.lifted ? 'It binds again with the next attunement or wearing.' : `The curse holds ${binds.join(' and ')}.`}</Hint>}
    </div>
  );
}

/** What the DM alone reads of a row. */
export function SecretNotes({ entries }: { entries: ItemSecretEntry[] }) {
  return entries.map((entry) => {
    const curse = hiddenCurse(entry);
    return (
      <div key={entry.id} data-item-secret="" className="flex flex-col items-start gap-2">
        <StatusPill size="md" tone="warn">{`${DM} only`}</StatusPill>
        {entry.kind === 'unidentified' && <p><b className="font-bold text-ink">{entry.trueName}</b>{entry.notCounted.length > 0 && <span className="text-ink-muted">{`, ${entry.notCounted.join(', ')}`}</span>}</p>}
        {curse && <p className="whitespace-pre-line"><b className="font-bold text-ink">Hidden curse.</b> {curse.text} <span className="text-ink-muted">{SHOWS[curse.revealOn]}</span></p>}
      </div>
    );
  });
}

/** The entries whose row the player renamed, gave away or used up. */
export function LostItems({ entries, onIdentify, onForget }: { entries: ItemSecretEntry[]; onIdentify: (entry: ItemSecretEntry) => void; onForget: (entry: ItemSecretEntry) => void }) {
  if (entries.length === 0) return null;
  return (
    <RowGroup as="div" title={`${DM} only, not on the sheet`} count={entries.length} data-lost-items="">
      {entries.map((entry) => (
        <Row key={entry.id} data-row-item="" title={entryName(entry)}
          line={entry.kind === 'unidentified' ? `Known as ${itemDisplayName(entry.visibleName)}` : 'A hidden curse'}
          trailing={(
            <>
              {entry.kind === 'unidentified' && <Button variant="soft" aria-label={`Identify ${entryName(entry)}`} onClick={() => onIdentify(entry)}>Identify</Button>}
              <IconButton icon={Trash2} size="box" ghost label={`Forget ${entryName(entry)}`} title="Forget." onClick={() => onForget(entry)} />
            </>
          )} />
      ))}
    </RowGroup>
  );
}

/** One request of the DM's at a time; a refusal is said and leaves what asked for it open. */
export function useSecretChange(refetch: () => unknown) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const out = useRef(false);
  const change = async <T,>(work: () => Promise<T>, done: (answer: T) => void): Promise<void> => {
    if (out.current) return;
    out.current = true;
    setBusy(true);
    try {
      done(await work());
    } catch (err) {
      showToast(sentence(apiErrorMessage(err) ?? 'That did not work. Try again'), 'error');
    } finally {
      out.current = false;
      setBusy(false);
      // Refused too: the list may be behind what the server holds.
      void refetch();
    }
  };
  return { busy, change };
}

interface WindowProps { campaignId: string; characterId: string; refetch: () => unknown; onClose: () => void }

const WAYS: ReadonlyArray<readonly [IdentifyWay, string]> = [['dm', `The ${DM} says so`], ['spell', 'The Identify spell'], ['rest', 'A short rest with it'], ['attuned', 'Attuning to it']];

/** `row` null: the sheet has no such row any more, so the item comes as a new one. */
export function IdentifyWindow({ entry, row, campaignId, characterId, refetch, onClose }: WindowProps & { entry: ItemSecretEntry; row: RowRef | null }) {
  const { showToast } = useToast();
  const { busy, change } = useSecretChange(refetch);
  const [how, setHow] = useState<IdentifyWay>('dm');
  const [told, setTold] = useState<'item' | 'tell' | 'keep'>('item');
  const cursed = !!hiddenCurse(entry);
  const identify = () => change(
    () => api.identifyItem(campaignId, characterId, entry.id, { how, ...(row ?? { asNewRow: true }), ...(cursed && told !== 'item' && { curseToo: told === 'tell' }) }),
    (answer) => {
      showToast(`${answer.item.name} is identified.${answer.curse && !answer.curse.revealed ? ' Its curse stays hidden.' : ''}`, 'success');
      if (answer.typedAttacks.length > 0) showToast(`Check the numbers of ${answer.typedAttacks.map((a) => a.name).join(' and ')}. They were typed by hand.`, 'warning');
      if (answer.chatError) showToast(sentence(answer.chatError), 'warning');
      onClose();
    },
  );
  return (
    <Modal open onClose={onClose} title="Identify item" icon={ScanSearch} size="sm" phoneSheet
      footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button variant="soft-accent" loading={busy} onClick={() => void identify()}>Identify</Button></>}>
      <div className="flex flex-col gap-6">
        <p className="text-base text-ink">{`${itemDisplayName(entry.visibleName)} becomes ${entryName(entry)}.${row ? '' : ' It is no longer on the sheet, so it comes as a new row.'}`}</p>
        <Field label="How" hint="The chat line says it.">
          {(props) => <Select {...props} className={SELECT_BOX} value={how} onChange={(e) => setHow(e.target.value as IdentifyWay)}>{WAYS.map(([v, words]) => <option key={v} value={v}>{words}</option>)}</Select>}
        </Field>
        {cursed && (
          <Field label="Its curse" hint="Most ways of identifying do not reveal a curse.">
            {(props) => (
              <Select {...props} className={SELECT_BOX} value={told} onChange={(e) => setTold(e.target.value as typeof told)}>
                <option value="item">By the item's rules</option>
                <option value="tell">Tell the player</option>
                <option value="keep">Keep it hidden</option>
              </Select>
            )}
          </Field>
        )}
      </div>
    </Modal>
  );
}

const CURSE_TEXT_MAX = 5000;

/** Set or change a curse. `shown`: the row shows it already, so what reveals it is no question. */
export function CurseWindow({ name, target, start, shown, campaignId, characterId, refetch, onClose }: WindowProps & { name: string; target: CurseRef; start: ItemCurse | null; shown: boolean }) {
  const { showToast } = useToast();
  const { busy, change } = useSecretChange(refetch);
  const [curse, setCurse] = useState<ItemCurse>(start ?? { text: '', bindsAttunement: true, bindsWearing: false, revealOn: 'attune' });
  const [problem, setProblem] = useState<string | null>(null);
  const save = () => {
    const text = curse.text.trim();
    if (!text) { setProblem('Say what the curse does.'); return; }
    void change(() => api.setItemCurse(campaignId, characterId, target, { ...curse, text }), () => { showToast(`The curse of ${name} is set.`, 'success'); onClose(); });
  };
  return (
    <Modal open onClose={onClose} title="Curse" icon={Skull} size="sm" phoneSheet
      footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button variant="soft-accent" loading={busy} onClick={save}>Save</Button></>}>
      <div className="flex flex-col gap-6">
        <Field label="What it does" error={problem ?? undefined} hint={shown ? 'The player reads this.' : 'The player reads this once the curse shows itself.'}>
          {(props) => <Textarea {...props} className={AREA_BOX} rows={4} maxLength={CURSE_TEXT_MAX} value={curse.text} onChange={(e) => { setProblem(null); setCurse({ ...curse, text: e.target.value }); }} />}
        </Field>
        <EditorSwitch label="Holds the attunement" hint={`Only the ${DM} can end the attunement.`} checked={curse.bindsAttunement} onChange={(bindsAttunement) => setCurse({ ...curse, bindsAttunement })} />
        <EditorSwitch label="Cannot be taken off" hint="Once worn or held, it stays on." checked={curse.bindsWearing} onChange={(bindsWearing) => setCurse({ ...curse, bindsWearing })} />
        {!shown && (
          <Field label="Shows itself">
            {(props) => (
              <Select {...props} className={SELECT_BOX} value={curse.revealOn} onChange={(e) => setCurse({ ...curse, revealOn: e.target.value as ItemCurse['revealOn'] })}>
                <option value="attune">When attuned</option>
                <option value="equip">When worn or held</option>
                <option value="dm">{`When the ${DM} reveals it`}</option>
              </Select>
            )}
          </Field>
        )}
      </div>
    </Modal>
  );
}
