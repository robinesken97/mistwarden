// Added for Mistwarden on 2026-12-26.
// ============================================
// The play page's log in the shape of the table's log (components/campaign/log): rolls and combat events go to logBlocks as they
// are. A sheet line (utils/logLine.ts) with a die becomes a roll row under the same head, one row per roll it names; a line without
// one is a system line.
// ============================================

import { logBlocks } from '@/components/campaign/log/logBlocks';
import { slotCaption } from '@/components/campaign/log/rollEntry';
import type { LogViewer } from '@/components/campaign/log/eventEntry';
import type { LogBlock, LogRow, LogSystemLine } from '@/components/campaign/log/model';
import type { DiceRolledEvent } from '@/types';
import { logParts } from '@/utils/logLine';
import { dieForExpression } from '@/utils/rollFormula';
import { displayExpression } from '@/utils/rollKinds';
import { SRD_SPELL_KINDS, spellKey } from '@/utils/spellKinds';
import type { PlayLogItem } from './playLogItems';
import type { PlayLogEntry } from './usePlayRolls';

type LineEntry = Extract<PlayLogEntry, { kind: 'line' }>;

/** The verb in the second line, as the table's log says "Cast". */
const DONE: Record<string, string> = { casts: 'Cast', uses: 'Used', drinks: 'Drunk', rolls: 'Rolled' };
const LEVEL = /^\d+(?:st|nd|rd|th) level$/;
/** Between two rolls of one line ("8d6 = 27 · heals 2d8 = 9"). */
const NEXT_ROLL = /\s+·\s+(?=(?:heals\s+)?\d*d\d)/;
/** "heals", the formula, then the total and what follows it, where the line knows one. */
const ROLL = /^(heals\s+)?(\d*d\d.*?)(?:\s*=\s*(-?\d+)(.*))?$/;

/** The rows of a line that rolled a die; null where it rolled none. */
function lineRows({ key, text, who }: LineEntry): LogRow[] | null {
  const parts = logParts(text, who);
  if (!parts || parts[parts.length - 2].text.trim() !== '·') return null;
  const rolls = parts[parts.length - 1].text.split(NEXT_ROLL).map((r) => r.match(ROLL));
  if (rolls.some((r) => !r)) return null;
  const verb = parts[1].text.trim();
  const done = DONE[verb] ?? verb.charAt(0).toUpperCase() + verb.slice(1);
  const what = parts[2].text;
  // The parenthesis after the thing: a cast's level is the roll's caption, the rest is said in the second line.
  const inside = parts.length > 5 ? parts[3].text.trim().slice(1, -1) : '';
  const said = inside ? inside.split(', ') : [];
  const level = verb === 'casts' && LEVEL.test(said[0] ?? '') ? said.shift()! : null;
  return rolls.map((r, i) => {
    const [, heals, expression, total, tail] = r!;
    // "healed 7" beside a healed 7 would say it twice.
    const filler = i === 0 && said.join(', ') !== `healed ${total}` ? said.join(', ') : '';
    const after = tail?.replace(/^\s*:?\s*/, '');
    const heal = !!heals || /^healed \d+$/.test(inside);
    return {
      key: i === 0 ? key : `${key}:${i + 1}`,
      ring: {
        kind: 'symbol',
        symbol: verb === 'casts' ? { kind: 'spell', name: what } : { kind: 'die', faces: dieForExpression(expression) },
        tone: (verb === 'casts' && SRD_SPELL_KINDS.get(spellKey(what))) || 'plain',
      },
      name: { text: what },
      states: [],
      second: [i > 0 && heals ? 'Healing' : done, filler, after].filter((t): t is string => !!t).map((t) => ({ kind: 'text', text: t })),
      middle: { show: { kind: 'term', expression: displayExpression(expression) }, caption: i === 0 && level ? slotCaption(level) : null, mode: null },
      result: total === undefined ? null : { kind: 'figure', value: Number(total), of: heal ? 'heal' : 'total', basis: 'rolled', applied: true, types: [] },
      tint: null,
      details: null,
    };
  });
}

const sentence = ({ key, text, timestamp }: LineEntry): LogSystemLine => ({ kind: 'system', key, at: timestamp, text: /[.!?]$/.test(text) ? text : `${text}.`, inkNumbers: true });

/** `items` oldest first (playLogItems). `userId`: the viewer, whose local rolls and lines these are. `kept`: as logBlocks takes it. */
export function playLogBlocks(items: readonly PlayLogItem[], viewer: LogViewer, userId: string, kept?: Map<string, string>): LogBlock[] {
  const rows = new Map<string, LogRow[]>();
  const lines: LogSystemLine[] = [];
  const merged = items.flatMap((item) => {
    if (item.kind !== 'line') return [item];
    const made = lineRows(item);
    if (!made) {
      lines.push(sentence(item));
      return [];
    }
    rows.set(item.key, made);
    // A stand-in that gets the line its place and head; its own row is replaced below.
    const roll: DiceRolledEvent = { userId, userName: item.who!, characterName: item.who!, expression: '', result: 0, breakdown: { expression: '', total: 0, formula: '', rolls: [] }, purpose: null, timestamp: item.timestamp, secret: false };
    return [{ key: item.key, kind: 'roll' as const, roll }];
  });
  return logBlocks(merged, viewer, kept, lines).map((block) => (block.kind === 'group'
    ? { ...block, entries: block.entries.map((entry) => ({ ...entry, rows: rows.get(entry.key) ?? entry.rows })) }
    : block));
}
