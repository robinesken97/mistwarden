// Added for Mistwarden on 2026-12-26.
// ============================================
// What a sheet did ("Mira casts Fireball (3rd level) · 8d6 = 27", utils/logLine.ts) in the shape of the log: a cast, with a die or
// without, and any other line with a die is a row under its turn's head, one row per roll it names. What the server tells itself (its
// roll of the cast's damage, the cast's event) is said once, the server's way. The table's log and the play page's both come here.
// ============================================

import { HEAD_GAP_MS, logBlocks } from './logBlocks';
import { rollName, type LogViewer } from './eventEntry';
import { slotCaption } from './rollEntry';
import type { LogBlock, LogResult, LogRow, LogSaid } from './model';
import type { DiceRolledEvent } from '@/types';
import type { MergedLogItem } from '@/utils/combatEventRows';
import { logParts } from '@/utils/logLine';
import { dieForExpression } from '@/utils/rollFormula';
import { displayExpression, rollKindLabel, rollParts } from '@/utils/rollKinds';
import { DAMAGE_TYPES } from '@/utils/rules/effects/model';
import { SRD_SPELL_KINDS, spellKey } from '@/utils/spellKinds';

export interface SheetLine {
  kind: 'line';
  /** Also the key of what says it as written (`said`). */
  key: string;
  /** The name the line starts with. */
  who: string;
  text: string;
  at: string;
  /** Who sent it. */
  userId: string | null;
  /** A line with a die stays as said where no roll of the server's is it. */
  keep?: true;
  /** No member but its sender is told it: a hidden creature's, or a secret roll's. */
  secret?: boolean;
}

type Item = MergedLogItem<DiceRolledEvent> | SheetLine;

/** The verb in the second line, as the table's log says "Cast". */
const DONE: Record<string, string> = { casts: 'Cast', uses: 'Used', drinks: 'Drunk', rolls: 'Rolled' };
const LEVEL = /\b\d+(?:st|nd|rd|th) level\b/;
/** Between two rolls of one line ("8d6 = 27 · heals 2d8 = 9"). */
const NEXT_ROLL = /\s+·\s+(?=(?:heals\s+)?\d*d\d)/;
/** "heals", the formula, then the total and what follows it, where the line knows one. */
const ROLL = /^(heals\s+)?(\d*d\d.*?)(?:\s*=\s*(-?\d+)(.*))?$/;
/** A filler that only says the damage the total says again (Overchannel). */
const TAKES = /^takes (\d+) (\w+) damage$/;
/** How far apart the sheet's line and the server's telling of the same cast may stand. */
// shortcut: by time, name and numbers; a cast id sent with the line and its rolls would tell them apart for certain.
const NEAR_MS = 60_000;
/** How far the server's time of a cast may stand after the line that types its dice. */
const CLOCK_MS = 2_000;

interface LineRoll { heals: boolean; expression: string; total: number | null; after: string }
interface Line { verb: string; what: string; inside: string; said: string[]; level: string | null; rolls: LineRoll[] }

/** A line that makes rows: a cast, or anything with a die; null for every other text. */
export function readLine(text: string, who: string): Line | null {
  const parts = logParts(text, who);
  if (!parts) return null;
  let verb = parts[1].text.trim();
  const rolled = parts[parts.length - 2].text.trim() === '·';
  const found = rolled ? parts[parts.length - 1].text.split(NEXT_ROLL).map((r) => r.match(ROLL)) : [];
  if (found.some((r) => !r) || (!rolled && verb !== 'casts')) return null;
  // The parenthesis after the thing: a cast's level is its caption, the rest is said in the second line.
  const inside = parts.length > (rolled ? 5 : 3) ? parts[3].text.trim().slice(1, -1) : '';
  let said = inside ? inside.split(', ') : [];
  // A total typed from real dice is a cast, said with 'rolls' beside the server's own telling (useSheetActions); a table's roll goes on after its total.
  if (verb === 'rolls' && found.every((r) => !r![4]) && (said.includes('typed') || SRD_SPELL_KINDS.has(spellKey(parts[2].text)))) {
    verb = 'casts';
    if (!said.includes('typed')) said.push('typed');
  }
  // Worded as the event's row words it (eventEntry.ts castParts).
  if (verb === 'casts') said = said.filter((t) => t !== '10 minutes longer').map((t) => (t === 'ritual' ? 'Ritual' : t.replace(/^from /, '')));
  const level = verb === 'casts' && LEVEL.exec(said[0] ?? '')?.[0] === said[0] ? said.shift() ?? null : null;
  return {
    verb, what: parts[2].text, inside, said, level,
    rolls: found.map((r) => ({ heals: !!r![1], expression: r![2], total: r![3] === undefined ? null : Number(r![3]), after: r![4]?.replace(/^\s*:?\s*/, '') ?? '' })),
  };
}

function rowsOf(key: string, { verb, what, inside, said, level, rolls }: Line, kept: readonly number[]): LogRow[] {
  const done = DONE[verb] ?? verb.charAt(0).toUpperCase() + verb.slice(1);
  const casts = verb === 'casts';
  const tone = (casts && SRD_SPELL_KINDS.get(spellKey(what))) || 'plain';
  const row = (i: number, expression: string | null, second: Array<string | false | undefined>, result: LogResult | null): LogRow => ({
    key: i === 0 ? key : `${key}:${i + 1}`,
    ring: { kind: 'symbol', symbol: casts ? { kind: 'spell', name: what } : { kind: 'die', faces: dieForExpression(expression!) }, tone },
    name: { text: what },
    states: [],
    second: second.filter((t): t is string => !!t).map((t) => ({ kind: 'text', text: t })),
    middle: expression === null
      ? level ? { show: null, caption: slotCaption(level), mode: null } : null
      : { show: { kind: 'term', expression: displayExpression(expression) }, caption: i === 0 && level ? slotCaption(level) : null, mode: null },
    result,
    tint: null,
    details: null,
  });
  if (rolls.length === 0) return [row(0, null, [done, said.join(', ')], null)];
  return kept.map((i) => {
    const { heals, expression, total, after } = rolls[i];
    const takes = i === 0 ? TAKES.exec(said.join(', ')) : null;
    const type = takes && Number(takes[1]) === total ? DAMAGE_TYPES.find((t) => t === takes[2]) : undefined;
    // "healed 7" beside a healed 7, or the damage taken beside its total, would say it twice.
    const filler = i === 0 && !type && said.join(', ') !== `healed ${total}` ? said.join(', ') : '';
    const of = type ? 'damage' : heals || /^healed \d+$/.test(inside) ? 'heal' : 'total';
    return row(i, expression, [i > 0 && heals ? 'Healing' : done, filler, after],
      total === null ? null : { kind: 'figure', value: total, of, basis: 'rolled', applied: true, types: type ? [{ type, amount: null }] : [] });
  });
}

const near = (a: string, b: string, within = NEAR_MS) => Math.abs(Date.parse(a) - Date.parse(b)) <= within;
const bare = (expression: string) => expression.replace(/\s+/g, '').toLowerCase();

/** Whether a roll of the server's is this roll of the line: the same sender and sheet, the same spell, level, dice and total. */
function isRoll(roll: DiceRolledEvent, line: SheetLine, { what, level }: Line, own: LineRoll): boolean {
  const { kind, label } = rollKindLabel(roll);
  if (kind !== (own.heals ? 'heal' : 'damage')) return false;
  const spell = rollParts(kind, label).what;
  const at = LEVEL.exec(roll.purpose ?? '')?.[0];
  return roll.userId === line.userId && rollName(roll).text === line.who && (spell === what || spell.startsWith(`${what} (`))
    && bare(roll.expression) === bare(own.expression) && (own.total === null || roll.result === own.total) && (!level || !at || level === at) && near(roll.timestamp, line.at);
}

/** Whether an event is the cast a line says. */
function isCast(item: Extract<Item, { kind: 'event' }>, line: SheetLine, { what, level }: Line, within?: number): boolean {
  const { spell, actor, createdAt } = item.event;
  if (spell?.name !== what || (actor?.name !== line.who && (actor as { realName?: string } | null)?.realName !== line.who) || !near(createdAt, line.at, within)) return false;
  return !level || !spell.slotLevel || Number.parseInt(level, 10) === spell.slotLevel;
}

/** Items and lines in one list by their times, each keeping its own order. */
export function withLines(items: ReadonlyArray<MergedLogItem<DiceRolledEvent>>, lines: readonly SheetLine[]): Item[] {
  const out: Item[] = [];
  let next = 0;
  for (const item of items) {
    const at = Date.parse(item.kind === 'event' ? item.event.createdAt : item.roll.timestamp);
    for (; next < lines.length && Date.parse(lines[next].at) < at; next++) out.push(lines[next]);
    out.push(item);
  }
  return [...out, ...lines.slice(next)];
}

/**
 * logBlocks over items and sheet lines, both in their own order, oldest first. `said` holds what every line says as written: the
 * lines that became rows, or that the server tells itself, leave it.
 */
export function sheetBlocks(items: readonly Item[], viewer: LogViewer, kept?: Map<string, string>, said: readonly LogSaid[] = []): LogBlock[] {
  const rolls = items.flatMap((i) => (i.kind === 'roll' ? [{ key: i.key, roll: i.roll }] : i.kind === 'event' ? i.rolls.map((roll) => ({ key: '', roll })) : []));
  const events = items.filter((i): i is Extract<Item, { kind: 'event' }> => i.kind === 'event');
  const claimed = new Set<object>();
  const rows = new Map<string, { rows: LogRow[]; line: SheetLine }>();
  const gone = new Set<string>();
  /** Totals typed from real dice for a cast the server told, by its event: they stand in that cast's row. */
  const typed = new Map<string, LogRow[]>();
  /** What a dropped line said that the server's roll does not, by that roll's row. */
  const extra = new Map<string, string[]>();
  // The fight of what came before: a line names no round of its own.
  let fight: DiceRolledEvent['fight'];
  let fighter = '';
  let fightAt = 0;

  const merged = items.flatMap((item): MergedLogItem<DiceRolledEvent>[] => {
    if (item.kind === 'roll') {
      fight = item.roll.fight;
      fighter = rollName(item.roll).text;
      fightAt = Date.parse(item.roll.timestamp);
      return [item];
    }
    if (item.kind === 'event') {
      const { round, turn } = item.event;
      fight = round === null ? undefined : { round, turn: turn && 'tokenId' in turn ? turn : null };
      fighter = '';
      fightAt = Date.parse(item.event.createdAt);
      return [item];
    }
    const line = readLine(item.text, item.who);
    if (!line) return [];
    if (line.rolls.length === 0) {
      const cast = events.find((e) => !claimed.has(e) && isCast(e, item, line));
      if (cast) {
        claimed.add(cast);
        gone.add(item.key);
        return [];
      }
    }
    if (line.rolls.length > 0 && line.said.includes('typed')) {
      // The dice are thrown and typed after the cast is told: the newest such cast before the line, as long ago as the turn's head holds.
      const cast = events.filter((e) => !claimed.has(e) && e.event.kind === 'cast' && e.rolls.length === 0 && isCast(e, item, line, HEAD_GAP_MS)
        && Date.parse(e.event.createdAt) <= Date.parse(item.at) + CLOCK_MS).pop();
      if (cast) {
        claimed.add(cast);
        gone.add(item.key);
        typed.set(cast.key, rowsOf(item.key, line, line.rolls.map((_, i) => i)));
        return [];
      }
    }
    const open: number[] = [];
    line.rolls.forEach((own, i) => {
      const found = rolls.find((r) => !claimed.has(r.roll) && isRoll(r.roll, item, line, own));
      if (!found) {
        open.push(i);
        return;
      }
      claimed.add(found.roll);
      // What else the line says (Metamagic, a spell's source) goes to the server's row.
      if (found.key && i === 0 && line.said.length > 0) extra.set(found.key, line.said);
    });
    if (line.rolls.length > 0 && open.length === 0) {
      gone.add(item.key);
      return [];
    }
    // A line the chat keeps stays a message where the server told none of its dice; a typed total has no other row.
    if (item.keep && line.rolls.length > 0 && open.length === line.rolls.length && !line.said.includes('typed')) return [];
    gone.add(item.key);
    rows.set(item.key, { rows: rowsOf(item.key, line, open), line: item });
    // Past the gap that ends a head, what came before says nothing about this line's fight.
    if (Date.parse(item.at) - fightAt > HEAD_GAP_MS) fight = undefined;
    fightAt = Date.parse(item.at);
    const turn = fight?.turn && (fight.turn.name === item.who || fight.turn.realName === item.who) ? fight.turn : null;
    const tokenId = fight && fighter === item.who ? fight.tokenId : turn?.tokenId;
    // A stand-in that gets the line its place and head; its rows are put in below.
    const roll: DiceRolledEvent = {
      userId: item.userId, userName: item.who, characterName: item.who, expression: '', result: 0, breakdown: { expression: '', total: 0, formula: '', rolls: [] }, purpose: null,
      timestamp: item.at, secret: !!item.secret, ...(fight && { fight: { round: fight.round, turn, ...(tokenId && { tokenId }) } }),
    };
    return [{ key: item.key, kind: 'roll', roll }];
  });

  const withExtra = (row: LogRow): LogRow => {
    const more = extra.get(row.key)?.filter((text) => !row.second.some((p) => p.kind === 'text' && p.text === text));
    return more?.length ? { ...row, second: [...row.second, ...more.map((text) => ({ kind: 'text' as const, text }))] } : row;
  };
  return logBlocks(merged, viewer, kept, said.filter((s) => !gone.has(s.key))).map((block) => (block.kind === 'group'
    ? {
      ...block,
      entries: block.entries.map((entry) => {
        const hand = typed.get(entry.key);
        if (hand) {
          const [cast] = entry.rows;
          return {
            ...entry,
            rows: hand.map((row, i) => (i > 0 ? row : {
              ...cast, second: [...cast.second, { kind: 'text' as const, text: 'typed' }],
              middle: row.middle && { ...row.middle, caption: cast.middle?.caption ?? null }, result: row.result,
            })),
          };
        }
        const made = rows.get(entry.key);
        return made ? { ...entry, rows: made.rows, line: { text: made.line.text, userId: made.line.userId } } : { ...entry, rows: entry.rows.map(withExtra) };
      }),
    }
    : block));
}
