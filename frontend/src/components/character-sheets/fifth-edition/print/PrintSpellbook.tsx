/**
 * A 5E character's spellbook as paper: cards, nine to a page, or a list by
 * level with the full text.
 *
 * A spell added from the library prints the library's stats and text, read
 * through the campaign's spell endpoints as this reader: an imported text the
 * server keeps from them prints as a hint instead, never the text. A spell
 * typed by hand, or one whose library row is gone, prints what the sheet
 * holds. Styles: styles/print.css.
 */

import { useLayoutEffect, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { ArrowRightFromLine, CircleStar, Clock, Hand, Hourglass, Ruler } from 'lucide-react';
import { api } from '@/services/api';
import { useLinkedSpells } from '../components/LibraryLink';
import { Ico, Parts, PrintPicture } from './PrintSymbol';
import StateIcon from '@/components/ui/StateIcon';
import { spellSymbol } from '@/utils/libraryRowContent';
import { CARD_TEXT_MAX, cardText, collectPrintSpells, inPages, type PrintSpellRow } from '@/utils/printSpells';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';

export type SpellbookLayout = 'cards' | 'list';

export interface PrintSpell {
  row: PrintSpellRow;
  /** The library row the link resolves to for this reader; null for a spell typed by hand or one gone. */
  library: SpellSummary | null;
  /** The text; null when there is none to print (typed by hand, kept from this reader, or not read). */
  text: string | null;
  /** The server keeps this spell's text from this reader. */
  withheld: boolean;
}

export const TEXT_WITHHELD = 'Text available to the DM';

/** The spells and their texts as this reader may read them; `ready` once every read settled. */
export function usePrintSpells(character: Character): { spells: PrintSpell[]; ready: boolean } {
  const campaignId = character.campaignId ?? null;
  const rows = collectPrintSpells(character.data as FifthEditionCharacterData);
  const { linked: resolved, loading } = useLinkedSpells(campaignId, rows);
  const ids = [...new Set(resolved.flatMap((s) => (s ? [s.id] : [])))];
  // Same key as the library's own detail view, so a text read there is reused.
  const texts = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['campaign-spell', campaignId, id],
      queryFn: () => api.getCampaignSpell(campaignId!, id),
      retry: false,
    })),
  });
  const byId = new Map(ids.map((id, i) => [id, texts[i]]));
  const spells = rows.map((row, i) => {
    const library = resolved[i];
    const full = library ? byId.get(library.id)?.data : undefined;
    return {
      row,
      library: library ?? null,
      text: full?.description ?? row.description ?? null,
      withheld: !!full && full.description === null,
    };
  });
  const ready = !loading && texts.every((t) => !t.isLoading);
  return { spells, ready };
}

const ordinal = (level: number) => (level === 0 ? 'Cantrip' : `${level}${['th', 'st', 'nd', 'rd'][level] ?? 'th'}-level`);

function heading(spell: PrintSpell): string {
  const school = spell.library?.school;
  return spell.row.level === 0 ? [school, 'cantrip'].filter(Boolean).join(' ') : [ordinal(spell.row.level), school?.toLowerCase()].filter(Boolean).join(' ');
}

function stats(spell: PrintSpell): Array<[string, string]> {
  const lib = spell.library;
  if (!lib) return [];
  const all: Array<[string, string | null]> = [
    ['Casting time', lib.castingTime],
    ['Range', lib.range],
    ['Components', lib.components],
    ['Duration', lib.duration],
  ];
  return all.filter((entry): entry is [string, string] => !!entry[1]);
}

/** The heads of a spell's facts, as the Spells tab's (tab-spells/SpellLine). */
const STAT_ICONS: Record<string, typeof Clock> = { 'Casting time': Clock, Range: Ruler, Components: Hand, Duration: Hourglass };

function Stat({ label, value }: { label: string; value: string }) {
  const Glyph = label === 'Range' && /^(touch|self)/i.test(value) ? ArrowRightFromLine : STAT_ICONS[label]!;
  return <><Glyph aria-hidden="true" className="pp-stat" />{label}</>;
}

/** The spell's own symbol, as its row in the Spells tab shows it. */
function SpellMark({ spell }: { spell: PrintSpell }) {
  const { icon: Icon, src } = spellSymbol(spell.library ?? { name: spell.row.name });
  return Icon ? <Ico><Icon /></Ico> : <PrintPicture src={src} />;
}

function Tags({ spell }: { spell: PrintSpell }) {
  const ritual = spell.library?.ritual ?? spell.row.ritual;
  const concentration = spell.library?.concentration ?? spell.row.concentration;
  return (
    <>
      {spell.row.prepared && <span className="pp-tag">prepared</span>}
      {concentration && <span className="pp-tag"><Ico><StateIcon name="concentrating" /></Ico>concentration</span>}
      {ritual && <span className="pp-tag"><Ico><CircleStar /></Ico>ritual</span>}
    </>
  );
}

function SpellCard({ spell }: { spell: PrintSpell }) {
  const box = useRef<HTMLDivElement>(null);
  const [max, setMax] = useState(CARD_TEXT_MAX);
  const shown = spell.text ? cardText(spell.text, max) : null;
  // Long components take lines from the text: it gives way until its last line and the foot are whole.
  useLayoutEffect(() => {
    if (box.current && box.current.scrollHeight > box.current.clientHeight + 1 && max > 40) setMax(max - 20);
  }, [max]);
  return (
    <article className="pp-card" data-spell-card>
      <div className="pp-card-head">
        <div className="pp-card-name"><SpellMark spell={spell} />{spell.row.name}</div>
        <div className="pp-muted">{heading(spell)}<Tags spell={spell} /></div>
      </div>
      {stats(spell).length > 0 && (
        <dl className="pp-card-stats">
          {stats(spell).map(([label, value]) => (
            <div key={label}><dt className="pp-label"><Stat label={label} value={value} /></dt><dd style={{ margin: 0 }}>{value}</dd></div>
          ))}
        </dl>
      )}
      <div className="pp-card-text" ref={box}>
        {shown?.text}
        {spell.withheld && <em className="pp-muted">{TEXT_WITHHELD}</em>}
      </div>
      {shown?.cut && <div className="pp-card-foot">Full text in the list layout</div>}
    </article>
  );
}

function SpellEntry({ spell }: { spell: PrintSpell }) {
  return (
    <article className="pp-spell" data-spell-entry>
      <div className="print-keep">
        <span className="pp-spell-name"><SpellMark spell={spell} />{spell.row.name}</span>
        <Tags spell={spell} />
        <div className="pp-spell-meta"><Parts parts={[heading(spell), ...stats(spell).map(([label, value]) => <><Stat label={label} value={value} />: {value}</>)]} /></div>
      </div>
      {spell.text && <p className="pp-text" style={{ margin: '1mm 0 0' }}>{spell.text}</p>}
      {spell.withheld && <p className="pp-muted" style={{ margin: '1mm 0 0' }}><em>{TEXT_WITHHELD}</em></p>}
    </article>
  );
}

export function PrintSpellbook({ character, spells, layout }: { character: Character; spells: PrintSpell[]; layout: SpellbookLayout }) {
  const name = (character.data as FifthEditionCharacterData).characterName || character.name;
  if (spells.length === 0) {
    return (
      <section className="print-page print-paper" data-print-part="spells">
        <h2 className="pp-h">Spellbook of {name}</h2>
        <p className="pp-muted">No spells recorded.</p>
      </section>
    );
  }
  if (layout === 'cards') {
    return (
      <section className="print-page" data-print-part="spells" data-layout="cards">
        {inPages(spells, 9).map((page, i) => (
          <div key={i} className="print-card-page print-paper">
            {page.map((spell, j) => <SpellCard key={j} spell={spell} />)}
          </div>
        ))}
      </section>
    );
  }
  const levels = [...new Set(spells.map((s) => s.row.level))];
  return (
    <section className="print-page print-paper" data-print-part="spells" data-layout="list">
      <div className="pp-title">Spellbook of {name}</div>
      {levels.map((level) => (
        <div key={level}>
          <h2 className="pp-h print-heading">{level === 0 ? 'Cantrips' : `Level ${level}`}</h2>
          {spells.filter((s) => s.row.level === level).map((spell, i) => <SpellEntry key={i} spell={spell} />)}
        </div>
      ))}
    </section>
  );
}
