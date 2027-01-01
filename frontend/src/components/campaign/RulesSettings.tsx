// Added for Mistwarden on 2026-12-11.
/**
 * Campaign settings' Rules tab (boards Campaign, CampaignTablet, CampaignPhone):
 * the ruleset, what players may do at the table, the character builder, the
 * automation and the books the campaign allows. Every change is saved at once:
 * shown at once, put back with a toast when the server refuses it.
 */

import { useState } from 'react';
import { Book, BookOpen, SlidersHorizontal, Swords, UserRound, Users, WandSparkles } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import api from '@/services/api';
import { ListGroup, Value, type ListRow } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { BLOCK_ROW, NEXT_COLUMN, OnOff, RowLabel, SEG, SettingsRow, SettingsSegRow, TRACK } from '@/components/ui/SettingsBlocks';
import { Row, RowGroup } from '@/components/ui/Row';
import { useCampaignSave } from './useCampaignSave';
import { RuleParameterRows, RulesetSegments } from '@/components/campaign/RulesetControls';
import { AutomationGroups, AutomationPresetControl } from '@/components/campaign/AutomationTiles';
import EventPrompts from '@/components/campaign/EventPrompts';
import HouseRuleRows from '@/components/campaign/HouseRuleRows';
import { withAutomationDefaults } from '@/constants/automation';
import type { AutomationValues } from '@/constants/automation';
import { CONTENT_POLICY_NOTES, CONTENT_POLICY_OPTIONS, RULESET_PRESETS, derivePreset, withDefaults } from '@/constants/ruleset';
import { sourceName } from '@/components/character/builder/NewCharacterChooser';
import { equipRulesOf, type EquipRules, type EquipSlotCost } from '@/utils/rules/equipCosts';
import { optionalRulesOf, type OptionalRule } from '@/utils/rules/optionalRules';
import type { ComponentMode } from '@/utils/rules/spellComponents';
import { durationWords, restMinutes, tableRulesOf, type AreaHitRule, type Encumbrance, type InitiativeVariant, type LineHitRule, type LevelUpHp, type LongRestHealing, type RestVariant } from '@/utils/rules/tableRules';
import { apiErrorMessage } from '@/utils/errors';
import { cn } from '@/utils/cn';
import { GameSystem, type AbilityMethod, type UpdateCampaignRequest } from '@/types';
import type { CampaignLibrarySource, CampaignLibrarySources, ContentPolicy, LibraryEdition } from '@/types/librarySources';

const ABILITY_METHODS: ReadonlyArray<readonly [AbilityMethod, string, string]> = [
  ['standard', 'Standard array', '15, 14, 13, 12, 10 and 8.'], ['pointBuy', 'Point buy', '27 points to spend.'], ['roll', 'Roll', '4d6, the lowest die dropped.'], ['manual', 'Manual', 'Any scores, typed in.'],
];

const EQUIP_COSTS = [['none', 'None'], ['bonus', 'Bonus action'], ['action', 'Action']] as const;
const FREE_CHANGES = [['0', 'None'], ['1', '1'], ['2', '2']] as const;

const LEVELING_OPTIONS = [['milestone', 'Milestone'], ['xp', 'XP']] as const;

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

/** The optional rules' rows (5E 2014): the label, its hint, and what the toast says once it is on or off. */
const OPTIONAL_RULE_ROWS: ReadonlyArray<{ rule: OptionalRule; label: string; hint: string; on: string; off: string }> = [
  { rule: 'cover', label: 'Cover', hint: 'Walls and creatures between give +2 or +5 to AC and Dex saves.', on: 'Attacks count cover now', off: 'Attacks ignore cover now' },
  { rule: 'flanking', label: 'Flanking', hint: 'Variant: melee advantage with an ally opposite the target.', on: 'Flanking gives advantage now', off: 'Flanking gives nothing now' },
  { rule: 'feats', label: 'Feats', hint: 'A feat in place of an ability score improvement.', on: 'Characters may take feats now.', off: 'Characters take no feats now.' },
  { rule: 'multiclassing', label: 'Multiclassing', hint: 'A new class at level-up.', on: 'Characters may multiclass now.', off: 'Characters keep to their classes now.' },
  { rule: 'optionalFeatures', label: 'Optional class features', hint: 'Features a book offers a class beside its own or in their place, taken at level-up.', on: 'Characters may take optional class features now.', off: 'Characters take no optional class features now.' },
];


/** What switching the ruleset changes, as its question lists it. */
function switchRows(to: LibraryEdition): ListRow[] {
  const books = (year: string, value: string, line?: string): ListRow =>
    ({ id: year, symbol: <BookOpen aria-hidden="true" />, title: `${year} books`, parts: line ? [line] : undefined, trailing: <Value words>{value}</Value> });
  return [
    ...(to === '2024'
      ? [books('2024', 'Allowed'), books('2014', 'Fallback', 'Where no 2024 book has the name')]
      : [books('2014', 'Allowed'), books('2024', 'Off')]),
    { id: 'rules', symbol: <SlidersHorizontal aria-hidden="true" />, title: 'Rule parameters', trailing: <Value words>{to}</Value> },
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
      line={source.builtIn ? 'Built in' : sourceName(source.tag)}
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
  const useCreatureSize = shown.useCreatureSize ?? campaign.useCreatureSize ?? false;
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
  const rules = withDefaults({ ...campaign.rules, ...shown.rules });
  const policy: ContentPolicy = shown.contentPolicy ?? campaign.contentPolicy ?? (edition === '2024' ? '2024-legacy-fallback' : '2014-only');
  const advancement = shown.advancement ?? campaign.advancement ?? 'milestone';
  const methods = shown.abilityMethods ?? campaign.abilityMethods ?? ABILITY_METHODS.map(([m]) => m);
  const automation = withAutomationDefaults({ ...campaign.automation, ...shown.automation });
  const saveAutomation = (next: AutomationValues) => void save({ automation: next }, 'Could not change the automation.');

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
  const costRow = (key: 'equipCostWeapon' | 'equipCostShield' | 'equipCostWorn', label: string, hint: string) => (
    <SettingsSegRow label={label} hint={hint}>
      <ChoiceSegments label={label} hideLabel fit value={equip[key]} onChange={(v: EquipSlotCost) => saveEquip({ [key]: v })} options={EQUIP_COSTS} className={SEG} />
    </SettingsSegRow>
  );

  const ruleset = derivePreset(edition, rules);
  // Custom is what the rows make, not a choice; a preset asks first.
  // 2024 stays off until the server has a 2024 book: today an edition changes only what the Library lists.
  const editionDisabled = (v: LibraryEdition) => v === '2024' && !has2024 && edition !== '2024';
  const pickRuleset = (v: LibraryEdition | 'custom') => { if (v !== 'custom' && v !== ruleset && !editionDisabled(v)) setConfirm({ to: v, open: true }); };

  const equipment = is5e && (
    <RowGroup title="Changing equipment in combat" icon={Swords}>
      {costRow('equipCostWeapon', 'Weapons', 'Draw or stow, dropping one is always free.')}
      <SettingsSegRow label="Free weapon changes" hint="How many each turn cost nothing.">
        <ChoiceSegments
          label="Free weapon changes"
          hideLabel
          value={String(equip.freeWeaponChanges) as '0' | '1' | '2'}
          onChange={(v) => void saveEquip({ freeWeaponChanges: Number(v) as 0 | 1 | 2 })}
          options={FREE_CHANGES}
          className={SEG}
        />
      </SettingsSegRow>
      {costRow('equipCostShield', 'Shields', 'Put on or take off.')}
      {costRow('equipCostWorn', 'Rings, cloaks and other worn items', 'Put on or take off.')}
      <SettingsRow label="Change armor in combat" hint="On: costs an action. Off: a warning.">
        <OnOff label="Change armor in combat" checked={equip.armorInCombat} onChange={(v) => void saveEquip({ armorInCombat: v })} hit44 />
      </SettingsRow>
    </RowGroup>
  
  );

  return (
    <>
        {/* Two columns from the tablet up, each its own flow, so a wrapped note in one never moves a row in the other. */}
        <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
        <div className="flex min-w-0 flex-col">
        {is5e && (
          <RowGroup
            title="Ruleset"
            icon={BookOpen}
            note={<span id="rules-ruleset-note">Which edition the builder, sheets and Library follow. A ruleset sets the rule parameters below too. Change any of them and it reads Custom. Switching asks first.</span>}
          >
            <div className={BLOCK_ROW}>
              <RowLabel label="Edition" />
              <RulesetSegments value={ruleset} onPick={pickRuleset} customLocked disabled2024={editionDisabled('2024')} className={TRACK} describedBy="rules-ruleset-note" />
              {editionDisabled('2024') && <p id="rules-2024-hint" className="text-sm text-warning-ink">2024 rules arrive with the 2024 build.</p>}
            </div>
            <SettingsSegRow label="Inspiration effect">
              <ChoiceSegments
                label="Inspiration effect"
                hideLabel
                value={inspirationEffect}
                onChange={(v) => void save({ inspirationEffect: v }, 'Could not change the rules.', 'Rules saved')}
                options={[['advantage', 'Advantage'], ['reroll', 'Reroll'], ['both', 'Both']]}
                className={SEG}
              />
            </SettingsSegRow>
            <SettingsRow label="Inspiration as points" hint="A count per player, not on or off.">
              <OnOff label="Inspiration as points" checked={inspirationAsPoints} onChange={(v) => void save({ inspirationAsPoints: v }, 'Could not change the rules.', 'Rules saved')} />
            </SettingsRow>
          </RowGroup>
        )}

        <RowGroup title="At the table" icon={Users} note="What players may do and see in this campaign.">
          <SettingsRow label="Players may draw" hint="On the map, with the Draw tool.">
            <OnOff label="Players may draw" checked={playersMayDraw} onChange={(v) => void save({ playersMayDraw: v }, 'Could not change who may draw on the map.',
              v ? 'Players may draw on the map now.' : 'Only you can draw on the map now.')} />
          </SettingsRow>
          <SettingsRow label="Creature size from stat block" hint="Large takes 2 by 2 squares, and so on.">
            <OnOff label="Creature size from stat block" checked={useCreatureSize} onChange={(v) => void save({ useCreatureSize: v }, 'Could not change how creatures are sized.',
              v ? 'Creatures are placed at their stat block size now.' : 'Creatures are placed at one square now.')} />
          </SettingsRow>
          <SettingsRow label="Spirit layer" hint="Adds a Spirit tab to the DM tools, for ghosts and other planes.">
            <OnOff label="Spirit layer" checked={spiritLayerTool} onChange={(v) => void save({ spiritLayerTool: v }, 'Could not change the spirit layer setting.',
              v ? 'The DM tools have a Spirit tab now.' : 'The DM tools have no Spirit tab now.')} />
          </SettingsRow>
          {/* 5E has the Carrying group below; another system keeps the plain switch. */}
          {!is5e && (
            <SettingsRow label="Track encumbrance" hint="Item weights and the carry line, hidden everywhere when off.">
              <OnOff label="Track encumbrance" checked={trackEncumbrance} onChange={(v) => void save({ trackEncumbrance: v }, 'Could not change encumbrance.',
                v ? 'Sheets show what characters carry now.' : 'Sheets hide what characters carry now.')} />
            </SettingsRow>
          )}
          <SettingsRow label="Players read book texts" hint="Spells, classes, species, feats.">
            <OnOff label="Players read book texts" checked={playersReadImportedTexts} onChange={(v) => void save({ playersReadImportedTexts: v }, 'Could not change who reads book texts.',
              v ? 'Players can read book texts now.' : 'Only you can read book texts now.')} />
          </SettingsRow>
          <SettingsRow label="Players see creature defenses" hint="Creature resistances and immunities.">
            <OnOff label="Players see creature defenses" checked={playersSeeDefenses} onChange={(v) => void save({ playersSeeDefenses: v }, 'Could not change who sees creature defenses.',
              v ? 'Players see creature defenses now.' : 'Only you see creature defenses now.')} />
          </SettingsRow>
          <SettingsRow label="Players see AC and DC" hint="Shows a creature's AC and a spell's save DC in rolls and combat results.">
            <OnOff label="Players see AC and DC" checked={playersSeeTargetNumbers} onChange={(v) => void save({ playersSeeTargetNumbers: v }, 'Could not change who sees AC and DC.',
              v ? 'Players see AC and DC now.' : 'Only you see AC and DC now.')} />
          </SettingsRow>
          {is5e && (
            <SettingsRow label="Kill features on unseen creatures" hint="Features such as Dark One's Blessing work even when the player cannot see the creature.">
              <OnOff label="Kill features on unseen creatures" checked={table.unseenKillFeatures} onChange={(v) => saveTable({ unseenKillFeatures: v },
                v ? 'Kill features count unseen creatures now.' : 'Kill features count only creatures the player sees now.')} />
            </SettingsRow>
          )}
          <SettingsRow label="Players may push or pull creatures" hint="From a creature they control, without a spell. When off, only a spell, a feature or a won Shove does it.">
            <OnOff label="Players may push or pull creatures" checked={table.playersPushFreely} onChange={(v) => saveTable({ playersPushFreely: v },
              v ? 'Players may push or pull creatures now.' : 'Players push or pull only when a spell lets them now.')} />
          </SettingsRow>
          {is5e && (
            <SettingsRow label="Instant death" hint="Damage that takes a character to 0 hit points with their maximum or more left over kills them. When off, you decide.">
              <OnOff label="Instant death" checked={table.instantDeath} onChange={(v) => saveTable({ instantDeath: v },
                v ? 'Massive damage kills characters now.' : 'You decide about massive damage now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <SettingsRow label="Morale check prompts" hint="A card for you alone as a creature of yours drops to half its hit points or fewer. Nothing is rolled.">
              <OnOff label="Morale check prompts" checked={table.moralePrompts} onChange={(v) => saveTable({ moralePrompts: v },
                v ? 'You are prompted for morale checks now.' : 'No morale check prompts now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <SettingsSegRow label="Material components" hint={MATERIAL_HINTS[table.materialComponents]}>
              <ChoiceSegments label="Material components" hideLabel value={table.materialComponents} onChange={(v: ComponentMode) => saveTable({ materialComponents: v },
                v === 'off' ? 'Spells ask for no materials now.' : v === 'costly' ? 'Spells need their costly materials now.' : 'Spells need all their materials now.')} options={MATERIAL_OPTIONS} className={SEG} />
            </SettingsSegRow>
          )}
          <SettingsSegRow label="Who is in an area" hint={AREA_HIT_HINTS[table.areaHit]}>
            <ChoiceSegments label="Who is in an area" hideLabel fit value={table.areaHit} onChange={(v: AreaHitRule) => saveTable({ areaHit: v },
              v === 'touch' ? 'Areas count every square they touch now.' : 'Areas count a creature\'s centre now.')} options={AREA_HIT_OPTIONS} className={SEG} />
          </SettingsSegRow>
          <SettingsSegRow label="Who is in a line" hint={table.areaHit === 'touch' ? LINE_HIT_HINTS[table.lineHit] : 'Needs Touched squares above: lines count a creature\'s centre.'}>
            <ChoiceSegments label="Who is in a line" hideLabel fit disabled={table.areaHit !== 'touch'} value={table.lineHit} onChange={(v: LineHitRule) => saveTable({ lineHit: v },
              `Lines count squares by ${v === 'centre' ? 'their middle' : v === 'touch' ? 'any part touched' : `a ${v} covered`} now.`)} options={LINE_HIT_OPTIONS} className={SEG} />
          </SettingsSegRow>
          {is5e && (
            <SettingsRow label="Walls stop spell areas" hint="An area does not reach behind a wall or a closed door, unless its spell spreads around corners.">
              <OnOff label="Walls stop spell areas" checked={table.wallsStopAreas} onChange={(v) => saveTable({ wallsStopAreas: v },
                v ? 'Walls stop spell areas now.' : 'Spell areas reach through walls now.')} />
            </SettingsRow>
          )}
          <SettingsRow label="Walls stop players' tokens" hint="On scenes with dynamic lighting, a player's move through a wall, a window or a shut door is undone. You move any token anywhere.">
            <OnOff label="Walls stop players' tokens" checked={table.wallsStopPlayers} onChange={(v) => saveTable({ wallsStopPlayers: v },
              v ? 'Walls stop players\' tokens now.' : 'Players move tokens through walls now.')} />
          </SettingsRow>
          {is5e && (
            <SettingsRow label="Cast spells in a form" hint="A character in Wild Shape or Polymorph casts as in their own shape. When off, they cannot, but for Beast Spells.">
              <OnOff label="Cast spells in a form" checked={table.castInForm} onChange={(v) => saveTable({ castInForm: v },
                v ? 'Characters in a form may cast spells now.' : 'Characters in a form cannot cast spells now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <SettingsRow label="Underwater combat" hint="Suggest disadvantage or a miss for attacks under water.">
              <OnOff label="Underwater combat" checked={table.waterCombat} onChange={(v) => saveTable({ waterCombat: v },
                v ? 'Water counts on attacks now.' : 'Water does not count on attacks now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <SettingsRow label="Fire under water" hint="Creatures under water take half damage from fire.">
              <OnOff label="Fire under water" checked={table.waterFire} onChange={(v) => saveTable({ waterFire: v },
                v ? 'Fire does half damage under water now.' : 'Fire does full damage under water now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <SettingsRow label="Long casting times" hint="In a fight, a spell that takes a minute or more needs the action of each turn. When off, one action casts it.">
              <OnOff label="Long casting times" checked={table.longCasting} onChange={(v) => saveTable({ longCasting: v },
                v ? 'Long casting times take each turn\'s action now.' : 'One action casts any spell now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <SettingsRow label="One long rest a day" hint="Tells you of a second long rest within 24 hours of the campaign's time. It can be taken anyway.">
              <OnOff label="One long rest a day" checked={table.longRestLimit} onChange={(v) => saveTable({ longRestLimit: v },
                v ? 'You are told of a second long rest now.' : 'Long rests are not counted now.')} />
            </SettingsRow>
          )}
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Optional actions" title="Optional actions">
              <SettingsRow label="Climb onto bigger creatures" hint="A contest puts a creature onto a bigger one: advantage on its attacks until you end it.">
                <OnOff label="Climb onto bigger creatures" checked={table.climbOnto} onChange={(v) => saveTable({ climbOnto: v },
                  v ? 'Creatures may climb onto bigger ones now.' : 'Nobody climbs onto creatures now.')} />
              </SettingsRow>
              <SettingsRow label="Disarm" hint="An attack may knock a held item out of a creature's grasp.">
                <OnOff label="Disarm" checked={table.disarm} onChange={(v) => saveTable({ disarm: v },
                  v ? 'Creatures may disarm now.' : 'Nobody disarms now.')} />
              </SettingsRow>
              <SettingsRow label="Mark a foe" hint="Mark a foe in melee: an opportunity attack on it costs no reaction.">
                <OnOff label="Mark a foe" checked={table.markFoe} onChange={(v) => saveTable({ markFoe: v },
                  v ? 'Creatures may mark foes now.' : 'Nobody marks foes now.')} />
              </SettingsRow>
              <SettingsRow label="Overrun" hint="A contest lets a creature move through a foe's space.">
                <OnOff label="Overrun" checked={table.overrun} onChange={(v) => saveTable({ overrun: v },
                  v ? 'Creatures may overrun now.' : 'Nobody overruns now.')} />
              </SettingsRow>
              <SettingsRow label="Shove aside" hint="A shove may move the target to the side, with disadvantage.">
                <OnOff label="Shove aside" checked={table.shoveAside} onChange={(v) => saveTable({ shoveAside: v },
                  v ? 'Creatures may shove aside now.' : 'Nobody shoves aside now.')} />
              </SettingsRow>
              <SettingsRow label="Cleave" hint="Tells you of damage a melee blow may carry over to a second creature.">
                <OnOff label="Cleave" checked={table.cleave} onChange={(v) => saveTable({ cleave: v },
                  v ? 'You are told of cleaving now.' : 'No cleaving now.')} />
              </SettingsRow>
            </RowGroup>
          )}
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Carrying" title="Carrying">
              <SettingsSegRow label="Encumbrance" hint={CARRY_HINTS[carry]}>
                <ChoiceSegments
                  label="Encumbrance"
                  hideLabel
                  value={carry}
                  onChange={(v: CarryChoice) => void save(v === 'off' ? { trackEncumbrance: false } : { trackEncumbrance: true, rules: { encumbrance: v } }, 'Could not change encumbrance.',
                    v === 'off' ? 'Sheets hide what characters carry now.' : v === 'simple' ? 'Sheets show what characters carry now.' : 'A heavy load slows characters now.')}
                  options={CARRY_OPTIONS}
                  className={SEG}
                />
              </SettingsSegRow>
              <SettingsRow label="Coins have weight" hint={carry === 'off' ? 'Needs Encumbrance on.' : 'Fifty coins weigh a pound.'}>
                <OnOff label="Coins have weight" checked={table.coinWeight && carry !== 'off'} disabled={carry === 'off'} onChange={(v) => saveTable({ coinWeight: v },
                  v ? 'Coins count as weight now.' : 'Coins weigh nothing now.')} />
              </SettingsRow>
              <SettingsRow label="Container capacity" hint={carry === 'off' ? 'Weights are off: switch Encumbrance on.' : 'Items can be kept in a backpack, sack and the like, and the sheet says when one is overfull.'}>
                <OnOff label="Container capacity" checked={table.containerCapacity && carry !== 'off'} disabled={carry === 'off'} onChange={(v) => saveTable({ containerCapacity: v },
                  v ? 'Containers count what they hold now.' : 'Containers are not checked now.')} />
              </SettingsRow>
            </RowGroup>
          )}
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Combat order" title="Combat order">
              <SettingsSegRow label="Initiative" hint={INITIATIVE_HINTS[table.initiativeVariant]}>
                <ChoiceSegments
                  label="Initiative"
                  hideLabel
                  value={table.initiativeVariant}
                  onChange={(v: InitiativeVariant) => saveTable({ initiativeVariant: v }, 'Initiative works that way now.')}
                  options={INITIATIVE_OPTIONS}
                  className={SEG}
                />
              </SettingsSegRow>
            </RowGroup>
          )}
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Resting" title="Resting">
              <SettingsSegRow label="Rest length" hint={`Short rest ${durationWords(restMinutes(table.restVariant, 'short'))}, long rest ${durationWords(restMinutes(table.restVariant, 'long'))}.`}>
                <ChoiceSegments
                  label="Rest length"
                  hideLabel
                  value={table.restVariant}
                  onChange={(v: RestVariant) => saveTable({ restVariant: v }, v === 'normal' ? 'Rests take the SRD time now.' : v === 'gritty' ? 'Rests take longer now.' : 'Rests are quick now.')}
                  options={REST_OPTIONS}
                  className={SEG}
                />
              </SettingsSegRow>
              <SettingsSegRow label="Healing on a long rest" hint={HEALING_HINTS[table.longRestHealing]}>
                <ChoiceSegments
                  label="Healing on a long rest"
                  hideLabel
                  value={table.longRestHealing}
                  onChange={(v: LongRestHealing) => saveTable({ longRestHealing: v }, v === 'full' ? 'A long rest heals all hit points now.' : 'A long rest no longer heals hit points.')}
                  options={HEALING_OPTIONS}
                  className={SEG}
                />
              </SettingsSegRow>
              <SettingsRow label="Healer's kit for Hit Dice" hint="After a rest, the first Hit Die spent takes one use of a healer's kit from the character.">
                <OnOff label="Healer's kit for Hit Dice" checked={table.healersKitForHitDice} onChange={(v) => saveTable({ healersKitForHitDice: v },
                  v ? 'Hit Dice need a healer\'s kit now.' : 'Hit Dice need nothing now.')} />
              </SettingsRow>
              <SettingsRow label="Hit Dice in a fight" hint="An action spends up to half of them, once between rests. A short rest gives back a quarter, a long rest all.">
                <OnOff label="Hit Dice in a fight" checked={table.hitDiceInFight} onChange={(v) => saveTable({ hitDiceInFight: v },
                  v ? 'Hit Dice can be spent with an action now.' : 'Hit Dice follow the usual rest rules now.')} />
              </SettingsRow>
            </RowGroup>
          )}
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Checks" title="Checks" note="For the checks and saves you ask for.">
              <SettingsRow label="Automatic success" hint="No luck needed where the DC is at most the ability score less 5, or 10 or less with proficiency (15 from level 11). Checks only.">
                <OnOff label="Automatic success" checked={table.autoSuccess} onChange={(v) => saveTable({ autoSuccess: v },
                  v ? 'Easy checks succeed by themselves now.' : 'Every check is rolled now.')} />
              </SettingsRow>
              <SettingsRow label="Proficiency die" hint="A die is rolled in place of the proficiency bonus: +2 a d4, up to +6 a d12. Characters only.">
                <OnOff label="Proficiency die" checked={table.proficiencyDie} onChange={(v) => saveTable({ proficiencyDie: v },
                  v ? 'Proficiency is rolled as a die now.' : 'Proficiency is a fixed bonus now.')} />
              </SettingsRow>
              <SettingsRow label="Skills with another ability" hint="You may ask for a skill with an ability other than its own, such as Strength (Intimidation).">
                <OnOff label="Skills with another ability" checked={table.skillOtherAbility} onChange={(v) => saveTable({ skillOtherAbility: v },
                  v ? 'Skills may use another ability now.' : 'Skills use their own ability now.')} />
              </SettingsRow>
            </RowGroup>
          )}
          {/* Last in its section: no row after it may read as its member. */}
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Optional rules" title="Optional rules" note="Rules the 2014 books leave to the DM.">
              {OPTIONAL_RULE_ROWS.map(({ rule, label, hint, on, off }) => (
                <SettingsRow key={rule} label={label} hint={hint}>
                  <OnOff label={label} checked={optionalRules[rule]} onChange={(v) => void save({ optionalRules: { ...optionalRules, [rule]: v } }, `Could not change ${label.toLowerCase()}`, v ? on : off)} />
                </SettingsRow>
              ))}
              <HouseRuleRows table={table} save={saveTable} />
            </RowGroup>
          )}
        </RowGroup>

        <EventPrompts saves={is5e} />

        <RowGroup title="Character builder" icon={UserRound} note="How players create and level their characters in this campaign. Without a campaign, every way is open.">
          <SettingsSegRow label="Leveling">
            <ChoiceSegments
              label="Leveling"
              hideLabel
              value={advancement}
              onChange={(v) => void save({ advancement: v }, 'Could not change how characters level.',
                v === 'xp' ? 'Characters level by experience points now.' : 'Characters level at your word now.')}
              options={LEVELING_OPTIONS}
              className={SEG}
            />
          </SettingsSegRow>
          <SettingsRow label="DM approves level-ups" hint="Players ask you before they level up.">
            <OnOff label="DM approves level-ups" checked={requireLevelUpApproval} onChange={(v) => void save({ requireLevelUpApproval: v }, 'Could not change level-up approval.',
              v ? 'Players now need your approval before levelling up.' : 'Players can level up freely now.')} />
          </SettingsRow>
          {is5e && (
            <RowGroup as="div" role="group" aria-label="Level-up" title="Level-up" note="Level 1 always takes the die's maximum.">
              <SettingsSegRow label="Hit points on level-up" hint={LEVEL_UP_HP_HINTS[table.levelUpHp]}>
                <ChoiceSegments
                  label="Hit points on level-up"
                  hideLabel
                  value={table.levelUpHp}
                  onChange={(v: LevelUpHp) => saveTable({ levelUpHp: v }, 'Level-ups take hit points that way now.')}
                  options={LEVEL_UP_HP_OPTIONS}
                  className={SEG}
                />
              </SettingsSegRow>
              <SettingsRow label="Level-ups need training" hint="Players level up after training with a price, entered under Days of downtime.">
                <OnOff label="Level-ups need training" checked={table.levelUpTraining} onChange={(v) => saveTable({ levelUpTraining: v },
                  v ? 'Players train before a level-up now.' : 'Players level up without training now.')} />
              </SettingsRow>
              <SettingsRow label="Free feat at level 1" hint={optionalRules.feats ? 'One feat in the builder.' : 'Needs Feats on.'}>
                <OnOff label="Free feat at level 1" checked={table.freeFeatAtLevel1 && optionalRules.feats} disabled={!optionalRules.feats} onChange={(v) => saveTable({ freeFeatAtLevel1: v },
                  v ? 'New characters get a free feat now.' : 'New characters get no free feat now.')} />
              </SettingsRow>
              <SettingsRow label="Multiclass minimums" hint={optionalRules.multiclassing ? '13 in the ability of each class.' : 'Needs Multiclassing on.'}>
                <OnOff label="Multiclass minimums" checked={table.multiclassMinimums && optionalRules.multiclassing} disabled={!optionalRules.multiclassing} onChange={(v) => saveTable({ multiclassMinimums: v },
                  v ? 'A new class asks for its ability scores now.' : 'A new class asks for no ability scores now.')} />
              </SettingsRow>
            </RowGroup>
          )}
          <RowGroup as="div" role="group" aria-label="Ability scores" title="Ability scores" note="Ways players may choose from.">
            {ABILITY_METHODS.map(([m, label, hint]) => (
              <SettingsRow key={m} label={label} hint={hint}>
                <OnOff label={label} checked={methods.includes(m)} onChange={(on) => toggleMethod(m, on)} />
              </SettingsRow>
            ))}
          </RowGroup>
        </RowGroup>

        {is5e && (
          <RowGroup title="Rule parameters" icon={SlidersHorizontal} note="Where the two editions differ. Stored for the sheet. The table does not apply them yet.">
            <RuleParameterRows stacked rules={rules} onChange={(patch) => void save({ rules: { ...rules, ...patch } }, 'Could not change the rule parameters.')} />
          </RowGroup>
        )}

        </div>
        <div className={NEXT_COLUMN}>
        {equipment}
        <RowGroup title="Automation" icon={WandSparkles} note="What the table does for you, and what stays with the players and the DM. A number can always be typed over, for real dice.">
          <AutomationPresetControl values={automation} onPick={saveAutomation} />
          <AutomationGroups values={automation} onChange={saveAutomation} />
        </RowGroup>

        {is5e && (
          <RowGroup
            title="Books in this campaign"
            icon={Book}
            note="Only allowed books appear in this campaign's Library and builder. A new book is allowed automatically when the content policy lists its edition."
          >
            {/* A group of its own, before the book groups with their heads. */}
            <RowGroup as="div">
              <SettingsSegRow label="Content policy" hint={CONTENT_POLICY_NOTES[policy]}>
                <ChoiceSegments label="Content policy" hideLabel value={policy} onChange={(v) => void changePolicy(v)} options={CONTENT_POLICY_OPTIONS} className={SEG} />
              </SettingsSegRow>
            </RowGroup>
            {sourcesQuery.isError && <p className={cn(BLOCK_ROW, 'text-sm text-danger-ink')}>{apiErrorMessage(sourcesQuery.error) ?? 'The books could not be loaded.'}</p>}
            {sourcesQuery.isPending && <p className={cn(BLOCK_ROW, 'text-sm text-ink-muted')}>Loading the books</p>}
            {books2014.length > 0 && <BookGroup title="2014 books" note={allowedNote(books2014)} sources={books2014} disabled={false} onToggle={onSource} />}
            {books2024.length > 0 && (
              <BookGroup title="2024 books" note={policy === '2014-only' ? 'Not with 2014 only' : allowedNote(books2024)} sources={books2024} disabled={policy === '2014-only'} onToggle={onSource} />
            )}
          </RowGroup>
        )}
        </div>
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
