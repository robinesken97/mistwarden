// Added for Mistwarden on 2026-12-23.
/**
 * The sheet's one roll state, above its tabs: useSheetRolls exactly once (one menu), the attack that was critical, that
 * killed or that offers its damage, and what stays put when a tab changes (opened attacks, rider picks). Copied from
 * FifthEditionCharacterView.
 */

import { useEffect, useRef, useState } from 'react';
import { rollTarget, sheetRoll, useSheetRolls, type RollTest, type SheetRollHandler } from '@/components/character-sheets/useSheetRolls';
import type { RiderPicks } from '@/components/character-sheets/fifth-edition/components/AttacksList';
import { useOptionalCampaign } from '@/contexts/CampaignContext';
import socketService from '@/services/socket';
import { useGameStore } from '@/stores/gameStore';
import type { ReducedToZeroEvent } from '@/types/effects';
import { dieRollKind, dieRows } from '@/utils/featureBlocks';
import { foretoldRolls } from '@/utils/foretold';
import { keptD20 } from '@/utils/rollKinds';
import { attackPurpose } from '@/utils/rollPurposes';
import { afterAttack, attackDamageMode, attackOutcome, tableAutoCrit } from '@/utils/rules/attackAutomation';
import { critRangeOf, deriveAttacks, isCriticalHit } from '@/utils/rules/effects';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS, conditionsOnRollsMode, readCustomSkills } from '@/utils/rules/fifthEdition';
import { attackRollDice } from '@/utils/sheetAttacks';
import type { SheetCore } from './model/core';
import type { SheetProps } from './types';

export { rollTarget, sheetRoll };
export type SheetRoll = ReturnType<typeof useSheetRoll>;

const ATTACK: RollTest = { kind: 'attack' };
const CHECK: RollTest = { kind: 'check' };

export function useSheetRoll(props: SheetProps, core: SheetCore) {
  const { character, onRoll, onRollForResult, rollMode = 'normal', rollWithDie, onDropDie, foretold, rollRules, inspirationEffect = 'reroll', onUseInspiration } = props;
  const { data, mods, heavy, spendsInspiration } = core;
  const [openAttacks, setOpenAttacks] = useState<ReadonlySet<string>>(() => new Set());
  const toggleAttack = (key: string) => setOpenAttacks((keys) => { const next = new Set(keys); if (!next.delete(key)) next.add(key); return next; });
  // What Add put on each attack's next damage roll, kept here: a tab must not drop a pick whose slot is spent.
  const riderPicks = useState<RiderPicks[0]>({});
  const spendForAdvantage = spendsInspiration(inspirationEffect) ? onUseInspiration : undefined;
  const rollConditions = mods.conditions;
  const [critFor, setCritFor] = useState<string | null>(null);
  // With the effects on the character: the attack a spell gives (Spiritual Weapon) is one of them.
  const derivedRows = deriveAttacks(data, mods.rolled);
  const attackNames = [
    ...(data.attacks ?? []).map((a) => a.name),
    ...(data.inventory ?? []).filter((row) => row.equipped).map((row) => row.name),
    ...derivedRows.map((a) => a.name),
  ];
  // A melee attack (reach 10 ft or less, or none given), as the Actions list reads it; an equipped item with no row counts as melee.
  const sameAttack = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const meleeAttack = (name: string) => {
    const row = (data.attacks ?? []).find((a) => sameAttack(a.name, name)) ?? derivedRows.find((a) => sameAttack(a.name, name));
    return !row || row.range == null || row.range <= 10;
  };
  // A hit on a paralyzed or unconscious creature from within 5 ft is a critical hit (utils/rules/attackAutomation.ts tableAutoCrit), read from the
  // selected token at the moment of the roll: no subscription, so the sheet does not draw again on every token move.
  const viewedMap = useOptionalCampaign()?.viewedMap ?? null;
  const autoCrit = (name: string) => {
    const s = useGameStore.getState();
    return tableAutoCrit({ tokens: Object.values(s.tokens), selectedTokenId: s.selectedTokenId, effects: s.effects, map: viewedMap }, character.id, meleeAttack(name));
  };
  // The attack whose damage brought a creature to 0 hit points (the server's `creature.reducedToZero` for this character): its
  // `after: 'critOrKill'` notes are said as after a critical hit, until the next attack roll. The kill is the last attack rolled's.
  const [killFor, setKillFor] = useState<string | null>(null);
  const lastAttack = useRef<string | null>(null);
  useEffect(() => {
    const onKill = (e: ReducedToZeroEvent) => { if (e.attackerCharacterId === character.id && lastAttack.current) setKillFor(lastAttack.current); };
    socketService.onCreatureReducedToZero(onKill);
    return () => socketService.off('creature.reducedToZero', onKill);
  }, [character.id]);
  // The campaign's Attack and damage rule after a weapon attack's roll (utils/rules/attackAutomation.ts): the attack whose damage is rolled at
  // once (`roll`, auto on a hit) or offered (`offer`), and the roll it follows (`at`), so each attack roll rolls its damage once.
  const damageRule = attackDamageMode(rollRules?.automation);
  const [hitFor, setHitFor] = useState<{ name: string; then: 'roll' | 'offer'; at: number } | null>(null);
  // The Armor Class of the creature selected on the map, where this client holds its stat block (the GM's); null otherwise.
  const targetAc = useGameStore((s) => {
    const token = s.selectedTokenId ? s.tokens[s.selectedTokenId] : undefined;
    const ac = token && token.characterId !== character.id ? token.statBlock?.ac : undefined;
    return typeof ac === 'number' ? ac : null;
  });
  const watchedRoll: SheetRollHandler | undefined = onRoll && ((expression, purpose, ...damageParts) => {
    const name = attackNames.find((n) => purpose === attackPurpose(n) || purpose.startsWith(`${attackPurpose(n)} (`));
    // Its damage rolled: the offer is taken.
    if (hitFor !== null && purpose.startsWith(`${hitFor.name} Damage`)) setHitFor(null);
    if (!name) {
      const answer = onRoll(expression, purpose, ...damageParts);
      // The critical hit is used up by a roll that is made: a refused one is rolled as critical again.
      if (critFor !== null && /\bcritical\)$/i.test(purpose) && purpose.startsWith(`${critFor} Damage (`)) {
        const used = () => setCritFor((now) => (now === critFor ? null : now));
        if (answer instanceof Promise) void answer.then((ok) => { if (ok) used(); });
        else used();
      }
      return answer;
    }
    setCritFor(null);
    setKillFor(null);
    setHitFor(null);
    lastAttack.current = name;
    if (!onRollForResult) return onRoll(expression, purpose);
    return onRollForResult(expression, purpose).then(({ made, result }) => {
      const d20 = result ? keptD20(result.breakdown) : null;
      // A natural 20, or lower where a feature says so (Improved Critical, weapon attacks only): a hit and a critical one, as the server reads it.
      const critical = d20 !== null && isCriticalHit(d20, spellAttackTest(purpose) ? undefined : critRangeOf(mods.rolled));
      const face = critical ? 20 : d20 === 1 ? 1 : null;
      const outcome = result ? attackOutcome(result.result, face, targetAc) : 'unknown';
      // Else a hit (or a roll not known to miss) on a creature that turns any hit within 5 ft into a critical one.
      if (critical || (face !== 1 && outcome !== 'miss' && autoCrit(name))) setCritFor(name);
      const then = result ? afterAttack(damageRule, outcome) : 'none';
      if (then !== 'none') setHitFor({ name, then, at: Date.now() });
      return made;
    });
  });
  // A skill's check names its skill and ability, for what features give it (Reliable Talent, Supreme Sneak); a custom skill (a tool) its name;
  // an ability's check its ability. The roll menu reads the same, so its die rolls what a click rolls.
  // A spell attack uses the casting ability: a heavy load (encumbrance variant) does not hinder it.
  const spellAttackTest = (purpose: string): RollTest | undefined => ([...(data.spellcasting?.spells ?? []), ...derivedRows.filter((row) => row.spellAttack)].some((sp) => purpose === attackPurpose(sp.name) || purpose.startsWith(`${attackPurpose(sp.name)} (`)) ? { kind: 'attack', spellAttack: true } : undefined);
  const checkTest = (purpose: string): RollTest | undefined => {
    const skill = FIFTH_EDITION_SKILLS.find((s) => `${s.label} Check` === purpose);
    if (skill) return { kind: 'check', ability: FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(skill.ability)], skill: skill.key };
    const custom = readCustomSkills(data).find((c) => `${c.name} Check` === purpose);
    if (custom) return { kind: 'check', ability: custom.ability, skill: custom.name };
    const ability = FIFTH_EDITION_ABILITY_NAMES.find((name) => `${name} check` === purpose.toLowerCase());
    return ability ? { kind: 'check', ability } : undefined;
  };
  const { roll: handleRoll, rollTest, rootProps: rollRoot, menu: rollMenu } = useSheetRolls(watchedRoll, character.gameSystem, rollMode, spendForAdvantage, {
    conditions: rollConditions, exhaustion: data.exhaustionLevel, automation: rollRules?.automation, rules: rollRules?.rules, sheet: data, effects: mods.rolled, characterId: character.id, testOf: (purpose) => spellAttackTest(purpose) ?? checkTest(purpose), heavyLoad: heavy,
  }, foretold?.use ? { values: foretoldRolls(data), use: foretold.use } : undefined,
  // Unless the campaign keeps conditions on rolls by hand the menu lists what a feature can add; by hand the roll's note says so (notes),
  // and the menu lists only the held dice, to give one up (a Bardic Inspiration die would otherwise block the next one for good).
  conditionsOnRollsMode(rollRules?.automation) !== 'manual'
    ? rollWithDie && { rows: (purpose, expression) => dieRows(data, dieRollKind(purpose), expression), use: rollWithDie, drop: onDropDie }
    : onDropDie && { rows: (purpose, expression) => dieRows(data, dieRollKind(purpose), expression).filter((r) => r.use.type === 'granted'), drop: onDropDie });
  const rollAttack = (expression: string, purpose: string) => rollTest(expression, purpose, spellAttackTest(purpose) ?? ATTACK);
  // A spell's attack and an item's Attack button send the d20 and the bonus: the dice effects add (Bless, Bane) go behind the d20 here.
  const rollAttackWith = (dice: string, expression: string, purpose: string) => rollAttack(expression.replace('1d20', `1d20${dice}`), purpose);
  const rollSpellAttack = (expression: string, purpose: string) => rollAttackWith(mods.bonusDice('attack.spell', 'attack.all'), expression, purpose);
  const rollItemAttack = (expression: string, purpose: string) => rollAttackWith(attackRollDice((data.attacks ?? []).find((a) => attackPurpose(a.name) === purpose) ?? {}, mods.rolled, data), expression, purpose);
  const rollCheck = (expression: string, purpose: string) => rollTest(expression, purpose, checkTest(purpose) ?? CHECK);
  return {
    roll: handleRoll, rollTest, rootProps: rollRoot, menu: rollMenu,
    rollAttack, rollAttackWith, rollSpellAttack, rollItemAttack, rollCheck,
    openAttacks, toggleAttack, riderPicks, critFor, killFor, hitFor,
  };
}
