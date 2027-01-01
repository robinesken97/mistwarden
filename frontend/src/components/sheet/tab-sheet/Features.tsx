// Added for Mistwarden on 2026-12-23.
/** The Sheet tab's Features group (5d S2): one group per origin, rows that open, "Use" and the pools' and choices' controls. */

import { useOriginWords } from '@/hooks/useOriginWords';
import Unfold from '@/components/ui/Unfold';
import { useLayoutEffect, useRef, useState, type FC, type ReactElement, type ReactNode } from 'react';
import { Feather, FlameKindling, Moon } from 'lucide-react';
import Button from '@/components/ui/Button';
import { BlockHeader } from '@/components/ui/Block';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { RowGroup } from '@/components/ui/Row';
import RuleText from '@/components/ui/RuleText';
import { choiceDisc, optionIcon, OriginGlyph, SymbolGlyph } from '@/components/campaign/OptionIcon';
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
import { useLibraryReadable } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { useCharacterChoices, type SheetChoices } from '@/hooks/useCharacterChoices';
import { useFeatureOriginsQuery } from '@/hooks/useFeatureMappings';
import { collectSheetFeatures, usesNotBegun, type FeatureEntry } from '@/utils/featureEntries';
import { kindWord, groupFeatures, originNames, type FeatureGroup } from '@/utils/featureGroups';
import { grantOptions, sheetPools, type GrantOption, type PoolView } from '@/utils/featureBlocks';
import { foretoldRolls } from '@/utils/foretold';
import { classPicture, smiteIcon } from '@/utils/libraryRowContent';
import type { DiscSymbol } from '@/utils/optionIcons';
import { parseFeaturePointer } from '@/utils/levelUp';
import { mappingName } from '@/utils/rules/effects';
import { INCAPACITATED } from '@/utils/rules/effects/states';
import { diedOfExhaustion } from '@/utils/rules/hitPoints';
import { hasMarkdown } from '@/utils/plainText';
import { attacksPerActionOf } from '@/utils/rules/effects/attacks';
import { conditionImmunities } from '@/utils/rules/effects/res';
import { featureNotes } from '@/utils/rules/effects/evaluate';
import SheetRow, { SheetRowButton } from '../SheetRow';
import { useFeatureAim, type FeatureAim } from '../target/useFeatureAim';
import type { TabProps } from '../types';
import { featureUse, paidUses, useFeatureTable, type FeatureTable } from './FeatureUse';
import { featureHealOf } from '@/utils/rules/effects/heal';
import { featureCount, featureHelps, RECHARGE_WORDS } from './rest/model';
import '@/styles/note-markdown.css';

const HEAD_SYMBOL = { Class: 'class', Subclass: 'class', Species: 'species', Background: 'background', Feat: 'feat' } as const;

/** The glyph of an origin, or of a row's own symbol, for the ring, the head and a dialog's title tile. */
function glyphOf(group: FeatureGroup, name?: string, own?: DiscSymbol): ReactElement {
  const Icon = own?.icon ?? (name ? smiteIcon(name) : undefined);
  if (Icon) return <Icon className="size-5" strokeWidth={1.8} />;
  if (own?.damage) return <DamageTypeIcon type={own.damage} size={20} />;
  if (own?.src) return <SymbolGlyph src={own.src} />;
  const picture = group.kind === 'Class' || group.kind === 'Subclass' ? classPicture({ name: group.kind === 'Class' ? group.name : group.ofClass ?? '' }) : undefined;
  if (picture) return <SymbolGlyph src={picture} />;
  const Glyph = group.kind === 'Other' ? Feather : optionIcon(HEAD_SYMBOL[group.kind], group.name);
  return <Glyph className="size-5" strokeWidth={1.8} />;
}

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

function FeatureRow({ feature, index, group, pool, gift, pooledAbove, campaignId, foretoldValues, foretold, onSetUses, poolActions, onHealByHand, choices, spellcasting, openRow, onChoose, rules, data, table, views, place, aim }: RowProps) {
  const [dialog, setDialog] = useState<'give' | 'shape' | null>(null);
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
  const unable = typeof data.hp?.current === 'number' && data.hp.current <= 0 ? 'At 0 hit points' : diedOfExhaustion(data.exhaustionLevel) ? 'Dead'
    : data.conditions?.find((c) => INCAPACITATED.includes(c.toLowerCase()));
  const noShape = shape?.held ? 'In a form' : shape && (unable ?? (!shape.unlimited && spentOut ? 'No uses left' : undefined));
  const aimed = onSetUses ? aim(feature, index, glyph) : null;
  let control: { node: ReactNode; part?: string } | undefined;
  // Real dice (only then does the sheet give `onHealByHand`): a heal with dice of one's own is typed in, at a table or not.
  const ownHeal = onHealByHand ? featureHealOf(data, feature) : undefined;
  if (ownHeal?.dice && ownHeal.to === 'self') {
    const off = !ownHeal.cost && spentOut;
    control = { node: <SheetRowButton disabled={off} aria-label={`Use ${feature.name}`} onClick={() => onHealByHand!(index, glyph)}>Use</SheetRowButton>, part: off ? 'No uses left' : undefined };
  } else if (points && poolActions && isSorcery(feature.name)) {
    control = { node: <span className="block w-18"><SlotMenu view={points} spellcasting={spellcasting} actions={poolActions} /></span> };
  } else if (choice) {
    const word = choice.open > 0 ? 'Choose' : 'Change';
    control = { node: <SheetRowButton aria-label={`${word} ${choice.name}`} onClick={() => onChoose(choice.feature)}>{word}</SheetRowButton>, part: `${choice.picked.length} of ${choice.count} chosen` };
  } else if (learning) {
    const word = learning.learn.open > 0 ? 'Choose' : 'Change';
    control = { node: <SheetRowButton aria-label={`${word} ${learning.name}`} onClick={() => onChoose(learning.choice.feature, learning.option)}>{word}</SheetRowButton>, part: `${learning.learn.spells.length} of ${learning.learn.count} chosen` };
  } else if (give) {
    control = { node: <SheetRowButton disabled={spentOut} aria-label={`Give ${feature.name}`} onClick={() => setDialog('give')}>Give</SheetRowButton>, part: spentOut ? 'No uses left' : undefined };
  } else if (shape) {
    control = { node: <SheetRowButton disabled={!!noShape || shape.busy} aria-label={`Use ${feature.name}`} onClick={() => setDialog('shape')}>Use</SheetRowButton>, part: noShape };
  } else if (aimed) {
    const off = !aimed.atWill && spentOut;
    control = { node: <SheetRowButton disabled={off} aria-label={`Use ${feature.name}`} onClick={() => aimed.start(spend ?? null)}>Use</SheetRowButton>, part: off ? 'No uses left' : undefined };
  } else if (table && onSetUses) {
    control = featureUse({ table, place, views, sheet: data, index, feature, icon: glyphOf(group), onSetUses });
  }
  if (!control && amount && poolActions) {
    control = { node: <SheetRowButton aria-label={`Use ${feature.name}`} onClick={() => { if (openRow.key !== key) openRow.toggle(key); }}>Use</SheetRowButton> };
  }
  const trailing = control?.node ?? (spend && <SheetRowButton disabled={count.left <= 0} aria-label={`Use ${feature.name}`} onClick={spend}>Use</SheetRowButton>);

  const recharge = points?.recharge ?? feature.uses?.recharge;
  const level = feature.origin?.level;
  const facts = [
    ...(level ? [{ icon: glyphOf(group), label: 'Level', value: level }] : []),
    ...(recharge && recharge !== 'none' ? [{ icon: recharge === 'short' ? <FlameKindling aria-hidden="true" /> : <Moon aria-hidden="true" />, label: 'Recharge', value: RECHARGE_WORDS[recharge] }] : []),
  ];
  const description = feature.description && (pointer
    ? <PointerText campaignId={campaignId} library={pointer.library} owner={pointer.owner} feature={feature.name} sentence={feature.description} />
    : feature.uses || feature.foretold || hasMarkdown(feature.description) ? <div className="prose-notes"><Markdown terms>{feature.description}</Markdown></div> : <p className="whitespace-pre-wrap"><RuleText text={feature.description} /></p>);
  const spentSome = count.left < count.max;
  // Where the row's control is something else, spending stays here; giving one back always does.
  const spendHere = control && spend;
  const fromHere = table && onSetUses ? paidUses({ table, place, views, sheet: data, index, feature, icon: glyphOf(group), onSetUses }) : [];
  const buttons = (fromHere.length > 0 || spendHere || (giveBack && spentSome)) && (
    <div className="flex flex-wrap gap-2">
      {fromHere}
      {spendHere && <Button type="button" variant="soft" disabled={count.left <= 0} onClick={spendHere}>Use one</Button>}
      {giveBack && spentSome && <Button type="button" variant="soft" onClick={giveBack}>Give one back</Button>}
    </div>
  );
  const body = description || buttons || (amount && poolActions) || feature.foretold ? (
    <div className="flex flex-col gap-3">
      {description}
      {amount && points && poolActions && <PoolAmount view={points} actions={poolActions} />}
      {buttons}
      {feature.foretold && <ForetoldRolls name={feature.name} values={foretoldValues} actions={foretold} />}
    </div>
  ) : undefined;
  const details = body || facts.length ? { facts, actions: body, source: pointer ? pointer.library[0].toUpperCase() + pointer.library.slice(1) : undefined } : undefined;
  const parts = [...rules(feature.name), count.text, count.recharge, control?.part].filter((part): part is string => !!part);
  return (
    <>
      <SheetRow symbol={glyph} tone={featureHelps(feature) ? 'helps' : undefined} title={feature.name} parts={parts}
        trailing={trailing || undefined} details={details} open={openRow.key === key} onToggle={details ? () => openRow.toggle(key) : undefined} />
      {dialog === 'give' && give && <GiveDie campaignId={give.campaignId} selfId={give.selfId} name={feature.name} die={gift?.die} uses={feature.uses} icon={glyphOf(group)} onGive={(to) => give.send(index, feature.name, to)} onClose={() => setDialog(null)} />}
      {dialog === 'shape' && shape && <FormPicker title={feature.name} icon={glyphOf(group)} shape={shape} onClose={() => setDialog(null)} />}
    </>
  );
}

/**
 * A head in a column of the wide page keeps one line: its rules shrink first, then the chip's kind word goes (index.css,
 * `data-short`). Measured after every render, and when the column's width changes.
 */
function useOneLineHead() {
  const title = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const head = title.current?.closest<HTMLElement>('[data-sheet-wide] .group-head');
    if (!head) return;
    const measure = () => {
      head.removeAttribute('data-short');
      const word = head.querySelector('.group-word')!;
      const [name, end] = [word.firstElementChild, word.lastElementChild] as [HTMLElement, HTMLElement];
      // A hidden tab has no heights: it is measured when it shows, its width then changing.
      if (name !== end && name.offsetHeight > 0 && end.offsetTop >= name.offsetTop + name.offsetHeight) head.setAttribute('data-short', '');
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    // The frame's callback: a height changed inside the observer's own would be reported as a loop.
    const watch = new ResizeObserver(() => requestAnimationFrame(measure));
    watch.observe(head);
    return () => watch.disconnect();
  });
  return title;
}

/** An origin's head: symbol, name, a class's level, and the library chip that opens its description where this sheet can read it. */
function GroupHead({ group, campaignId }: { group: FeatureGroup; campaignId: string | null }) {
  const words = useOriginWords();
  const [open, setOpen] = useState(false);
  const readable = useLibraryReadable(campaignId);
  const origin = useOriginSymbol(campaignId);
  const chip = !!group.library && group.kind !== 'Feat' && readable;
  const panel = `origin-${group.key}`;
  const head = useOneLineHead();
  // The symbol inline before the word, cut to its ink as the sketch draws it; a subclass shows its class's.
  const title = group.kind === 'Other' ? group.name : (
    <OriginGlyph kind={group.kind === 'Subclass' ? 'class' : HEAD_SYMBOL[group.kind]} name={group.kind === 'Subclass' ? group.ofClass ?? '' : group.name} symbol={group.kind === 'Species' ? origin('species', group.name) : undefined}>{group.name}</OriginGlyph>
  );
  return (
    <>
      <BlockHeader ref={head} tone="sub" size={16} count={group.level ? `Level ${group.level}` : undefined}
        end={chip ? <OriginLink campaignId={campaignId} library={group.library!} owner={group.name} kind={kindWord(group.kind, words)} open={open} onToggle={() => setOpen(!open)} panelId={panel} />
          : group.kind === 'Other' ? 'Typed by hand' : group.kind === 'Feat' ? 'Feat' : undefined}>
        {title}
      </BlockHeader>
      {chip && <Unfold open={open} data-under-head=""><div id={panel} className="mb-3 pt-3 text-sm leading-5 text-ink"><PointerText campaignId={campaignId} library={group.library!} owner={group.name} sentence={`See ${group.name} in the ${group.library}.`} /></div></Unfold>}
    </>
  );
}

const Features: FC<TabProps> = ({ data, core, live, openRow, props }) => {
  const words = useOriginWords();
  const { character, onSetFeatureUses, onChoicesChanged, foretold } = props;
  const campaignId = character.campaignId ?? null;
  const features = collectSheetFeatures(data);
  const origins = originNames(data);
  const library = useFeatureOriginsQuery(origins, campaignId, origins.classes.length > 0 || !!origins.race || !!origins.background).data;
  const choices = useCharacterChoices(character.id, character.updatedAt, onChoicesChanged);
  // The choice being picked from; with `option`, the spells that picked option lets the character pick.
  const [picking, setPicking] = useState<{ feature: string; option?: string } | null>(null);
  const picked = choices?.list.find((c) => c.feature === picking?.feature);
  const choose = (feature: string, option?: string) => setPicking({ feature, ...(option && { option }) });
  const groups = groupFeatures(data, features, library);
  // A choice with picks to make or made that no feature row carries: its own row, so it stays reachable.
  const orphans = (choices?.list ?? []).filter((c) => (c.open > 0 || c.picked.length > 0) && !groups.some((g) => g.items.some(({ feature }) => choiceOfFeature(choices!.list, feature) === c)));
  const pools = sheetPools(data);
  const attacks = attacksPerActionOf(core.mods.table, data);
  const immunities = conditionImmunities(core.mods.table);
  const gifts = grantOptions(data);
  const notes = featureNotes(data);
  const table = useFeatureTable(character.id, campaignId, !!onSetFeatureUses);
  const { place, aim } = useFeatureAim(props, core);
  // Font of Magic and Sorcery Points are one pool: the first of them counts and pays.
  const [, ...pooledAbove] = pools.filter((p) => isSorcery(p.name)).map((p) => p.index);
  const shared: Shared = {
    data, table, views: [...core.mods.applied, ...core.mods.heldBack], place, aim, campaignId, foretoldValues: foretoldRolls(data), openRow, onChoose: choose, spellcasting: data.spellcasting, choices,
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
          <GroupHead group={group} campaignId={campaignId} />
          {group.items.map(({ feature, index }) => (
            <FeatureRow key={index} {...shared} feature={feature} index={index} group={group} pool={pools.find((p) => p.index === index && p.name === feature.name)}
              gift={gifts.find((g) => g.index === index)} pooledAbove={pooledAbove.includes(index)} />
          ))}
        </RowGroup>
      ))}
      {groups.length === 0 && orphans.length === 0 && (
        <RowGroup as="div" title="Features"><p className="text-sm text-ink-muted">None recorded.</p></RowGroup>
      )}
      {picked && choices && (picking?.option
        ? <LearnPicker choice={picked} option={picking.option} campaignId={campaignId} change={choices.change} onClose={() => setPicking(null)} />
        : <ChoicePicker choice={picked} change={choices.change} campaignId={campaignId} onClose={() => setPicking(null)} />)}
    </>
  );
};

export default Features;
