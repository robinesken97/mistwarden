// Added for Mistwarden on 2026-12-13.
/**
 * Rolling a roll-menu row that spends a feature (featureBlocks.ts DieUse): a
 * feature's dice action, a granted die, or the extra d20 of a feature.
 *
 * At a table the roll carries what it spends and the server pays and rolls it
 * (services/dice.ts: `dieAction`, `grantedDie`, `extraD20`). Where the sheet
 * has no table, the server is asked to pay first (`POST
 * /characters/:id/feature-dice/spend`, `.../granted-dice/spend`) and the page
 * rolls what it was told. Both name the roll as the server does, so the log
 * reads the same either way.
 */

import api from '@/services/api';
import type { DiceRollEvent } from '@/types';
import { dieRollKind, grantedDieFields, type DieUse } from '@/utils/featureBlocks';
import { MISS_HITS, NO_DISADVANTAGE, dieAmount } from '@/utils/rules/effects/dice';
import { withForetoldD20 } from '@/utils/foretold';
import { dieRollsNone, extraD20Expression, grantedDieText } from '@/utils/rules/fifthEdition';

/** The roll for `characterId` at a table: `expression` and `purpose` are the Normal roll the menu was opened on. */
export function tableDieRoll(characterId: string, use: DieUse, expression: string, purpose: string): DiceRollEvent {
  const kind = dieRollKind(purpose) ?? undefined;
  const base = { expression, purpose, ...(kind && { kind }) };
  // A granted die is rolled alone, as a dice action's die is: the roll was seen, and this is the die added to it.
  if (use.type === 'granted') return { ...base, expression: `1${grantedDieText(use.die)}`, ...grantedDieFields(characterId, use.die, true) };
  if (use.type === 'extraD20') return { ...base, extraD20: { characterId, featureIndex: use.index, featureName: use.name } };
  // It counts as what it shows: the roll is made with it, and the server reads the number off the sheet.
  if (use.type === 'ahead') return { ...base, ahead: { characterId, id: use.id } };
  // A die rolled alone: the server reads its size off the feature, so the one sent is only a placeholder it replaces.
  return { ...base, expression: dieRollsNone(use.do) ? expression : `1d${use.sides ?? 4}`, dieAction: { characterId, featureIndex: use.index, featureName: use.name, ...(use.picks && { picks: use.picks }) } };
}

/**
 * Without a table: pays on the server, then gives the roll to make here. Throws with the server's reason when it is refused, and
 * when the roll cannot be made as asked (a d20 test with advantage as the d20 that counts as 20).
 */
export async function offTableDieRoll(characterId: string, use: DieUse, expression: string, purpose: string): Promise<{ expression: string; purpose: string }> {
  const kind = dieRollKind(purpose);
  if (!kind) throw new Error('This is not a roll a feature can add to');
  if (use.type === 'ahead') throw new Error('A die rolled ahead is used at the table');
  if (use.type === 'granted') {
    await api.spendGrantedDie(characterId, use.die.index, { die: use.die.die, from: use.die.from, featureName: use.die.featureName }, kind);
    return { expression: `1${grantedDieText(use.die)}`, purpose: `${purpose} (+${grantedDieText(use.die)} ${use.die.featureName} from ${use.die.from})` };
  }
  if (use.type === 'extraD20') {
    const extra = extraD20Expression(expression);
    if (!extra) throw new Error('An extra d20 is rolled for a d20 test, with the d20 first');
    await api.spendFeatureDie(characterId, 'extraD20', use.index, use.name, kind);
    return { expression: extra, purpose: `${purpose} (Extra d20: ${use.name})` };
  }
  if (use.do === 'set20') {
    const given = withForetoldD20(expression, 20);
    if (!given) throw new Error('A d20 that counts as 20 is for a plain d20 test, not one with advantage or disadvantage');
    await api.spendFeatureDie(characterId, 'die', use.index, use.name, kind);
    return { expression: given, purpose: `${purpose} (The d20 counts as 20: ${use.name})` };
  }
  if (use.do === 'hit' || use.do === 'straight') {
    await api.spendFeatureDie(characterId, 'die', use.index, use.name, kind);
    // No die is thrown: the attack was, and a d20 here could read as a critical hit.
    return { expression: '0', purpose: `${purpose} (${use.do === 'hit' ? MISS_HITS : NO_DISADVANTAGE}: ${use.name})` };
  }
  if (use.do === 'reroll') {
    if (!extraD20Expression(expression)) throw new Error('A reroll is for a d20 test, with the d20 first');
    await api.spendFeatureDie(characterId, 'die', use.index, use.name, kind);
    return { expression, purpose: `${purpose} (Rerolled: ${use.name}, the new roll counts)` };
  }
  const { die } = await api.spendFeatureDie(characterId, 'die', use.index, use.name, kind, ...(use.picks ? [use.picks] : []));
  if (!die?.sides && !die?.flat) throw new Error(`${use.name} gives no die`);
  // The server's number is for all the picks already.
  const amount = dieAmount(die);
  return { expression: amount.replace(/^d/, '1d'), purpose: `${purpose} (${use.do === 'add' ? '+' : '-'}${amount} ${use.name})` };
}
