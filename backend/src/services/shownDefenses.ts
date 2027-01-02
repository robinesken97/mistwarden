// Added for Mistwarden on 2027-01-02.
/**
 * What a creature is immune, resistant and vulnerable to, in words, for a feature that shows it to its holder (model.ts
 * `showsDefenses`): as the rules count it in a hit, from its sheet or form, its stat block and the table's effects on it.
 */

import { heldEffectsOn, immuneConditions, sheetWithoutHiddenConditions, FIFTH_EDITION_CONDITIONS } from '../utils/sheetConditions';
import { formDefenses } from '../utils/creatureForms';
import { formOfToken } from '../utils/creatureState';
import { collectModifiers } from '../utils/rules/effects/evaluate';
import { DAMAGE_TYPES, type Effect } from '../utils/rules/effects/model';
import { petrifiedDefenses, statBlockDefenses, type DefenseLevel, type Resist } from '../utils/rules/effects/res';
import { prisma } from '../config/database';
import type { Token } from '../websocket/shared';
import { sheetOf } from './combatEvents';
import { defensesOnSheet } from './transform';

export interface ShownDefenses { immunities: string[]; resistances: string[]; vulnerabilities: string[]; conditions: string[] }

/** "fire", "bludgeoning, piercing, slashing from nonmagical attacks that aren't silvered". */
function wordsOf(m: Resist): string {
  const types = m.damage.length === DAMAGE_TYPES.length ? 'all damage' : m.damage.join(', ');
  const made = m.nonmagical ? `from nonmagical ${m.attacks ? 'attacks' : 'damage'}${m.except ? ` that ${m.attacks ? 'aren\'t' : 'isn\'t'} ${m.except}` : ''}` : m.attacks ? 'from attacks' : '';
  return [types, made, m.fromSpells && 'from spells', m.fromTraps && 'from traps', m.notMagicWeapons && 'but not from magical or silvered weapons'].filter(Boolean).join(' ');
}

/** `open`: what the players may be told. `all`: with what effects and conditions hidden from them give, the DM's. `unread`: text of the stat block no rule reads. */
export async function defensesShown(campaignId: string, token: Token): Promise<{ open: ShownDefenses; all: ShownDefenses; unread: string[] }> {
  const held = await heldEffectsOn(prisma, campaignId, token.characterId ? { characterId: token.characterId } : { tokenId: token.id });
  const whole = (await sheetOf(campaignId, token))?.data;
  const printed = whole ? null : statBlockDefenses(token.statBlock);
  const hiddenConditions = new Set((token.hiddenConditions ?? []).map((c) => c.toLowerCase()));
  const read = async (sheet: unknown, applied: typeof held, conditions: readonly string[]): Promise<ShownDefenses> => {
    const effects = [...applied.map((h) => h.effect), ...(sheet ? [] : formDefenses(formOfToken(token)))] as Effect[];
    const mods = printed ? [...printed.modifiers, ...petrifiedDefenses(conditions), ...collectModifiers({ applied: effects })] : (await defensesOnSheet(sheet, effects)).modifiers;
    const of = (level: DefenseLevel) => [...new Set(mods.flatMap(({ modifier: m }) => (m.kind === 'resist' && m.level === level && m.damage.length > 0 ? [wordsOf(m)] : [])))]
      .sort((a, b) => a.split(' ').length - b.split(' ').length || a.localeCompare(b));
    return {
      immunities: of('immunity'), resistances: of('resistance'), vulnerabilities: of('vulnerability'),
      conditions: immuneConditions(FIFTH_EDITION_CONDITIONS, { sheet, ...(!sheet && { statBlock: token.statBlock }), applied }).map((c) => FIFTH_EDITION_CONDITIONS.find((n) => n.toLowerCase() === c.condition.toLowerCase()) ?? c.condition),
    };
  };
  const own = (Array.isArray(token.conditions) ? token.conditions : []).map(String);
  const open = own.filter((c) => !hiddenConditions.has(c.toLowerCase()));
  return { open: await read(sheetWithoutHiddenConditions(whole), held.filter((h) => !h.hidden), open), all: await read(whole, held, [...own, ...(token.hiddenConditions ?? [])]), unread: printed?.unread ?? [] };
}

/** In one line: "immune to poison; vulnerable to thunder; cannot be charmed". */
export function defensesText({ immunities, resistances, vulnerabilities, conditions }: ShownDefenses): string {
  return [
    immunities.length > 0 && `immune to ${immunities.join('; ')}`, resistances.length > 0 && `resistant to ${resistances.join('; ')}`, vulnerabilities.length > 0 && `vulnerable to ${vulnerabilities.join('; ')}`,
    conditions.length > 0 && `cannot be ${conditions.map((c) => c.toLowerCase()).join(', ')}`,
  ].filter((part) => part !== false).map((part, i) => (i > 0 ? part.replace(/^./, (c) => c.toUpperCase()) : part)).join('. ') || 'no immunity, resistance or vulnerability';
}
