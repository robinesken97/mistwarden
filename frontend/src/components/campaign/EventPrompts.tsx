// Added for Mistwarden on 2026-12-26.
/**
 * Campaign settings › Rules › House rules: up to ten moments of the table's own rules, of which the DM gets a card
 * (backend services/eventPrompts.ts). A row per rule with its switch, a window for its fields. The server stores the whole
 * list, so every change reads it again, is made to that by id, and sends all of it: the list on screen may be older than
 * what another device has stored since.
 */

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Dices, Gavel, HeartCrack, HeartPulse, Hourglass, Plus, ShieldCheck, Skull, StickyNote, Sword, Swords, Trash2, type LucideIcon } from 'lucide-react';
import { ListScroll, RingSymbol } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import { Block, BlockStack } from '@/components/ui/Block';
import Button from '@/components/ui/Button';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Field from '@/components/ui/Field';
import { Input, Select, Textarea } from '@/components/ui/Input';
import Modal, { OVER_FOOTER } from '@/components/ui/Modal';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import { CampaignRole } from '@/types';
import { EVENT_PROMPT_LIMITS as LIMITS, type EventPrompt, type EventPromptInput, type PromptWhen, type PromptWho } from '@/types/eventPrompts';
import { cn } from '@/utils/cn';
import { apiErrorMessage } from '@/utils/errors';
import type { Ability } from '@/utils/levelUp';
import { ABILITY_KEYS, ABILITY_LABELS, type AbilityKey } from '@/utils/rules/fifthEdition';
import { FIELD_BOX, SELECT_BOX } from './npcEditor/shared';
import { nameOption } from '@/components/ui/nameSymbol';

const WHEN: Record<PromptWhen, { label: string; icon: LucideIcon }> = {
  half: { label: 'Half hit points', icon: HeartCrack },
  zero: { label: '0 hit points', icon: Skull },
  critical: { label: 'Critical hit', icon: Sword },
  bigHit: { label: 'A large hit', icon: HeartPulse },
  turnEnd: { label: 'End of a turn', icon: Hourglass },
};
const WHEN_ORDER = Object.keys(WHEN) as PromptWhen[];
const WHO: ReadonlyArray<readonly [PromptWho, string]> = [['characters', 'Characters'], ['creatures', 'Creatures'], ['both', 'Both']];
const whoLabel = (who: PromptWho) => (who === 'both' ? 'Characters and creatures' : WHO.find(([w]) => w === who)![1]);

const PART = cn('mr-1.5 inline size-4.5', ICON_ON_CAPS_18);
const FULL: Record<AbilityKey, Ability> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };

/** When a rule fires, for whom, and what its card asks. */
function RuleLine({ rule }: { rule: EventPrompt }) {
  const parts = [
    rule.when === 'bigHit' ? `${rule.amount} damage or more` : WHEN[rule.when].label,
    whoLabel(rule.who),
    rule.save && (
      <>
        <ShieldCheck className={PART} aria-hidden="true" />
        {rule.save.dc !== undefined && `DC ${rule.save.dc}`}
        <AbilityIcon ability={FULL[rule.save.ability]} size={18} className={cn(PART, rule.save.dc !== undefined && 'ml-1.5')} />
        {rule.save.ability.toUpperCase()}
      </>
    ),
    rule.tableId && <><Dices className={PART} aria-hidden="true" />Table</>,
    rule.note && <><StickyNote className={PART} aria-hidden="true" />Note</>,
  ].filter(Boolean);
  return <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;
}

const key = (campaignId: string) => ['event-prompts', campaignId];

/** The group of the Rules tab. `saves`: the campaign's system has saving throws a card can ask for (5E). */
export default function EventPrompts({ saves }: { saves: boolean }) {
  const { campaign, userRole } = useCampaign();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const campaignId = campaign?.id ?? '';
  const mine = !!campaign && userRole === CampaignRole.GM;
  const rules = useQuery({ queryKey: key(campaignId), queryFn: () => api.getEventPrompts(campaignId), enabled: mine });
  const [editing, setEditing] = useState<EventPrompt | 'new' | null>(null);
  const [busy, setBusy] = useState(false);

  if (!mine) return null;
  const list = rules.data ?? [];

  /** Make a change to the list as the server has it now, and store that; throws the server's refusal. */
  const store = async (change: (fresh: EventPrompt[]) => EventPromptInput[]) => {
    setBusy(true);
    try {
      const fresh = await api.getEventPrompts(campaignId);
      queryClient.setQueryData(key(campaignId), fresh);
      queryClient.setQueryData(key(campaignId), await api.putEventPrompts(campaignId, change(fresh)));
    } finally {
      setBusy(false);
    }
  };
  const toggle = async (rule: EventPrompt, on: boolean) => {
    let gone = false;
    try {
      await store((fresh) => {
        gone = !fresh.some((r) => r.id === rule.id);
        return fresh.map((r) => (r.id === rule.id ? { ...r, on } : r));
      });
      if (gone) showToast(`"${rule.label}" has been removed in the meantime.`, 'error');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not change the house rule.', 'error');
    }
  };

  /** An edited rule in its place, its switch as stored; one removed in the meantime comes back as a new one, so what was typed is kept. */
  const edited = (id: string, { id: _id, ...rule }: EventPromptInput) => (fresh: EventPrompt[]): EventPromptInput[] => (fresh.some((r) => r.id === id)
    ? fresh.map((r) => (r.id === id ? { ...rule, id, on: r.on } : r)) : [...fresh, rule]);

  const full = list.length >= LIMITS.prompts;
  return (
    <RowGroup title="House rules" icon={Gavel} count={list.length || undefined} note="Moments of your own rules. You get a card when one happens. Nothing is rolled, and players see nothing.">
      {rules.isPending && <Row title={<span className="font-normal text-ink-muted">Loading the house rules.</span>} />}
      {rules.isError && (
        <Row
          title={<span role="alert" className="text-danger-ink">{apiErrorMessage(rules.error) ?? 'The house rules could not be loaded.'}</span>}
          trailing={<Button variant="soft" className="h-11" onClick={() => void rules.refetch()}>Try again</Button>}
        />
      )}
      {list.map((rule) => {
        const Icon = WHEN[rule.when].icon;
        return (
          <OpenRow
            key={rule.id}
            lead={<RingSymbol><Icon /></RingSymbol>}
            title={<span className="break-words">{rule.label}</span>}
            line={<RuleLine rule={rule} />}
            label={`Edit ${rule.label}`}
            onOpen={() => setEditing(rule)}
            off={!rule.on}
            // Above the row's own button.
            trailing={<span className="relative z-10 flex"><OnOff label={rule.label} checked={rule.on} disabled={busy} onChange={(on) => void toggle(rule, on)} hit44 /></span>}
          />
        );
      })}
      {rules.data && (
        <OpenRow
          lead={<RingSymbol><Plus /></RingSymbol>}
          title="Add house rule"
          line={full ? `${LIMITS.prompts} rules are the most.` : undefined}
          label="Add house rule"
          onOpen={() => setEditing('new')}
          disabled={full}
          off={full}
          trailing={full ? undefined : ROW_CHEVRON}
        />
      )}
      {editing && (
        <RuleDialog
          key={editing === 'new' ? 'new' : editing.id}
          campaignId={campaignId}
          rule={editing === 'new' ? null : editing}
          saves={saves}
          busy={busy}
          onSave={(rule) => store(editing === 'new' ? (fresh) => [...fresh, rule] : edited(editing.id, rule))}
          onRemove={() => store((fresh) => fresh.filter((r) => editing === 'new' || r.id !== editing.id))}
          onClose={() => setEditing(null)}
        />
      )}
    </RowGroup>
  );
}

/** The window's fields as typed. */
interface Draft { label: string; when: PromptWhen; amount: string; who: PromptWho; ability: AbilityKey | ''; dc: string; tableId: string; note: string }
const draftOf = (rule: EventPrompt | null): Draft => ({
  label: rule?.label ?? '', when: rule?.when ?? 'half', amount: rule?.amount === undefined ? '' : String(rule.amount), who: rule?.who ?? 'both',
  ability: rule?.save?.ability ?? '', dc: rule?.save?.dc === undefined ? '' : String(rule.save.dc), tableId: rule?.tableId ?? '', note: rule?.note ?? '',
});
const inRange = (text: string, max: number) => /^\d+$/.test(text.trim()) && Number(text) >= 1 && Number(text) <= max;

function RuleDialog({ campaignId, rule, saves, busy, onSave, onRemove, onClose }: {
  campaignId: string; rule: EventPrompt | null; saves: boolean; busy: boolean;
  onSave: (rule: EventPromptInput) => Promise<void>; onRemove: () => Promise<void>; onClose: () => void;
}) {
  const [first] = useState(() => draftOf(rule));
  const [draft, setDraft] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<'discard' | 'remove' | null>(null);
  const tables = useQuery({ queryKey: ['campaign-tables', campaignId], queryFn: () => api.listCampaignTables(campaignId) });
  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setError(null); };

  const changed = JSON.stringify(draft) !== JSON.stringify(first);
  const badAmount = draft.when === 'bigHit' && !inRange(draft.amount, LIMITS.amount);
  const badDc = draft.ability !== '' && draft.dc.trim() !== '' && !inRange(draft.dc, LIMITS.dc);
  const ready = draft.label.trim() !== '' && !badAmount && !badDc;

  const close = () => (changed ? setAsking('discard') : onClose());
  const run = async (step: () => Promise<void>, failed: string) => {
    setError(null);
    try {
      await step();
      onClose();
    } catch (err) {
      setAsking(null);
      setError(apiErrorMessage(err) ?? failed);
    }
  };
  const save = () => run(() => onSave({
    ...(rule && { id: rule.id }), label: draft.label.trim(), when: draft.when, who: draft.who, on: rule?.on ?? true,
    ...(draft.when === 'bigHit' && { amount: Number(draft.amount) }),
    ...(draft.ability && { save: { ability: draft.ability, ...(draft.dc.trim() && { dc: Number(draft.dc) }) } }),
    ...(draft.tableId && { tableId: draft.tableId }),
    ...(draft.note.trim() && { note: draft.note.trim() }),
  }), 'The house rule could not be saved.');

  const choices = tables.data ?? [];
  // The rule's own table while the list loads, or cannot be read.
  const unlisted = draft.tableId !== '' && !choices.some((t) => t.id === draft.tableId);

  return (
    <>
      <Modal mid
        icon={Gavel}
        open
        onClose={close}
        title={rule ? 'Edit house rule' : 'Add house rule'}
        size="lg"
        closeDisabled={busy}
        phoneSheet
        fitContent
        footer={(
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
            <Button onClick={() => void save()} disabled={!ready || busy} loading={busy && asking === null}>Save</Button>
          </>
        )}
      >
        <ListScroll>
          <BlockStack>
          <Field label="Name" required hint="Shown on the card.">
            {(control) => <Input {...control} data-autofocus={rule ? undefined : ''} className={FIELD_BOX} value={draft.label} maxLength={LIMITS.label} onChange={(e) => set({ label: e.target.value })} />}
          </Field>
          <Field label="When">
            {(control) => (
              <Select {...control} className={SELECT_BOX} value={draft.when} onChange={(e) => set({ when: e.target.value as PromptWhen })}>
                {WHEN_ORDER.map((when) => <option key={when} value={when}>{WHEN[when].label}</option>)}
              </Select>
            )}
          </Field>
          {draft.when === 'bigHit' && (
            <Field label="Least damage" icon={<Swords />} required hint="From one hit." error={draft.amount !== '' && badAmount ? `A whole number from 1 to ${LIMITS.amount}.` : null}>
              {(control) => <Input {...control} inputMode="numeric" className={FIELD_BOX} value={draft.amount} maxLength={4} onChange={(e) => set({ amount: e.target.value })} />}
            </Field>
          )}
          <Block>
            <ChoiceSegments label="Who" value={draft.who} options={WHO} onChange={(who) => set({ who })} />
          </Block>
          {(saves || draft.ability !== '') && (
            <Field label="Saving throw" hint="Named on the card for you to ask for.">
              {(control) => (
                <Select {...control} className={SELECT_BOX} value={draft.ability} onChange={(e) => set({ ability: e.target.value as AbilityKey | '' })} optionIcon={nameOption('ability')}>
                  <option value="">None</option>
                  {ABILITY_KEYS.map((a) => <option key={a} value={a}>{ABILITY_LABELS[a]}</option>)}
                </Select>
              )}
            </Field>
          )}
          {draft.ability !== '' && (
            <Field label="DC" icon={<ShieldCheck />} hint="Left empty, you name it at the table." error={badDc ? `A whole number from 1 to ${LIMITS.dc}.` : null}>
              {(control) => <Input {...control} inputMode="numeric" className={FIELD_BOX} value={draft.dc} maxLength={2} onChange={(e) => set({ dc: e.target.value })} />}
            </Field>
          )}
          {(choices.length > 0 || unlisted || tables.isError) && (
            <Field label="Random table" hint="Named on the card for you to roll." error={tables.isError ? 'The random tables could not be loaded.' : null}>
              {(control) => (
                <Select {...control} className={SELECT_BOX} value={draft.tableId} onChange={(e) => set({ tableId: e.target.value })}>
                  <option value="">None</option>
                  {unlisted && <option value={draft.tableId}>The table chosen before</option>}
                  {choices.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              )}
            </Field>
          )}
          <Field label="Note">
            {(control) => <Textarea {...control} rows={3} className={cn(FIELD_BOX, 'h-auto! py-2.5')} value={draft.note} maxLength={LIMITS.note} onChange={(e) => set({ note: e.target.value })} />}
          </Field>
          {/* At the form's end: a third button in the foot stacks all three on a phone. */}
          {rule && <Button variant="soft" className="h-11 w-full text-danger-ink!" icon={Trash2} onClick={() => setAsking('remove')} disabled={busy}>Remove</Button>}
          </BlockStack>
        </ListScroll>
        {error && <p role="alert" className={cn(OVER_FOOTER, 'shrink-0 pt-3 text-sm text-danger-ink')}>{error}</p>}
      </Modal>
      <ConfirmDialog
        isOpen={asking === 'discard'}
        title="Discard your changes?"
        message="This house rule has not been saved. If you close it now, your changes are lost."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="quiet"
        onConfirm={onClose}
        onCancel={() => setAsking(null)}
      />
      <ConfirmDialog
        isOpen={asking === 'remove'}
        title="Remove this house rule?"
        icon={Trash2}
        message={`"${rule?.label ?? ''}" no longer gives you a card. This cannot be undone.`}
        confirmLabel="Remove"
        isLoading={busy}
        onConfirm={() => void run(onRemove, 'The house rule could not be removed.')}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
