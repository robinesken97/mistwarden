// Added for Mistwarden on 2026-12-23.
/**
 * The Effects tab (5d S5a): Concentration, Wild Shape, what helps and what stands against the creature. Look: bogen-final and
 * bogen-zustaende; what the buttons do is the old view's (F/ActiveEffects, LivePanels), through `live` and the table's socket.
 */

import { type FC, type ReactNode } from 'react';
import { Heart, Hourglass, PawPrint, Star } from 'lucide-react';
import type { TabProps } from '../types';
import SheetRow, { SheetRowButton, type SheetDetails } from '../SheetRow';
import { AddCondition, AddEffect } from './AddRows';
import { concentrationLeft, conditionRows, dispelOptions, effectSummary, splitEffects, type Summary } from './model';
import { useEffectActions } from './useEffectActions';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Button from '@/components/ui/Button';
import StateIcon from '@/components/ui/StateIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import Markdown from '@/components/common/Markdown';
import { SpellSymbols } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { classSymbol, spellSymbol, type SpellSymbolSpec } from '@/utils/libraryRowContent';
import type { EffectView } from '@/types/effects';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { heldGrantedDice } from '@/utils/featureBlocks';
import { marksTarget } from '@/utils/castEffect';
import { effectLeft } from '@/utils/effectView';
import { effectUntil, levelName } from '@/utils/sheetMechanics';
import { fifthEditionPreparedMax, exhaustionEffects, exhaustionLevel, MAX_EXHAUSTION_LEVEL } from '@/utils/rules/fifthEdition';
import { effectRingKind, type RingKind } from '@/utils/spellKinds';
import { conditionState, effectState } from '@/utils/tokenStates';
import '@/styles/note-markdown.css';

const SOURCE = 'SRD 5.1';
// The sketch's small ghost select at a row's end (bogen-final .lvl).
const LEVEL = '-mr-1 w-auto gap-1.5! pl-2! pr-1! text-sm text-ink-secondary [&>svg]:size-3.5 [&>svg]:text-ink-secondary';
const INSPIRATION_WORD = { advantage: 'Advantage', reroll: 'Reroll', both: 'Advantage or reroll' } as const;

/** The spell's own glyph (pages/dev/sheet/ring.tsx draws the sample rows the same way). */
function SpellGlyph({ spec: { icon: Icon, src, damage } }: { spec: SpellSymbolSpec }) {
  if (Icon) return <Icon aria-hidden="true" />;
  if (damage) return <DamageTypeIcon type={damage} size={20} />;
  return src ? <span aria-hidden="true" className="size-5 bg-current" style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain' }} /> : null;
}

// A symbol in the second line: on the words' line, so it never moves their baseline.
// shortcut: an opened first row keeps 16 px under its group head; this belongs in SheetRow, closed to this package.
const GROUP = '[&>.group-head+[data-row-item].bg-fill-on]:mt-4';
const IN_LINE = 'mr-1 inline size-4.5 align-[-0.28rem] [stroke-width:1.6]';

const summaryParts = (summary: Summary[]): ReactNode[] => summary.map(({ heart, text, dice }) => (dice
  ? <DiceTerm key={dice} groups={[{ expression: dice }]} tap />
  : <span key={text}>{heart && <Heart aria-hidden="true" className={IN_LINE} />}{text}</span>));

const EffectsTab: FC<TabProps> = ({ data, mods, core, live, openRow, props }) => {
  const characterId = props.character.id;
  const points = !!props.inspirationAsPoints;
  const views = [...mods.applied, ...mods.heldBack];
  const spellName = data.concentration?.spell;
  const { own, helping, against } = splitEffects(views, characterId, !!spellName);
  const spells = data.spellcasting?.spells ?? [];
  const prepares = fifthEditionPreparedMax(data, props.rollRules?.edition).prepares;
  const dispel = dispelOptions(data.spellcasting, prepares, live?.slotsOnCast, characterId || undefined);
  const actions = useEffectActions(characterId, dispel);

  /** What opens a row: the key, and whether it is open. */
  const opening = (key: string, details: SheetDetails | undefined) => ({ details, open: openRow.key === key, onToggle: details ? () => openRow.toggle(key) : undefined });
  const spellDetails = (name: string, facts: SheetDetails['facts']): SheetDetails | undefined => {
    const spell = spells.find((s) => s.name?.toLowerCase() === name.toLowerCase());
    // shortcut: a library spell's text is not read here, only what the sheet holds; read it where the Spells tab does, if it is missed.
    return spell?.description ? { facts, text: spell.description, source: SOURCE } : undefined;
  };
  const trailing = (label: string, onClick: () => void, pending = false) => <SheetRowButton loading={pending} onClick={onClick}>{label}</SheetRowButton>;

  const effectRow = (symbolOf: (name: string) => SpellSymbolSpec, { view, ring }: { view: EffectView; ring: RingKind }) => {
    const { effect } = view;
    const key = `effect:${view.id}`;
    const marked = effect.markTargetId ? actions.nameOf(effect.markTargetId) : undefined;
    const fromName = [view.sourceCharacterId, view.sourceTokenId].filter((id) => id && id !== characterId).map((id) => actions.nameOf(id!)).find(Boolean)
      ?? (effect.source.name !== effect.name ? effect.source.name : undefined);
    const left = view.remainingRounds !== null ? `${view.remainingRounds} ${view.remainingRounds === 1 ? 'round' : 'rounds'}` : effectLeft(view);
    const summary = effectSummary(effect);
    const parts = view.pending ? [`Waiting for the ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`]
      : marked ? [marked]
        // "Until ended" says nothing beside a fact of what it does; a clock that runs is always said.
        : [...summaryParts(summary), fromName ? `from ${fromName}` : (view.remainingRounds !== null || !summary.length) && left].filter(Boolean);
    const connected = actions.connected;
    const move = connected && marksTarget(effect) && view.canEnd && !view.pending;
    const canDispel = connected && dispel.can(view);
    const endLabel = view.pending ? 'Decline' : ring === 'harms' ? 'Remove' : 'End';
    const dispelButton = (block: boolean) => (
      <Button type="button" variant="soft" size="sm" className={block ? undefined : 'w-18 px-0! text-sm'} disabled={!!dispel.whyNot} loading={actions.pending('dispel', view.id)}
        aria-label={`Dispel Magic: ${effect.name}`}
        onClick={() => { if (openRow.key !== key) openRow.toggle(key); actions.startDispel(view); }}>
        Dispel
      </Button>
    );
    const picker = actions.dispelling?.id === view.id && (
      <div role="group" aria-label={`Dispel Magic on ${effect.name}`} className="flex flex-col gap-3">
        <ChoiceSegments label="Spell slot" hideLabel value={actions.dispelling.level} onChange={(level) => actions.setDispelling({ id: view.id, level })}
          options={dispel.levels.map(({ level }) => [String(level), levelName(level).replace(' level', '')])} />
        <Hint>{`Pick the spell slot. Left: ${dispel.levels.map(({ level, left: n }) => `${n} of ${levelName(level)}`).join(', ')}.`}</Hint>
        <div className="flex gap-2">
          <Button type="button" variant="soft-accent" loading={actions.pending('dispel', view.id)} onClick={() => actions.sendDispel(view, Number(actions.dispelling!.level), false)}>Dispel</Button>
          <Button type="button" variant="soft" onClick={() => actions.setDispelling(null)}>Cancel</Button>
        </div>
      </div>
    );
    const problem = actions.problem?.id === view.id ? actions.problem.text : null;
    const extra = (
      <>
        {view.canAccept && view.canEnd && <Button type="button" variant="soft" size="sm" loading={actions.pending('end', view.id)} onClick={() => actions.end(view)}>{endLabel}</Button>}
        {move && (
          <div className="flex flex-col gap-2">
            <Hint>Move puts the mark on the creature selected on the map, as a bonus action, when the marked one drops to 0 HP.</Hint>
            <Button type="button" variant="soft" size="sm" className="self-start" disabled={!actions.target} loading={actions.pending('move', view.id)}
              aria-label={actions.target ? `Move ${effect.name} to ${actions.target.name}` : `Move ${effect.name}: select the new target on the map`}
              onClick={() => actions.moveMark(view)}>
              Move
            </Button>
          </div>
        )}
        {canDispel && view.canEnd && <div className="self-start">{dispelButton(true)}</div>}
        {canDispel && dispel.whyNot && <Hint>{dispel.whyNot}</Hint>}
        {picker}
        {problem && <p role="status" className="text-sm text-ink-muted">{problem}</p>}
      </>
    );
    const hasExtra = (view.canAccept && view.canEnd) || move || canDispel || !!problem;
    const facts = [{ label: 'Duration', value: left }, ...(fromName ? [{ label: 'From', value: fromName }] : [])].filter((f) => f.value);
    const own = effect.source.kind === 'spell' ? spellDetails(effect.source.name, facts) : undefined;
    const details = hasExtra ? { ...own, facts: own?.facts ?? facts, actions: <div className="flex flex-col gap-3">{extra}</div> } : own;
    const action = !connected ? undefined
      : view.canAccept ? trailing('Accept', () => actions.accept(view), actions.pending('accept', view.id))
        : view.canEnd ? trailing(endLabel, () => actions.end(view), actions.pending('end', view.id))
          : canDispel ? dispelButton(false) : undefined;
    return (
      <SheetRow key={view.id} tone={ring} title={effect.name} parts={parts} trailing={action}
        symbol={effect.source.kind === 'spell' ? <SpellGlyph spec={symbolOf(effect.source.name)} /> : <StateIcon name={effectState(view).icon} />}
        {...opening(key, details)} />
    );
  };

  const hand = (data.activeEffects ?? []).map((effect) => {
    const state = effectState({ effect: { name: effect.name, source: { kind: 'feature', name: effect.name }, modifiers: [] } });
    return { effect, state, ring: effectRingKind({ kind: 'feature', name: effect.name }, state) };
  });
  const handRow = ({ effect, state, ring }: (typeof hand)[number]) => (
    <SheetRow key={effect.id} tone={ring} title={effect.name} symbol={<StateIcon name={state.icon} />}
      parts={[effectUntil(effect), effect.source].filter(Boolean)}
      trailing={live ? trailing(ring === 'harms' ? 'Remove' : 'End', () => live.endEffect(effect.id)) : undefined} />
  );
  const handHelping = hand.filter((h) => h.ring !== 'harms');
  const handAgainst = hand.filter((h) => h.ring === 'harms');

  const conditions = conditionRows(mods.conditions, data.conditions ?? []);
  const level = exhaustionLevel(data.exhaustionLevel);
  const showExhaustion = !!live || level > 0;

  const count = inspirationCount(data.inspiration);
  const shownCount = points ? count : Math.min(1, count);
  const word = INSPIRATION_WORD[props.inspirationEffect ?? 'advantage'];
  const gm = props.onAdjustInspiration;
  const inspiration = shownCount > 0 && (
    <SheetRow tone="helps" title="Inspiration" symbol={<Star aria-hidden="true" />}
      parts={gm ? [word, 'from you'] : points ? [`${shownCount} ${shownCount === 1 ? 'point' : 'points'}`, word] : [word]}
      trailing={gm ? (points
        ? (
          <Select aria-label="Inspiration points" className="w-auto" value={String(shownCount)} display={`${shownCount} ${shownCount === 1 ? 'point' : 'points'}`}
            onChange={(e) => gm(Number(e.target.value) - shownCount)}>
            {Array.from({ length: Math.min(INSPIRATION_MAX, Math.max(3, shownCount)) + 1 }, (_, n) => <option key={n} value={n}>{`${n} ${n === 1 ? 'point' : 'points'}`}</option>)}
          </Select>
        )
        : trailing('Take', () => gm(-1)))
        : props.onUseInspiration ? trailing('Use', props.onUseInspiration) : undefined} />
  );
  // shortcut: a held die has no Use of its own, the server adds it only to a roll of the right kind (the roll's die menu).
  const dice = heldGrantedDice(core.stored).map((held) => (
    <SheetRow key={held.index} tone="helps" title={held.featureName} symbol={<SpellGlyph spec={classSymbol({ name: /^bardic/i.test(held.featureName) ? 'Bard' : '' })} />}
      parts={[<DiceTerm key="die" groups={[{ expression: `1d${held.die}` }]} tap />, `from ${held.from}`]} />
  ));

  const helpingCount = helping.length + handHelping.length + dice.length + (inspiration ? 1 : 0);
  const againstCount = against.length + handAgainst.length + conditions.length + (level > 0 ? 1 : 0);
  const form = core.held;
  const revert = props.form?.onRevert ?? props.onRevertForm;

  if (!spellName && !form && !live && helpingCount === 0 && againstCount === 0 && !showExhaustion) return <Hint>No effects.</Hint>;

  return (
    <SpellSymbols campaignId={props.character.campaignId ?? null} data={data}>
      {(sheetSymbol) => {
        // A spell from someone else is not on the sheet: its symbol by name.
        const symbolOf = (name: string): SpellSymbolSpec => sheetSymbol(name) ?? spellSymbol({ name });
        return (
        <>
          {spellName && (() => {
            const self = own[0];
            const ring = effectRingKind({ kind: 'spell', name: spellName }, self ? effectState(self) : { name: spellName, kind: 'neutral' });
            const left = concentrationLeft(own, data.concentration?.duration);
            const added = self ? effectSummary(self.effect).filter((s) => s.dice) : [];
            return (
              <RowGroup as="div" className={GROUP}>
                <BlockHeader tone="sub" size={16} icon={<StateIcon name={conditionState('Concentrating').icon} size={18} />}>Concentration</BlockHeader>
                <SheetRow tone={ring} title={spellName} symbol={<SpellGlyph spec={symbolOf(spellName)} />}
                  parts={[left && <span key="left"><Hourglass aria-hidden="true" className={IN_LINE} />{left}</span>, ...summaryParts(added)].filter(Boolean)}
                  trailing={live ? trailing('End', () => live.endConcentration()) : undefined}
                  {...opening('concentration', spellDetails(spellName, left ? [{ label: 'Duration', value: left }] : []))} />
              </RowGroup>
            );
          })()}
          {form && (
            <RowGroup as="div" className={GROUP}>
              <BlockHeader tone="sub" size={16} icon={PawPrint}>{form.source?.name ?? 'Wild Shape'}</BlockHeader>
              <SheetRow title={form.name} symbol={<PawPrint aria-hidden="true" />}
                parts={[`Your HP ${core.stored.hp?.current ?? 0} / ${core.stored.hp?.maximum ?? 0}`, props.form?.timeLeft].filter(Boolean)}
                trailing={revert ? trailing('Revert', revert) : undefined} />
            </RowGroup>
          )}
          {(helpingCount > 0 || live) && (
            <RowGroup as="div" className={GROUP}>
              <BlockHeader tone="sub" size={16} count={helpingCount}>Helping you</BlockHeader>
              {inspiration}
              {helping.map((row) => effectRow(symbolOf, row))}
              {handHelping.map(handRow)}
              {dice}
              {live && <AddEffect onAdd={live.addEffect} />}
            </RowGroup>
          )}
          {(againstCount > 0 || showExhaustion) && (
            <RowGroup as="div" className={GROUP}>
              <BlockHeader tone="sub" size={16} count={againstCount}>Against you</BlockHeader>
              {against.map((row) => effectRow(symbolOf, row))}
              {handAgainst.map(handRow)}
              {conditions.map((condition) => (
                <SheetRow key={condition.name} tone={condition.ring} title={condition.name} symbol={<StateIcon name={conditionState(condition.name).icon} />}
                  parts={[condition.summary, !condition.removable && !(core.down && condition.name === 'Unconscious') && 'From your token'].filter(Boolean)}
                  trailing={live && condition.removable ? trailing('Remove', () => live.toggleCondition(condition.name)) : undefined}
                  {...opening(`cond:${condition.name}`, condition.text ? { actions: <div className="prose-notes text-ink-secondary! leading-5!"><Markdown>{condition.text}</Markdown></div>, source: SOURCE } : undefined)} />
              ))}
              {showExhaustion && (
                <SheetRow tone={level > 0 ? 'harms' : undefined} title="Exhaustion" symbol={<StateIcon name={conditionState('Exhaustion').icon} />}
                  parts={level > 0 ? exhaustionEffects(level) : ['None']}
                  trailing={live ? (
                    <Select aria-label="Exhaustion level" className={LEVEL} value={String(level)} display={`Level ${level}`}
                      onChange={(e) => live.changeExhaustion(Number(e.target.value) - level)}>
                      {Array.from({ length: MAX_EXHAUSTION_LEVEL + 1 }, (_, n) => <option key={n} value={n}>{`Level ${n}`}</option>)}
                    </Select>
                  ) : <span className="text-sm text-ink-muted">{`Level ${level}`}</span>} />
              )}
              {live && <AddCondition held={data.conditions ?? []} onToggle={live.toggleCondition} />}
            </RowGroup>
          )}
        </>
        );
      }}
    </SpellSymbols>
  );
};

export default EffectsTab;
