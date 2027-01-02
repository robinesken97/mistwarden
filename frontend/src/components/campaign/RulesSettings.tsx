// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings' Rules tab, one column: a search field, what matters before the first session, the common choices,
 * the rest for experts in folded groups (each head counts what differs from the default), the house rules.
 * Every rule is one entry of `rules`, which the order, the search and the counts are read from.
 * Every change is saved at once: shown at once, put back with a toast when the server refuses it.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Book, BookOpen, ChevronDown, ChevronRight, Flag, GraduationCap, SlidersHorizontal, Users } from 'lucide-react';
import { originWords } from '@/utils/originWords';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import { ListGroup, Value, type ListRow } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { OnOff, SEG, SettingsRow, SettingsSegRow } from '@/components/ui/SettingsBlocks';
import { Row, RowGroup } from '@/components/ui/Row';
import Unfold from '@/components/ui/Unfold';
import OpenRow from '@/components/common/OpenRow';
import { useCampaignSave } from './useCampaignSave';
import { AutomationPresetControl, AutomationRuleRow, EncountersNearRow, EncountersRow, PlayerResultsRow, ReactionTimeoutRow } from '@/components/campaign/AutomationTiles';
import EventPrompts from '@/components/campaign/EventPrompts';
import { OPTIONAL_TABLE_RULE_ROWS } from './optionalTableRules';
import { FolderHead, NONE } from './panelList';
import { SearchBox } from '@/components/ui/SearchBox';
import { AUTOMATION_ALWAYS, AUTOMATION_DEFAULTS, AUTOMATION_GROUPS, AUTOMATION_PRESETS, AUTOMATION_PRESET_OPTIONS, withAutomationDefaults } from '@/constants/automation';
import type { AutomationKey, AutomationPreset, AutomationValues } from '@/constants/automation';
import { CONTENT_POLICY_NOTES, CONTENT_POLICY_OPTIONS, RULESET_PRESETS } from '@/constants/ruleset';
import { sourceName } from '@/components/character/builder/NewCharacterChooser';
import { EQUIP_RULE_DEFAULTS, equipRulesOf, type EquipRules, type EquipSlotCost } from '@/utils/rules/equipCosts';
import { OPTIONAL_RULE_DEFAULTS, optionalRulesOf, type OptionalRule } from '@/utils/rules/optionalRules';
import type { ComponentMode } from '@/utils/rules/spellComponents';
import { TABLE_RULE_DEFAULTS, durationWords, restMinutes, tableRulesOf, type AreaHitRule, type Encumbrance, type InitiativeVariant, type LineHitRule, type LevelUpHp, type LongRestHealing, type RestVariant, type TableRules } from '@/utils/rules/tableRules';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { GameSystem, type AbilityMethod, type UpdateCampaignRequest } from '@/types';
import { Select } from '@/components/ui/Input';
import { GHOST_IN_ROW } from './map/cardParts';
import type { CampaignLibrarySource, CampaignLibrarySources, ContentPolicy, LibraryEdition } from '@/types/librarySources';

const ABILITY_METHODS: ReadonlyArray<readonly [AbilityMethod, string, string]> = [
  ['standard', 'Standard array', '15, 14, 13, 12, 10 and 8.'], ['pointBuy', 'Point buy', '27 points to spend.'], ['roll', 'Roll', '4d6, the lowest die dropped.'], ['manual', 'Manual', 'Any scores, typed in.'],
];

const EQUIP_COSTS = [['none', 'None'], ['bonus', 'Bonus action'], ['action', 'Action']] as const;
const FREE_CHANGES = [['0', 'None'], ['1', '1'], ['2', '2']] as const;

const EDITION_OPTIONS = [['2014', '2014 rules'], ['2024', '2024 rules']] as const;
const LEVELING_OPTIONS = [['milestone', 'Milestone'], ['xp', 'XP']] as const;
const LEVELING_HINTS = { milestone: 'You say when the characters level up.', xp: 'Characters level up by experience points.' } as const;
const INSPIRATION_OPTIONS = [['advantage', 'Advantage'], ['reroll', 'Reroll'], ['both', 'Both']] as const;
const INSPIRATION_HINTS = { advantage: 'Spent before a roll, for advantage.', reroll: 'Spent after a roll, to roll again.', both: 'Spent before a roll for advantage, or after it to roll again.' } as const;

// The table rules (utils/rules/tableRules.ts): the first choice of each is the SRD 5.1 rule. A one-line explanation of the chosen one sits under each label.
const INITIATIVE_OPTIONS = [['standard', 'Standard'], ['fixed', 'Fixed score'], ['side', 'Sides'], ['speedFactor', 'Weapon speed']] as const;
const INITIATIVE_HINTS: Record<InitiativeVariant, string> = {
  standard: 'Each creature rolls a d20, as in the SRD.',
  fixed: 'Nothing is rolled: 10 plus the modifier.',
  side: 'One d20 for the party and its friends, one for the others.',
  speedFactor: 'Rolled anew each round, with size and the held weapon.',
};
const REST_OPTIONS = [['normal', 'Normal'], ['gritty', 'Gritty'], ['epic', 'Epic']] as const;
const HEALING_OPTIONS = [['full', 'All hit points'], ['slow', 'Slow natural healing']] as const;
const HEALING_HINTS: Record<'full' | 'slow', string> = {
  full: 'A long rest heals all hit points.',
  slow: 'No hit points from a long rest. Hit Dice may be spent.',
};
const LEVEL_UP_HP_OPTIONS = [['choose', 'Choose'], ['average', 'Average'], ['roll', 'Roll'], ['rerollOnes', 'Reroll 1s']] as const;
const LEVEL_UP_HP_HINTS: Record<LevelUpHp, string> = {
  choose: 'The player rolls the die or takes the average.',
  average: 'Always the fixed average.',
  roll: 'Always a roll.',
  rerollOnes: 'A roll, with a 1 rolled once more.',
};
type CarryChoice = 'off' | Encumbrance;
const CARRY_OPTIONS = [['off', 'Off'], ['simple', 'Simple'], ['variant', 'Variant']] as const;
const AREA_HIT_OPTIONS = [['touch', 'Touched squares'], ['centre', 'Centre']] as const;
const AREA_HIT_HINTS: Record<AreaHitRule, string> = {
  touch: 'A creature is in an area when the area covers any part of a square it stands on. Lines follow the row below.',
  centre: 'A creature is in an area when the centre of its space is inside.',
};
const LINE_HIT_OPTIONS = [['centre', 'Middle'], ['third', 'Third'], ['quarter', 'Quarter'], ['touch', 'Touched']] as const;
const LINE_HIT_HINTS: Record<LineHitRule, string> = {
  centre: 'A line counts a square when it covers the square\'s middle.',
  third: 'A line counts a square when it covers at least a third of it.',
  quarter: 'A line counts a square when it covers at least a quarter of it.',
  touch: 'A line counts every square it covers any part of.',
};
const MATERIAL_OPTIONS = [['off', 'Off'], ['costly', 'Costly'], ['all', 'All']] as const;
const MATERIAL_HINTS: Record<ComponentMode, string> = {
  off: 'A spell asks for no materials from the inventory.',
  costly: 'A spell needs its materials that have a price or are used up.',
  all: 'A spell needs every material. A component pouch or focus stands in for those without a price.',
};
const CARRY_HINTS: Record<CarryChoice, string> = {
  off: 'Weights and the carry line stay hidden.',
  simple: 'Weights, and a carry limit of Strength × 15 lb.',
  variant: 'Simple, plus speed and roll penalties.',
};

/** The optional rules (5E 2014): the label, its hint, and what the toast says once it is on or off. */
const OPTIONAL_RULE_TEXT: Record<OptionalRule, { label: string; hint: string; on: string; off: string }> = {
  cover: { label: 'Cover', hint: 'A basic rule of the SRD, off until you switch it on. Walls and creatures between give +2 or +5 to AC and Dex saves.', on: 'Attacks count cover now', off: 'Attacks ignore cover now' },
  flanking: { label: 'Flanking', hint: 'Variant: melee advantage with an ally opposite the target.', on: 'Flanking gives advantage now', off: 'Flanking gives nothing now' },
  feats: { label: 'Feats', hint: 'A feat in place of an ability score improvement.', on: 'Characters may take feats now.', off: 'Characters take no feats now.' },
  multiclassing: { label: 'Multiclassing', hint: 'A new class at level-up.', on: 'Characters may multiclass now.', off: 'Characters keep to their classes now.' },
  optionalFeatures: { label: 'Optional class features', hint: 'Features a book offers a class beside its own or in their place, taken at level-up.', on: 'Characters may take optional class features now.', off: 'Characters take no optional class features now.' },
};

/** The table rules that are on or off. */
type TableSwitch = { [K in keyof TableRules]: TableRules[K] extends boolean ? K : never }[keyof TableRules];

/** The groups in their order; those for experts stand folded. */
const SECTIONS = [
  { id: 'first', title: 'Before the first session' }, { id: 'common', title: 'Common choices' },
  { id: 'combat', title: 'Combat' }, { id: 'spells', title: 'Spells' }, { id: 'rests', title: 'Rests and checks' },
  { id: 'characters', title: 'Characters' }, { id: 'map', title: 'Map' },
  { id: 'automation', title: 'Automation in detail', note: 'Auto does it for you, Suggest asks first, By hand leaves it to the table. How you play sets these rows at once.' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];
const EXPERTS = SECTIONS.slice(2);

/** One rule of the tab. */
interface RuleEntry {
  /** What an automation hint names it by (AutomationHint). */
  id: string;
  section: SectionId;
  /** A group of its own inside the section. */
  sub?: string;
  /** What the search reads beside the section's and the group's names. */
  text: string;
  /** Whether it differs from the default. */
  changed?: boolean;
  /** It depends on the row above and stands a step in. */
  under?: boolean;
  node: ReactNode;
}

/** Every word typed stands somewhere in the rule's words. */
const matches = (rule: RuleEntry, words: readonly string[]) => {
  const text = [SECTIONS.find((g) => g.id === rule.section)?.title, rule.sub, rule.text].join(' ').toLocaleLowerCase();
  return words.every((w) => text.includes(w));
};

/** The rules in runs of one group: [group, its rules]. */
function runs(rules: readonly RuleEntry[]): Array<[string | undefined, RuleEntry[]]> {
  const out: Array<[string | undefined, RuleEntry[]]> = [];
  for (const rule of rules) {
    const last = out[out.length - 1];
    if (last && last[0] === rule.sub) last[1].push(rule);
    else out.push([rule.sub, [rule]]);
  }
  return out;
}

/** A row that opens what belongs to it in its place. */
function UnfoldRow({ title, line, open, onToggle, children }: { title: string; line: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <>
      <OpenRow title={title} line={line} label={title} expanded={open} onOpen={onToggle} trailing={<Chevron className="size-5 text-ink-muted" aria-hidden="true" />} />
      <Unfold open={open}><div className="pl-4">{children}</div></Unfold>
    </>
  );
}

/** What switching the ruleset changes, as its question lists it. */
function switchRows(to: LibraryEdition): ListRow[] {
  const books = (year: string, value: string, line?: string): ListRow =>
    ({ id: year, symbol: <BookOpen aria-hidden="true" />, title: `${year} books`, parts: line ? [line] : undefined, trailing: <Value words>{value}</Value> });
  return [
    ...(to === '2024'
      ? [books('2024', 'Allowed'), books('2014', 'Fallback', 'Where no 2024 book has the name')]
      : [books('2014', 'Allowed'), books('2024', 'Off')]),
    { id: 'rules', symbol: <SlidersHorizontal aria-hidden="true" />, title: 'Edition', trailing: <Value words>{to}</Value> },
  ];
}

/** Strips a leading "The" for sorting. */
const sortName = (s: string) => s.replace(/^the\s+/i, '').toLocaleLowerCase();
const shownName = (s: CampaignLibrarySource) => s.name ?? sourceName(s.tag);

const RING: Record<'builtIn' | 'imported' | 'next', string> = {
  builtIn: 'ring-success',
  imported: 'ring-brand',
  next: 'ring-warning',
};

/** A book as a row of the primitive (ring | name over its tag | the switch): the row's spacing, nothing of its own. */
function BookRow({ source, disabled, onToggle }: { source: CampaignLibrarySource; disabled: boolean; onToggle: (allowed: boolean) => void }) {
  const name = shownName(source);
  const ring = source.builtIn ? RING.builtIn : source.edition === '2024' ? RING.next : RING.imported;
  return (
    <Row
      as="li"
      lead={(
        <span className={cn('grid size-10 place-items-center rounded-full bg-surface-light text-brand-ink ring-2 ring-inset', ring)}>
          <Book className="size-5" aria-hidden="true" />
        </span>
      )}
      title={name}
      line={source.dmOnly ? <><span>{sourceName(source.tag)}</span><span>DM only</span></> : source.builtIn ? 'Built in' : sourceName(source.tag)}
      trailing={<OnOff label={`Allow ${name}`} checked={source.allowed} disabled={disabled} onChange={onToggle} />}
    />
  );
}

/** The books of one edition under a sub-header (how many are allowed beside it), one row each, the switch in the column every other switch of the page uses. */
function BookGroup({ title, note, sources, disabled, onToggle }: {
  title: string; note: string; sources: CampaignLibrarySource[]; disabled: boolean; onToggle: (tag: string, allowed: boolean) => void;
}) {
  return (
    <RowGroup as="div" role="group" aria-label={title} title={title} count={note}>
      <ul>
        {sources.map((s) => <BookRow key={s.tag} source={s} disabled={disabled} onToggle={(allowed) => onToggle(s.tag, allowed)} />)}
      </ul>
    </RowGroup>
  );
}

/** `rule`: the rule to open on, as an automation hint names it. */
export default function RulesSettings({ rule: wanted }: { rule?: string } = {}) {
  const { campaign } = useCampaign();
  const origin = originWords(campaign?.edition);
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { shown, save } = useCampaignSave();
  // The edition the confirmation asks about; kept while it closes, so its title does not change.
  const [confirm, setConfirm] = useState<{ to: LibraryEdition; open: boolean }>({ to: '2024', open: false });
  const campaignId = campaign?.id ?? '';
  const sourcesKey = ['campaign-sources', campaignId];
  const [query, setQuery] = useState('');
  /** The expert groups and the rows that stand open. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(wanted && wanted !== 'playerResults' ? ['automation'] : []));
  const toggleOpen = (id: string) => setOpened((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (wanted) list.current?.querySelector(`[data-rule="${CSS.escape(wanted)}"]`)?.scrollIntoView?.({ block: 'center' });
  }, [wanted]);
  /** The automation as last shown, for an Undo pressed later. */
  const automationNow = useRef<AutomationValues>(AUTOMATION_DEFAULTS);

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
      showToast(apiErrorMessage(err) ?? 'Could not change the book.', 'error');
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
  const useCreatureSize = shown.useCreatureSize ?? campaign.useCreatureSize ?? true;
  const spiritLayerTool = shown.spiritLayerTool ?? campaign.spiritLayerTool ?? false;
  const trackEncumbrance = shown.trackEncumbrance ?? campaign.trackEncumbrance ?? true;
  const optionalRules = optionalRulesOf({ ...campaign.optionalRules, ...shown.optionalRules });
  const table = tableRulesOf({ ...campaign.rules, ...shown.rules });
  const carry: CarryChoice = trackEncumbrance ? table.encumbrance : 'off';
  const saveTable = (patch: NonNullable<UpdateCampaignRequest['rules']>, toast: string) => void save({ rules: patch }, 'Could not change the rules.', toast);
  const playersReadImportedTexts = shown.playersReadImportedTexts ?? campaign.playersReadImportedTexts ?? false;
  const playersSeeDefenses = shown.playersSeeDefenses ?? campaign.playersSeeDefenses ?? false;
  const playersSeeTargetNumbers = shown.playersSeeTargetNumbers ?? campaign.playersSeeTargetNumbers ?? false;
  const requireLevelUpApproval = shown.requireLevelUpApproval ?? campaign.requireLevelUpApproval ?? false;
  const policy: ContentPolicy = shown.contentPolicy ?? campaign.contentPolicy ?? (edition === '2024' ? '2024-legacy-fallback' : '2014-only');
  const advancement = shown.advancement ?? campaign.advancement ?? 'milestone';
  const methods = shown.abilityMethods ?? campaign.abilityMethods ?? ABILITY_METHODS.map(([m]) => m);
  const automation = withAutomationDefaults({ ...campaign.automation, ...shown.automation });
  automationNow.current = automation;
  const saveAutomation = (next: AutomationValues) => void save({ automation: next }, 'Could not change the automation.');
  /** A preset replaces a mix of your own, so its message offers the way back: to every row the preset changed and nobody has since. */
  const pickPreset = (name: Exclude<AutomationPreset, 'custom'>) => {
    const before = automation;
    const preset = AUTOMATION_PRESETS[name];
    const undo = () => {
      const now = automationNow.current;
      const kept = (Object.keys(preset) as Array<keyof typeof preset>).filter((k) => now[k] === preset[k]);
      void save({ automation: { ...now, ...Object.fromEntries(kept.map((k) => [k, before[k]])) } }, 'Could not change the automation.', 'Your settings from before are back.');
    };
    void save({ automation: { ...before, ...preset } }, 'Could not change the automation.').then((saved) => {
      if (saved) showToast(`${AUTOMATION_PRESET_OPTIONS.find(([p]) => p === name)![1]} is set.`, 'success', 10_000, { label: 'Undo', onClick: undo });
    });
  };

  const toggleMethod = (method: AbilityMethod, on: boolean) => {
    const next = ABILITY_METHODS.map(([m]) => m).filter((m) => (m === method ? on : methods.includes(m)));
    if (next.length === 0) {
      showToast('Players need at least one way to choose ability scores.', 'warning');
      return;
    }
    void save({ abilityMethods: next }, 'Could not change the ability score methods.');
  };

  // A preset saves its edition, its rule parameters and its content policy together.
  const switchEdition = async (next: LibraryEdition) => {
    setConfirm((c) => ({ ...c, open: false }));
    await save(RULESET_PRESETS[next], 'Could not switch the rules.');
    refreshBooks();
  };
  const changePolicy = async (next: ContentPolicy) => {
    await save({ contentPolicy: next }, 'Could not change the content policy.');
    refreshBooks();
  };

  const byName = (a: CampaignLibrarySource, b: CampaignLibrarySource) =>
    Number(b.builtIn) - Number(a.builtIn) || sortName(shownName(a)).localeCompare(sortName(shownName(b)));
  const books2014 = sources.filter((s) => s.edition === '2014').sort(byName);
  const books2024 = sources.filter((s) => s.edition === '2024').sort(byName);
  const allowedNote = (list: CampaignLibrarySource[]) => `${list.filter((s) => s.allowed).length} of ${list.length} allowed`;
  const onSource = (tag: string, allowed: boolean) => toggleSource.mutate({ tag, allowed });

  // Each of the five house settings saves only its own key: the server merges rules one level deep, and a ruleset pick leaves them alone (constants/ruleset.ts).
  const equip = equipRulesOf({ ...campaign.rules, ...shown.rules });
  const saveEquip = (patch: Partial<EquipRules>) => void save({ rules: patch }, 'Could not change the rules.');

  // ---- the rules, in their order ----
  const all: RuleEntry[] = [];
  const add = (id: string, section: SectionId, text: string, node: ReactNode, more: Partial<RuleEntry> = {}) => { all.push({ id, section, text, node, ...more }); };

  /** A rule that is on or off. */
  const onOff = (id: string, section: SectionId, label: string, hint: string, checked: boolean, onChange: (on: boolean) => void, more: Partial<RuleEntry> & { disabled?: boolean } = {}) => {
    const { disabled, ...rest } = more;
    add(id, section, `${label} ${hint}`, (
      <SettingsRow label={label} hint={hint}><OnOff label={label} checked={checked && !disabled} disabled={disabled} onChange={onChange} /></SettingsRow>
    ), rest);
  };
  /** A table rule that is on or off: its own key alone is saved. */
  const tableSwitch = (key: TableSwitch, section: SectionId, label: string, hint: string, on: string, off: string, more: Partial<RuleEntry> & { disabled?: boolean } = {}) =>
    onOff(key, section, label, hint, table[key], (v) => saveTable({ [key]: v }, v ? on : off), { changed: table[key] !== TABLE_RULE_DEFAULTS[key], ...more });
  const optionalSwitch = (rule: OptionalRule, section: SectionId) => {
    const { label, hint, on, off } = OPTIONAL_RULE_TEXT[rule];
    onOff(rule, section, label, hint, optionalRules[rule], (v) => void save({ optionalRules: { ...optionalRules, [rule]: v } }, `Could not change ${label.toLowerCase()}`, v ? on : off),
      { changed: optionalRules[rule] !== OPTIONAL_RULE_DEFAULTS[rule] });
  };
  /** A rule with a few choices. `fit`: the segments are as wide as their words. `menu`: a select, for words too long to stand side by side on a phone. */
  const choice = <T extends string>(id: string, section: SectionId, label: string, hint: string | undefined, value: T, options: ReadonlyArray<readonly [T, string]>, onChange: (v: T) => void, more: Partial<RuleEntry> & { disabled?: boolean; fit?: boolean; menu?: boolean } = {}) => {
    const { disabled, fit, menu, ...rest } = more;
    add(id, section, [label, hint, ...options.map(([, words]) => words)].join(' '), menu ? (
      <SettingsRow label={label} hint={hint}>
        <Select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)} className={GHOST_IN_ROW}>
          {options.map(([v, words]) => <option key={v} value={v}>{words}</option>)}
        </Select>
      </SettingsRow>
    ) : (
      <SettingsSegRow label={label} hint={hint}>
        <ChoiceSegments label={label} hideLabel fit={fit} disabled={disabled} value={value} onChange={onChange} options={options} className={SEG} />
      </SettingsSegRow>
    ), rest);
  };

  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  /** A hit's details stand open; else as pressed. */
  const isOpen = (id: string) => searching || opened.has(id);

  // ---- before the first session ----
  add('preset', 'first', 'How you play preset digital hybrid table custom automation dice', <AutomationPresetControl values={automation} onPick={pickPreset} />);
  add('playerResults', 'first', 'Player results wait for the DM apply at once automation', <PlayerResultsRow values={automation} onChange={saveAutomation} />);
  if (is5e) {
    // Hidden until the server has a 2024 book: until then an edition changes nothing but what the Library lists.
    const showEdition = has2024 || edition === '2024';
    const booksLine = sourcesQuery.isError ? <span className="text-danger-ink">{apiErrorMessage(sourcesQuery.error) ?? 'The books could not be loaded.'}</span>
      : sourcesQuery.isPending ? 'Loading the books.' : `${allowedNote(sources)}. Only these stand in the Library and the builder.`;
    add('books', 'first', `Books in this campaign content policy book editions edition ruleset 2014 2024 library ${sources.map(shownName).join(' ')}`, (
      <UnfoldRow title="Books in this campaign" line={booksLine} open={isOpen('books')} onToggle={() => toggleOpen('books')}>
        {/* Nearly one question, so side by side from the tablet up. */}
        <div className={cn(showEdition && 'md:grid md:grid-cols-[2fr_3fr] md:gap-x-6')}>
          {showEdition && (
            <div>
              <SettingsSegRow label="Edition" hint="What the builder, the sheets and the Library follow. Switching asks first.">
                <ChoiceSegments label="Edition" hideLabel value={edition} onChange={(v) => { if (v !== edition) setConfirm({ to: v, open: true }); }} options={EDITION_OPTIONS} className={SEG} />
              </SettingsSegRow>
            </div>
          )}
          <div>
            <SettingsSegRow label="Book editions" hint={CONTENT_POLICY_NOTES[policy]}>
              <ChoiceSegments label="Book editions" hideLabel value={policy} onChange={(v) => void changePolicy(v)} options={CONTENT_POLICY_OPTIONS} className={SEG} />
            </SettingsSegRow>
          </div>
        </div>
        {books2014.length > 0 && <BookGroup title="2014 books" note={allowedNote(books2014)} sources={books2014} disabled={false} onToggle={onSource} />}
        {books2024.length > 0 && (
          <BookGroup title="2024 books" note={policy === '2014-only' ? 'Not with 2014 only' : allowedNote(books2024)} sources={books2024} disabled={policy === '2014-only'} onToggle={onSource} />
        )}
        <p className="hint mt-1 mb-3 text-sm text-ink-muted">A new book is allowed by itself when its edition is listed.</p>
      </UnfoldRow>
    ));
  }
  choice('advancement', 'first', 'Leveling', LEVELING_HINTS[advancement], advancement, LEVELING_OPTIONS,
    (v) => void save({ advancement: v }, 'Could not change how characters level.', v === 'xp' ? 'Characters level by experience points now.' : 'Characters level at your word now.'));
  add('abilityMethods', 'first', `Ability scores ${ABILITY_METHODS.map(([, label]) => label).join(' ')}`, (
    <UnfoldRow title="Ability scores" line={`Players choose from: ${ABILITY_METHODS.filter(([m]) => methods.includes(m)).map(([, label]) => label).join(', ')}.`} open={isOpen('abilityMethods')} onToggle={() => toggleOpen('abilityMethods')}>
      <div role="group" aria-label="Ability scores">
        {ABILITY_METHODS.map(([m, label, hint]) => (
          <SettingsRow key={m} label={label} hint={hint}>
            <OnOff label={label} checked={methods.includes(m)} onChange={(on) => toggleMethod(m, on)} />
          </SettingsRow>
        ))}
      </div>
    </UnfoldRow>
  ));
  onOff('playersSeeTargetNumbers', 'first', 'Players see AC and DC', "Shows a creature's AC and a spell's save DC in rolls and combat results.", playersSeeTargetNumbers,
    (v) => void save({ playersSeeTargetNumbers: v }, 'Could not change who sees AC and DC.', v ? 'Players see AC and DC now.' : 'Only you see AC and DC now.'));
  onOff('playersSeeDefenses', 'first', 'Players see creature defenses', 'Creature resistances and immunities.', playersSeeDefenses,
    (v) => void save({ playersSeeDefenses: v }, 'Could not change who sees creature defenses.', v ? 'Players see creature defenses now.' : 'Only you see creature defenses now.'));
  onOff('playersReadImportedTexts', 'first', 'Players read book texts', `Spells, classes, ${origin.many}, feats.`, playersReadImportedTexts,
    (v) => void save({ playersReadImportedTexts: v }, 'Could not change who reads book texts.', v ? 'Players can read book texts now.' : 'Only you can read book texts now.'));

  // ---- common choices ----
  if (is5e) {
    optionalSwitch('cover', 'common');
    optionalSwitch('flanking', 'common');
    optionalSwitch('feats', 'common');
    tableSwitch('freeFeatAtLevel1', 'common', 'Free feat at level 1', optionalRules.feats ? 'One feat in the builder.' : 'Needs Feats on.',
      'New characters get a free feat now.', 'New characters get no free feat now.', { under: true, disabled: !optionalRules.feats });
    optionalSwitch('multiclassing', 'common');
    tableSwitch('multiclassMinimums', 'common', 'Multiclass minimums', optionalRules.multiclassing ? '13 in the ability of each class.' : 'Needs Multiclassing on.',
      'A new class asks for its ability scores now.', 'A new class asks for no ability scores now.', { under: true, disabled: !optionalRules.multiclassing });
    choice('levelUpHp', 'common', 'Hit points on level-up', `${LEVEL_UP_HP_HINTS[table.levelUpHp]} Level 1 always takes the die's maximum.`, table.levelUpHp, LEVEL_UP_HP_OPTIONS,
      (v) => saveTable({ levelUpHp: v }, 'Level-ups take hit points that way now.'), { fit: true });
  }
  onOff('requireLevelUpApproval', 'common', 'DM approves level-ups', 'Players ask you before they level up.', requireLevelUpApproval,
    (v) => void save({ requireLevelUpApproval: v }, 'Could not change level-up approval.', v ? 'Players now need your approval before levelling up.' : 'Players can level up freely now.'));
  if (is5e) {
    choice('restVariant', 'common', 'Rest length', `Short rest ${durationWords(restMinutes(table.restVariant, 'short'))}, long rest ${durationWords(restMinutes(table.restVariant, 'long'))}.`, table.restVariant, REST_OPTIONS,
      (v: RestVariant) => saveTable({ restVariant: v }, v === 'normal' ? 'Rests take the SRD time now.' : v === 'gritty' ? 'Rests take longer now.' : 'Rests are quick now.'));
    choice<LongRestHealing>('longRestHealing', 'common', 'Healing on a long rest', HEALING_HINTS[table.longRestHealing], table.longRestHealing, HEALING_OPTIONS,
      (v) => saveTable({ longRestHealing: v }, v === 'full' ? 'A long rest heals all hit points now.' : 'A long rest no longer heals hit points.'), { fit: true });
    choice<CarryChoice>('encumbrance', 'common', 'Encumbrance', CARRY_HINTS[carry], carry, CARRY_OPTIONS,
      (v) => void save(v === 'off' ? { trackEncumbrance: false } : { trackEncumbrance: true, rules: { encumbrance: v } }, 'Could not change encumbrance.',
        v === 'off' ? 'Sheets hide what characters carry now.' : v === 'simple' ? 'Sheets show what characters carry now.' : 'A heavy load slows characters now.'));
    tableSwitch('coinWeight', 'common', 'Coins have weight', carry === 'off' ? 'Needs Encumbrance on.' : 'Fifty coins weigh a pound.',
      'Coins count as weight now.', 'Coins weigh nothing now.', { under: true, disabled: carry === 'off' });
    tableSwitch('containerCapacity', 'common', 'Container capacity', carry === 'off' ? 'Weights are off: switch Encumbrance on.' : 'Items can be kept in a backpack, sack and the like, and the sheet says when one is overfull.',
      'Containers count what they hold now.', 'Containers are not checked now.', { under: true, disabled: carry === 'off' });
    choice('inspirationEffect', 'common', 'Inspiration effect', INSPIRATION_HINTS[inspirationEffect], inspirationEffect, INSPIRATION_OPTIONS,
      (v) => void save({ inspirationEffect: v }, 'Could not change the rules.', 'Rules saved'));
    onOff('inspirationAsPoints', 'common', 'Inspiration as points', 'A count per player, not on or off.', inspirationAsPoints,
      (v) => void save({ inspirationAsPoints: v }, 'Could not change the rules.', 'Rules saved'), { under: true });
    tableSwitch('instantDeath', 'common', 'Instant death', 'A basic rule of the SRD, off until you switch it on. Damage that takes a character to 0 hit points with their maximum or more left over kills them. When off, you decide.',
      'Massive damage kills characters now.', 'You decide about massive damage now.');
  } else {
    // 5E has Encumbrance above; another system keeps the plain switch.
    onOff('trackEncumbrance', 'common', 'Track encumbrance', 'Item weights and the carry line, hidden everywhere when off.', trackEncumbrance,
      (v) => void save({ trackEncumbrance: v }, 'Could not change encumbrance.', v ? 'Sheets show what characters carry now.' : 'Sheets hide what characters carry now.'));
  }
  tableSwitch('wallsStopPlayers', 'common', "Walls stop players' tokens", "On scenes with dynamic lighting, a player's move through a wall, a window or a shut door is undone. You move any token anywhere.",
    "Walls stop players' tokens now.", 'Players move tokens through walls now.');
  onOff('playersMayDraw', 'common', 'Players may draw', 'On the map, with the Draw tool.', playersMayDraw,
    (v) => void save({ playersMayDraw: v }, 'Could not change who may draw on the map.', v ? 'Players may draw on the map now.' : 'Only you can draw on the map now.'));

  // ---- combat: the single rules first, so that none reads as part of a group ----
  if (is5e) {
    choice<InitiativeVariant>('initiativeVariant', 'combat', 'Initiative', INITIATIVE_HINTS[table.initiativeVariant], table.initiativeVariant, INITIATIVE_OPTIONS,
      (v) => saveTable({ initiativeVariant: v }, 'Initiative works that way now.'), { menu: true, changed: table.initiativeVariant !== TABLE_RULE_DEFAULTS.initiativeVariant });
    tableSwitch('moralePrompts', 'combat', 'Morale check prompts', 'A card for you alone as a creature of yours drops to half its hit points or fewer. Nothing is rolled.',
      'You are prompted for morale checks now.', 'No morale check prompts now.');
    tableSwitch('unseenKillFeatures', 'combat', 'Kill features on unseen creatures', "Features such as Dark One's Blessing work even when the player cannot see the creature.",
      'Kill features count unseen creatures now.', 'Kill features count only creatures the player sees now.');
  }
  tableSwitch('playersPushFreely', 'combat', 'Players may push or pull creatures', 'From a creature they control, without a spell. When off, only a spell, a feature or a won Shove does it.',
    'Players may push or pull creatures now.', 'Players push or pull only when a spell lets them now.');
  if (is5e) {
    tableSwitch('waterCombat', 'combat', 'Underwater combat', 'Suggest disadvantage or a miss for attacks under water.', 'Water counts on attacks now.', 'Water does not count on attacks now.');
    tableSwitch('waterFire', 'combat', 'Fire under water', 'Creatures under water take half damage from fire.', 'Fire does half damage under water now.', 'Fire does full damage under water now.');

    const actions = { sub: 'Optional actions' };
    tableSwitch('climbOnto', 'combat', 'Climb onto bigger creatures', 'A contest puts a creature onto a bigger one: advantage on its attacks until you end it.', 'Creatures may climb onto bigger ones now.', 'Nobody climbs onto creatures now.', actions);
    tableSwitch('disarm', 'combat', 'Disarm', "An attack may knock a held item out of a creature's grasp.", 'Creatures may disarm now.', 'Nobody disarms now.', actions);
    tableSwitch('markFoe', 'combat', 'Mark a foe', 'Mark a foe in melee: an opportunity attack on it costs no reaction.', 'Creatures may mark foes now.', 'Nobody marks foes now.', actions);
    tableSwitch('overrun', 'combat', 'Overrun', "A contest lets a creature move through a foe's space.", 'Creatures may overrun now.', 'Nobody overruns now.', actions);
    tableSwitch('shoveAside', 'combat', 'Shove aside', 'A shove may move the target to the side, with disadvantage.', 'Creatures may shove aside now.', 'Nobody shoves aside now.', actions);
    tableSwitch('cleave', 'combat', 'Cleave', 'Tells you of damage a melee blow may carry over to a second creature.', 'You are told of cleaving now.', 'No cleaving now.', actions);

    const equipment = (key: keyof EquipRules) => ({ sub: 'Changing equipment', changed: equip[key] !== EQUIP_RULE_DEFAULTS[key] });
    const cost = (key: 'equipCostWeapon' | 'equipCostShield' | 'equipCostWorn', label: string, hint: string) =>
      choice<EquipSlotCost>(key, 'combat', label, hint, equip[key], EQUIP_COSTS, (v) => saveEquip({ [key]: v }), { fit: true, ...equipment(key) });
    cost('equipCostWeapon', 'Weapons', 'Draw or stow, dropping one is always free.');
    choice('freeWeaponChanges', 'combat', 'Free weapon changes', 'How many each turn cost nothing.', String(equip.freeWeaponChanges) as '0' | '1' | '2', FREE_CHANGES,
      (v) => saveEquip({ freeWeaponChanges: Number(v) as 0 | 1 | 2 }), equipment('freeWeaponChanges'));
    cost('equipCostShield', 'Shields', 'Put on or take off.');
    cost('equipCostWorn', 'Rings, cloaks and other worn items', 'Put on or take off.');
    onOff('armorInCombat', 'combat', 'Change armor in combat', 'On: costs an action. Off: a warning.', equip.armorInCombat, (v) => saveEquip({ armorInCombat: v }), equipment('armorInCombat'));

    for (const { rule, label, hint, on, off } of OPTIONAL_TABLE_RULE_ROWS) tableSwitch(rule, 'combat', label, hint, on, off, { sub: 'Optional rules' });
  }

  // ---- spells ----
  choice<AreaHitRule>('areaHit', 'spells', 'Who is in an area', AREA_HIT_HINTS[table.areaHit], table.areaHit, AREA_HIT_OPTIONS,
    (v) => saveTable({ areaHit: v }, v === 'touch' ? 'Areas count every square they touch now.' : 'Areas count a creature\'s centre now.'), { fit: true, changed: table.areaHit !== TABLE_RULE_DEFAULTS.areaHit });
  choice<LineHitRule>('lineHit', 'spells', 'Who is in a line', table.areaHit === 'touch' ? LINE_HIT_HINTS[table.lineHit] : 'Needs Touched squares above: lines count a creature\'s centre.', table.lineHit, LINE_HIT_OPTIONS,
    (v) => saveTable({ lineHit: v }, `Lines count squares by ${v === 'centre' ? 'their middle' : v === 'touch' ? 'any part touched' : `a ${v} covered`} now.`),
    { fit: true, under: true, disabled: table.areaHit !== 'touch', changed: table.lineHit !== TABLE_RULE_DEFAULTS.lineHit });
  if (is5e) {
    tableSwitch('wallsStopAreas', 'spells', 'Walls stop spell areas', 'An area does not reach behind a wall or a closed door, unless its spell spreads around corners.', 'Walls stop spell areas now.', 'Spell areas reach through walls now.');
    choice<ComponentMode>('materialComponents', 'spells', 'Material components', MATERIAL_HINTS[table.materialComponents], table.materialComponents, MATERIAL_OPTIONS,
      (v) => saveTable({ materialComponents: v }, v === 'off' ? 'Spells ask for no materials now.' : v === 'costly' ? 'Spells need their costly materials now.' : 'Spells need all their materials now.'),
      { changed: table.materialComponents !== TABLE_RULE_DEFAULTS.materialComponents });
    tableSwitch('longCasting', 'spells', 'Long casting times', 'In a fight, a spell that takes a minute or more needs the action of each turn. When off, one action casts it.', 'Long casting times take each turn\'s action now.', 'One action casts any spell now.');
    tableSwitch('castInForm', 'spells', 'Cast spells in a form', 'A character in Wild Shape or Polymorph casts as in their own shape. When off, they cannot, but for Beast Spells.', 'Characters in a form may cast spells now.', 'Characters in a form cannot cast spells now.');

    // ---- rests and checks ----
    tableSwitch('longRestLimit', 'rests', 'One long rest a day', "Tells you of a second long rest within 24 hours of the campaign's time. It can be taken anyway.", 'You are told of a second long rest now.', 'Long rests are not counted now.');
    tableSwitch('healersKitForHitDice', 'rests', "Healer's kit for Hit Dice", "After a rest, the first Hit Die spent takes one use of a healer's kit from the character.", 'Hit Dice need a healer\'s kit now.', 'Hit Dice need nothing now.');
    tableSwitch('hitDiceInFight', 'rests', 'Hit Dice in a fight', 'An action spends up to half of them, once between rests. A short rest gives back a quarter, a long rest all.', 'Hit Dice can be spent with an action now.', 'Hit Dice follow the usual rest rules now.');
    tableSwitch('autoSuccess', 'rests', 'Automatic success', 'For checks you ask for. No luck needed where the DC is at most the ability score less 5, or 10 or less with proficiency (15 from level 11).', 'Easy checks succeed by themselves now.', 'Every check is rolled now.');
    tableSwitch('proficiencyDie', 'rests', 'Proficiency die', 'For checks and saves you ask for. A die is rolled in place of the proficiency bonus: +2 a d4, up to +6 a d12. Characters only.', 'Proficiency is rolled as a die now.', 'Proficiency is a fixed bonus now.');
    tableSwitch('skillOtherAbility', 'rests', 'Skills with another ability', 'You may ask for a skill with an ability other than its own, such as Strength (Intimidation).', 'Skills may use another ability now.', 'Skills use their own ability now.');

    // ---- characters ----
    tableSwitch('levelUpTraining', 'characters', 'Level-ups need training', 'Players level up after training with a price, entered under Days of downtime.', 'Players train before a level-up now.', 'Players level up without training now.');
    optionalSwitch('optionalFeatures', 'characters');
  }

  // ---- map ----
  onOff('useCreatureSize', 'map', 'Creature size from stat block', 'Large takes 2 by 2 squares, and so on.', useCreatureSize,
    (v) => void save({ useCreatureSize: v }, 'Could not change how creatures are sized.', v ? 'Creatures are placed at their stat block size now.' : 'Creatures are placed at one square now.'), { changed: !useCreatureSize });
  onOff('spiritLayerTool', 'map', 'Spirit layer', 'Adds a Spirit tab to the DM tools, for ghosts and other planes.', spiritLayerTool,
    (v) => void save({ spiritLayerTool: v }, 'Could not change the spirit layer setting.', v ? 'The DM tools have a Spirit tab now.' : 'The DM tools have no Spirit tab now.'), { changed: spiritLayerTool });

  // ---- automation in detail ----
  const automationChanged = (key: AutomationKey | 'reactionTimeout') => !AUTOMATION_ALWAYS.has(key as AutomationKey) && automation[key] !== AUTOMATION_DEFAULTS[key];
  for (const { title, rules } of AUTOMATION_GROUPS) {
    // The fight's own first row: what starts it.
    if (title === 'Combat' && is5e) {
      add('encounters', 'automation', 'Encounters come into sight prepares combat', <EncountersRow values={automation} onChange={saveAutomation} />, { sub: title, changed: automation.encounters === 'off' });
      add('encountersNear', 'automation', 'Creatures near before sight encounter sneak Stealth', <EncountersNearRow values={automation} onChange={saveAutomation} />, { sub: title, changed: automation.encountersNear === 'off' });
    }
    for (const { key, label, note } of rules) {
      add(key, 'automation', `${label} ${note}`, <AutomationRuleRow ruleKey={key} label={label} note={note} values={automation} onChange={saveAutomation} />, { sub: title, changed: automationChanged(key) });
      if (key === 'opportunityAttacks') add('reactionTimeout', 'automation', 'Time to react reaction card limit', <ReactionTimeoutRow values={automation} onChange={saveAutomation} />, { sub: title, changed: automationChanged('reactionTimeout') });
    }
  }

  // ---- drawn ----
  const found = searching ? all.filter((rule) => matches(rule, words)) : all;
  const houseRules = words.every((w) => 'house rules moments of your own'.includes(w));
  const of = (section: SectionId) => found.filter((rule) => rule.section === section);

  const rows = (rules: readonly RuleEntry[]) => runs(rules).map(([sub, run]) => {
    const drawn = run.map((rule) => (
      <div key={rule.id} data-row-item="" data-rule={rule.id} className={cn(rule.under && 'pl-6', rule.id === wanted && '-mx-2 rounded-lg bg-brand/12 px-2')}>{rule.node}</div>
    ));
    return sub === undefined ? drawn : <RowGroup key={sub} as="div" role="group" aria-label={sub} headAs="h4" title={sub}>{drawn}</RowGroup>;
  });
  const openGroup = (section: SectionId, title: string, more: { icon?: typeof Flag; note?: string } = {}) => {
    const rules = of(section);
    return rules.length > 0 && <RowGroup key={section} title={title} {...more}>{rows(rules)}</RowGroup>;
  };

  return (
    <>
      <div ref={list} className="touch-fingers flex min-w-0 flex-col">
        <div className="mt-4"><SearchBox well aria-label="Search rules" placeholder="Search rules" value={query} onChange={setQuery} /></div>
        {openGroup('first', SECTIONS[0].title, { icon: Flag })}
        {openGroup('common', SECTIONS[1].title, { icon: Users })}
        {searching ? EXPERTS.map((g) => openGroup(g.id, g.title)) : (
          <RowGroup title="For experts" icon={GraduationCap} note="You can leave these as they are. A group says how many of its rules you have changed.">
            {EXPERTS.map((g) => {
              const rules = of(g.id);
              if (rules.length === 0) return null;
              const changed = rules.filter((rule) => rule.changed).length;
              const open = opened.has(g.id);
              return (
                <RowGroup as="div" key={g.id} role="group" aria-label={g.title}>
                  <FolderHead title={g.title} count={changed > 0 ? `${changed} changed` : undefined} open={open} onToggle={() => toggleOpen(g.id)} />
                  <Unfold open={open}>
                    {'note' in g && <p className="group-note text-sm text-ink-muted">{g.note}</p>}
                    {rows(rules)}
                  </Unfold>
                </RowGroup>
              );
            })}
          </RowGroup>
        )}
        {(!searching || houseRules) && <EventPrompts saves={is5e} />}
        {searching && found.length === 0 && !houseRules && <p role="status" className={NONE}>No rule is named like that.</p>}
      </div>

      <ConfirmDialog
        isOpen={confirm.open}
        title={`Switch to ${confirm.to} rules?`}
        icon={BookOpen}
        message={`The builder, sheets and Library then follow the ${confirm.to} rules. You can switch back at any time.`}
        confirmLabel={`Switch to ${confirm.to}`}
        variant="info"
        onConfirm={() => void switchEdition(confirm.to)}
        onCancel={() => setConfirm((c) => ({ ...c, open: false }))}
        list
      >
        <ListGroup name="Changes" note={confirm.to === '2024' ? 'You can turn single 2014 books off, or list 2024 books only.' : undefined} rows={switchRows(confirm.to)} />
        <ListGroup name="Stays" rows={[{ id: 'characters', symbol: <Users aria-hidden="true" />, title: 'Existing characters', parts: ['Keep their choices'] }]} />
      </ConfirmDialog>
    </>
  );
}
