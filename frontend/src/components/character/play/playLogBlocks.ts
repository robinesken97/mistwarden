// Added for Mistwarden on 2026-12-26.
// ============================================
// The play page's log in the shape of the table's log (components/campaign/log): rolls, combat events and sheet lines go to
// sheetLines.ts. Only here the sheet is at hand, so a row that would wear the general dice wears its thing's own symbol.
// A line that makes no row is a system line.
// ============================================

import type { LogViewer } from '@/components/campaign/log/eventEntry';
import type { LogBlock, LogRow, LogSystemLine } from '@/components/campaign/log/model';
import { sheetBlocks } from '@/components/campaign/log/sheetLines';
import type { FifthEditionCharacterData } from '@/types';
import { carriedGlyph, classSymbol, itemSymbol } from '@/utils/libraryRowContent';
import { choiceSymbol } from '@/utils/optionIcons';
import { rollKindLabel } from '@/utils/rollKinds';
import { OVERCHANNEL } from '@/utils/rules/effects/castingOptions';
import { SRD_FEATURES } from '@/utils/rules/effects/srdFeatures';
import type { PlayLogItem } from './playLogItems';
import type { PlayLogEntry } from './usePlayRolls';

type LineEntry = Extract<PlayLogEntry, { kind: 'line' }>;
type Sheet = Partial<Pick<FifthEditionCharacterData, 'inventory' | 'classes'>>;

/** A potion's, a carried item's or a class feature's own picture; null where the row's thing is none of them. */
function ownSymbol(row: LogRow, sheet: Sheet | undefined): string | null {
  const name = row.name.text;
  const second = row.second.map((p) => (p.kind === 'text' ? p.text : ''));
  if (second[0] === 'Drunk') return itemSymbol('potion').src;
  const item = sheet?.inventory?.find((i) => i.name === name);
  if (item) return carriedGlyph(item);
  if (name === OVERCHANNEL) return choiceSymbol('wizard').src;
  const end = `:${name.toLowerCase()}`;
  const of = Object.keys(SRD_FEATURES).filter((key) => key.startsWith('class:') && key.endsWith(end)).map((key) => key.split(':')[1]);
  const mine = (sheet?.classes ?? []).map((c) => c.name.toLowerCase());
  const cls = of.find((c) => mine.includes(c)) ?? (of[0] === '*' ? mine[0] : of[0]);
  if (cls) return classSymbol({ name: cls }).src;
  return second.some((t) => t.endsWith('charges left')) ? itemSymbol('').src : null;
}

const sentence = ({ key, text, timestamp }: LineEntry): LogSystemLine => ({ kind: 'system', key, at: timestamp, text: /[.!?]$/.test(text) ? text : `${text}.`, inkNumbers: true });

/** `items` oldest first (playLogItems). `userId`: the viewer, whose lines these are. `kept`: as logBlocks takes it. */
export function playLogBlocks(items: readonly PlayLogItem[], viewer: LogViewer, userId: string, kept?: Map<string, string>, sheet?: Sheet): LogBlock[] {
  const said: LogSystemLine[] = [];
  const hitDice = new Set<string>();
  const merged = items.map((item) => {
    if (item.kind === 'roll' && rollKindLabel(item.roll).kind === 'hitdie') hitDice.add(item.key);
    if (item.kind !== 'line') return item;
    said.push(sentence(item));
    return { kind: 'line' as const, key: item.key, who: item.who ?? '', text: item.text, at: item.timestamp, userId };
  });
  const own = (row: LogRow): LogRow => {
    if (row.ring.kind !== 'symbol' || row.ring.symbol.kind !== 'die') return row;
    if (hitDice.has(row.key)) return { ...row, ring: { ...row.ring, symbol: { ...row.ring.symbol, own: true } } };
    const src = ownSymbol(row, sheet);
    if (!src) return row;
    // A drink helps: the green ring its inventory row has.
    const tone = row.second[0]?.kind === 'text' && row.second[0].text === 'Drunk' ? 'helps' : row.ring.tone;
    return { ...row, ring: { ...row.ring, tone, symbol: { kind: 'item', src } } };
  };
  return sheetBlocks(merged, viewer, kept, said).map((block) => (block.kind === 'group'
    ? { ...block, entries: block.entries.map((entry) => ({ ...entry, rows: entry.rows.map(own) })) }
    : block));
}
