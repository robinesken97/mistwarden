// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings' Rules tab (boards Campaign, CampaignTablet, CampaignPhone):
 * the ruleset, what players may do at the table, the character builder, the
 * automation and the books the campaign allows. Every change is saved at once:
 * shown at once, put back with a toast when the server refuses it.
 */

import { useState } from 'react';
import { Book } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import CheckChip from '@/components/ui/CheckChip';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BLOCK_ROW, OnOff, ROW, SEG, SEG_ROW_XL, SettingsCard, SettingsRow, SettingsSegRow, SUB_LINE, TRACK } from '@/components/ui/SettingsBlocks';
import { useCampaignSave } from './useCampaignSave';
import { RuleParameterRows, RulesetSegments } from '@/components/campaign/RulesetControls';
import { AutomationGroups, AutomationPresetControl } from '@/components/campaign/AutomationTiles';
import { withAutomationDefaults } from '@/constants/automation';
import type { AutomationValues } from '@/constants/automation';
import { CONTENT_POLICY_NOTES, CONTENT_POLICY_OPTIONS, RULESET_PRESETS, derivePreset, withDefaults } from '@/constants/ruleset';
import { sourceName } from '@/components/character/builder/NewCharacterChooser';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { GameSystem, type AbilityMethod } from '@/types';
import type { CampaignLibrarySource, CampaignLibrarySources, ContentPolicy, LibraryEdition } from '@/types/librarySources';

const ABILITY_METHODS: ReadonlyArray<readonly [AbilityMethod, string]> = [
  ['standard', 'Standard array'], ['pointBuy', 'Point buy'], ['roll', 'Roll'], ['manual', 'Manual'],
];

const LEVELING_OPTIONS = [['milestone', 'Milestone'], ['xp', 'XP']] as const;


/** Strips a leading "The" for sorting. */
const sortName = (s: string) => s.replace(/^the\s+/i, '').toLocaleLowerCase();
const shownName = (s: CampaignLibrarySource) => s.name ?? sourceName(s.tag);

const RING: Record<'builtIn' | 'imported' | 'next', string> = {
  builtIn: 'ring-success',
  imported: 'ring-brand',
  next: 'ring-warning',
};

function BookRow({ source, disabled, onToggle }: { source: CampaignLibrarySource; disabled: boolean; onToggle: (allowed: boolean) => void }) {
  const name = shownName(source);
  const ring = source.builtIn ? RING.builtIn : source.edition === '2024' ? RING.next : RING.imported;
  return (
    <div className="grid min-h-[52px] grid-cols-[40px_minmax(0,1fr)_1px_80px] items-center gap-x-3 border-t border-ink/10 py-1">
      <span className={cn('grid size-10 place-items-center rounded-full bg-surface-light text-brand-ink ring-2 ring-inset', ring)}>
        <Book className="size-5" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-col gap-1.5">
        <b className="line-clamp-2 text-[1rem] leading-[19px] font-semibold text-ink">{name}</b>
        <span className="text-[0.875rem] text-ink-muted">{source.builtIn ? 'Built in' : sourceName(source.tag)}</span>
      </span>
      <span aria-hidden="true" className="h-7 w-px justify-self-center bg-ink/15" />
      <span><OnOff label={`Allow ${name}`} checked={source.allowed} disabled={disabled} onChange={onToggle} /></span>
    </div>
  );
}

/** Books filled column by column: one column on a phone, two from the tablet, three from 1280 px. */
function BookGroup({ title, note, sources, disabled, onToggle }: {
  title: string; note: string; sources: CampaignLibrarySource[]; disabled: boolean; onToggle: (tag: string, allowed: boolean) => void;
}) {
  const n = sources.length;
  return (
    <div role="group" aria-label={title}>
      <div className={ROW}>
        <span className="flex items-baseline gap-3">
          <b className="text-base font-semibold text-ink">{title}</b>
          <span className="text-[0.875rem] text-ink-muted">{note}</span>
        </span>
      </div>
      <div
        className="grid grid-flow-col grid-rows-[repeat(var(--rows-1),auto)] gap-x-8 md:grid-cols-2 md:grid-rows-[repeat(var(--rows-2),auto)] xl:grid-cols-3 xl:grid-rows-[repeat(var(--rows-3),auto)]"
        style={{ '--rows-1': n, '--rows-2': Math.ceil(n / 2), '--rows-3': Math.ceil(n / 3) } as React.CSSProperties}
      >
        {sources.map((s) => <BookRow key={s.tag} source={s} disabled={disabled} onToggle={(allowed) => onToggle(s.tag, allowed)} />)}
      </div>
    </div>
  );
}

export default function RulesSettings() {
  const { campaign } = useCampaign();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { shown, save } = useCampaignSave();
  // The edition the confirmation asks about; kept while it closes, so its title does not change.
  const [confirm, setConfirm] = useState<{ to: LibraryEdition; open: boolean }>({ to: '2024', open: false });
  const campaignId = campaign?.id ?? '';
  const sourcesKey = ['campaign-sources', campaignId];

  // The books are 5E's sources: another system does not list them.
  const sourcesQuery = useQuery({ queryKey: sourcesKey, queryFn: () => api.getCampaignSources(campaignId), enabled: campaign?.gameSystem === GameSystem.FIFTH_EDITION });

  // The builder and the Library read the books the campaign allows.
  const refreshBooks = () => {
    for (const key of ['campaign-sources', 'character-options', 'campaign-classes']) void queryClient.invalidateQueries({ queryKey: [key, campaignId] });
  };

  const toggleSource = useMutation({
    mutationFn: ({ tag, allowed }: { tag: string; allowed: boolean }) => api.setCampaignSource(campaignId, tag, allowed),
    onMutate: async ({ tag, allowed }) => {
      await queryClient.cancelQueries({ queryKey: sourcesKey });
      const before = queryClient.getQueryData<CampaignLibrarySources>(sourcesKey);
      queryClient.setQueryData<CampaignLibrarySources>(sourcesKey, (d) => d && { ...d, sources: d.sources.map((s) => (s.tag === tag ? { ...s, allowed } : s)) });
      return { before };
    },
    onError: (err, _vars, context) => {
      if (context?.before) queryClient.setQueryData(sourcesKey, context.before);
      showToast(apiErrorMessage(err) ?? 'Could not change the book', 'error');
    },
    onSettled: refreshBooks,
  });

  if (!campaign) return null;

  // Ruleset, rule parameters, content policy and books belong to the 5E system; another system shows none of them and keeps what is stored.
  const is5e = campaign.gameSystem === GameSystem.FIFTH_EDITION;
  const edition: LibraryEdition = shown.edition ?? campaign.edition ?? '2014';
  const sources = sourcesQuery.data?.sources ?? [];
  const has2024 = sources.some((s) => s.edition === '2024');
  const inspirationEffect = shown.inspirationEffect ?? campaign.inspirationEffect ?? 'reroll';
  const inspirationAsPoints = shown.inspirationAsPoints ?? campaign.inspirationAsPoints ?? false;
  const playersMayDraw = shown.playersMayDraw ?? campaign.playersMayDraw ?? true;
  const useCreatureSize = shown.useCreatureSize ?? campaign.useCreatureSize ?? false;
  const trackEncumbrance = shown.trackEncumbrance ?? campaign.trackEncumbrance ?? true;
  const playersReadImportedTexts = shown.playersReadImportedTexts ?? campaign.playersReadImportedTexts ?? false;
  const playersSeeDefenses = shown.playersSeeDefenses ?? campaign.playersSeeDefenses ?? false;
  const requireLevelUpApproval = shown.requireLevelUpApproval ?? campaign.requireLevelUpApproval ?? false;
  const rules = withDefaults({ ...campaign.rules, ...shown.rules });
  const policy: ContentPolicy = shown.contentPolicy ?? campaign.contentPolicy ?? (edition === '2024' ? '2024-legacy-fallback' : '2014-only');
  const advancement = shown.advancement ?? campaign.advancement ?? 'milestone';
  const methods = shown.abilityMethods ?? campaign.abilityMethods ?? ABILITY_METHODS.map(([m]) => m);
  const automation = withAutomationDefaults({ ...campaign.automation, ...shown.automation });
  const saveAutomation = (next: AutomationValues) => void save({ automation: next }, 'Could not change the automation');

  const toggleMethod = (method: AbilityMethod, on: boolean) => {
    const next = ABILITY_METHODS.map(([m]) => m).filter((m) => (m === method ? on : methods.includes(m)));
    if (next.length === 0) {
      showToast('Players need at least one way to choose ability scores', 'warning');
      return;
    }
    void save({ abilityMethods: next }, 'Could not change the ability score methods');
  };

  // A preset saves its edition, its rule parameters and its content policy together.
  const switchEdition = async (next: LibraryEdition) => {
    setConfirm((c) => ({ ...c, open: false }));
    await save(RULESET_PRESETS[next], 'Could not switch the rules');
    refreshBooks();
  };
  const changePolicy = async (next: ContentPolicy) => {
    await save({ contentPolicy: next }, 'Could not change the content policy');
    refreshBooks();
  };

  const byName = (a: CampaignLibrarySource, b: CampaignLibrarySource) =>
    Number(b.builtIn) - Number(a.builtIn) || sortName(shownName(a)).localeCompare(sortName(shownName(b)));
  const books2014 = sources.filter((s) => s.edition === '2014').sort(byName);
  const books2024 = sources.filter((s) => s.edition === '2024').sort(byName);
  const allowedNote = (list: CampaignLibrarySource[]) => `${list.length} · ${list.filter((s) => s.allowed).length} allowed`;
  const onSource = (tag: string, allowed: boolean) => toggleSource.mutate({ tag, allowed });

  const ruleset = derivePreset(edition, rules);
  // Custom is what the rows make, not a choice; a preset asks first.
  // 2024 stays off until the server has a 2024 book: today an edition changes only what the Library lists.
  const editionDisabled = (v: LibraryEdition) => v === '2024' && !has2024 && edition !== '2024';
  const pickRuleset = (v: LibraryEdition | 'custom') => { if (v !== 'custom' && v !== ruleset && !editionDisabled(v)) setConfirm({ to: v, open: true }); };

  return (
    <>
      <div className="grid gap-4 xl:grid-cols-2 xl:gap-5">
        {is5e && (
          <SettingsCard
            title="Ruleset"
            noteId="rules-ruleset-note"
            note="Which edition the builder, sheets and Library follow. A ruleset sets the rule parameters below too. Change any of them and it reads Custom. Switching asks first."
          >
            <div className={BLOCK_ROW}>
              <RulesetSegments value={ruleset} onPick={pickRuleset} customLocked disabled2024={editionDisabled('2024')} className={TRACK} describedBy="rules-ruleset-note" />
              {editionDisabled('2024') && <p id="rules-2024-hint" className="mt-1.5 text-[13px] text-warning-ink">2024 rules arrive with the 2024 build</p>}
            </div>
            <SettingsSegRow label="Inspiration effect">
              <ChoiceSegments
                label="Inspiration effect"
                hideLabel
                value={inspirationEffect}
                onChange={(v) => void save({ inspirationEffect: v }, 'Could not change the rules', 'Rules saved')}
                options={[['advantage', 'Advantage'], ['reroll', 'Reroll'], ['both', 'Both']]}
                className={SEG}
              />
            </SettingsSegRow>
            <SettingsRow label="Inspiration as points">
              <OnOff label="Inspiration as points" checked={inspirationAsPoints} onChange={(v) => void save({ inspirationAsPoints: v }, 'Could not change the rules', 'Rules saved')} />
            </SettingsRow>
          </SettingsCard>
        )}

        <SettingsCard title="At the table" note="What players may do and see in this campaign." className={cn(!is5e && 'xl:col-span-2')}>
          <SettingsRow label="Players may draw">
            <OnOff label="Players may draw" checked={playersMayDraw} onChange={(v) => void save({ playersMayDraw: v }, 'Could not change who may draw on the map',
              v ? 'Players may draw on the map now' : 'Only you can draw on the map now')} />
          </SettingsRow>
          <SettingsRow label="Creature size from stat block">
            <OnOff label="Creature size from stat block" checked={useCreatureSize} onChange={(v) => void save({ useCreatureSize: v }, 'Could not change how creatures are sized',
              v ? 'Creatures are placed at their stat block size now' : 'Creatures are placed at one square now')} />
          </SettingsRow>
          <SettingsRow label="Track encumbrance" hint="carried weight and capacity on the sheet">
            <OnOff label="Track encumbrance" checked={trackEncumbrance} onChange={(v) => void save({ trackEncumbrance: v }, 'Could not change encumbrance',
              v ? 'Sheets show what characters carry now' : 'Sheets hide what characters carry now')} />
          </SettingsRow>
          <SettingsRow label="Players read book texts" hint="spells, classes, species, feats">
            <OnOff label="Players read book texts" checked={playersReadImportedTexts} onChange={(v) => void save({ playersReadImportedTexts: v }, 'Could not change who reads book texts',
              v ? 'Players can read book texts now' : 'Only you can read book texts now')} />
          </SettingsRow>
          <SettingsRow label="Players see creature defenses" hint="creature resistances and immunities">
            <OnOff label="Players see creature defenses" checked={playersSeeDefenses} onChange={(v) => void save({ playersSeeDefenses: v }, 'Could not change who sees creature defenses',
              v ? 'Players see creature defenses now' : 'Only you see creature defenses now')} />
          </SettingsRow>
        </SettingsCard>

        {is5e && (
          <SettingsCard title="Rule parameters" note="Where the two editions differ. Stored for the sheet. The table does not apply them yet." className="xl:col-span-2">
            <RuleParameterRows columns rules={rules} onChange={(patch) => void save({ rules: { ...rules, ...patch } }, 'Could not change the rule parameters')} />
          </SettingsCard>
        )}

        <SettingsCard title="Character builder" note="How players create and level their characters in this campaign. Without a campaign, every way is open." className="xl:col-span-2">
          <div role="group" aria-label="Ability scores" className={SEG_ROW_XL}>
            <span className="xl:flex xl:flex-col xl:gap-1">
              Ability scores
              <span className={cn(SUB_LINE, 'xl:hidden')}> · ways players may choose from</span>
              <span className={cn(SUB_LINE, 'hidden xl:inline')}>Ways players may choose from</span>
            </span>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-[repeat(4,9.25rem)]">
              {ABILITY_METHODS.map(([m, label]) => (
                <CheckChip key={m} checked={methods.includes(m)} onChange={(e) => toggleMethod(m, e.target.checked)} className="min-h-11! w-full">{label}</CheckChip>
              ))}
            </div>
          </div>
          <SettingsSegRow label="Leveling">
            <ChoiceSegments
              label="Leveling"
              hideLabel
              value={advancement}
              onChange={(v) => void save({ advancement: v }, 'Could not change how characters level',
                v === 'xp' ? 'Characters level by experience points now' : 'Characters level at your word now')}
              options={LEVELING_OPTIONS}
              className={SEG}
            />
          </SettingsSegRow>
          <SettingsRow label="DM approves level-ups">
            <OnOff label="DM approves level-ups" checked={requireLevelUpApproval} onChange={(v) => void save({ requireLevelUpApproval: v }, 'Could not change level-up approval',
              v ? 'Players now need your approval before levelling up' : 'Players can level up freely now')} />
          </SettingsRow>
        </SettingsCard>

        <SettingsCard title="Automation" note="What the table does for you, and what stays with the players and the DM. A number can always be typed over, for real dice." className="xl:col-span-2">
          <AutomationPresetControl values={automation} onPick={saveAutomation} />
          <AutomationGroups values={automation} onChange={saveAutomation} />
        </SettingsCard>

        {is5e && (
          <SettingsCard
            title="Books in this campaign"
            note="Only allowed books appear in this campaign's Library and builder. A new book is allowed automatically when the content policy lists its edition."
            className="xl:col-span-2"
          >
            <SettingsSegRow label="Content policy" hint={CONTENT_POLICY_NOTES[policy]}>
              <ChoiceSegments label="Content policy" hideLabel value={policy} onChange={(v) => void changePolicy(v)} options={CONTENT_POLICY_OPTIONS} className={SEG} />
            </SettingsSegRow>
            {sourcesQuery.isError && <p className={cn(BLOCK_ROW, 'text-sm text-danger-ink')}>{apiErrorMessage(sourcesQuery.error) ?? 'The books could not be loaded.'}</p>}
            {sourcesQuery.isPending && <p className={cn(BLOCK_ROW, 'text-sm text-ink-muted')}>Loading the books</p>}
            {books2014.length > 0 && <BookGroup title="2014 books" note={allowedNote(books2014)} sources={books2014} disabled={false} onToggle={onSource} />}
            {books2024.length > 0 && (
              <BookGroup title="2024 books" note={policy === '2014-only' ? 'Not with 2014 only' : allowedNote(books2024)} sources={books2024} disabled={policy === '2014-only'} onToggle={onSource} />
            )}
          </SettingsCard>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirm.open}
        title={`Switch to ${confirm.to} rules?`}
        message={confirm.to === '2024'
          ? 'The builder, sheets and Library then follow the 2024 rules. All 2024 books become allowed and 2014 books stay as the fallback where no 2024 book has the name. You can turn single 2014 books off, or list 2024 books only. The rule parameters take their 2024 values. Existing characters keep their choices.'
          : 'The builder, sheets and Library then follow the 2014 rules, and the rule parameters take their 2014 values. 2014 books become allowed and 2024 books are turned off. Existing characters keep their choices.'}
        confirmLabel={`Switch to ${confirm.to}`}
        variant="info"
        onConfirm={() => void switchEdition(confirm.to)}
        onCancel={() => setConfirm((c) => ({ ...c, open: false }))}
      >
        <p className="text-sm text-ink-muted">You can switch back at any time.</p>
      </ConfirmDialog>
    </>
  );
}
