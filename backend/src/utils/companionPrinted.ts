// Added for Mistwarden on 2026-12-26.
/**
 * A companion's stat block before it grew (companionGrowth.ts on the server). A token holds the grown numbers, so that all that
 * reads a stat block needs to know nothing of it, and beside them what was printed: `growth.printed` for its Armor Class and
 * hit points (null: it had none), `printed` on a trait or an action for its text. Without either, what stands there is printed.
 *
 * An editor opens `printedStatBlock` and saves that: what the DM types is always the printed text, and no number is ever
 * looked up among the grown ones. What its summoner's features gave it (`growth.boons`) goes with the grown numbers. Pure, and the same file in the browser and on the server.
 */

export const GROWN_FIELDS = ['ac', 'hpMax'] as const;
export const GROWN_LISTS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;
/** The numbers that grow inside a text: every "+N to hit", every "DC N ... saving throw", the bonus of the hit's own damage. */
export type TextNumber = 'attack' | 'saveDc' | 'damage';
type Change = (standing: number) => number;

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const TO_HIT = /[+\-−–]\s?\d+(?= to hit\b)/g;
const SAVE_DC = /\bDC \d+(?= (?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw\b)/gi;
/** "7 (1d8 + 3)": the average, the dice, their bonus. */
const DICE = String.raw`\d+ \((\d{1,3})d(\d{1,3})(\s*[+\-−–]\s*\d+)?\)`;
const FIRST_DICE = new RegExp(String.raw`\b${DICE}(?= (?:[a-z]+ or )?[a-z]+ damage\b)`, 'i');
/** Damage with dice or flat ("1 piercing damage"); the first of two alternatives may leave its type to the second. */
const AMOUNT = String.raw`(?:${DICE}|\d+)(?= (?:(?:[a-z]+ or )?(?:[a-z]+ ){0,2}damage\b|or \d+ \())`;
/** "Hit: ", "Hit: the target takes ", "Hit: The target is knocked prone and takes ". */
const HIT_DAMAGE = new RegExp(String.raw`^(Hit:[*_]*\s*(?:the (?:target|creature) (?:[a-z ,]*?\band )?takes )?)(${AMOUNT})`, 'i');
const OR_DAMAGE = new RegExp(String.raw`(\bor )(${AMOUNT})`, 'gi');
const SENTENCE_END = /\.\s+(?=[A-Z*_])|\n/;

/** A number as the text writes it: "+ 4", "−1"; none is 0. */
const numberIn = (text: string | undefined): number => Number((text ?? '0').replace(/[−–]/, '-').replace(/\s/g, ''));

function damageWith(amount: string, change: Change): string {
  const dice = new RegExp(DICE, 'i').exec(amount);
  if (!dice) return String(Math.max(0, change(Number(amount))));
  const [, count, sides, printed] = dice;
  const bonus = change(numberIn(printed));
  const average = Math.max(0, Math.floor((Number(count) * (Number(sides) + 1)) / 2) + bonus);
  return `${average} (${count}d${sides}${bonus === 0 ? '' : bonus < 0 ? ` - ${-bonus}` : ` + ${bonus}`})`;
}

/** One "Hit: ...": the damage right after it and each "or ..." beside it. After a "plus" only one of the hit's own type is. */
function hitWith(hit: string, change: Change): string {
  const first = HIT_DAMAGE.exec(hit);
  if (!first) return hit;
  const after = first[0].length;
  const typeAt = (at: number) => /^ ((?:[a-z]+ or )?(?:[a-z]+ ){0,2})damage\b/i.exec(hit.slice(at))?.[1].toLowerCase();
  const end = SENTENCE_END.exec(hit)?.index ?? hit.length;
  const rest = hit.slice(after).replace(OR_DAMAGE, (all: string, or: string, amount: string, ...more: unknown[]) => {
    const at = after + (more.find((m) => typeof m === 'number') as number);
    const own = at < end && (!/\bplus\b/i.test(hit.slice(after, at)) || typeAt(at + all.length) === typeAt(after));
    return own ? or + damageWith(amount, change) : all;
  });
  return first[1] + damageWith(first[2], change) + rest;
}

/** The text with its numbers changed. Damage is the hit's own; in a text with no "Hit:" (a breath, a burst) its first dice. */
export function withTextNumbers(text: string, { attack, saveDc, damage }: Partial<Record<TextNumber, Change>>, firstDice = false): string {
  let out = text;
  if (attack) out = out.replace(TO_HIT, (toHit) => { const n = attack(numberIn(toHit)); return n < 0 ? `-${-n}` : `+${n}`; });
  if (saveDc) out = out.replace(SAVE_DC, (dc) => `DC ${saveDc(Number(dc.slice(3)))}`);
  if (!damage) return out;
  if (firstDice || !/\bHit:/i.test(out)) return out.replace(FIRST_DICE, (dice) => damageWith(dice, damage));
  return out.split(/(?=\bHit:)/i).map((part) => hitWith(part, damage)).join('');
}

/** A block stored before 2026-12-26 kept [written, printed] pairs in the order its numbers stood, not the texts. */
function fromPairs(pairs: unknown): Change | undefined {
  if (!Array.isArray(pairs)) return undefined;
  const left = [...(pairs as Array<[number, number]>)];
  return (standing) => {
    const at = left.findIndex(([written]) => written === standing);
    const found = at >= 0 ? left.splice(at, 1)[0] : (pairs as Array<[number, number]>).find(([written]) => written === standing);
    return found?.[1] ?? standing;
  };
}

/** The stat block as it was printed, with nothing kept beside it; the same object where it has not grown. */
export function printedStatBlock<T>(statBlock: T): T {
  const block = rec(statBlock);
  const growth = rec(block.growth);
  const kept = rec(growth.printed);
  const next: Record<string, unknown> = { ...block };
  let grown = growth.printed !== undefined || growth.boons !== undefined;
  if (grown) {
    const { printed: _kept, boons: _given, ...rest } = growth;
    if (Object.keys(rest).length > 0) next.growth = rest;
    else delete next.growth;
  }
  if (kept.savingThrows === null) delete next.savingThrows;
  else if (kept.savingThrows !== undefined) next.savingThrows = kept.savingThrows;
  for (const key of GROWN_FIELDS) {
    if (kept[key] === undefined) continue;
    // A pair's 0 stands for no number.
    const value = Array.isArray(kept[key]) ? fromPairs(kept[key])!(Number(block[key])) || null : kept[key];
    if (value === null) delete next[key];
    else next[key] = value;
  }
  const pairs = { attack: fromPairs(kept.attack), saveDc: fromPairs(kept.saveDc), damage: fromPairs(kept.damage) };
  for (const list of GROWN_LISTS) {
    if (!Array.isArray(block[list])) continue;
    next[list] = (block[list] as unknown[]).map((entry) => {
      const { printed, ...rest } = rec(entry);
      if (typeof printed === 'string') {
        grown = true;
        return { ...rest, description: printed };
      }
      return typeof rest.description === 'string' ? { ...rest, description: withTextNumbers(rest.description, pairs, true) } : entry;
    });
  }
  return grown ? (next as T) : statBlock;
}
