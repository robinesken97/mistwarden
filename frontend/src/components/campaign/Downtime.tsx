// Added for Mistwarden on 2026-12-25.
/**
 * The days between adventures, in the Pass time window ("Between adventures"): how many, how the characters live, what they do
 * with them, and what that costs each purse. The server works it out as the fields change (downtime/preview) and takes the
 * coins (downtime/apply); the client counts nothing. What is set here holds for everyone chosen: characters who do different
 * things get their days one after the other, with the time passing once.
 *
 * The days keep their id until the server has answered (DowntimeState, held by PassTime): pressed again after a lost answer
 * they are taken once.
 */
import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import api from '@/services/api';
import { useDebounce } from '@/hooks/useDebounce';
import { usePending } from '@/hooks/usePending';
import { useCampaignCharacters } from '@/hooks/useCampaignCharacters';
import Button from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import TogglePill from '@/components/ui/TogglePill';
import UnitNumber from '@/components/ui/UnitNumber';
import { schoolIcon } from './schoolIcon';
import FoldHead from '@/components/campaign/npcEditor/FoldHead';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { ListBody, ListGroup, type ListRow } from '@/components/common/ChangeList';
import type { DowntimeActivity, DowntimeApplied, DowntimeRequest, DowntimeResult } from '@/types/downtime';
import { apiErrorMessage } from '@/utils/errors';
import { coinWords, LIFESTYLE_CP_PER_DAY, LIFESTYLES, SPELL_SCHOOLS, type Lifestyle, type SpellSchool } from '@/utils/rules/dayRules';
import { randomId } from '@/utils/uuid';

/** As the server's (backend validators/downtime.ts). */
const DAYS_MAX = 365;
const CHARACTERS_MAX = 20;
const GP_MAX = 1_000_000;

const ACTIVITIES: ReadonlyArray<readonly [DowntimeActivity['kind'], string]> = [
  ['none', 'Nothing special'], ['crafting', 'Craft an item'], ['profession', 'Practice a profession'], ['recuperating', 'Recuperate'], ['researching', 'Research'], ['training', 'Train a language or tool'],
  ['copying', 'Copy a spell into a spellbook'], ['magicItem', 'Craft a magic item'], ['levelTraining', 'Train for a level'],
];

interface Draft {
  days: number; lifestyle: Lifestyle; activity: DowntimeActivity['kind']; name: string; valueGp: number; crafters: number; organization: boolean; performance: boolean;
  skilled: number; untrained: number; spellLevel: number; spellGp: number; who?: string[]; passTime: boolean;
  /** Copying a spell, and the price and time of what the DM sets them for. */
  copyLevel: number; school: SpellSchool; ownSpell: boolean; priceGp: number; daysNeeded: number;
}
export interface DowntimeState { id: string; draft: Draft; /** Sent, and no answer came. */ unsure: boolean }
export const newDowntime = (): DowntimeState => ({
  id: randomId(), unsure: false,
  draft: { days: 7, lifestyle: 'modest', activity: 'none', name: '', valueGp: 0, crafters: 1, organization: false, performance: false, skilled: 0, untrained: 0, spellLevel: 1, spellGp: 0, passTime: true, copyLevel: 1, school: 'evocation', ownSpell: false, priceGp: 0, daysNeeded: 10 },
});

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What the fields ask for, or why they are not ready. */
function activityOf(draft: Draft): DowntimeActivity | string {
  const name = draft.name.trim();
  switch (draft.activity) {
    case 'crafting': return !name ? 'Name the item.' : draft.valueGp <= 0 ? 'Set what the item is worth.' : { kind: 'crafting', name, valueCp: Math.round(draft.valueGp * 100), crafters: draft.crafters };
    case 'copying': return name ? { kind: 'copying', name, level: draft.copyLevel, school: draft.school, ...(draft.ownSpell && { own: true }) } : 'Name the spell.';
    case 'magicItem': return name ? { kind: 'magicItem', name, costCp: Math.round(draft.priceGp * 100), daysNeeded: draft.daysNeeded } : 'Name the item.';
    case 'levelTraining': return draft.priceGp > 0 ? { kind: 'levelTraining', costCp: Math.round(draft.priceGp * 100), daysNeeded: draft.daysNeeded } : 'Set what the training costs.';
    case 'training': return name ? { kind: 'training', name } : 'Name the language or the tool.';
    case 'profession': return { kind: 'profession', ...(draft.organization && { organization: true }), ...(draft.performance && { performance: true }) };
    default: return { kind: draft.activity };
  }
}

/** One character's costs, or why there are none. */
function resultRow(c: DowntimeResult): ListRow {
  const saved = c.saved ? [`Saving throw ${c.saved.total === null ? '' : `${c.saved.total}, `}${c.saved.passed ? 'passed' : 'failed'}`] : c.status === 'applied' && c.save ? ['Roll its save by hand'] : [];
  return {
    id: c.characterId,
    symbol: <TokenSymbolAvatar name={c.name} type="player" disposition="friendly" characterId={c.characterId} className="size-10" />,
    bare: true,
    title: c.name ?? 'Unknown character',
    parts: [
      ...(c.reason ? [c.reason] : []),
      ...(c.shortCp ? [<span key="short" className="text-danger-ink">{coinWords(c.shortCp)} short</span>] : []),
      ...saved,
      ...(c.costs ?? []).map((cost) => `${cost.what} ${cost.atLeast ? 'at least ' : ''}${coinWords(cost.cp)}`),
      ...(c.notes ?? []),
    ],
    trailing: c.totalCp === undefined ? undefined : <span className="whitespace-nowrap tabular-nums">{coinWords(c.totalCp)}</span>,
  };
}

export default function Downtime({ campaignId, state, onState, onClose, levelTraining = false }: {
  campaignId: string; state: DowntimeState; onState: (change: (was: DowntimeState) => DowntimeState) => void; onClose: () => void;
  /** The table rule levelUpTraining: offers training for a level. */
  levelTraining?: boolean;
}) {
  const people = useCampaignCharacters(campaignId);
  const { draft } = state;
  const set = (change: Partial<Draft>) => onState((was) => ({ ...was, draft: { ...was.draft, ...change } }));
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<DowntimeApplied | null>(null);
  const sending = usePending();

  const who = useMemo(() => people.characters.filter((c, i) => (draft.who ? draft.who.includes(c.id) : i < CHARACTERS_MAX)), [people.characters, draft.who]);
  const activity = activityOf(draft);
  const wanted: DowntimeRequest | null = typeof activity === 'string' || who.length === 0 || draft.days < 1 ? null : {
    days: draft.days,
    characters: who.map((c) => ({
      characterId: c.id, lifestyle: draft.lifestyle, activity,
      ...((draft.skilled > 0 || draft.untrained > 0) && { hirelings: { skilled: draft.skilled, untrained: draft.untrained } }),
      ...(draft.spellGp > 0 && { spellService: { level: draft.spellLevel, costCp: Math.round(draft.spellGp * 100) } }),
    })),
  };
  const now = JSON.stringify(wanted);
  const settled = useDebounce(now);
  const query = useQuery({
    queryKey: ['downtime-preview', campaignId, settled],
    queryFn: () => api.previewDowntime(campaignId, JSON.parse(settled) as DowntimeRequest),
    enabled: settled !== 'null', placeholderData: keepPreviousData, staleTime: 0, gcTime: 0, retry: false,
  });
  const shown = wanted ? query.data : undefined;
  const fresh = !!shown && settled === now && query.isSuccess && !query.isPlaceholderData && !query.isFetching;
  const pays = !!shown?.characters.some((c) => c.status === 'ready');

  const apply = () => void sending.run('', async () => {
    if (!wanted || !fresh) return;
    setProblem(null);
    onState((was) => ({ ...was, unsure: true }));
    try {
      const applied = await api.applyDowntime(campaignId, { ...wanted, downtimeId: state.id, passTime: draft.passTime });
      onState((was) => ({ ...was, unsure: false }));
      setDone(applied);
    } catch (err) {
      setProblem(apiErrorMessage(err) ?? 'No answer from the server. Press Apply again, the days count once.');
    }
  });

  if (done) {
    const written = done.characters.filter((c) => c.status === 'applied');
    return (
      <Modal open onClose={onClose} title="Pass time" icon={Clock} size="sm" phoneSheet fitContent footer={<Button type="button" variant="soft-accent" onClick={onClose}>Done</Button>}>
        <ListBody lead={<span role="status">{[
          written.length > 0 ? `${plural(done.days, 'day')} settled.` : 'Nothing was taken from a purse.',
          draft.passTime && (done.timePassed ? 'The time passed.' : 'The time did not pass, let it pass from Pass time.'),
        ].filter(Boolean).join(' ')}</span>}>
          <ListGroup name="Characters" rows={done.characters.map(resultRow)} />
        </ListBody>
      </Modal>
    );
  }

  const refused = query.isError && settled === now ? apiErrorMessage(query.error) ?? 'The days could not be worked out.' : null;
  const lead = people.isError ? 'The characters could not be loaded.'
    : people.isSuccess && people.characters.length === 0 ? 'No 5E character in this campaign yet.'
      : people.isSuccess && who.length === 0 ? 'Choose the characters.'
        : typeof activity === 'string' ? activity
          : shown ? `${plural(draft.days, 'day')} between adventures. The costs come out of each purse.` : 'Working out the days.';
  const nameLabel = draft.activity === 'crafting' || draft.activity === 'magicItem' ? 'Item' : draft.activity === 'training' ? 'Language or tool' : draft.activity === 'copying' ? 'Spell' : null;
  const priced = draft.activity === 'magicItem' || draft.activity === 'levelTraining';

  return (
    <Modal open onClose={onClose} title="Pass time" icon={Clock} size="sm" phoneSheet fitContent closeDisabled={sending.pending()}
      footer={(
        <>
          <Button type="button" variant="soft" onClick={onClose} disabled={sending.pending()}>Cancel</Button>
          <Button type="button" variant="soft-accent" onClick={apply} loading={sending.pending()} disabled={!fresh || !pays}>Apply</Button>
        </>
      )}>
      <ListBody lead={<span role="status">{lead}</span>} problem={problem ?? refused}>
        {state.unsure && !sending.pending() && (
          <div className="mt-6">
            <SettingsRow label="These days were sent before" hint="The coins may be gone already. Apply counts them once.">
              <Button type="button" variant="soft" onClick={() => { setProblem(null); onState((was) => ({ ...newDowntime(), draft: was.draft })); }}>New days</Button>
            </SettingsRow>
          </div>
        )}
        <div className="mt-3">
          <SettingsRow label="Days"><UnitNumber label="Days" value={draft.days} onChange={(days) => set({ days })} min={1} max={DAYS_MAX} /></SettingsRow>
          <SettingsRow label="Lifestyle">
            <Select aria-label="Lifestyle" value={draft.lifestyle} onChange={(e) => set({ lifestyle: e.target.value as Lifestyle })}>
              {LIFESTYLES.map((l) => <option key={l} value={l} data-hint={`${coinWords(LIFESTYLE_CP_PER_DAY[l])} a day`}>{capital(l)}</option>)}
            </Select>
          </SettingsRow>
          <SettingsRow label="Activity">
            <Select aria-label="Activity" value={draft.activity} onChange={(e) => set({ activity: e.target.value as DowntimeActivity['kind'] })}>
              {ACTIVITIES.filter(([kind]) => kind !== 'levelTraining' || levelTraining).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
            </Select>
          </SettingsRow>
          {nameLabel && (
            <SettingsRow label={nameLabel} stacked>
              <Input aria-label={nameLabel} maxLength={100} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
            </SettingsRow>
          )}
          {draft.activity === 'copying' && (
            <>
              <SettingsRow label="Spell level"><UnitNumber label="Spell level" value={draft.copyLevel} onChange={(copyLevel) => set({ copyLevel })} min={1} max={9} /></SettingsRow>
              <SettingsRow label="School">
                <Select aria-label="School" optionIcon={schoolIcon} value={capital(draft.school)} onChange={(e) => set({ school: e.target.value.toLowerCase() as SpellSchool })}>
                  {SPELL_SCHOOLS.map((s) => <option key={s} value={capital(s)}>{capital(s)}</option>)}
                </Select>
              </SettingsRow>
              <SettingsRow label="Already theirs" hint="One of their own spells into another book."><OnOff label="Already theirs" checked={draft.ownSpell} onChange={(ownSpell) => set({ ownSpell })} /></SettingsRow>
            </>
          )}
          {priced && (
            <>
              <SettingsRow label="Price" hint="Yours to say. Taken when the work begins."><UnitNumber label="Price" value={draft.priceGp} onChange={(priceGp) => set({ priceGp })} unit="gp" max={GP_MAX} step={0.01} integer={false} /></SettingsRow>
              <SettingsRow label="Days it takes" hint="Yours to say."><UnitNumber label="Days it takes" value={draft.daysNeeded} onChange={(daysNeeded) => set({ daysNeeded })} min={1} max={100000} /></SettingsRow>
            </>
          )}
          {draft.activity === 'crafting' && (
            <>
              <SettingsRow label="Market value" hint="Half of it goes into materials."><UnitNumber label="Market value" value={draft.valueGp} onChange={(valueGp) => set({ valueGp })} unit="gp" max={GP_MAX} step={0.01} integer={false} /></SettingsRow>
              <SettingsRow label="Crafters" hint="Each makes 5 gp of it a day."><UnitNumber label="Crafters" value={draft.crafters} onChange={(crafters) => set({ crafters })} min={1} max={100} /></SettingsRow>
            </>
          )}
          {draft.activity === 'profession' && (
            <div className="flex flex-wrap gap-2 py-3">
              <TogglePill on={draft.organization} onToggle={() => set({ organization: !draft.organization })}>In an organization</TogglePill>
              <TogglePill on={draft.performance} onToggle={() => set({ performance: !draft.performance })}>By Performance</TogglePill>
            </div>
          )}
        </div>
        {shown && <ListGroup name="Costs" rows={shown.characters.map(resultRow)} />}
        <FoldHead title="Characters" value={who.length === people.characters.length ? `all ${who.length}` : `${who.length} of ${people.characters.length}`}>
          <div className="flex flex-wrap gap-1.5">
            {people.characters.map((c) => <TogglePill key={c.id} on={who.includes(c)} onToggle={() => set({ who: who.includes(c) ? who.filter((w) => w !== c).map((w) => w.id) : [...who.map((w) => w.id), c.id] })}>{c.name}</TogglePill>)}
          </div>
        </FoldHead>
        <FoldHead title="Services" value={draft.skilled + draft.untrained > 0 || draft.spellGp > 0 ? 'for each character' : 'none'}>
          <div>
            <SettingsRow label="Hirelings" hint="Skilled ones ask at least 2 gp a day.">
              <span className="flex gap-3">
                <UnitNumber label="Skilled hirelings" value={draft.skilled} onChange={(skilled) => set({ skilled })} unit="skilled" max={1000} />
                <UnitNumber label="Untrained hirelings" value={draft.untrained} onChange={(untrained) => set({ untrained })} unit="untrained" max={1000} />
              </span>
            </SettingsRow>
            <SettingsRow label="A spell cast" hint="The price is yours to say.">
              <span className="flex gap-3">
                <UnitNumber label="Level of the spell" value={draft.spellLevel} onChange={(spellLevel) => set({ spellLevel })} before="Level" min={1} max={9} />
                <UnitNumber label="Price of the spell" value={draft.spellGp} onChange={(spellGp) => set({ spellGp })} unit="gp" max={GP_MAX} step={0.01} integer={false} />
              </span>
            </SettingsRow>
          </div>
        </FoldHead>
        <FoldHead title="Afterwards" value={draft.passTime ? 'time passes' : 'time does not pass'}>
          <SettingsRow label="Pass the time" hint={`Effects run down by ${plural(draft.days, 'day')}.`}><OnOff label="Pass the time" checked={draft.passTime} onChange={(passTime) => set({ passTime })} /></SettingsRow>
        </FoldHead>
      </ListBody>
    </Modal>
  );
}
