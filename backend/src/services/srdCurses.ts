// Added for Mistwarden on 2026-12-25.
/**
 * The cursed items of SRD 5.1, with what each curse says in short, what it binds and when it shows itself.
 *
 * "A creature can also voluntarily end attunement ..., unless the item is cursed" (Magic Items, Attunement): all four bind the
 * attunement. The rest is each item's text:
 * - Armor of Vulnerability: "a fact that is revealed only when an identify spell is cast on the armor or you attune to it";
 *   "removing the armor fails to end the curse", so it may be taken off.
 * - Berserker Axe: "becoming attuned to it extends the curse to you".
 * - Demon Armor: "Once you don this cursed armor, you can't doff it", so it shows itself when put on.
 * - Shield of Missile Attraction: "Attuning to it curses you"; "Removing the shield fails to end the curse".
 *
 * A player reads the library text of an item their sheet links to (GET /:itemId), and these four texts tell the curse. So the
 * DM gives them unidentified only (services/itemCurses.ts, itemSecrets.ts).
 */

import type { Curse, IdentifyWay } from '../validators/itemSecrets';

const SRD_CURSES: Readonly<Record<string, Omit<Curse, 'bindsAttunement'> & { identifyTells?: true }>> = {
  'armor of vulnerability': {
    text: 'You are vulnerable to two of the three damage types bludgeoning, piercing and slashing: those the armor gives no resistance to. Taking the armor off does not end the curse.',
    bindsWearing: false, revealOn: 'attune', identifyTells: true,
  },
  'berserker axe': {
    text: 'You are unwilling to part with the axe. You have disadvantage on attack rolls with other weapons, unless no foe is within 60 feet of you that you can see or hear. When a hostile creature damages you, a failed DC 15 Wisdom saving throw makes you go berserk.',
    bindsWearing: false, revealOn: 'attune',
  },
  'demon armor': {
    text: 'You can\'t doff the armor. While wearing it, you have disadvantage on attack rolls against demons and on saving throws against their spells and special abilities.',
    bindsWearing: true, revealOn: 'equip',
  },
  'shield of missile attraction': {
    text: 'When a ranged weapon attack is made against a target within 10 feet of you, you become the target instead. Taking the shield off does not end the curse.',
    bindsWearing: false, revealOn: 'attune',
  },
};

const keyOf = (name: string): string => name.trim().toLowerCase();

/** The curse an SRD item has, by its name in the library; null for any other item. */
export function srdCurse(itemName: string): Curse | null {
  const known = SRD_CURSES[keyOf(itemName)];
  return known ? { text: known.text, bindsAttunement: true, bindsWearing: known.bindsWearing, revealOn: known.revealOn } : null;
}

/** Whether identifying the item tells its curse. `name` is the row's, which may name its base too: "Armor of Vulnerability (Plate)". */
export const identifyTellsCurse = (name: string, how: IdentifyWay): boolean =>
  !!SRD_CURSES[keyOf(name.replace(/\s*\([^()]*\)\s*$/, ''))]?.identifyTells && (how === 'spell' || how === 'attuned');
