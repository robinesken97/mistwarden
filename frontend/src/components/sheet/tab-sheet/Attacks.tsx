// Added for Mistwarden on 2026-12-23.
/** The sheet tab's Attacks group: what the sheet's attacks need gathered, each drawn by fight/AttackBlock. */

import { useId, useState, type FC } from 'react';
import { RowGroup } from '@/components/ui/Row';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import AutomationHint from '@/components/ui/AutomationHint';
import { Hint } from '@/components/ui/Block';
import RuleText from '@/components/ui/RuleText';
import { useOptionalWebSocket } from '@/contexts/WebSocketContext';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { kiPool } from '@/utils/bonusMoves';
import { hasFeature } from '@/utils/rules/effects/castingOptions';
import { usePending } from '@/hooks/usePending';
import { useGameStore } from '@/stores/gameStore';
import { tokenDisplayName } from '@/utils/tokenDisplayName';
import { castTurnKey } from '@/utils/spellTurn';
import { FLURRY, riderTurn } from '@/utils/sheetMechanics';
import { randomId } from '@/utils/uuid';
import { sheetAttackModifiers, sheetRiders } from '@/utils/sheetAttacks';
import { RECKLESS, recklessEffect, type AttackRider } from '@/utils/rules/effects';
import { attackTargetOf } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { useWeaponAim } from '../target/useWeaponAim';
import SheetRow from '../SheetRow';
import type { TabProps } from '../types';
import { castableExtras } from '@/components/character-sheets/fifth-edition/components/attackParts';
import { ArmorNoCasting, castBlockOf } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import { hasSpellcasting, sheetClassLevel, type RiderNeed } from '@/utils/rules/fifthEdition';
import { riderNeedHolds } from '@/utils/featureBlocks';
import AttackBlock, { type Pick_, type RiderContext } from './fight/AttackBlock';
import { attackGlyph, attackOrder, isUnarmed } from './fight/model';
import { useSheetAttacks } from './fight/useSheetAttacks';

const Attacks: FC<TabProps> = ({ core, props, roll, live, openRow }) => {
  const { list, derived, inventory, linked, target } = useSheetAttacks({ core, props });
  const { data } = core;
  const { applied, heldBack } = core.mods;
  const characterId = props.character.id;
  const [picks, setPicks] = roll.riderPicks;
  const tokens = useGameStore((s) => s.tokens);
  const combat = useGameStore((s) => s.combat);
  const turnKey = riderTurn(combat, characterId);
  const othersTurn = turnKey !== null && castTurnKey(combat, characterId) === null;
  const socket = useOptionalWebSocket()?.socket;
  const campaign = useOptionalCampaign();
  const aim = useWeaponAim(props, core, live?.recordRiders);
  const mods = sheetAttackModifiers(data, applied);
  // Why the last switch-on was refused (a full effect list), said on the row until the next try.
  const [recklessRefused, setRecklessRefused] = useState<string | null>(null);
  const marking = usePending();
  const [markRefused, setMarkRefused] = useState<string | null>(null);
  // Reckless Attack is the Reckless effect on the character; a GM-only one is held back from open rolls, so no second one is put beside it.
  const recklessView = applied.find((v) => v.effect.name === RECKLESS && !v.pending);
  const reckless = socket ? {
    on: !!recklessView,
    held: !recklessView && heldBack.some((v) => v.effect.name === RECKLESS && !v.pending),
    refused: recklessRefused,
    set: (on: boolean) => {
      setRecklessRefused(null);
      if (!on) { if (recklessView?.canEnd) socket.emitEffectEnd(recklessView.id); return; }
      const from = mods.find(({ modifier: m }) => m.kind === 'attackOption' && m.reckless)?.source.name ?? 'Reckless Attack';
      void socket.emitEffectApply({ targets: [{ characterId }], effect: recklessEffect(from), sourceCharacterId: characterId })
        .then((answer) => { if (!answer.ok) setRecklessRefused(answer.error); });
    },
  } : undefined;
  // Every weapon attack carries the same riders (they ride on the character): a stored row takes the sheet's.
  const riders = sheetRiders(data, { applied, target });
  const heldRiders = heldBack.length ? sheetRiders(data, { applied: heldBack, target }).filter((r) => r.effectId && !riders.some((own) => own.effectId && own.name === r.name)) : [];
  // The press names its own target: the marks' riders are read against it, not against the token selected on the map.
  const against = (ringed: readonly AttackRider[]) => (targetId: string | null) => {
    const there = attackTargetOf(targetId ? useGameStore.getState().tokens[targetId] : null, characterId);
    const fresh = sheetRiders(data, { applied, target: there });
    return {
      targetType: there?.masked ? undefined : there?.creatureType,
      holds: (need: RiderNeed, mark?: string) => riderNeedHolds(need, targetId ? useGameStore.getState().tokens[targetId] : null, useGameStore.getState().combat, characterId, mark),
      riders: ringed.map((r) => ({ ...r, on: fresh.find((f) => f.effectId === r.effectId && f.name === r.name)?.on ?? r.on })),
    };
  };
  const riderContext: RiderContext = {
    mark: socket && target?.tokenId && !target.masked ? {
      name: target.name, busy: marking.pending('mark'), refused: markRefused,
      put: (id) => void marking.run('mark', async () => {
        const answer = await socket.emitEffectMark(id, target.characterId ? { characterId: target.characterId } : { tokenId: target.tokenId! });
        setMarkRefused(answer.ok ? null : answer.error);
      }),
    } : undefined,
    viewOf: (id) => applied.find((v) => v.id === id) ?? heldBack.find((v) => v.id === id),
    nameOf: (id) => {
      const token = tokens[id] ?? Object.values(tokens).find((t) => t.characterId === id);
      return token ? tokenDisplayName(token) : undefined;
    },
  };
  // A weapon spell is cast from its attack as from the Spells tab; what stands in the way is said once, over the rows.
  const armorNote = useId();
  const formNote = useId();
  const [castOwner, setCastOwner] = useState<string | null>(null);
  const edition = props.rollRules?.edition;
  const castBlock = castBlockOf(data, live, armorNote, core.castOutOfUse?.off ? { id: formNote } : undefined);
  const casting = live && props.onRoll && !(core.onOwnPage && core.locked) && hasSpellcasting(data)
    ? { live, campaignId: props.character.campaignId ?? null, edition, block: castBlock, onRollDamage: props.realDice ? undefined : roll.roll, owner: castOwner, claim: setCastOwner } : undefined;
  const offersCast = !!casting && [...list, ...derived].length > 0 && castableExtras(data, [...riders, ...heldRiders].flatMap((r) => (r.effectId ? [r.name] : [])), edition).length > 0;
  const same = (a: string | null | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();
  const rows = attackOrder([
    ...list.map((attack, index) => ({ attack, worked: undefined, key: `own-${index}-${attack.name}`, index: undefined as number | undefined, ringed: riders })),
    ...derived.map((attack) => ({ attack, worked: attack, key: `auto-${attack.derivedFrom.inventoryIndex ?? attack.derivedFrom.feature}-${attack.name}`, index: attack.derivedFrom.inventoryIndex, ringed: attack.riders })),
  ], (row) => row.attack.name, list);
  // Flurry of Blows (SRD 5.1): the unarmed strike twice as the bonus action, 1 ki for the two. Which strike is next: in a
  // fight the server lists this turn's (every mode, so it holds after a reload and on a second device); where nothing is sent
  // to it (no fight, real dice, damage by hand) the sheet's own marks say it.
  const combatant = combat.active ? combat.combatants.find((c) => c.characterId === characterId) : undefined;
  const byHand = (campaign?.campaign?.automation?.standardActions ?? 'suggest') === 'manual';
  const marks = (data.riderUses ?? []).filter((u) => u.name === FLURRY && (u.turn ?? null) === turnKey).length;
  // A feature's strikes beyond the two cost no ki; that each is at another creature the server holds (backend turnCosts.ts flurryGoesOn).
  const extras = (combatant?.economy?.counted ?? []).filter((p) => p.took === 'bonus' && p.extra).length;
  const strikes = (combatant?.economy?.flurry?.length ?? 0) + extras + marks;
  const more = mods.reduce((n, { modifier: m }) => (m.kind === 'extraAttack' && m.after === 'flurry' ? Math.max(n, m.attacks ?? 1) : n), 0);
  const goesOn = !byHand && strikes >= 2 && strikes < 2 + more;
  const free = goesOn || (strikes % 2 === 1 && (byHand || strikes < 2 || more === 0));
  // Where nothing is sent (`aim` null) no server refuses a bonus action spent elsewhere, so the row does.
  const used = !free && !byHand && (strikes > 0 || (!aim && !othersTurn && !!combatant?.economy?.bonus));
  const pool = kiPool(data);
  // A sheet that rolls but is not the viewer's to change (a character they only control) has no ki of theirs to spend.
  const fist = pool && (live || !props.onRoll) && !core.form && (sheetClassLevel(data, 'monk') >= 2 || hasFeature(data, FLURRY)) ? rows.findIndex((row) => isUnarmed(row.attack.name)) : -1;
  const flurry = fist < 0 ? undefined : {
    title: FLURRY, bonus: 'flurry' as const,
    fact: used ? 'Used' : goesOn ? 'Extra strike' : free ? 'Second strike' : `1 ki, ${pool!.remaining} left`,
    refuse: othersTurn && campaign?.userRole !== 'GM' ? 'Not your turn.' : used ? 'Used.' : !free && pool!.remaining < 1 ? 'No ki left.' : undefined,
    accepted: !live?.featurePools ? undefined : (ki?: boolean) => {
      // `ki` undefined: the server counts nothing of it, so it is marked here, in a fight the bonus action too.
      const saves: unknown[] = [];
      if (ki === undefined) {
        if (free && turnKey === null) saves.push(live.resetRider?.(FLURRY, null));
        else saves.push(live.recordRiders?.([{ id: randomId(), name: FLURRY, ...(turnKey !== null && { turn: turnKey }) }]));
        if (!free && combatant && !byHand) void socket?.setEconomy({ tokenId: combatant.tokenId, patch: { bonus: true } });
      }
      if (ki ?? !free) saves.push(live.featurePools!.shift(pool!.index, pool!.name, -1));
      return Promise.all(saves);
    },
  };
  const shown = flurry ? [...rows.slice(0, fist + 1), { ...rows[fist], key: 'flurry', variant: flurry, attack: { ...rows[fist].attack, properties: [...(rows[fist].attack.properties ?? []), 'bonus action'] } }, ...rows.slice(fist + 1)] : rows;
  // A form's actions that are no attack (Multiattack) say how its attacks are made, so they stand under them.
  const forms = core.formView?.printed.actions?.filter((a) => !core.formView!.attacks.some((x) => same(x.name, a.name))) ?? [];
  // Said in every mode; the rule's mark only where the rule turns them off.
  const formWords = core.onOwnPage ? `Your own attacks are out of use until you revert from ${core.held!.name}.` : undefined;
  return (
    <RowGroup title="Attacks" data-sheet-attacks="">
      {/* 24 to the first ring: 12 and the row's own. */}
      {(formWords || (offersCast && (core.castOutOfUse || castBlock))) && <div className="mb-3 flex flex-col gap-3 *:mb-0!">
        {formWords && (core.locked ? <AutomationHint ruleKey="equipSlots">{formWords}</AutomationHint> : <Hint>{formWords}</Hint>)}
        {offersCast && core.castOutOfUse && <div id={formNote}>{core.castOutOfUse.note}</div>}
        {offersCast && castBlock && castBlock.id !== formNote && <ArmorNoCasting block={castBlock} />}
      </div>}
      {rows.length === 0 && forms.length === 0 && <p className="text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">No attacks recorded.</p>}
      {shown.map((row) => {
        const { attack, worked, key, index, ringed } = row;
        const variant = 'variant' in row ? row.variant : undefined;
        const pickKey = `${characterId}:${key}`;
        return (
          <AttackBlock key={key} rowKey={`attack:${key}`} openRow={openRow} attack={attack} derived={worked} variant={variant}
            glyph={attackGlyph(attack.name, index, inventory, linked, attack.properties)}
            crit={same(roll.critFor, attack.name)} kill={same(roll.killFor, attack.name)} hit={!variant && same(roll.hitFor?.name, attack.name) ? roll.hitFor : null}
            riders={ringed} heldRiders={heldRiders} riderContext={riderContext} mods={mods} applied={applied} reckless={reckless} sheet={data}
            hints={core.mods.leftOut({ kind: 'attack' })} live={live} turnKey={turnKey} othersTurn={othersTurn}
            targetType={target?.masked ? undefined : target?.creatureType} target={target}
            added={picks[pickKey] ?? []}
            setAdded={(next: Pick_[] | ((now: Pick_[]) => Pick_[])) => setPicks((all) => ({ ...all, [pickKey]: typeof next === 'function' ? next(all[pickKey] ?? []) : next }))}
            onRollAttack={props.onRoll && !props.realDice ? roll.rollAttack : undefined} onRollDamage={props.onRoll && !props.realDice ? roll.roll : undefined} realDice={props.realDice}
            aim={aim} against={against(ringed ?? [])} item={index === undefined ? undefined : linked[index] ?? undefined}
            dim={!!core.down || core.onOwnPage} locked={core.onOwnPage && core.locked} quiet={!props.onRoll} casting={casting} />
        );
      })}
      {forms.map((action) => {
        const key = `action:${action.name}`;
        // Multiattack's text is its line; another action's opens with the row.
        const short = /^multiattack$/i.test(action.name);
        return (
          <SheetRow key={key} symbol={<SymbolGlyph src={attackGlyph(action.name, undefined, [], [])} />} title={action.name}
            {...(short ? { parts: [action.description] } : { details: { text: <RuleText text={action.description} /> }, open: openRow.key === key, onToggle: () => openRow.toggle(key) })} />
        );
      })}
    </RowGroup>
  );
};

export default Attacks;
