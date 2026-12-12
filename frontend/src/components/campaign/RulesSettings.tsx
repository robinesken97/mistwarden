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
import campaignService from '@/services/campaign.service';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import CheckChip from '@/components/ui/CheckChip';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { RuleParameterRows, RulesetSegments } from '@/components/campaign/RulesetControls';
import {
  AUTOMATION_GROUPS, AUTOMATION_LIVE, AUTOMATION_PRESETS, AUTOMATION_PRESET_NOTES, AUTOMATION_PRESET_OPTIONS, deriveAutomationPreset, withAutomationDefaults,
} from '@/constants/automation';
import { CONTENT_POLICY_NOTES, CONTENT_POLICY_OPTIONS, RULESET_PRESETS, derivePreset, withDefaults } from '@/constants/ruleset';
import { sourceName } from '@/components/character/builder/NewCharacterChooser';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import type { AbilityMethod, UpdateCampaignRequest } from '@/types';
import type { CampaignLibrarySource, CampaignLibrarySources, ContentPolicy, LibraryEdition } from '@/types/librarySources';

const ABILITY_METHODS: ReadonlyArray<readonly [AbilityMethod, string]> = [
  ['standard', 'Standard array'], ['pointBuy', 'Point buy'], ['roll', 'Roll'], ['manual', 'Manual'],
];

const LEVELING_OPTIONS = [['milestone', 'Milestone'], ['xp', 'XP']] as const;

const AUTOMATION_MODES = [['auto', 'Auto'], ['suggest', 'Suggest'], ['manual', 'By hand']] as const;
const DICE_OPTIONS = [['app', 'In app'], ['table', 'At the table']] as const;

const CARD = 'rounded-[14px] border border-ink/10 bg-surface p-4 md:px-5 xl:px-[22px] xl:py-5';
const CARD_TITLE = 'flex items-center gap-2.5 font-body text-[19px] font-semibold text-ink';
const CARD_SUB = 'mt-1 text-sm text-ink-muted';
const SUB_LINE = 'text-[13px] text-ink-muted';
/** A row with an On/Off pill at its right. */
const ROW = 'flex min-h-[52px] items-center justify-between gap-4 border-t border-ink/10 text-[15px] text-ink';
/** A row whose segment sits at its right from the tablet up, under its label on a phone. */
const SEG_ROW = 'flex flex-col gap-2.5 border-t border-ink/10 py-3 text-[15px] text-ink md:min-h-[52px] md:flex-row md:items-center md:justify-between md:gap-4 md:py-0';
/** The boards' darker, outlined track. */
const TRACK = 'bg-canvas! ring-1 ring-inset ring-ink/10';
const TILE_SEG = '[&_[role=radiogroup]]:bg-canvas [&_[role=radiogroup]]:ring-1 [&_[role=radiogroup]]:ring-inset [&_[role=radiogroup]]:ring-ink/10';
const SEG = cn('w-full md:w-[336px] md:shrink-0', '[&_[role=radiogroup]]:bg-canvas [&_[role=radiogroup]]:ring-1 [&_[role=radiogroup]]:ring-inset [&_[role=radiogroup]]:ring-ink/10');

type CampaignPatch = UpdateCampaignRequest;

function OnOff({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <CheckChip aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="w-20">
      {checked ? 'On' : 'Off'}
    </CheckChip>
  );
}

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
    <div className="grid min-h-[60px] grid-cols-[40px_minmax(0,1fr)_1px_80px] items-center gap-x-3.5 border-t border-ink/10 py-2">
      <span className={cn('grid size-10 place-items-center rounded-full bg-surface-light text-brand-ink ring-2 ring-inset', ring)}>
        <Book className="size-5" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <b className="line-clamp-2 text-[15px] leading-[19px] font-semibold text-ink">{name}</b>
        <span className="text-[13.5px] text-ink-muted">{source.builtIn ? 'Built in' : sourceName(source.tag)}</span>
      </span>
      <span aria-hidden="true" className="h-7 w-px justify-self-center bg-ink/15" />
      <OnOff label={`Allow ${name}`} checked={source.allowed} disabled={disabled} onChange={onToggle} />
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
      <div className="flex h-11 items-baseline gap-3 border-t border-ink/10 pt-3">
        <b className="text-base font-semibold text-ink">{title}</b>
        <span className="text-[13.5px] text-ink-muted">{note}</span>
      </div>
      <div
        className="mb-2 grid grid-flow-col grid-rows-[repeat(var(--rows-1),auto)] gap-x-8 md:grid-cols-2 md:grid-rows-[repeat(var(--rows-2),auto)] xl:grid-cols-3 xl:grid-rows-[repeat(var(--rows-3),auto)]"
        style={{ '--rows-1': n, '--rows-2': Math.ceil(n / 2), '--rows-3': Math.ceil(n / 3) } as React.CSSProperties}
      >
        {sources.map((s) => <BookRow key={s.tag} source={s} disabled={disabled} onToggle={(allowed) => onToggle(s.tag, allowed)} />)}
      </div>
    </div>
  );
}

export default function RulesSettings() {
  const { campaign, refreshCampaign } = useCampaign();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  // Each field as just chosen, until the campaign read after its save shows it.
  const [shown, setShown] = useState<CampaignPatch>({});
  // The edition the confirmation asks about; kept while it closes, so its title does not change.
  const [confirm, setConfirm] = useState<{ to: LibraryEdition; open: boolean }>({ to: '2024', open: false });
  const campaignId = campaign?.id ?? '';
  const sourcesKey = ['campaign-sources', campaignId];

  const sourcesQuery = useQuery({ queryKey: sourcesKey, queryFn: () => api.getCampaignSources(campaignId), enabled: !!campaign });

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

  const save = async (patch: CampaignPatch, failed: string, done?: string) => {
    setShown((s) => ({ ...s, ...patch }));
    try {
      await campaignService.updateCampaign(campaign.id, patch);
      await refreshCampaign();
      if (done) showToast(done, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? failed, 'error');
    } finally {
      // Only what this save showed: a later choice of the same field stays.
      setShown((s) => {
        const next: Record<string, unknown> = { ...s };
        for (const [key, value] of Object.entries(patch)) if (next[key] === value) delete next[key];
        return next as CampaignPatch;
      });
    }
  };

  const edition: LibraryEdition = shown.edition ?? campaign.edition ?? '2014';
  const sources = sourcesQuery.data?.sources ?? [];
  const has2024 = sources.some((s) => s.edition === '2024');
  const inspirationEffect = shown.inspirationEffect ?? campaign.inspirationEffect ?? 'reroll';
  const inspirationAsPoints = shown.inspirationAsPoints ?? campaign.inspirationAsPoints ?? false;
  const playersMayDraw = shown.playersMayDraw ?? campaign.playersMayDraw ?? true;
  const useCreatureSize = shown.useCreatureSize ?? campaign.useCreatureSize ?? false;
  const playersReadImportedTexts = shown.playersReadImportedTexts ?? campaign.playersReadImportedTexts ?? false;
  const requireLevelUpApproval = shown.requireLevelUpApproval ?? campaign.requireLevelUpApproval ?? false;
  const rules = withDefaults({ ...campaign.rules, ...shown.rules });
  const policy: ContentPolicy = shown.contentPolicy ?? campaign.contentPolicy ?? (edition === '2024' ? '2024-legacy-fallback' : '2014-only');
  const advancement = shown.advancement ?? campaign.advancement ?? 'milestone';
  const methods = shown.abilityMethods ?? campaign.abilityMethods ?? ABILITY_METHODS.map(([m]) => m);
  const automation = withAutomationDefaults({ ...campaign.automation, ...shown.automation });
  const automationPreset = deriveAutomationPreset(automation);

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
        <section className={CARD} aria-labelledby="rules-ruleset">
          <h2 id="rules-ruleset" className={CARD_TITLE}>Ruleset</h2>
          <p id="rules-ruleset-note" className={CARD_SUB}>Which edition the builder, sheets and Library follow. A ruleset sets the rule parameters below too. Change any of them and it reads Custom. Switching asks first.</p>
          <div className="mt-3">
            <div className="border-t border-ink/10 py-3">
              <RulesetSegments value={ruleset} onPick={pickRuleset} customLocked disabled2024={editionDisabled('2024')} className={TRACK} describedBy="rules-ruleset-note" />
              {editionDisabled('2024') && <p id="rules-2024-hint" className="mt-2 text-[13px] text-warning-ink">2024 rules arrive with the 2024 build</p>}
            </div>
            <div className={SEG_ROW}>
              <span>Inspiration effect</span>
              <ChoiceSegments
                label="Inspiration effect"
                hideLabel
                value={inspirationEffect}
                onChange={(v) => void save({ inspirationEffect: v }, 'Could not change the rules', 'Rules saved')}
                options={[['advantage', 'Advantage'], ['reroll', 'Reroll'], ['both', 'Both']]}
                className={SEG}
              />
            </div>
            <div className={ROW}>
              <span>Inspiration as points</span>
              <OnOff label="Inspiration as points" checked={inspirationAsPoints} onChange={(v) => void save({ inspirationAsPoints: v }, 'Could not change the rules', 'Rules saved')} />
            </div>
          </div>
        </section>

        <section className={CARD} aria-labelledby="rules-table">
          <h2 id="rules-table" className={CARD_TITLE}>At the table</h2>
          <p className={CARD_SUB}>What players may do and see in this campaign.</p>
          <div className="mt-3">
            <div className={ROW}>
              <span>Players may draw</span>
              <OnOff label="Players may draw" checked={playersMayDraw} onChange={(v) => void save({ playersMayDraw: v }, 'Could not change who may draw on the map',
                v ? 'Players may draw on the map now' : 'Only you can draw on the map now')} />
            </div>
            <div className={ROW}>
              <span>Creature size from stat block</span>
              <OnOff label="Creature size from stat block" checked={useCreatureSize} onChange={(v) => void save({ useCreatureSize: v }, 'Could not change how creatures are sized',
                v ? 'Creatures are placed at their stat block size now' : 'Creatures are placed at one square now')} />
            </div>
            <div className={cn(ROW, 'min-h-[60px]')}>
              <span className="flex flex-col gap-1">Players read book texts<span className={SUB_LINE}>spells, classes, species, feats</span></span>
              <OnOff label="Players read book texts" checked={playersReadImportedTexts} onChange={(v) => void save({ playersReadImportedTexts: v }, 'Could not change who reads book texts',
                v ? 'Players can read book texts now' : 'Only you can read book texts now')} />
            </div>
          </div>
        </section>

        <section className={cn(CARD, 'xl:col-span-2')} aria-labelledby="rules-params">
          <h2 id="rules-params" className={CARD_TITLE}>Rule parameters</h2>
          <p className={CARD_SUB}>Where the two editions differ. Stored for the sheet. The table does not apply them yet.</p>
          <div className="mt-3">
            <RuleParameterRows columns rules={rules} onChange={(patch) => void save({ rules: { ...rules, ...patch } }, 'Could not change the rule parameters')} />
          </div>
        </section>

        <section className={cn(CARD, 'xl:col-span-2')} aria-labelledby="rules-builder">
          <h2 id="rules-builder" className={CARD_TITLE}>Character builder</h2>
          <p className={CARD_SUB}>How players create and level their characters in this campaign. Without a campaign, every way is open.</p>
          <div className="mt-3">
            <div role="group" aria-label="Ability scores" className="flex flex-col gap-2.5 border-t border-ink/10 py-3 text-[15px] text-ink xl:min-h-[60px] xl:flex-row xl:items-center xl:justify-between xl:gap-4 xl:py-2">
              <span className="xl:flex xl:flex-col xl:gap-1">
                Ability scores
                <span className={cn(SUB_LINE, 'xl:hidden')}> · ways players may choose from</span>
                <span className={cn(SUB_LINE, 'hidden xl:inline')}>Ways players may choose from</span>
              </span>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-[repeat(4,148px)]">
                {ABILITY_METHODS.map(([m, label]) => (
                  <CheckChip key={m} checked={methods.includes(m)} onChange={(e) => toggleMethod(m, e.target.checked)} className="w-full">{label}</CheckChip>
                ))}
              </div>
            </div>
            <div className={SEG_ROW}>
              <span>Leveling</span>
              <ChoiceSegments
                label="Leveling"
                hideLabel
                value={advancement}
                onChange={(v) => void save({ advancement: v }, 'Could not change how characters level',
                  v === 'xp' ? 'Characters level by experience points now' : 'Characters level at your word now')}
                options={LEVELING_OPTIONS}
                className={SEG}
              />
            </div>
            <div className={ROW}>
              <span>GM approves level-ups</span>
              <OnOff label="GM approves level-ups" checked={requireLevelUpApproval} onChange={(v) => void save({ requireLevelUpApproval: v }, 'Could not change level-up approval',
                v ? 'Players now need your approval before levelling up' : 'Players can level up freely now')} />
            </div>
          </div>
        </section>

        <section className={cn(CARD, 'xl:col-span-2')} aria-labelledby="rules-automation">
          <h2 id="rules-automation" className={CARD_TITLE}>Automation</h2>
          <p className={CARD_SUB}>What the table does for you, and what stays with the players and the GM. A number can always be typed over, for real dice.</p>
          <div className="mt-3.5">
            <div className={SUB_LINE}>Preset</div>
            <ChoiceSegments
              label="Preset"
              hideLabel
              value={automationPreset}
              // A preset saves every setting at once; Custom is only what the tiles make.
              onChange={(p) => { if (p !== 'custom') void save({ automation: AUTOMATION_PRESETS[p] }, 'Could not change the automation'); }}
              options={AUTOMATION_PRESET_OPTIONS}
              disabledValues={automationPreset === 'custom' ? [] : ['custom']}
              className={cn('mt-2', TILE_SEG)}
            />
            <p className={cn(SUB_LINE, 'mt-2')}>{AUTOMATION_PRESET_NOTES[automationPreset]}</p>
          </div>
          {AUTOMATION_GROUPS.map(({ title, rules }) => (
            <div key={title} role="group" aria-label={title}>
              <h3 className="mb-2 mt-5 flex h-4 items-center text-xs font-semibold uppercase tracking-[0.1em] text-brand-ink">{title}</h3>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {rules.map(({ key, label, note }) => (
                  <div key={key} className="relative flex flex-col rounded-xl border border-ink/10 p-3">
                    <span className={cn('min-h-5 text-[15px] font-semibold text-ink', !AUTOMATION_LIVE.has(key) && 'pr-20')}>{label}</span>
                    {!AUTOMATION_LIVE.has(key) && <span className="absolute right-2.5 top-2.5 inline-flex h-5 items-center rounded-full border border-warning/50 px-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-warning-ink">Coming</span>}
                    <p className={cn(SUB_LINE, 'mt-1.5 flex-1')}>{note}</p>
                    {key === 'dice' ? (
                      <ChoiceSegments
                        label={label} hideLabel value={automation.dice} options={DICE_OPTIONS} className={cn('mt-2.5', TILE_SEG)}
                        onChange={(dice) => void save({ automation: { ...automation, dice } }, 'Could not change the automation')}
                      />
                    ) : (
                      <ChoiceSegments
                        label={label} hideLabel value={automation[key]} options={AUTOMATION_MODES} className={cn('mt-2.5', TILE_SEG)}
                        // The whole map each time: the server stores what it is sent.
                        onChange={(mode) => void save({ automation: { ...automation, [key]: mode } }, 'Could not change the automation')}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section className={cn(CARD, 'xl:col-span-2')} aria-labelledby="rules-books">
          <h2 id="rules-books" className={CARD_TITLE}>Books in this campaign</h2>
          <p className={CARD_SUB}>Only allowed books appear in this campaign&apos;s Library and builder. A new book is allowed automatically when the content policy lists its edition.</p>
          <div className="mt-3">
            <div className={SEG_ROW}>
              <span className="flex flex-col gap-1">Content policy<span className={SUB_LINE}>{CONTENT_POLICY_NOTES[policy]}</span></span>
              <ChoiceSegments label="Content policy" hideLabel value={policy} onChange={(v) => void changePolicy(v)} options={CONTENT_POLICY_OPTIONS} className={SEG} />
            </div>
            {sourcesQuery.isError && <p className="border-t border-ink/10 py-3 text-sm text-danger-ink">{apiErrorMessage(sourcesQuery.error) ?? 'The books could not be loaded.'}</p>}
            {sourcesQuery.isPending && <p className="border-t border-ink/10 py-3 text-sm text-ink-muted">Loading the books…</p>}
            {books2014.length > 0 && <BookGroup title="2014 books" note={allowedNote(books2014)} sources={books2014} disabled={false} onToggle={onSource} />}
            {books2024.length > 0 && (
              <BookGroup title="2024 books" note={policy === '2014-only' ? 'Not with 2014 only' : allowedNote(books2024)} sources={books2024} disabled={policy === '2014-only'} onToggle={onSource} />
            )}
          </div>
        </section>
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
