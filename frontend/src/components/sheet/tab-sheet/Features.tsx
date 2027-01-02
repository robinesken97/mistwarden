// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Features group (5d S2): one group per origin, rows that open, "Use" and the pools' and choices' controls. */

import { useOriginWords } from '@/hooks/useOriginWords';
import Unfold from '@/components/ui/Unfold';
import { useMemo, useState, type FC, type ReactElement, type ReactNode } from 'react';
import { FlameKindling, Moon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockHeader } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import RuleText from '@/components/ui/RuleText';
import { choiceDisc, OriginGlyph, SymbolGlyph } from '@/components/campaign/OptionIcon';
import { useOriginSymbol } from '@/hooks/useOriginSymbol';
import { CHOICE_RING } from '@/utils/optionIcons';
import Markdown from '@/components/common/Markdown';
import type { FeaturePoolActions } from '@/components/character/useFeaturePools';
import { LearnPicker, ChoicePicker } from '@/components/character-sheets/fifth-edition/components/ChoicePicker';
import { choiceOfFeature, isSorcery, learningOfFeature, optionSymbolOfFeature, PoolAmount, SlotMenu } from '@/components/character-sheets/fifth-edition/components/FeatureGroups';
import { OriginLink, PointerText } from '@/components/character-sheets/fifth-edition/components/FeaturePointer';
import { ForetoldRolls } from '@/components/character-sheets/fifth-edition/components/ForetoldRolls';
import { FormPicker } from '@/components/character-sheets/fifth-edition/components/FormPicker';
import GiveDie from '@/components/character-sheets/fifth-edition/components/GiveDie';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useLibraryReadable } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { useCharacterChoices, type SheetChoices } from '@/hooks/useCharacterChoices';
import { useFeatureOriginsQuery } from '@/hooks/useFeatureMappings';
import { collectSheetFeatures, usesNotBegun, type FeatureEntry } from '@/utils/featureEntries';
import { kindWord, groupFeatures, originNames, type FeatureGroup } from '@/utils/featureGroups';
import { grantOptions, sheetPools, type GrantOption, type PoolView } from '@/utils/featureBlocks';
import { cancelTargets, useTargets } from '@/stores/targetStore';
import { aheadOf, aheadRule, blocksOf, blocksWait, bonusBlocks, canUseBlocks, givenBack, rowWord } from '@/utils/featureUseBlocks';
import { foretoldRolls } from '@/utils/foretold';
import { parseFeaturePointer } from '@/utils/levelUp';
import { mappingName } from '@/utils/rules/effects';
import { unableToAct } from '@/utils/sheetMechanics';
import { hasMarkdown } from '@/utils/plainText';
import { attacksPerActionOf } from '@/utils/rules/effects/attacks';
import { conditionImmunities } from '@/utils/rules/effects/res';
import { featureNotes } from '@/utils/rules/effects/evaluate';
import type { FlatMenuItem } from '@/components/ui/menu';
import MoreMenu from '../MoreMenu';
import { cn } from '@/utils/cn';
import SheetRow, { ROW_SLOT, SheetRowButton } from '../SheetRow';
import { useFeatureAim, type FeatureAim } from '../target/useFeatureAim';
import type { TabProps } from '../types';
import { featureBlocks } from './FeatureBlocks';
import { glyphOf, HEAD_SYMBOL } from './featureGlyph';
import { featureUse, paidUses, useFeatureTable, type FeatureTable } from './FeatureUse';
import { featureHealOf } from '@/utils/rules/effects/heal';
import { featureCount, featureHelps, RECHARGE_WORDS } from './rest/model';
import '@/styles/note-markdown.css';


/** A choice's own ring symbol (its class's). */
function choiceGlyph(className: string | undefined, feature: string): ReactElement {
  const { icon: Icon, src } = choiceDisc(className, feature);
  return Icon ? <Icon className="size-5" strokeWidth={1.8} /> : <SymbolGlyph src={src} />;
}

interface Shared {
  campaignId: string | null;
  foretoldValues: number[];
  foretold: TabProps['props']['foretold'];
  onSetUses: TabProps['props']['onSetFeatureUses'];
  poolActions?: FeaturePoolActions;
  onHealByHand?: ((index: number, icon: ReactElement) => void) | undefined;
  choices?: SheetChoices;
  spellcasting: TabProps['data']['spellcasting'];
  openRow: TabProps['openRow'];
  onChoose: (feature: string, option?: string) => void;
  data: TabProps['data'];
  /** The table's effects on the character. */
  views: Parameters<typeof featureUse>[0]['views'];
  /** What the server needs to work a use out; null away from a table. */
  table: FeatureTable | null;
  /** Targets chosen on the map (target/useFeatureAim.ts). */
  place: ReturnType<typeof useFeatureAim>['place'];
  aim: FeatureAim;
  /** The dice are thrown at the table: what they show is typed. */
  realDice: boolean;
  /** What the rules give by the feature of this name, for its second line. */
  rules: (name: string) => string[];
}

interface RowProps extends Shared {
  feature: FeatureEntry;
  index: number;
  group: FeatureGroup;
  pool?: PoolView;
  gift?: GrantOption;
  pooledAbove: boolean;
}

/** A feature's blocks, and behind their "..." the correction of its counter by hand: one at a time, or the field (`pooled`) of points spent in any amount. */
function OpenedBlocks({ counter, elsewhere, pooled, ...blocks }: Parameters<typeof featureBlocks>[0] & { counter: FlatMenuItem[]; /** Gives back what it cost another feature. */ elsewhere: FlatMenuItem[]; pooled: ReactNode }) {
  const [asked, setAsked] = useState(false);
  const items: FlatMenuItem[] = [...(pooled ? [{ kind: 'command' as const, id: 'points', label: 'Change the points', run: () => setAsked(true) }] : counter), ...elsewhere];
  return (
    <div className="flex flex-col gap-4">
      {featureBlocks({ ...blocks, more: items.length > 0 && <MoreMenu label={`More for ${blocks.feature.name}`} title={blocks.feature.name} items={items} /> })}
      {asked && pooled}
    </div>
  );
}

function FeatureRow({ feature, index, group, pool, gift, pooledAbove, campaignId, foretoldValues, foretold, onSetUses, poolActions, onHealByHand, choices, spellcasting, openRow, onChoose, rules, data, table, views, place, aim, realDice }: RowProps) {
  const [dialog, setDialog] = useState<'give' | 'shape' | null>(null);
  const [byUse, setByUse] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const key = `feature:${index}`;
  const pointer = parseFeaturePointer(feature.description);
  const count = featureCount(feature, pool, foretoldValues, pooledAbove);
  const { points, amount } = count;
  const choice = choices && choiceOfFeature(choices.list, feature);
  const learning = choices && learningOfFeature(choices.list, feature);
  const symbol = choices && optionSymbolOfFeature(choices.list, feature);
  const origin = useOriginSymbol(campaignId);
  const drawn = group.kind === 'Species' ? origin('species', group.name) : group.kind === 'Feat' ? origin('feat', feature.name) : undefined;

  // Spending: one point of a pool spent one at a time (ki), else one use; an amount pool asks how many in the opened row.
  const uses = !points && !pooledAbove ? feature.uses : undefined;
  const spend = points && !amount && poolActions ? () => void poolActions.shift(index, feature.name, -1)
    : uses && onSetUses ? () => onSetUses(index, feature.name, uses.used + 1) : undefined;
  const giveBack = points && !amount && poolActions ? () => void poolActions.shift(index, feature.name, 1)
    : uses && onSetUses ? () => onSetUses(index, feature.name, uses.used - 1) : undefined;

  // The one control of the row: what only this feature does comes first, else "Use".
  const glyph = glyphOf(group, feature.name, symbol ?? (drawn ? { src: drawn.src, ring: CHOICE_RING } : undefined));
  const give = feature.grant && !usesNotBegun(feature) ? poolActions?.give : undefined;
  const spentOut = !!feature.uses && feature.uses.used >= feature.uses.max;
  const shape = mappingName(feature.name) === 'wild shape' ? poolActions?.shape : undefined;
  // What the server refuses a form for (services/transform.ts cannotAct): no button that cannot start one.
  const unable = unableToAct(data);
  const noShape = shape && (unable ?? (!shape.unlimited && spentOut ? 'No uses left' : undefined));
  const aimed = onSetUses ? aim(feature, index, glyph) : null;
  let control: { node?: ReactNode; part?: string | string[]; forms?: ReactNode; says?: string[] } | undefined;
  // Real dice (only then does the sheet give `onHealByHand`): a heal with dice of one's own is typed in, at a table or not.
  const ownHeal = onHealByHand ? featureHealOf(data, feature) : undefined;
  if (ownHeal?.dice && ownHeal.to === 'self') {
    const off = !ownHeal.cost && spentOut;
    control = { node: <SheetRowButton disabled={off} aria-label={`Use ${feature.name}`} onClick={() => onHealByHand!(index, glyph)}>Use</SheetRowButton>, part: off ? 'No uses left' : undefined };
  } else if (points && poolActions && isSorcery(feature.name)) {
    control = { node: <span className={`block ${ROW_SLOT}`}><SlotMenu view={points} spellcasting={spellcasting} actions={poolActions} /></span> };
  } else if (choice) {
    const word = choice.open > 0 ? 'Choose' : 'Change';
    control = { node: <SheetRowButton aria-label={`${word} ${choice.name}`} onClick={() => onChoose(choice.feature)}>{word}</SheetRowButton>, part: `${choice.picked.length} of ${choice.count} chosen` };
  } else if (learning) {
    const word = learning.learn.open > 0 ? 'Choose' : 'Change';
    control = { node: <SheetRowButton aria-label={`${word} ${learning.name}`} onClick={() => onChoose(learning.choice.feature, learning.option)}>{word}</SheetRowButton>, part: `${learning.learn.spells.length} of ${learning.learn.count} chosen` };
  } else if (give) {
    control = { node: <SheetRowButton disabled={spentOut} aria-label={`Give ${feature.name}`} onClick={() => setDialog('give')}>Give</SheetRowButton>, part: spentOut ? 'No uses left' : undefined };
  } else if (shape?.held) {
    // Nothing to use in a form: its Revert stands under the name (states/FormSwitch.tsx).
    control = { part: shape.canEnd ? ['In a form', 'Revert under the name ends it'] : 'In a form' };
  } else if (shape) {
    control = { node: <SheetRowButton disabled={!!noShape || shape.busy} aria-label={`Use ${feature.name}`} onClick={() => setDialog('shape')}>Use</SheetRowButton>, part: noShape };
  } else if (aimed) {
    const off = !aimed.atWill && spentOut;
    control = { node: <SheetRowButton disabled={off} aria-label={`Use ${feature.name}`} onClick={() => aimed.start(spend ?? null)}>Use</SheetRowButton>, part: off ? 'No uses left' : undefined };
  } else if (table && onSetUses) {
    control = featureUse({ table, place, views, sheet: data, index, feature, icon: glyph, onSetUses });
  }
  // The sorcery row has its slots in the menu above.
  const blocks = table && onSetUses && !isSorcery(feature.name) ? { table, sheet: data, feature, index, icon: glyph, byHand: realDice, focus: byUse } : null;
  const hasBlocks = !!blocks && !!featureBlocks(blocks);
  const open = openRow.key === key;
  // What is asked first stands in the opened row, and this button says what the one there does.
  /** A press that closes the row whose question waits for the map, or opens another over it, takes the question with it. The sheet making room for the map on a phone presses nothing. */
  const leaveAim = () => {
    const from = useTargets.getState().choice?.source;
    if (from && /^(block|state):/.test(from.key) && from.sheet === table?.characterId) cancelTargets();
  };
  const forms = control?.forms;
  // A feature's one button keeps its place and its word while the row stands open (FeatureBlocks.tsx draws it there), unless another control has that place.
  const sole = hasBlocks && !control ? rowWord(data, feature) : undefined;
  // Its choices are all in the opened row: the first block's button takes the row's end.
  const emptyEnd = hasBlocks && !!forms && !control?.node && !!rowWord(data, feature);
  const opens = sole ?? (hasBlocks || forms ? 'Open' : 'Spend');
  if (!control?.node && ((amount && poolActions) || hasBlocks || forms)) {
    control = { ...control, part: control?.part ?? (hasBlocks && !forms && !open ? blocksWait(data, feature) : undefined), node: (hasBlocks || forms) && open
      ? <span ref={setSlot} className={`relative z-1 flex h-11 ${ROW_SLOT}`} />
      : <SheetRowButton disabled={hasBlocks && !forms && !canUseBlocks(data, feature, table!.isGm)} aria-label={`${opens} ${feature.name}`} onClick={() => { if (!open) { setByUse(true); leaveAim(); openRow.toggle(key); } }}>{opens}</SheetRowButton> };
  }
  // The "..." of a feature's blocks hangs under the row's end control, whatever that is (FeatureBlocks.tsx).
  else if (control?.node && hasBlocks) control = { ...control, node: <span ref={setSlot} className="relative z-1 flex gap-2">{control.node}</span> };
  const trailing = control?.node ?? (spend && !shape?.held && <SheetRowButton disabled={count.left <= 0} aria-label={points ? `Spend 1 point of ${feature.name}` : `Use ${feature.name}`} onClick={spend}>{points ? 'Spend 1' : 'Use'}</SheetRowButton>);

  const recharge = points?.recharge ?? feature.uses?.recharge;
  const level = feature.origin?.level;
  const ofClass = group.kind === 'Class' ? group.name : group.kind === 'Subclass' ? group.ofClass : undefined;
  const facts = [
    ...(level ? [{ icon: glyphOf(group), label: ofClass ? `${ofClass} level` : 'Level', value: level }] : []),
    ...(recharge && recharge !== 'none' ? [{ icon: recharge === 'short' ? <FlameKindling aria-hidden="true" /> : <Moon aria-hidden="true" />, label: 'Recharge', value: RECHARGE_WORDS[recharge] }] : []),
  ];
  const description = feature.description && (pointer
    ? <PointerText campaignId={campaignId} library={pointer.library} owner={pointer.owner} feature={feature.name} sentence={feature.description} />
    : feature.uses || feature.foretold || hasMarkdown(feature.description) ? <div className="prose-notes"><Markdown terms>{feature.description}</Markdown></div> : <p className="whitespace-pre-wrap"><RuleText text={feature.description} /></p>);
  const spentSome = count.left < count.max;
  // Where the row's control is something else, spending stays here; giving one back always does.
  const spendHere = control && spend;
  const fromHere = table && onSetUses ? paidUses({ table, place, views, sheet: data, index, feature, icon: glyph, onSetUses }) : [];
  // Beside a block's button its counter is put right by hand seldom: behind the "...".
  const counter: FlatMenuItem[] = !hasBlocks ? [] : [
    ...(spendHere ? [{ kind: 'command' as const, id: 'use', label: 'Use one', disabled: count.left <= 0, run: spendHere }] : []),
    ...(giveBack && spentSome ? [{ kind: 'command' as const, id: 'back', label: 'Give one back', run: giveBack }] : []),
  ];
  // Costs another feature's points or uses: given back to that one.
  const features = collectSheetFeatures(data);
  const elsewhere: FlatMenuItem[] = !hasBlocks ? [] : givenBack(data, feature).flatMap(({ index: at, name, amount, unit }) => {
    const { pool: points, uses: own } = features[at];
    const run = points ? poolActions && (() => void poolActions.shift(at, name, amount)) : own && onSetUses ? () => onSetUses(at, name, own.used - amount) : undefined;
    return run ? [{ kind: 'command' as const, id: `back:${at}`, label: `Give back ${amount} ${unit}${amount === 1 ? '' : 's'}`, run }] : [];
  });
  const buttons = (fromHere.length > 0 || (!hasBlocks && (spendHere || (giveBack && spentSome)))) && (
    <div className="flex flex-wrap gap-2">
      {fromHere}
      {!hasBlocks && spendHere && <Button type="button" variant="soft" disabled={count.left <= 0} onClick={spendHere}>Use one</Button>}
      {!hasBlocks && giveBack && spentSome && <Button type="button" variant="soft" onClick={giveBack}>Give one back</Button>}
    </div>
  );
  const held = hasBlocks ? [] : aheadOf(data, feature);
  const pooled = amount && points && poolActions ? <PoolAmount view={points} actions={poolActions} /> : null;
  const body = description || buttons || (!hasBlocks && pooled) || feature.foretold || held.length > 0 ? (
    <div className="flex flex-col gap-3 text-ink [&_.prose-notes]:text-ink! [&_.prose-notes]:leading-5!">
      {description}
      {!hasBlocks && pooled}
      {buttons}
      {feature.foretold && <ForetoldRolls name={feature.name} values={foretoldValues} actions={foretold} />}
      {held.length > 0 && <ForetoldRolls name={feature.name} ahead={aheadRule(data, held[0]) ?? { does: 'add', sides: held[0].sides }} values={held.map((d) => d.value)} />}
    </div>
  ) : undefined;
  const details = body || facts.length || hasBlocks || forms ? {
    first: (hasBlocks || forms) && <div className={cn('flex flex-col gap-6', hasBlocks ? '[&>.row-group>.group-head]:[--sub-above:1.5rem]' : '[&>.row-group>.group-head]:[--sub-above:0.75rem]')}>{hasBlocks && <OpenedBlocks {...blocks!} slot={slot} atEnd={!!sole || emptyEnd} lead={control?.says} counter={counter} elsewhere={elsewhere} pooled={pooled} />}{forms}</div>, facts, actions: body, source: pointer ? pointer.library[0].toUpperCase() + pointer.library.slice(1) : undefined } : undefined;
  // Open, its facts say when it comes back.
  const parts = [...rules(feature.name), count.text, !open && count.recharge, ...[control?.part].flat()].filter((part): part is string => !!part);
  return (
    <>
      <SheetRow symbol={glyph} tone={featureHelps(feature) || blocksOf(data, feature, 'chosenCost').some(({ does }) => 'heal' in does) ? 'helps' : undefined} mark={hasBlocks && bonusBlocks(data, feature) ? 'bonus' : undefined} title={feature.name} parts={parts}
        trailing={trailing || undefined} details={details} open={open} onToggle={details ? () => { setByUse(false); leaveAim(); openRow.toggle(key); } : undefined} />
      {dialog === 'give' && give && <GiveDie campaignId={give.campaignId} selfId={give.selfId} name={feature.name} die={gift?.die} uses={feature.uses} icon={glyphOf(group)} onGive={(to) => give.send(index, feature.name, to)} onClose={() => setDialog(null)} />}
      {dialog === 'shape' && shape && <FormPicker title={feature.name} icon={glyphOf(group)} shape={shape} onClose={() => setDialog(null)} />}
    </>
  );
}

/** An origin's head: symbol, name, a class's level, and the info sign that opens its description where this sheet can read it. */
function GroupHead({ group, campaignId, onEdit }: { group: FeatureGroup; campaignId: string | null; onEdit?: (step: string) => void }) {
  const words = useOriginWords();
  const [open, setOpen] = useState(false);
  const readable = useLibraryReadable(campaignId);
  const origin = useOriginSymbol(campaignId);
  const chip = !!group.library && group.kind !== 'Feat' && readable;
  const panel = `origin-${group.key}`;
  const step = group.kind === 'Other' ? undefined : HEAD_SYMBOL[group.kind];
  // The symbol inline before the word, cut to its ink as the sketch draws it; a subclass shows its class's.
  const title = group.kind === 'Other' ? group.name : (
    <OriginGlyph kind={group.kind === 'Subclass' ? 'class' : HEAD_SYMBOL[group.kind]} name={group.kind === 'Subclass' ? group.ofClass ?? '' : group.name} symbol={group.kind === 'Species' ? origin('species', group.name) : undefined}>{group.name}</OriginGlyph>
  );
  return (
    <>
      <BlockHeader tone="sub" size={16} count={group.level ? `Level ${group.level}` : undefined}
        end={chip ? <OriginLink campaignId={campaignId} library={group.library!} owner={group.owner ?? group.name} open={open} onToggle={() => setOpen(!open)} panelId={panel} />
          : group.kind === 'Other' ? 'Typed by hand' : undefined}>
        {title}
      </BlockHeader>
      {chip && <Unfold open={open} data-under-head=""><div id={panel} className="mb-3 pt-3 text-sm leading-5 text-ink [&_.prose-notes]:text-ink! [&_.prose-notes]:leading-5!">
        {/* To where another one is chosen: the editor, on its step. */}
        {onEdit && step && <Button variant="soft" className="mb-4 w-full" onClick={() => onEdit(step)}>{`Change ${kindWord(group.kind, words).toLowerCase()}`}</Button>}
        <PointerText campaignId={campaignId} library={group.library!} owner={group.owner ?? group.name} sentence={`See ${group.owner ?? group.name} in the ${group.library}.`} /></div></Unfold>}
    </>
  );
}

const Features: FC<TabProps> = ({ data, core, live, openRow, props }) => {
  const words = useOriginWords();
  const { character, onSetFeatureUses, onChoicesChanged, foretold } = props;
  const campaignId = character.campaignId ?? null;
  // Once for a sheet: the list is drawn again with every token that moves, as what it aims at may have.
  const features = useMemo(() => collectSheetFeatures(data), [data]);
  const origins = originNames(data);
  const library = useFeatureOriginsQuery(origins, campaignId, origins.classes.length > 0 || !!origins.race || !!origins.background).data;
  const choices = useCharacterChoices(character.id, character.updatedAt, onChoicesChanged);
  // The choice being picked from; with `option`, the spells that picked option lets the character pick.
  const [picking, setPicking] = useState<{ feature: string; option?: string } | null>(null);
  const picked = choices?.list.find((c) => c.feature === picking?.feature);
  const choose = (feature: string, option?: string) => setPicking({ feature, ...(option && { option }) });
  const groups = useMemo(() => groupFeatures(data, features, library), [data, features, library]);
  // A choice with picks to make or made that no feature row carries: its own row, so it stays reachable.
  const orphans = (choices?.list ?? []).filter((c) => (c.open > 0 || c.picked.length > 0) && !groups.some((g) => g.items.some(({ feature }) => choiceOfFeature(choices!.list, feature) === c)));
  const pools = sheetPools(data);
  const attacks = attacksPerActionOf(core.mods.table, data);
  const immunities = conditionImmunities(core.mods.table);
  const gifts = grantOptions(data);
  const notes = featureNotes(data);
  const table = useFeatureTable(character.id, campaignId, !!onSetFeatureUses);
  const { place, aim } = useFeatureAim(props, core);
  const diceAtTable = useOptionalCampaign()?.campaign?.automation?.dice === 'table';
  // Font of Magic and Sorcery Points are one pool: the first of them counts and pays.
  const [, ...pooledAbove] = pools.filter((p) => isSorcery(p.name)).map((p) => p.index);
  const shared: Shared = {
    data, table, views: [...core.mods.applied, ...core.mods.heldBack], place, aim, campaignId, realDice: !!props.realDice || diceAtTable, foretoldValues: foretoldRolls(data), openRow, onChoose: choose, spellcasting: data.spellcasting, choices,
    // Someone who only looks at the sheet gets no control at all.
    foretold, onSetUses: onSetFeatureUses, poolActions: live?.featurePools, onHealByHand: live?.healByHand,
    // The sketch's rules lines ("Immune to disease", "2 attacks per action"), from the features' own modifiers.
    rules: (name) => {
      const own = (source: string) => mappingName(source) === mappingName(name);
      const to = immunities.filter((c) => c.sources.some(own)).map((c) => c.condition);
      return [...(to.length ? [`Immune to ${to.join(', ')}`] : []), ...(attacks && own(attacks.from) ? [`${attacks.count} attacks per action`] : []), ...notes.filter((n) => own(n.name)).map((n) => n.text)];
    },
  };
  return (
    <>
      {orphans.length > 0 && (
        <RowGroup as="div" role="group" aria-label="Choices">
          <BlockHeader tone="sub" size={16}>Choices</BlockHeader>
          {orphans.map((c) => {
            const word = c.open > 0 ? 'Choose' : 'Change';
            return <SheetRow key={c.feature} symbol={choiceGlyph(c.className, c.feature)} title={c.name} parts={[`${c.picked.length} of ${c.count} chosen`]}
              trailing={<SheetRowButton aria-label={`${word} ${c.name}`} onClick={() => choose(c.feature)}>{word}</SheetRowButton>} />;
          })}
        </RowGroup>
      )}
      {groups.map((group) => (
        <RowGroup as="div" key={group.key} role="group" aria-label={group.kind === 'Other' ? 'Other features' : group.kind === 'Feat' ? 'Feats' : `${kindWord(group.kind, words)}: ${group.name}`}>
          <GroupHead group={group} campaignId={campaignId} onEdit={props.onEdit} />
          {group.items.map(({ feature, index }) => (
            <FeatureRow key={index} {...shared} feature={feature} index={index} group={group} pool={pools.find((p) => p.index === index && p.name === feature.name)}
              gift={gifts.find((g) => g.index === index)} pooledAbove={pooledAbove.includes(index)} />
          ))}
        </RowGroup>
      ))}
      {groups.length === 0 && orphans.length === 0 && (
        <RowGroup as="div" title="Features"><p className="hint text-sm text-ink-muted">None recorded.</p></RowGroup>
      )}
      {picked && choices && (picking?.option
        ? <LearnPicker choice={picked} option={picking.option} campaignId={campaignId} change={choices.change} onClose={() => setPicking(null)} />
        : <ChoicePicker choice={picked} change={choices.change} campaignId={campaignId} onClose={() => setPicking(null)} />)}
    </>
  );
};

export default Features;
