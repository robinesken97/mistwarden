// Added for Mistwarden on 2026-12-25.
// The spells of the creature's block (the DM): a group per level with the sheet's slot dots, per-day spells with use pips,
// and Cast. What is left is the server's (token.creature.*); a cast spends by "Spell slots on cast" as the sheet's does.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightFromLine, Check, Clock, Hand, Hourglass, RotateCcw, Ruler, Shield, ShieldCheck } from 'lucide-react';
import type { NpcStatBlock } from '@/types';
import type { SpellSummary } from '@/types/spells';
import api from '@/services/api';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useFeatureMappingsQuery } from '@/hooks/useFeatureMappings';
import { usePending } from '@/hooks/usePending';
import { useGameStore } from '@/stores/gameStore';
import { chooseTargets, useTargets, WITHOUT_TARGET } from '@/stores/targetStore';
import { cn } from '@/utils/cn';
import { rangeInBrief, spellSymbol } from '@/utils/libraryRowContent';
import { abilityCode } from '@/utils/libraryRowMeta';
import { abilityModifier } from '@/utils/rules/fifthEdition';
import { sameSpell } from '@/utils/rules/castingTime';
import { srdSpellEffect } from '@/utils/rules/effects/srdSpells';
import { concentrationMode, concentrationOnCast, heldPatch, levelName, slotsOnCastMode, spendsOnCast } from '@/utils/sheetMechanics';
import { damageAddsUp, noDamageOnCast, rollsLater, spellDamage } from '@/utils/spellDice';
import { spellHeal } from '@/utils/spellHeal';
import { areaInBrief, placedArea, spellAimTargets } from '@/utils/spells';
import { spellKind } from '@/utils/spellKinds';
import { RowGroup } from '@/components/ui/Row';
import AbilityIcon from '@/components/ui/AbilityIcon';
import AutomationHint from '@/components/ui/AutomationHint';
import Button from '@/components/ui/Button';
import DiceTerm from '@/components/ui/DiceTerm';
import { WINDOW_ACTIONS } from '@/components/ui/Modal';
import StateIcon from '@/components/ui/StateIcon';
import { Hint } from '@/components/ui';
import Markdown from '@/components/common/Markdown';
import { holdEarlyPress, justShown, useJustShownOn } from '@/components/character-sheets/fifth-edition/components/justShown';
import { useLinkedSpells } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import CastMenu, { slotRow } from '@/components/character-sheets/fifth-edition/components/castMenu';
import CastPopover from '@/components/character-sheets/fifth-edition/components/CastPopover';
import { spellCost } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import SheetRow from '@/components/sheet/SheetRow';
import { Slots } from '@/components/sheet/tab-spells';
import { markOf, type SpellsRow } from '@/components/sheet/tab-spells/model';
import { ICON_ON_CAPS_20 } from '@/components/ui/AbilityWord';
import { PART, ringOf, SpellSymbol } from '@/components/sheet/tab-spells/SpellLine';
import { reachFtOf, spellReach } from '@/components/sheet/target/reach';
import { sendPress, spellPress, withBeams, type SpellPressInput } from '@/components/sheet/target/request';
import type { CreatureCasting, CreatureParts, CreatureSpell } from '../creatureParts';
import { BUTTON, REACH_INK, RULER_INK, SHIELD_INK, UNDO_ICON } from './entryParts';
import { useCreaturePlace } from './useCreatureAim';

/** One spell of a list: at `level` 0 a cantrip or "at will"; `uses`: its own "x/day". */
interface Listed { spell: CreatureSpell; level: number; uses: { max: number; used: number; left: number } | null; slotted: boolean }

const capital = (name: string) => name.replace(/(^|[\s-])([a-z])(?=[a-z]{2,}|$)/g, (_, gap: string, letter: string) => gap + letter.toUpperCase());

/** Null where the cast has nothing to count, or nothing is left to count. "held": another spell is concentrated on. */
type Ask = { step: 'menu' } | { step: 'none' | 'ask'; level: number | null }
  | { step: 'held'; level: number | null; spell: string; then: (end: boolean) => void } | null;

interface RowProps extends Listed {
  /** The list it stands in: a spell of two lists is two rows. */
  list: string;
  tokenId: string;
  casting: CreatureCasting;
  linked: SpellSummary | null;
  statBlock: NpcStatBlock;
  creature: CreatureParts;
  place: ReturnType<typeof useCreaturePlace>;
  onRoll?: (expression: string, purpose: string) => void;
}

function SpellRow({ spell, level, uses, slotted, list, tokenId, casting, linked, statBlock, creature, place, onRoll }: RowProps) {
  const campaign = useOptionalCampaign();
  const campaignId = campaign?.campaign?.id ?? null;
  const mode = spendsOnCast(slotsOnCastMode(campaign?.campaign?.automation));
  const mappings = useFeatureMappingsQuery().data;
  const client = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const busy = usePending();
  const key = `spell:${list}:${spell.name}`;
  const socket = useOptionalWebSocket()?.socket;
  const tokensMapId = useGameStore((s) => s.tokensMapId);
  const held = useGameStore((s) => s.tokens[tokenId]?.creatureState?.concentration);

  const title = linked?.name ?? capital(spell.name);
  // The spell's own level: the library's, else the list's.
  const spellLevel = linked?.level ?? level;
  const school = linked?.school ?? undefined;
  const characterLevel = casting.casterLevel ?? 1;
  const slots = casting.levels.flatMap((l) => (l.level >= level && l.slots ? [{ level: l.level, left: l.slots.left }] : []));
  useJustShownOn(uses?.used);
  const counted = slotted || !!uses;
  const none = counted && (uses ? uses.left === 0 : slots.every((s) => s.left === 0));
  const refusal = uses ? 'No use left.' : 'No spell slot left.';
  const full = useQuery({
    queryKey: ['campaign-spell', campaignId, linked?.id],
    queryFn: () => api.getCampaignSpell(campaignId, linked!.id),
    enabled: open && !!linked && !!campaignId,
    staleTime: 5 * 60_000,
  });

  /** The slot it goes at; per day and at will a spell goes at its own level. */
  const at = (slot: number | null) => slot ?? (spellLevel > 0 ? spellLevel : null);
  /** What casting it rolls: none where its damage is no part of the cast, the first entry alone where they are alternatives. */
  const inCast = linked && !noDamageOnCast(linked.name, linked.noCastDamage) ? linked : null;
  const damage = (slot: number | null) => {
    if (!inCast?.damage) return [];
    const parts = spellDamage({ damage: inCast.damage, higherLevel: inCast.higherLevel, scaledDamage: inCast.scaledDamage, spellLevel, slotLevel: at(slot), characterLevel });
    return damageAddsUp(inCast.name, inCast.damageAddsUp) ? parts : parts.slice(0, 1);
  };
  const castingModifier = abilityModifier(statBlock.abilities?.[casting.ability] ?? 10);
  const heal = (slot: number | null) => (inCast?.healing
    ? spellHeal({ healing: inCast.healing, higherLevel: inCast.higherLevel, spellLevel, slotLevel: at(slot), abilityMod: castingModifier, mods: [], school: school ?? '', classes: inCast.classes })
    : null);
  /** Darts, rays and beams, each with its own dice. */
  const shots = (slot: number | null) => {
    const beamed = linked && withBeams(linked, characterLevel);
    return beamed?.projectiles ? beamed.projectiles + (beamed.projectilesPerSlot ?? 0) * Math.max(0, (at(slot) ?? 0) - spellLevel) : 1;
  };
  const diceLine = (slot: number | null, size = 18) => {
    const parts = damage(slot);
    if (!parts.length) return null;
    const each = shots(slot);
    return <>{each > 1 && `${each} \u00d7 `}<DiceTerm groups={parts.map(({ expression, type }) => ({ expression, type }))} size={size} tap={false} /></>;
  };

  /** Its dice where no target is chosen: the attack's d20, else the heal, else the damage. False: there were none. */
  const roll = (slot: number | null): boolean => {
    if (!onRoll || !linked) return false;
    const bonus = casting.attackBonus ?? 0;
    const healed = heal(slot);
    const attacks = !!linked.attackType && !rollsLater(linked.name, linked.noCastDamage);
    const rolls: Array<[expression: string, purpose: string]> = attacks ? [[`1d20${bonus >= 0 ? '+' : ''}${bonus}`, `${title} Attack`]]
      : healed ? [[healed.expression, `${title} Healing`]]
        : damage(slot).map((part) => [part.expression, `${title} Damage`]);
    const each = attacks || !healed ? shots(slot) : 1;
    for (let i = 0; i < each; i++) for (const [expression, purpose] of rolls) onRoll(expression, each > 1 ? `${purpose} ${i + 1} of ${each}` : purpose);
    return rolls.length > 0;
  };

  // Read again when the choice on the map is sent: the last slot or use may have gone meanwhile.
  const latest = useRef({ uses, slots, held });
  useLayoutEffect(() => { latest.current = { uses, slots, held }; });
  const stillLeft = (slot: number | null) => (latest.current.uses ? latest.current.uses.left : latest.current.slots.find((s) => s.level === slot)?.left ?? 0) > 0;
  const said = (text: string) => useTargets.setState({ refusal: { text, anyway: false, sheet: place?.attacker.id } });

  // One cast in flight per row, and the second tap of a double tap casts nothing more.
  const cast = (slot: number | null, spend: boolean) => busy.run('cast', async () => {
    setAsk(null);
    justShown();
    const take = () => (!spend ? Promise.resolve(true) : uses ? creature.stepSpell(spell.name, 1) : creature.stepSlot(slot!, 1));
    // A held spell cast with no target is not sent to the server: the turn lets it go from here (services/heldSpells.ts).
    const letGo = () => {
      const patch = heldPatch(useGameStore.getState().combat.combatants.find((c) => c.tokenId === tokenId)?.economy, { id: linked?.id, name: title }, false);
      if (patch) void socket?.setEconomy({ tokenId, patch });
    };
    // A cast that never reaches the server (no target chosen) begins its concentration here, after the slot.
    const plain = async (hint = false, end?: boolean) => {
      const now = latest.current.held;
      const holding = !!now?.holding && sameSpell({ name: now.spell }, { name: title });
      const holds = !linked?.concentration ? 'leave' : holding ? 'start' : concentrationOnCast(concentrationMode(campaign?.campaign?.automation), now, title);
      if (holds === 'ask' && end === undefined) {
        setAsk({ step: 'held', level: slot, spell: now!.spell, then: (answer) => { setAsk(null); void busy.run('cast', () => plain(hint, answer)); } });
        return;
      }
      if (!(await take())) return;
      // Held already (the area placed for it a moment ago began it): a start would end that area with the rest.
      if (((holds === 'start' && (holding || now?.spell !== title)) || end) && tokensMapId) {
        const ack = await socket?.updateCreature({ mapId: tokensMapId, tokenId, concentration: { start: { spell: title, librarySpellId: linked!.id } } });
        // Concentrated on as itself before the holding ends.
        if (holding && ack?.ok === false) return;
      }
      letGo();
      if (!roll(slot)) said(`Cast ${title}, nothing to roll.`);
      else if (hint) said(WITHOUT_TARGET);
    };
    if (!place || !linked || !onRoll) { await plain(); return; }
    // How many creatures a spell takes is said by its text alone (Bless); without it, one.
    const text = await client.fetchQuery({ queryKey: ['campaign-spell', campaignId, linked.id], queryFn: () => api.getCampaignSpell(campaignId, linked.id), staleTime: 5 * 60_000 })
      .then((row) => row.description ?? '', () => '');
    const healed = heal(slot);
    const input: SpellPressInput = {
      spell: { name: title, level: spellLevel, school }, linked, slotLevel: at(slot), characterLevel, mods: [], mappings,
      attackBonus: casting.attackBonus ?? 0, abilityModifier: castingModifier, innate: casting.innate, ...(casting.saveDc !== null && { dc: casting.saveDc }),
      ...(healed && { heal: healed.expression }), targets: spellAimTargets(text, casting.innate),
    };
    const reach = spellReach(linked.range);
    const decision = place.decide(spellPress(place.ctx, input, place.situationOf(reach === 'self' ? null : reach)));
    if (decision.way === 'plain') { await plain(decision.hint); return; }
    const { mapId, attacker, secret, ask: request } = place;
    chooseTargets({
      mapId, actorTokenId: attacker.id, secret, source: { key, name: title, symbol: <SpellSymbol row={row} />, sheet: attacker.id }, mode: 'normal',
      need: decision.pressed.need!, reachFt: reachFtOf(reach === 'self' ? null : reach), self: decision.pressed.self,
      without: () => void (spend && !stillLeft(slot) ? said(refusal) : plain()),
      send: sendPress({
        pressed: decision.pressed, ask: request,
        ...(spend && { cast: { spell: () => ({ name: title, spellLevel, slotLevel: at(slot), ritual: false, spend: true }), run: take, problem: () => (stillLeft(slot) ? null : refusal) } }),
      }),
    });
  });

  const choose = (slot: number | null) => {
    if (mode === 'ask' && counted) setAsk({ step: 'ask', level: slot });
    else void cast(slot, mode === 'spend' && counted);
  };
  const press = () => {
    // A spell of "x/day" with none left has no Cast at all.
    if (!counted || uses) { choose(null); return; }
    // By hand every level is offered; else the levels with a slot left.
    const free = mode === 'leave' ? slots : slots.filter((s) => s.left > 0);
    if (free.length === 0) setAsk({ step: 'none', level });
    else if (free.length > 1 || free[0]!.level !== level) setAsk({ step: 'menu' });
    else choose(level);
  };

  const row = { spell: { name: title, level: spellLevel, school }, linked, index: -1 } as SpellsRow;
  const time = linked?.castingTime;
  const length = spellCost(time);
  const range = linked?.range;
  // A cone from the caster: its area says more than "Self".
  const area = linked && range && /^self\b/i.test(range) ? placedArea(linked) : null;
  const reach = area ? areaInBrief(area) : range ? rangeInBrief(range) : null;
  const duration = linked?.duration;
  const dice = diceLine(slotted ? level : null, 20);
  const healed = heal(slotted ? level : null);
  const save = linked?.saveAbility;
  const touch = reach === 'Touch' || reach === 'Self';
  const Reach = touch ? ArrowRightFromLine : Ruler;
  const lasts = !dice && !healed && !save && !linked?.concentration && duration && !/instant/i.test(duration) ? duration : null;
  // Shield adds to the AC, Mage Armor sets it (13 + DEX): the number as it would be on this creature.
  const ac = (srdSpellEffect(title)?.modifiers ?? []).flatMap((m) => {
    if (m.kind === 'bonus' && typeof m.amount === 'number' && m.target === 'ac') return [`+${m.amount} AC`];
    if (m.kind !== 'set' || m.target !== 'ac' || typeof m.value !== 'number') return [];
    return [`AC ${m.value + (m.plusAbility ? abilityModifier(statBlock.abilities?.[m.plusAbility] ?? 10) : 0)}`];
  });
  const parts: ReactNode[] = [
    uses && uses.used > 0 && (uses.max > 1 ? `${uses.used} of ${uses.max} used` : 'Used'),
    spell.note && capital(spell.note),
    spell.beforeCombat && 'Cast before combat',
    length && !length.cost && !open && `${length.label} to cast`,
    ...ac.map((bonus) => <><Shield {...SHIELD_INK} className={PART} aria-hidden="true" />{bonus}</>),
    dice,
    healed && <DiceTerm groups={[{ expression: healed.expression }]} size={20} tap={false} />,
    linked?.concentration && <><StateIcon name="concentrating" size={21} className={cn(PART, 'text-spirit-ink', ICON_ON_CAPS_20)} />Concentration</>,
    save && <><ShieldCheck {...SHIELD_INK} className={PART} aria-hidden="true" />{casting.saveDc !== null && `DC ${casting.saveDc}`}<AbilityIcon ability={save} size={20} className={cn(PART, 'ml-1.5', ICON_ON_CAPS_20)} />{abilityCode(save)}</>,
    lasts && touch && lasts,
    reach && !ac.length && <><Reach {...(touch ? REACH_INK : RULER_INK)} className={PART} aria-hidden="true" />{reach}</>,
    lasts && !touch && lasts,
  ].filter(Boolean) as ReactNode[];
  const facts = ([
    ['Casting Time', Clock, time], ['Range', Ruler, range], ['Components', Hand, linked?.components], ['Duration', Hourglass, duration],
  ] as const).flatMap(([label, Icon, value]) => (value ? [{ icon: <Icon aria-hidden="true" />, label, value }] : []));
  const kind = school && (spellLevel === 0 ? `${school} cantrip` : `${levelName(spellLevel).replace(' ', '-')} ${school.toLowerCase()}`);
  /** A spell of "x/day" with none left gives back and casts no more; a slot spell stays pressable (the DM casts anyway). */
  const out = !!uses && uses.left === 0;
  const spent = !uses && mode !== 'leave' && none;
  // "Undo" appears where "Cast" stood and the other way round: the second click of a double click takes nothing.
  const count = (step: 1 | -1) => { justShown(); void busy.run('count', () => creature.stepSpell(spell.name, step)); };

  return (
    <>
      <SheetRow
        symbol={<SpellSymbol row={row} />} tone={linked ? ringOf(linked) : spellKind(row.spell) === 'plain' ? undefined : ringOf(row.spell)}
        mark={markOf(time)} title={title} parts={parts.length ? parts : undefined} dim={spent}
        aiming={place?.chosen === key}
        trailing={(
          <span className="flex items-center gap-2">
            {uses && uses.used > 0 && (
              <button type="button" aria-label={`Undo: ${title}`} title="Give back" onClickCapture={holdEarlyPress} onClick={() => count(-1)} className={cn(BUTTON, 'px-0! text-brand-ink hover:bg-ink/5', out ? 'w-18' : 'w-10 pointer-coarse:w-11')}>
                <RotateCcw {...UNDO_ICON} />{out && 'Undo'}
              </button>
            )}
            {/* By hand the app spends nothing: a use is marked here. */}
            {uses && !out && mode === 'leave' && (
              <button type="button" aria-label={`Mark ${title} used`} title="Mark used" onClickCapture={holdEarlyPress} onClick={() => count(1)} className={cn(BUTTON, 'w-10 px-0! text-ink-secondary hover:bg-ink/5 pointer-coarse:w-11')}>
                <Check aria-hidden="true" className="size-4" />
              </button>
            )}
            {!out && (
              <button ref={trigger} type="button" aria-label={`Cast ${title}`} title={spent ? refusal : undefined} disabled={busy.pending('cast')} className={cn(BUTTON, 'w-18 bg-fill text-ink hover:bg-hover')}
                onClickCapture={holdEarlyPress} onClick={press} onKeyDown={(e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); }}>Cast</button>
            )}
          </span>
        )}
        open={open} onToggle={linked ? () => setOpen((now) => !now) : undefined}
        details={linked ? { school: kind, facts, text: full.data?.description ? <div className="break-words"><Markdown terms>{full.data.description}</Markdown></div> : full.isLoading ? 'Loading description.' : undefined } : undefined}
      />
      {ask && !out && (
        <CastPopover anchor={trigger} title={`Cast ${title}`} symbol={spellSymbol({ ...row.spell, school: school ?? '' })} menu={ask.step === 'menu'} shows={ask.step} onClose={() => setAsk(null)}
          subtitle={ask.step === 'menu' || ask.step === 'held' ? undefined : ask.level !== null ? levelName(ask.level) : uses ? `${uses.max} per day` : undefined}>
          {ask.step === 'menu' ? (
            <CastMenu name={title} onChoose={(choice) => { if (typeof choice === 'number') choose(choice); }}
              rows={slots.filter((s) => mode === 'leave' || s.left > 0).map((slot) => {
                const grown = diceLine(slot.level);
                return slotRow(slot, grown ? { text: grown } : null, mode !== 'leave');
              })} />
          ) : ask.step === 'held' ? (
            <div className="@container text-sm text-ink">
              <p className="text-base/5 font-semibold [text-box:trim-both_cap_alphabetic]">{`End concentration on ${ask.spell}?`}</p>
              <div className={`mt-1 ${WINDOW_ACTIONS}`}>
                <Button variant="soft" onClick={() => ask.then(false)}>Keep it</Button>
                <Button variant="soft-accent" onClick={() => ask.then(true)}>End it</Button>
              </div>
            </div>
          ) : (
            <div className="@container text-sm text-ink">
              <p className="text-base/5 font-semibold [text-box:trim-both_cap_alphabetic]">{ask.step === 'none' ? refusal : uses ? `Spend a use of ${title}?` : `Spend a ${levelName(ask.level!).replace(' level', '-level')} slot?`}</p>
              {ask.step === 'ask' && <AutomationHint ruleKey="slotsOnCast" stop>The app asks first.</AutomationHint>}
              <div className={`mt-1 ${WINDOW_ACTIONS}`}>
                <Button variant="soft" onClick={() => setAsk(null)}>Cancel</Button>
                {ask.step === 'ask' && <Button variant="soft" onClick={() => void cast(ask.level, false)}>{uses ? 'Keep use' : 'Keep slot'}</Button>}
                <Button variant="soft-accent" onClick={() => void cast(ask.level, ask.step === 'ask')}>{ask.step === 'none' ? 'Cast anyway' : uses ? 'Spend use' : 'Spend slot'}</Button>
              </div>
            </div>
          )}
        </CastPopover>
      )}
    </>
  );
}

export default function SpellGroups({ tokenId, statBlock, creature, onRoll }: { tokenId: string; statBlock: NpcStatBlock; creature: CreatureParts; onRoll?: (expression: string, purpose: string) => void }) {
  const campaignId = useOptionalCampaign()?.campaign?.id ?? null;
  const place = useCreaturePlace(tokenId);
  const groups = creature.casting.flatMap((casting) => {
    const group = (name: string, listed: Listed[], end?: ReactNode) => (listed.length ? [{ casting, name, listed, end }] : []);
    const perDay = [...new Set(casting.perDay.map((s) => s.max))].sort((a, b) => b - a);
    return [
      ...casting.levels.flatMap(({ level, spells, slots }) => group(
        level === 0 ? 'Cantrips' : levelName(level),
        spells.map((spell) => ({ spell, level, uses: null, slotted: !!slots })),
        slots && <Slots level={level} pools={[{ pool: level, total: slots.max, left: slots.left }]} onMark={(_, spend) => void creature.stepSlot(level, spend ? 1 : -1)} />,
      )),
      ...perDay.flatMap((max) => {
        const spells = casting.perDay.filter((s) => s.max === max);
        // "each" where every spell counts its own; a trait named by its count has one for all.
        return group(`${max} per day${spells.length > 1 && !casting.dailyKey ? ' each' : ''}`, spells.map(({ max: _max, used, left, ...spell }) => ({ spell, level: 0, uses: { max, used, left }, slotted: false })));
      }),
      ...group('At will', casting.atWill.map((spell) => ({ spell, level: 0, uses: null, slotted: false }))),
    ];
  });
  const names = [...new Set(groups.flatMap((g) => g.listed.map((l) => l.spell.name)))];
  const { linked } = useLinkedSpells(campaignId, names.map((byName) => ({ byName })));
  const rowOf = new Map(names.map((name, i) => [name, linked[i] ?? null]));
  return (
    <>
      {creature.unread && <Hint>A spell list of this stat block could not be read. Count it by hand.</Hint>}
      {groups.map(({ casting, name, listed, end }) => (
        <RowGroup key={`${casting.trait}:${name}`} title={name} end={end}>
          {listed.map((l) => <SpellRow key={l.spell.name} {...l} tokenId={tokenId} list={`${casting.trait}:${name}`} casting={casting} linked={rowOf.get(l.spell.name) ?? null} statBlock={statBlock} creature={creature} place={place} onRoll={onRoll} />)}
        </RowGroup>
      ))}
    </>
  );
}
