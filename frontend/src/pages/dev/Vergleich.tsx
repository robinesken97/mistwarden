// Added for Mistwarden on 2026-12-18.
// ============================================
// Side-by-side pictures of the open display questions (fragen-an-robin.md R2, R3, R4, R5, R8, R12, R19, A1 Attuned), for the owner to decide by
// eye: a dev-only route (/dev/vergleich?q=R2, App.tsx, never in a production build). Left is what the app does today, right is the
// proposal. Both sides are the real components with the same sample data; the proposal is a class on its column (CSS below) and,
// where the app has no part for it yet (the ability short name in a save's line, R4), a small injection after the render.
// The yellow tags and the dashed frames are mock-only. States: ?q=R2|R3|R4|R5|R8|R12|R19, ?w=448 sets the Dice panel's width
// (448 from 1280 px, 384 below, as the desktop table draws it).
// ============================================

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Shield, Sword, Wrench } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { rollColumns } from '@/components/campaign/DiceResult';
import DiceResult from '@/components/campaign/DiceResult';
import RollTimeline from '@/components/campaign/RollTimeline';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { damageByType } from '@/utils/rules/effects/damageParts';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { sheetAccentVariables } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { TIMELINE_SHORT } from './RailDice';
import { SAMPLES, Sheet, VERGLEICH_SAMPLES, sampleData } from './EquipmentSheet';
import ProficiencyColumns from './ProficiencyColumns';

const params = new URLSearchParams(window.location.search);
const Q = params.get('q') ?? 'R2';
/** The Dice panel's list at the desktop table's two widths (448 / 384 px panel): 415 / 351 px, as measured on 15.12. */
const LIST = Number(params.get('w')) || (window.innerWidth >= 1280 ? 415 : 351);

/** The lucide circle-check-big (R12), as a mask so one rule can draw it in any colour. */
const CHECK_BIG = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M21.801 10A10 10 0 1 1 17 3.335'/><path d='m9 11 3 3L22 4'/></svg>\")";

const CSS = `
/* mock-only */
.vgl-tag { display: inline-block; padding: 2px 8px; border: 2px dashed #facc15; border-radius: 4px; background: #422006; color: #fde047; font: 700 13px/18px ui-monospace, monospace; letter-spacing: .06em; }
.vgl-frame { border: 2px dashed rgb(250 204 21 / .45); border-radius: 6px; padding: 8px 8px 16px; }
.vgl-frame { position: relative; }
.vgl-mark { position: absolute; top: -12px; left: -12px; display: grid; width: 24px; height: 24px; place-items: center; border-radius: 9999px; background: #facc15; color: #422006; font: 700 13px/1 ui-monospace, monospace; z-index: 5; }
.vgl-note { color: #fde047; font: 600 12px/16px ui-monospace, monospace; }

/* R2: the proposal. 16 px of ink between every line and to every hairline, the dice's boxes count, the target line is not lifted. */
.vgl-air16 .log-lines [data-dice-line=aim]:has(+ .log-dice-line) { top: 0; }
.vgl-air16 .log-dice-line { margin-top: var(--row-l2); margin-bottom: 0; row-gap: var(--row-l2); }
.vgl-air16 .log-dice-expr { padding-block: 0; }

/* R3: today's other reading: the outcome stays under the total at every width. */
.vgl-under [data-dice-outcome=beside] { display: none; }
.vgl-under [data-dice-right] > span[aria-hidden=true]:first-child { display: none; }
.vgl-under [data-dice-outcome=under] { display: flex; }

/* R5: the strip as it was before the owner's comments (commits 8942b22fc, c0fe38a71): 12 px over the bar, 16 under it, the kind word at 12 px. */
.vgl-old .log-tl .log-tl-group + .log-tl-group > .log-tl-band { margin-top: calc(.75rem - var(--row-air)); }
.vgl-old [data-dice-line=what] > span:first-child { font-size: .75rem; line-height: 1rem; }

/* R19: column separators. Both sides put 16 px of air round the line, at one x in every row; A (today's rule) is 28 px long and centred, B as tall as the text block. */
.vgl-sep .row { position: relative; }
.vgl-sep [data-dice-right] { width: var(--vgl-trail, 124px); margin-left: 32px; justify-content: flex-end; }
.vgl-sep .row::after { content: ''; position: absolute; right: calc(var(--vgl-trail, 124px) + 16px); width: 1px; background: rgb(var(--rgb-ink) / .2); }
.vgl-sep28 .row::after { top: 50%; height: 28px; transform: translateY(-50%); }
.vgl-septall .row::after { top: var(--row-air); bottom: var(--row-air); }

/* R8 / R8b: the symbols of the second line (damage type, coin) at --vs (24 px = the row's ring icon, R8b 20 px), the numbers as the type scale has them (14). */
.vgl-sym { --vs: 24px; }
.vgl-sym20 { --vs: 20px; }
.vgl-sym .library-row-parts svg { width: var(--vs) !important; height: var(--vs) !important; }
.vgl-sym .library-row-parts i { width: var(--vs); height: var(--vs); margin-block: calc((10px - var(--vs)) / 2); }
.vgl-sym .library-row-parts span.relative.inline-flex { vertical-align: calc(.5cap - var(--vs) / 2) !important; margin-block: calc((14px - var(--vs)) / 2); }
/* R8c: the shared row line now draws damage symbols at 18 and its coin at 14 (LibraryRow ROW_SYMBOL, Price). The left side pins today's look back (14 / 12) for the picture; mock-only. */
.vgl-old14 .library-row-parts .mr-1.inline-block { vertical-align: calc(.5cap - 7px) !important; }
.vgl-old14 .library-row-parts svg { width: .875rem !important; height: .875rem !important; }
.vgl-old14 .library-row-parts i { width: .75rem; height: .75rem; }
/* R12: the proficiency mark as circle-check-big on saves and on the Armor, Weapons and Tools labels; skill rows keep their dots. */
.vgl-prof [data-save-pip] { width: 14px; height: 14px; border: 0; border-radius: 0; background: var(--sheet-accent); -webkit-mask: ${CHECK_BIG} center / contain no-repeat; mask: ${CHECK_BIG} center / contain no-repeat; }
.vgl-prof [data-save-pip=none] { background: transparent; }
.vgl-prof [data-prof]::before { content: ''; display: inline-block; width: 14px; height: 14px; margin-right: 4px; vertical-align: -2px; background: var(--sheet-accent); -webkit-mask: ${CHECK_BIG} center / contain no-repeat; mask: ${CHECK_BIG} center / contain no-repeat; }
/* R12b: the proposal's entries, one per line under the group head; the symbol sits on the cap band of its word. */
.vgl-entry { display: block; margin-top: 4px; }
.vgl-prof p[data-grouped] + p { margin-top: 12px; }
.vgl-entry > span:first-child { display: inline-block; width: 14px; height: 14px; margin-right: 4px; line-height: 0; vertical-align: calc(.5cap - 7px); }
.vgl-entry > span:first-child svg { width: 14px; height: 14px; color: var(--color-ink-secondary); }
/* Group heads are sub-headers (rules 1, 2): 16/20, weight 600, accent colour, sentence case, no icon. */
.vgl-prof-head p[data-grouped] > [data-prof] { font-size: 16px; line-height: 20px; font-weight: 600; color: var(--sheet-accent); text-transform: none; letter-spacing: normal; }
.vgl-prof-head [data-prof]::before { content: none; display: none; }
`;


/** The deepest element of `root` whose text matches `re` (a heading, a label). */
function byText(root: Element, re: RegExp): Element | null {
  const hits = [...root.querySelectorAll('*')].filter((e) => re.test((e.textContent ?? '').trim()));
  return hits.find((e) => ![...e.children].some((c) => hits.includes(c))) ?? null;
}

/** Shows only a stretch of what it holds, from the top of one element to the bottom of another (the sheet is long, the question is about one block). */
function Crop({ pick, children, width, pad = 8 }: { pick: (root: HTMLElement) => [Element | null, Element | null]; children: ReactNode; width?: number; pad?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const o = outer.current, i = inner.current;
      if (!o || !i) return;
      i.style.marginTop = '0px';
      const [from, to] = pick(i);
      if (!from || !to) return;
      const base = i.getBoundingClientRect().top;
      const top = from.getBoundingClientRect().top - base - pad;
      const bottom = to.getBoundingClientRect().bottom - base + pad;
      i.style.marginTop = `${-top}px`;
      o.style.height = `${bottom - top}px`;
    };
    fit();
    const timers = [400, 1200].map((ms) => window.setTimeout(fit, ms));
    return () => timers.forEach(window.clearTimeout);
  }, [pick, pad]);
  return <div ref={outer} className="overflow-hidden" style={{ width }}><div ref={inner}>{children}</div></div>;
}

/** R12b: after the render, the Armor / Weapons / Tools lines become a head with the proficiency mark and one line per entry with its own symbol (the app draws them as one comma line). */
function GroupedProficiencies({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const kinds: Record<string, ReactNode> = { Armor: <Shield />, Weapons: <Sword />, Tools: <Wrench /> };
    const build = () => {
      root.querySelectorAll<HTMLElement>('p:has([data-prof])').forEach((p) => {
        if (p.hasAttribute("data-grouped")) return;
        const heads = [...p.querySelectorAll<HTMLElement>('[data-prof]')];
        const html = heads.map((head, i) => {
          let text = '';
          for (let n = head.nextSibling; n && n !== heads[i + 1] && !(n instanceof HTMLElement && n.getAttribute('aria-hidden') === 'true'); n = n.nextSibling) text += n.textContent ?? '';
          const label = head.textContent ?? '';
          const icon = renderToStaticMarkup(<>{kinds[label]}</>);
          const entries = text.split(',').map((e) => e.trim()).filter(Boolean).map((e) => e.charAt(0).toUpperCase() + e.slice(1)).map((e) => `<span class="vgl-entry"><span>${icon}</span><span data-entry-word>${e}</span></span>`).join('');
          return `<p class="${p.className}" data-grouped><span class="${head.className}" data-prof>${label}</span>${entries}</p>`;
        }).join('');
        p.insertAdjacentHTML('beforebegin', html);
        p.remove();
      });
    };
    build();
    const mo = new MutationObserver(build);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return <div ref={ref}>{children}</div>;
}

const ROWS4 = VERGLEICH_SAMPLES[0];
const TOOLS = SAMPLES.find((sample) => sample.id === 'tools') ?? SAMPLES[0];
const Tag = ({ children }: { children: ReactNode }) => <span className="vgl-tag">{children}</span>;

/** The two or three columns of a pair: a tag over each, the real content under it. */
function Pair({ items, gap = 24, id, stack }: { items: Array<{ tag: string; cls?: string; width?: number; node: ReactNode; mark?: number }>; gap?: number; id?: string; stack?: boolean }) {
  return (
    <div data-pair={id} className={cn('inline-flex items-start bg-canvas p-5 text-ink', stack && 'flex-col')} style={{ gap }}>
      {items.map((item) => (
        <div key={item.tag} data-side={item.tag} className="flex flex-col gap-3">
          <div><Tag>{item.tag}</Tag></div>
          <div className={cn('vgl-frame self-start', item.cls)}>{item.mark && <span className="vgl-mark" data-mark>{item.mark}</span>}<div style={{ width: item.width }}>{item.node}</div></div>
        </div>
      ))}
    </div>
  );
}

/** The Dice panel's list, as DiceRoller draws it: the rows are DiceResult, grouped by RollTimeline. */
function Log({ rolls, mode = 'turns', width }: { rolls: DiceRolledEvent[]; mode?: 'rounds' | 'turns' | 'turns2'; width: number }) {
  const entry = (roll: DiceRolledEvent, ownTurn = false, rail?: 'first' | 'mid' | 'last') => (
    <DiceResult key={roll.id} roll={roll} isCurrentUser={false} rollerIsGM={false} dense damageByType={damageByType(roll)} nameInTurnLine={ownTurn} rail={rail} />
  );
  return (
    <div style={{ width }}>
      <div className="row-list log-lines log-tl" style={rollColumns(rolls)}>
        <RollTimeline rolls={rolls} mode={mode} renderRoll={entry} />
      </div>
    </div>
  );
}

const byId = (...ids: string[]) => TIMELINE_SHORT.filter((r) => ids.includes(r.id ?? ''));
/** Attack, its damage, the area damage, two saves against it (the Dice tab's own order). */
const R2_ROLLS = byId('s1', 's2', 's6', 's7', 's8');
/** Two rounds, a critical miss and a hit, for the strips. */
const R5_ROLLS = byId('s1', 's2', 's5', 's6', 's7');

/** R4: after the render, "DC 14" of a save gets its ability's symbol and short name (the app has no such part yet). `size`: the word's px; `lift`: raised by the difference of the cap heights, or on the baseline. */
function useAbilityName(size: 12 | 14, lift: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const inject = () => {
      root.querySelectorAll<HTMLElement>('[data-dice-line=aim]').forEach((line) => {
        if (line.dataset.abbr || !/DC \d+/.test(line.textContent ?? '')) return;
        const parts = line.querySelector('.library-row-parts');
        const versus = parts && [...parts.children].find((c) => /^DC \d+$/.test(c.textContent ?? ''));
        if (!versus) return;
        line.dataset.abbr = '1';
        const icon = renderToStaticMarkup(<AbilityIcon ability="dexterity" size={14} className="shrink-0" />);
        // Plain inline text, so the letters' own baseline is the line's; the symbol sits on the cap band as the app's other inline symbols do.
        versus.insertAdjacentHTML('beforeend', `<span data-abbr style="margin-left:8px;color:var(--color-ink);${lift ? 'position:relative;top:-1.45px;' : ''}"><span style="display:inline-block;vertical-align:calc(.5cap - 7px);margin-right:4px;line-height:0">${icon}</span><span data-abbr-word style="font-size:${size}px;font-weight:700;letter-spacing:.05em;text-transform:uppercase">DEX</span></span>`);
      });
    };
    inject();
    const mo = new MutationObserver(inject);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [size, lift]);
  return ref;
}

function AbilityLog({ size, lift }: { size: 12 | 14; lift: boolean }) {
  const ref = useAbilityName(size, lift);
  return <div ref={ref}><Log rolls={R2_ROLLS} width={LIST} /></div>;
}

/** A1: clicks the inventory row `name` open once it is there (the row's open state is its own). */
function OpenRow({ name, children }: { name: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let done = false;
    const open = () => {
      const button = root.querySelector<HTMLButtonElement>(`button[aria-label^="Details of ${name}"]`);
      if (!button || done) return;
      done = true;
      if (button.getAttribute('aria-expanded') !== 'true') button.click();
    };
    open();
    const mo = new MutationObserver(open);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [name]);
  return <div ref={ref}>{children}</div>;
}

const SAMPLE = (id: string) => VERGLEICH_SAMPLES.find((sample) => sample.id === id) ?? ROWS4;

/** The Equipment block of a sample, with (`inPlace`) or without the Attuned group. */
function A1Equipment({ id, inPlace }: { id: string; inPlace?: boolean }) {
  const pick = (root: HTMLElement): [Element | null, Element | null] => { const e = root.querySelector('[data-equipment-places]'); return [e, e]; };
  return <Crop pick={pick}><Sheet sample={SAMPLE(id)} attunedInPlace={inPlace} /></Crop>;
}

/** The Inventory's groups from the first to `last` (a group's label), with or without the badge. */
function A1Inventory({ id, inPlace, last }: { id: string; inPlace?: boolean; last: string }) {
  const pick = (root: HTMLElement): [Element | null, Element | null] => [root.querySelector('[data-inventory-group]'), root.querySelector(`[data-inventory-group="${last}"]`)];
  return <Crop pick={pick}><Sheet sample={SAMPLE(id)} attunedInPlace={inPlace} /></Crop>;
}

/** One inventory row, opened. */
function A1Open({ id, name, inPlace }: { id: string; name: string; inPlace?: boolean }) {
  const pick = (root: HTMLElement): [Element | null, Element | null] => { const e = [...root.querySelectorAll('[data-item-row]')].find((r) => r.querySelector(`button[aria-label^="Details of ${name}"]`)) ?? null; return [e, e]; };
  return <OpenRow name={name}><Crop pick={pick} pad={0}><Sheet sample={SAMPLE(id)} attunedInPlace={inPlace} /></Crop></OpenRow>;
}

/** The Dice panel's pair, one question each. */
function Page() {
  switch (Q) {
    case 'R2':
      return <Pair items={[
        { tag: 'HEUTE (gebaut)', node: <Log rolls={R2_ROLLS} width={LIST} /> },
        { tag: 'VORSCHLAG', cls: 'vgl-air16', node: <Log rolls={R2_ROLLS} width={LIST} /> },
      ]} />;
    case 'R3':
      return <Pair items={[
        { tag: 'A: unter der Zahl (Handy-Form)', cls: 'vgl-under', node: <Log rolls={R2_ROLLS} width={LIST} /> },
        { tag: 'B: neben der Zahl (gebaut, Vorschlag)', node: <Log rolls={R2_ROLLS} width={LIST} /> },
      ]} />;
    case 'R4':
      return <Pair items={[
        { tag: 'REGEL §5 heute: 12 px, gemeinsame Mitte', node: <AbilityLog size={12} lift /> },
        { tag: 'VORSCHLAG: 14 px, Grundlinie', node: <AbilityLog size={14} lift={false} /> },
      ]} />;
    case 'R5':
      return <Pair items={[
        { tag: 'VORHER: 12 / 16, Kapitälchen 12', cls: 'vgl-old', node: <Log rolls={R5_ROLLS} mode="turns" width={LIST} /> },
        { tag: 'GEBAUT: 24 / 16, Kapitälchen 14', node: <Log rolls={R5_ROLLS} mode="turns" width={LIST} /> },
      ]} />;
    case 'R19':
      return <Pair items={[
        { tag: 'REGEL §2 heute: Strich 28 px', width: LIST + 90, cls: 'vgl-sep vgl-sep28', node: <Log rolls={R2_ROLLS} width={LIST + 90} /> },
        { tag: 'VORSCHLAG: Strich so hoch wie der Textblock', width: LIST + 90, cls: 'vgl-sep vgl-septall', node: <Log rolls={R2_ROLLS} width={LIST + 90} /> },
      ]} />;
    case 'R8': {
      /** One column of the sheet's two-column grid (EquipmentSheet: max 60 rem, gap 24, page padding 24): iPad 1180 gives 554 px, Mac 1440 gives 468 px. */
      const R8W = (Math.min(window.innerWidth - 48, 960) - 24) / 2;
      const weapons = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^Weapons\s*4$/), byText(root, /^Rings\s*1$/)];
      return <Pair items={[
        { tag: 'HEUTE (alte Münze): Symbole und Zahlen 14', width: R8W, cls: 'vgl-old14', node: <Crop pick={weapons}><Sheet sample={SAMPLES[0]} /></Crop> },
        { tag: 'VORSCHLAG: Symbole 24, Zahlen 14', width: R8W, cls: 'vgl-sym', node: <Crop pick={weapons}><Sheet sample={SAMPLES[0]} /></Crop> },
      ]} />;
    }
    case 'R8b': {
      const R8W = (Math.min(window.innerWidth - 48, 960) - 24) / 2;
      const weapons = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^Weapons\s*4$/), byText(root, /^Rings\s*1$/)];
      return <Pair items={[
        { tag: 'HEUTE (alte Münze): Symbole und Zahlen 14', width: R8W, cls: 'vgl-old14', node: <Crop pick={weapons}><Sheet sample={SAMPLES[0]} /></Crop> },
        { tag: 'VORSCHLAG: Symbole 20, Zahlen 14', width: R8W, cls: 'vgl-sym vgl-sym20', node: <Crop pick={weapons}><Sheet sample={SAMPLES[0]} /></Crop> },
      ]} />;
    }
    case 'R8c': {
      const R8W = (Math.min(window.innerWidth - 48, 960) - 24) / 2;
      const rows = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^Weapons\s*3$/), [...root.querySelectorAll('.library-row')].pop() ?? null];
      return <Pair items={[
        { tag: 'HEUTE: Symbole 14, Münze 12', width: R8W, cls: 'vgl-old14', node: <Crop pick={rows}><Sheet sample={ROWS4} /></Crop> },
        { tag: 'AUSWAHL: Symbole 18, Münze 14', width: R8W, node: <Crop pick={rows}><Sheet sample={ROWS4} /></Crop> },
      ]} />;
    }
    case 'A1': {
      // Under 768 px the two halves stand one over the other, each as wide as the screen leaves (the sheet's own phone column).
      const stack = window.innerWidth < 768;
      const W = stack ? window.innerWidth - 80 : (Math.min(window.innerWidth - 48, 960) - 24) / 2;
      const H = 'HEUTE (gebaut)';
      const V = 'VORSCHLAG A1';
      return (
        <div className="inline-flex flex-col bg-canvas text-ink">
          <Pair stack={stack} id="a1-ausruestung" items={[
            { tag: H + ': Gruppe Attuned', width: W, mark: 1, node: <A1Equipment id="attune3" /> },
            { tag: V + ': Abzeichen, Zahl am Titel', width: W, mark: 2, node: <A1Equipment id="attune3" inPlace /> },
          ]} />
          <Pair stack={stack} id="a1-inventar" items={[
            { tag: H + ': nur Haken', width: W, mark: 3, node: <A1Inventory id="attune3" last="Wondrous items" /> },
            { tag: V + ': Haken und Abzeichen', width: W, mark: 4, node: <A1Inventory id="attune3" inPlace last="Wondrous items" /> },
          ]} />
          <Pair stack={stack} id="a1-offen" items={[
            { tag: H + ': offene Zeile, Cloak (nicht attuned)', width: W, mark: 5, node: <A1Open id="attune2" name="Cloak of Protection" /> },
            { tag: V + ': Schalter Attuned, Platz frei', width: W, mark: 6, node: <A1Open id="attune2" name="Cloak of Protection" inPlace /> },
          ]} />
          <Pair stack={stack} id="a1-offen2" items={[
            { tag: V + ': Schalter an (Ring)', width: W, mark: 7, node: <A1Open id="attune3" name="Ring of Protection" inPlace /> },
            { tag: V + ': Schalter bei Limit (Half Plate)', width: W, mark: 8, node: <A1Open id="attune3" name="Adamantine Half Plate" inPlace /> },
          ]} />
          <Pair stack={stack} id="a1-packung" items={[
            { tag: H + ': attuned, im Gepäck', width: W, mark: 9, node: <A1Equipment id="attune-pack" /> },
            { tag: V + ': nur im Inventar, mit Abzeichen', width: W, mark: 10, node: <div className="flex flex-col gap-6"><A1Equipment id="attune-pack" inPlace /><A1Inventory id="attune-pack" inPlace last="Rings" /></div> },
          ]} />
          <Pair stack={stack} id="a1-warnung" items={[
            { tag: H + ': Waffe ohne Übung', width: W, mark: 11, node: <A1Equipment id="attune2" /> },
            { tag: V + ': Abzeichen und Warnung am Ring', width: W, mark: 12, node: <A1Equipment id="attune2" inPlace /> },
          ]} />
        </div>
      );
    }
    case 'R12c': {
      // One column of the sheet's two-column grid, as for R8: the block's real width on iPad and Mac.
      const W = (Math.min(window.innerWidth - 48, 960) - 24) / 2;
      const prof = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^Proficiencies\s*&\s*Senses$/), byText(root, /^Conditions\b/)?.parentElement ?? null];
      return <Pair items={[
        { tag: 'HEUTE: Kommatext', width: W, node: <Crop pick={prof}><Sheet sample={TOOLS} whole /></Crop> },
        { tag: 'AUSWAHL: drei Spalten', width: W, node: <div className="py-2" data-sheet-root style={sheetAccentVariables(undefined)}><ProficiencyColumns data={sampleData(TOOLS)} /></div> },
      ]} />;
    }
    case 'R12b': {
      const prof = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^Proficiencies\s*&\s*Senses$/), byText(root, /^Conditions\b/)?.parentElement ?? null];
      const W = window.innerWidth >= 1280 ? 640 : 520;
      return <Pair items={[
        { tag: 'HEUTE: Rüstung, Waffen, Werkzeug als Text', width: W, node: <Crop pick={prof}><Sheet sample={TOOLS} whole /></Crop> },
        { tag: 'VORSCHLAG: Kopf ohne Symbol, Symbol je Eintrag (Platzhalter)', width: W, cls: 'vgl-prof vgl-prof-head', node: <Crop pick={prof}><GroupedProficiencies><Sheet sample={TOOLS} whole /></GroupedProficiencies></Crop> },
      ]} />;
    }
    case 'R12': {
      const saves = (root: HTMLElement): [Element | null, Element | null] => { const e = root.querySelector('[data-save-pip]')?.closest('[class*="rounded-xl"]') ?? null; return [e, e]; };
      const prof = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^Proficiencies\s*&\s*Senses$/), byText(root, /^Conditions\b/)?.parentElement ?? null];
      const skills = (root: HTMLElement): [Element | null, Element | null] => [byText(root, /^All Skills$/), root.querySelectorAll('[data-skill-row]')[8] ?? null];
      const W = window.innerWidth >= 1280 ? 1360 : 1120;
      return (
        <div className="inline-flex flex-col bg-canvas text-ink">
          <Pair items={[{ tag: 'HEUTE: Rettungswürfe mit Punkt', width: W, node: <Crop pick={saves}><Sheet sample={SAMPLES[0]} whole /></Crop> }]} />
          <Pair items={[{ tag: 'VORSCHLAG: Rettungswürfe mit circle-check-big', width: W, cls: 'vgl-prof', node: <Crop pick={saves}><Sheet sample={SAMPLES[0]} whole /></Crop> }]} />
          <div className="inline-flex">
            <Pair items={[
              { tag: 'HEUTE: Rüstung, Waffen, Werkzeug als Text', width: W / 2 - 40, node: <Crop pick={prof}><Sheet sample={TOOLS} whole /></Crop> },
              { tag: 'VORSCHLAG: mit Symbol', width: W / 2 - 40, cls: 'vgl-prof', node: <Crop pick={prof}><Sheet sample={TOOLS} whole /></Crop> },
            ]} />
            <Pair items={[
              { tag: 'BLEIBT: Fertigkeiten mit Punkten (heute = Vorschlag)', width: W / 2 - 40, cls: 'vgl-prof', node: <Crop pick={skills}><Sheet sample={SAMPLES[0]} whole /></Crop> },
            ]} />
          </div>
        </div>
      );
    }
    default:
      return <p className="p-6 text-ink">Unknown question {Q}</p>;
  }
}

export default function Vergleich() {
  return (
    <main className="min-h-page bg-canvas text-ink">
      <style>{CSS}</style>
      <div data-shot className="inline-block"><Page /></div>
    </main>
  );
}
