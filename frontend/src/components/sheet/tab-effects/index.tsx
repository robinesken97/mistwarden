// Added for Mistwarden on 2026-12-23.
/**
 * The Effects tab (5d S5a): Concentration, Wild Shape, what helps and what stands against the creature. Look: bogen-final and
 * bogen-zustaende; what the buttons do is the old view's (F/ActiveEffects, LivePanels), through `live` and the table's socket.
 */

import { type FC, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Heart, Hourglass, PawPrint, Star } from 'lucide-react';
import type { TabProps } from '../types';
import SheetRow, { SheetRowButton, type SheetDetails } from '../SheetRow';
import { AddCondition, AddEffect } from './AddRows';
import { concentrationLeft, conditionRows, dispelOptions, effectSummary, exhaustionFacts, shownExhaustion, spellFact, splitEffects, type Summary } from './model';
import { useEffectActions } from './useEffectActions';
import { BlockHeader, Hint } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { Select } from '@/components/ui/Select';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Button from '@/components/ui/Button';
import StateIcon from '@/components/ui/StateIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import RuleText from '@/components/ui/RuleText';
import Markdown from '@/components/common/Markdown';
import { SpellSymbols, useLinkedSpells, type SpellLinkRow } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { classSymbol, spellSource, spellSymbol, type SpellSymbolSpec } from '@/utils/libraryRowContent';
import { api } from '@/services/api';
import type { EffectView } from '@/types/effects';
import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { inspirationCount, INSPIRATION_MAX } from '@/utils/inspiration';
import { conditionKey } from '@/utils/conditions';
import { heldGrantedDice } from '@/utils/featureBlocks';
import { marksTarget } from '@/utils/castEffect';
import { effectLeft } from '@/utils/effectView';
import { ABILITY_NAME, mayEscape, useEscape, useOwnToken } from '@/components/character/useEscape';
import DcPart from '@/components/ui/DcPart';
import { effectUntil, levelName } from '@/utils/sheetMechanics';
import { hpMaxBonus } from '@/utils/rules/effects';
import { effectiveMaxHitPoints } from '@/utils/rules/hitPoints';
import { fifthEditionPreparedMax, exhaustionEffects, exhaustionLevel, MAX_EXHAUSTION_LEVEL } from '@/utils/rules/fifthEdition';
import { effectRingKind, spellKey, SRD_SPELL_KINDS, type RingKind } from '@/utils/spellKinds';
import { conditionState, effectState } from '@/utils/tokenStates';
import '@/styles/note-markdown.css';

const SOURCE = 'SRD 5.1';
// The sketch's small ghost select at a row's end (bogen-final .lvl).
const LEVEL = '-mr-1 w-auto gap-1.5! pl-2! pr-1! text-sm text-ink-secondary [&>svg]:size-3.5 [&>svg]:text-ink-secondary [&>svg]:[stroke-width:1.6px] [&>svg>path]:[vector-effect:non-scaling-stroke]';
// A row without its button keeps the button's slot, so every row is as tall as its neighbours.
const EMPTY_SLOT = <span aria-hidden="true" className="h-11 w-18 shrink-0" />;
const INSPIRATION_WORD = { advantage: 'Advantage', reroll: 'Reroll', both: 'Advantage or reroll' } as const;

/** The spell's own glyph. */
function SpellGlyph({ spec: { icon: Icon, src, damage } }: { spec: SpellSymbolSpec }) {
  if (Icon) return <Icon aria-hidden="true" />;
  if (damage) return <DamageTypeIcon type={damage} size={20} />;
  return src ? <span aria-hidden="true" className="size-5 bg-current" style={{ maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain' }} /> : null;
}

// A symbol in the second line: on the words' line, so it never moves their baseline.
// The opened surface stands 12 px over the next row's ring, like a row: that ring is 14 into its row, an add row's 12.
const GROUP = '[&>.bg-fill-on:has(+[data-row-item]:not([data-add]))]:mb-[-0.125rem] [&>.bg-fill-on:has(+[data-add])]:mb-0';
const IN_LINE = 'mr-1 inline size-4.5 align-[-0.28rem] [stroke-width:1.6]';

const summaryParts = (summary: Summary[]): ReactNode[] => summary.map(({ heart, text, dice }) => (dice
  ? <DiceTerm key={dice} groups={[{ expression: dice }]} tap />
  : <span key={text}>{heart && <Heart aria-hidden="true" className={IN_LINE} />}{text}</span>));

/** Escape for one effect that holds the character: `say` is told what came of it, on the effect's row. */
function Escaping({ characterId, say, children }: { characterId: string; say: (view: EffectView, text: string) => void; children: (escape: ReturnType<typeof useEscape>) => ReactNode }) {
  return children(useEscape(useOwnToken(characterId), ({ text }, view) => say(view, text)));
}

const EffectsTab: FC<TabProps> = ({ data, mods, core, live, openRow, props }) => {
  const characterId = props.character.id;
  const points = !!props.inspirationAsPoints;
  const views = [...mods.applied, ...mods.heldBack];
  const spellName = data.concentration?.spell;
  const { self, helping, against } = splitEffects(views, characterId, spellName);
  const spells = data.spellcasting?.spells ?? [];
  const prepares = fifthEditionPreparedMax(data, props.rollRules?.edition).prepares;
  const dispel = dispelOptions(data.spellcasting, prepares, live?.slotsOnCast, characterId || undefined);
  const actions = useEffectActions(characterId, dispel);

  /** What opens a row: the key, and whether it is open. */
  const opening = (key: string, details: SheetDetails | undefined) => ({ details, open: openRow.key === key, onToggle: details ? () => openRow.toggle(key) : undefined });
  const campaignId = props.character.campaignId ?? null;
  const sheetSpell = (name: string) => spells.find((s) => s.name?.toLowerCase() === name.toLowerCase());
  // The spells behind the rows. The library is read for one the sheet links, or (by name) holds no text of: someone else's.
  const spellNames = [...new Set([spellName, ...views.flatMap((v) => (v.effect.source.kind === 'spell' ? [v.effect.source.name] : []))].flatMap((name) => (name ? [name] : [])))];
  const { linked } = useLinkedSpells(campaignId, spellNames.map((name): SpellLinkRow => {
    const spell = sheetSpell(name);
    const id = spell?.librarySpellId ?? (name === spellName ? data.concentration?.librarySpellId : undefined);
    return id ? { librarySpellId: id } : spell?.description ? {} : { byName: name };
  }));
  const linkedOf = (name: string) => linked[spellNames.indexOf(name)] ?? null;
  const openName = openRow.key === 'concentration' ? spellName
    : views.find((v) => `effect:${v.id}` === openRow.key && v.effect.source.kind === 'spell')?.effect.source.name;
  const openSpell = openName ? linkedOf(openName) : null;
  // Read once its row opens, as the Spells tab does.
  const full = useQuery({
    queryKey: ['campaign-spell', campaignId, openSpell?.id],
    queryFn: () => api.getCampaignSpell(campaignId, openSpell!.id),
    enabled: !!openSpell,
  });
  const spellDetails = (name: string, facts: SheetDetails['facts']): SheetDetails | undefined => {
    const library = linkedOf(name);
    const own = sheetSpell(name)?.description;
    if (!library) return own ? { facts, text: <RuleText text={own} />, source: SOURCE } : undefined;
    const read = name === openName ? full : undefined;
    const source = spellSource(library).label;
    return {
      facts,
      source: source === 'SRD' ? SOURCE : source,
      // In the actions slot: SheetRow's text slot is a paragraph, which Markdown's own cannot stand in.
      actions: (
        <div className="flex flex-col gap-3">
          {read?.isLoading && <p className="text-ink-muted">Loading description...</p>}
          {read?.data?.description && <div className="prose-notes text-sm leading-5 text-ink-secondary! [&_p]:my-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0 last:[text-box:trim-end_cap_alphabetic]"><Markdown terms>{read.data.description}</Markdown></div>}
          {own && <p className="whitespace-pre-wrap"><RuleText text={own} /></p>}
          {read?.data?.description === null && <p className="text-ink-muted">{campaignId ? 'Description available to the DM.' : 'Description available to an administrator.'}</p>}
        </div>
      ),
    };
  };
  const trailing = (label: string, name: string, onClick: () => void, pending = false) => (
    <SheetRowButton loading={pending} aria-label={`${label} ${name}`} onClick={onClick}>{label}</SheetRowButton>
  );
  /** Moving a mark (Hunter's Mark, Hex), in the opened row of the effect that holds it. */
  const movable = (view: EffectView) => actions.connected && marksTarget(view.effect) && view.canEnd && !view.pending;
  const moveBlock = (view: EffectView) => (
    <div className="flex flex-col gap-2">
      <Hint>Move puts the mark on the creature selected on the map, as a bonus action, when the marked one drops to 0 HP.</Hint>
      <Button type="button" variant="soft" size="sm" className="self-start" disabled={!actions.target} loading={actions.pending('move', view.id)}
        aria-label={actions.target ? `Move ${view.effect.name} to ${actions.target.name}` : `Move ${view.effect.name}: select the new target on the map`}
        onClick={() => actions.moveMark(view)}>
        Move
      </Button>
    </div>
  );
  const problemLine = (view: EffectView) => actions.problem?.id === view.id && <p role="status" className="text-sm text-ink-muted">{actions.problem.text}</p>;
  // Where the view offers buttons at all, a row without one keeps the slot.
  const idle = live || actions.connected ? EMPTY_SLOT : undefined;

  type EffectItem = { view: EffectView; ring: RingKind };
  // What Escape asks for (who is signed in, their token) is asked only where an effect offers it.
  const effectRow = (symbolOf: (name: string) => SpellSymbolSpec, item: EffectItem) => (actions.connected && mayEscape(item.view)
    ? <Escaping key={item.view.id} characterId={characterId} say={actions.say}>{(escape) => rowOf(symbolOf, item, escape)}</Escaping>
    : rowOf(symbolOf, item));
  const rowOf = (symbolOf: (name: string) => SpellSymbolSpec, { view, ring }: EffectItem, escape?: ReturnType<typeof useEscape>) => {
    const { effect } = view;
    const key = `effect:${view.id}`;
    // Open, the facts below say from whom and how long.
    const open = openRow.key === key;
    const marked = effect.markTargetId ? actions.nameOf(effect.markTargetId) : undefined;
    const fromName = [view.sourceCharacterId, view.sourceTokenId].filter((id) => id && id !== characterId).map((id) => actions.nameOf(id!)).find(Boolean)
      ?? (effect.source.name !== effect.name ? effect.source.name : undefined);
    const rounds = view.remainingRounds !== null ? `${view.remainingRounds} ${view.remainingRounds === 1 ? 'round' : 'rounds'}` : undefined;
    const left = rounds ?? effectLeft(view);
    const said = marked ? [marked] : [...summaryParts(effectSummary(effect)), ...(fromName && !open ? [`from ${fromName}`] : [])];
    // The clock is always in sight; only "until ended" says nothing beside another fact.
    const clock = open ? undefined : marked ? rounds : (left !== effectUntil({ until: 'manual' }) || !said.length) && left;
    const free = escape?.can(view) ? escape : undefined;
    // What frees from it comes first: the DC, with its ability where only that one does.
    const dc = effect.escape && <DcPart key="escape" dc={effect.escape.dc} ability={effect.escape.ability && ABILITY_NAME[effect.escape.ability]} />;
    const parts = view.pending ? [`Waiting for the ${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}`] : [dc, ...said, clock].filter(Boolean);
    const connected = actions.connected;
    const move = movable(view);
    const canDispel = connected && dispel.can(view);
    const endLabel = view.pending ? 'Decline' : ring === 'harms' ? 'Remove' : 'End';
    const dispelButton = (block: boolean) => (
      <Button type="button" variant="soft" size="sm" className={block ? undefined : 'w-18 px-0! text-sm'} disabled={!!dispel.whyNot} loading={actions.pending('dispel', view.id)}
        aria-label={`Dispel Magic: ${effect.name}`}
        onClick={() => { if (!open) openRow.toggle(key); actions.startDispel(view); }}>
        Dispel
      </Button>
    );
    const picker = actions.dispelling?.id === view.id && (
      <div role="group" aria-label={`Dispel Magic on ${effect.name}`} className="flex flex-col gap-3">
        <ChoiceSegments label="Spell slot" hideLabel value={actions.dispelling.level} onChange={(level) => actions.setDispelling({ id: view.id, level })}
          options={dispel.levels.map(({ level }) => [String(level), levelName(level).replace(' level', '')])} />
        <Hint>{`Pick the spell slot. Left: ${dispel.levels.map(({ level, left: n }) => `${n} of ${levelName(level)}`).join(', ')}.`}</Hint>
        <div className="mt-1 flex gap-2 [&>button]:flex-1">
          <Button type="button" variant="soft" onClick={() => actions.setDispelling(null)}>Cancel</Button>
          <Button type="button" variant="soft-accent" loading={actions.pending('dispel', view.id)} onClick={() => actions.sendDispel(view, Number(actions.dispelling!.level), false)}>Dispel</Button>
        </div>
      </div>
    );
    const extra = (
      <>
        {(view.canAccept || free) && view.canEnd && <Button type="button" variant="soft" size="sm" loading={actions.pending('end', view.id)} aria-label={`${endLabel} ${effect.name}`} onClick={() => actions.end(view)}>{endLabel}</Button>}
        {move && moveBlock(view)}
        {canDispel && view.canEnd && !picker && <div className="self-start">{dispelButton(true)}</div>}
        {canDispel && dispel.whyNot && <Hint>{dispel.whyNot}</Hint>}
        {picker}
        {problemLine(view)}
      </>
    );
    const hasExtra = ((view.canAccept || free) && view.canEnd) || move || canDispel || actions.problem?.id === view.id;
    const facts = [{ label: 'Duration', value: left }, ...(fromName ? [{ label: 'From', value: fromName }] : [])].filter((f) => f.value);
    const own = effect.source.kind === 'spell' ? spellDetails(effect.source.name, facts) : undefined;
    const details = hasExtra ? { ...own, facts: own?.facts ?? facts, actions: <div className="flex flex-col gap-3">{own?.actions}{extra}</div> } : own;
    const action = !connected ? idle
      : view.canAccept ? trailing('Accept', effect.name, () => actions.accept(view), actions.pending('accept', view.id))
        : free ? trailing('Escape', effect.name, () => { if (!open) openRow.toggle(key); free.escape(view); }, free.pending)
        : view.canEnd ? trailing(endLabel, effect.name, () => actions.end(view), actions.pending('end', view.id))
          : canDispel && !(open && picker) ? dispelButton(false) : idle;
    return (
      <SheetRow key={view.id} tone={ring} title={effect.name} parts={parts} trailing={action}
        symbol={effect.source.kind === 'spell' ? <SpellGlyph spec={symbolOf(effect.source.name)} /> : <StateIcon name={effectState(view).icon} />}
        {...opening(key, details)} />
    );
  };

  const hand = (data.activeEffects ?? []).map((effect) => {
    const state = effectState({ effect: { name: effect.name, source: { kind: 'feature', name: effect.name }, modifiers: [] } });
    // Named by hand after an SRD spell (Mage Armor), it has the spell's ring and symbol.
    return { effect, state, ring: effectRingKind({ kind: 'spell', name: effect.name }, state) };
  });
  const handRow = (symbolOf: (name: string) => SpellSymbolSpec, { effect, state, ring }: (typeof hand)[number]) => {
    const fact = spellFact(effect.name);
    const until = effectUntil(effect);
    return (
      <SheetRow key={effect.id} tone={ring} title={effect.name}
        symbol={SRD_SPELL_KINDS.has(spellKey(effect.name)) ? <SpellGlyph spec={symbolOf(effect.name)} /> : <StateIcon name={state.icon} />}
        parts={[fact, !(fact && until === effectUntil({ until: 'manual' })) && until, effect.source].filter(Boolean)}
        trailing={live ? trailing(ring === 'harms' ? 'Remove' : 'End', effect.name, () => live.endEffect(effect.id)) : idle} />
    );
  };
  const handHelping = hand.filter((h) => h.ring !== 'harms');
  const handAgainst = hand.filter((h) => h.ring === 'harms');

  const conditions = conditionRows(mods.conditions, data.conditions ?? []);
  const level = shownExhaustion(data.exhaustionLevel, mods.conditions);
  const hasWord = (names: readonly string[]) => names.some((name) => conditionKey(name) === 'exhausted');
  // The token's "Exhausted" stays until it goes on the map: the sheet cannot go under level 1.
  const tokenExhausted = hasWord(mods.conditions) && !hasWord(data.conditions ?? []);
  /** The level is one number: a plain "Exhausted" condition goes with the first change of it. */
  const setExhaustion = (next: number) => {
    const word = (data.conditions ?? []).find((name) => conditionKey(name) === 'exhausted');
    if (word) live!.toggleCondition(word);
    const delta = next - exhaustionLevel(data.exhaustionLevel);
    if (delta) live!.changeExhaustion(delta);
  };
  const showExhaustion = !!live || level > 0;

  const count = inspirationCount(data.inspiration);
  const shownCount = points ? count : Math.min(1, count);
  const word = INSPIRATION_WORD[props.inspirationEffect ?? 'advantage'];
  const pointsText = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
  // The GM's row stands at none too, to give one.
  const gm = props.onAdjustInspiration;
  const inspiration = (shownCount > 0 || !!gm) && (
    <SheetRow tone={shownCount > 0 ? 'helps' : undefined} title="Inspiration" symbol={<Star aria-hidden="true" />}
      parts={shownCount === 0 ? ['None'] : gm ? [word, 'from you'] : points ? [pointsText(shownCount), word] : [word]}
      trailing={gm ? (points
        ? (
          <span className="flex h-11 items-center">
            <Select aria-label="Inspiration points" className={LEVEL} value={String(shownCount)} display={pointsText(shownCount)}
              onChange={(e) => gm(Number(e.target.value) - shownCount)}>
              {Array.from({ length: Math.min(INSPIRATION_MAX, Math.max(3, shownCount + 1)) + 1 }, (_, n) => <option key={n} value={n}>{pointsText(n)}</option>)}
            </Select>
          </span>
        )
        : trailing(shownCount ? 'Take' : 'Give', 'Inspiration', () => gm(shownCount ? -1 : 1)))
        : props.onUseInspiration ? trailing('Use', 'Inspiration', props.onUseInspiration) : idle} />
  );
  // shortcut: a held die has no Use of its own, the server adds it only to a roll of the right kind (the roll's die menu).
  const dice = heldGrantedDice(core.stored).map((held) => (
    <SheetRow key={held.index} tone="helps" title={held.featureName} symbol={<SpellGlyph spec={classSymbol({ name: /^bardic/i.test(held.featureName) ? 'Bard' : '' })} />}
      parts={[<DiceTerm key="die" groups={[{ expression: `1d${held.die}` }]} tap />, `from ${held.from}`]} trailing={idle} />
  ));

  const helpingCount = helping.length + handHelping.length + dice.length + (shownCount > 0 ? 1 : 0);
  const againstCount = against.length + handAgainst.length + conditions.length + (level > 0 ? 1 : 0);
  const form = core.held;
  // As the head has them (states/FormSwitch): a form's own page that gives no Revert means none, and the own hit points count Aid.
  const revert = props.form ? props.form.onRevert : props.onRevertForm;
  const ownHp = core.stored.hp;
  const ownMax = ownHp ? effectiveMaxHitPoints(ownHp.maximum, hpMaxBonus(core.stored, core.mods.table, core.exhaustionRule)) : 0;

  if (!spellName && !form && !live && !inspiration && helpingCount === 0 && againstCount === 0 && !showExhaustion) return <Hint className="pt-6">No effects.</Hint>;

  return (
    <SpellSymbols campaignId={campaignId} data={data}>
      {(sheetSymbol) => {
        // A spell from someone else is not on the sheet: its symbol by name.
        const symbolOf = (name: string): SpellSymbolSpec => sheetSymbol(name) ?? spellSymbol({ name });
        return (
        <>
          {spellName && (() => {
            const ring = effectRingKind({ kind: 'spell', name: spellName }, self ? effectState(self) : { name: spellName, kind: 'neutral' });
            const left = concentrationLeft(self ? [self] : [], data.concentration?.duration);
            const added = self ? effectSummary(self.effect).filter((s) => s.dice) : [];
            const marked = self?.effect.markTargetId ? actions.nameOf(self.effect.markTargetId) : undefined;
            const move = self && movable(self);
            const text = spellDetails(spellName, left ? [{ label: 'Duration', value: left }] : []);
            const details = move
              ? { ...text, facts: text?.facts ?? (left ? [{ label: 'Duration', value: left }] : []), actions: <div className="flex flex-col gap-3">{text?.actions}{moveBlock(self)}{problemLine(self)}</div> }
              : text;
            return (
              <RowGroup as="div" className={GROUP}>
                {/* The symbol's box as wide as its ink (bogen-final), so the shared head's 18 px slot is let go. */}
                <BlockHeader tone="sub" size={16} className="[&_h3>span:first-child]:w-auto!" icon={<StateIcon name={conditionState('Concentrating').icon} size={18} trim />}>Concentration</BlockHeader>
                <SheetRow tone={ring} title={spellName} symbol={<SpellGlyph spec={symbolOf(spellName)} />}
                  parts={[marked, left && <span key="left"><Hourglass aria-hidden="true" className={IN_LINE} />{left}</span>, ...summaryParts(added)].filter(Boolean)}
                  trailing={live ? trailing('End', spellName, () => live.endConcentration()) : idle}
                  {...opening('concentration', details)} />
              </RowGroup>
            );
          })()}
          {form && (
            <RowGroup as="div" className={GROUP}>
              <BlockHeader tone="sub" size={16} icon={PawPrint}>{form.source?.name ?? 'Wild Shape'}</BlockHeader>
              <SheetRow title={form.name} symbol={<PawPrint aria-hidden="true" />}
                parts={[`Your HP ${ownHp?.current ?? 0} / ${ownMax}`, props.form?.timeLeft].filter(Boolean)}
                trailing={revert ? trailing('Revert', form.name, revert) : idle} />
            </RowGroup>
          )}
          {(helpingCount > 0 || inspiration || live) && (
            <RowGroup as="div" className={GROUP}>
              <BlockHeader tone="sub" size={16} count={helpingCount}>Helping you</BlockHeader>
              {inspiration}
              {helping.map((row) => effectRow(symbolOf, row))}
              {handHelping.map((row) => handRow(symbolOf, row))}
              {dice}
              {live && <AddEffect onAdd={live.addEffect} />}
            </RowGroup>
          )}
          {(againstCount > 0 || showExhaustion) && (
            <RowGroup as="div" className={GROUP}>
              <BlockHeader tone="sub" size={16} count={againstCount}>Against you</BlockHeader>
              {against.map((row) => effectRow(symbolOf, row))}
              {handAgainst.map((row) => handRow(symbolOf, row))}
              {conditions.map((condition) => (
                <SheetRow key={condition.name} tone={condition.ring} title={condition.name} symbol={<StateIcon name={conditionState(condition.name).icon} />}
                  parts={[...condition.facts, !condition.removable && !(core.down && condition.name === 'Unconscious') && 'From your token'].filter(Boolean)}
                  trailing={live && condition.removable ? trailing('Remove', condition.name, () => live.toggleCondition(condition.name)) : idle}
                  {...opening(`cond:${condition.name}`, condition.text ? { actions: <div className="prose-notes text-ink-secondary! leading-5!"><Markdown terms>{condition.text}</Markdown></div>, source: SOURCE } : undefined)} />
              ))}
              {showExhaustion && (
                <SheetRow tone={level > 0 ? 'harms' : undefined} title="Exhaustion" symbol={<StateIcon name={conditionState('Exhaustion').icon} />}
                  parts={[...(level > 0 ? exhaustionFacts(level, core.exhaustionRule) : ['None']), ...(tokenExhausted ? ['From your token'] : [])]}
                  {...opening('exhaustion', level > 0 && core.exhaustionRule === '2014-levels' ? { text: <RuleText text={exhaustionEffects(level).map((line) => `${line}.`).join(' ')} />, source: SOURCE } : undefined)}
                  trailing={live ? (
                    // In a button's 44 px, so the row is as tall as its neighbours.
                    <span className="flex h-11 items-center">
                      <Select aria-label="Exhaustion level" className={LEVEL} value={String(level)} display={`Level ${level}`}
                        onChange={(e) => setExhaustion(Number(e.target.value))}>
                        {Array.from({ length: MAX_EXHAUSTION_LEVEL + 1 }, (_, n) => <option key={n} value={n} disabled={n === 0 && tokenExhausted}>{`Level ${n}`}</option>)}
                      </Select>
                    </span>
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
