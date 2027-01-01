// Added for Mistwarden on 2026-12-26.
/**
 * The sheet to fill in by hand: six fixed pages with no character's data, made
 * of the printed sheet's own parts. Nothing is measured and nothing flows: what
 * a page has left goes to ruled lines (.pp-lines, cut at the foot).
 */

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Check, CircleCheckBig, Footprints, Heart, Shield, ShieldCheck, Skull, Star, X, Zap } from 'lucide-react';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { BARS } from '@/components/sheet-head/HeadAbilities';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { DieIcon } from '@/components/ui/DieButton';
import StateIcon from '@/components/ui/StateIcon';
import { conditionState } from '@/utils/tokenStates';
import { FIFTH_EDITION_SKILLS } from '@/utils/rules/fifthEdition';
import type { PaperSize } from '@/utils/printSpells';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { PageNumber, PrintArt } from './PrintArt';
import { useOriginWords } from '@/hooks/useOriginWords';
import { half } from './PrintPages';
import { actionLists } from './PrintActions';
import { BlankEquipment, treasureHead, treasureRow } from './PrintEquipment';
import { TRAITS } from './PrintSheet';
import { Ability, atFullSize, Circles, evenSymbols, Ico, levelSymbols, quietLineStarts } from './PrintSymbol';

const ABILITIES = [['STR', 'strength'], ['DEX', 'dexterity'], ['CON', 'constitution'], ['INT', 'intelligence'], ['WIS', 'wisdom'], ['CHA', 'charisma']] as const;
const SLOT_LEVELS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

const times = (count: number, node: ReactNode) => Array.from({ length: count }, (_, i) => <Fragment key={i}>{node}</Fragment>);
const Head = ({ children }: { children: ReactNode }) => <h2 className="pp-h print-heading">{children}</h2>;
/** Ruled lines down to where the page, or the column, ends. */
const Lines = ({ line = <div className="pp-note-line" /> }: { line?: ReactNode }) => <div className="pp-lines"><div>{times(40, line)}</div></div>;
/** A word and the line to write on behind it. */
const Entry = ({ label, className }: { label: string; className?: string }) => (
  <div className={className ? `pp-entry ${className}` : 'pp-entry'}><span className="pp-muted pp-small">{label}</span><i /></div>
);

function first(race: string) {
  const tiles = [
    ['AC', <Shield key="s" />], ['Hit Points', <Heart key="s" />], ['Hit Dice', <DieIcon key="s" face={8} className="text-current" />], ['Speed', <Footprints key="s" />],
    ['Initiative', <Zap key="s" />], ['Prof.', <CircleCheckBig key="s" />], ['Passive Perc.', <Ico key="s">{(() => { const Glyph = SKILL_ICONS.perception!; return <Glyph />; })()}</Ico>],
  ] as const;
  return (
    <>
      <header className="pp-head">
        <div>
          <Entry label="Name" />
          <div className="pp-identity">{['Class and Level', race, 'Background', 'Player'].map((label) => <Entry key={label} label={label} />)}</div>
        </div>
        <div className="pp-tiles" data-tight style={{ '--pp-cols': '1fr 2.4fr 1fr 1fr 1.1fr 1fr 1.3fr' } as React.CSSProperties}>
          {tiles.map(([label, symbol]) => (
            <div key={label} className="pp-tile pp-box">
              <div className="pp-label">{symbol}{label}</div>
              {label === 'Hit Points' ? <div className="pp-fields pp-hp pp-muted pp-small"><span>Current</span><span>Max</span><span>Temp</span></div> : <div className="pp-fields" />}
            </div>
          ))}
        </div>
      </header>
      <Head>
        <span>
          <Ico><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d={BARS} /></svg></Ico>
          Abilities and saving throws
        </span>
      </Head>
      <div className="pp-abilities">
        {ABILITIES.map(([label, key]) => (
          <div key={key} className="pp-ability">
            <div className="pp-label"><AbilityIcon ability={key} />{label}</div>
            <i className="pp-score" />
            <i className="pp-score pp-mod" />
            <div className="pp-save pp-muted pp-small"><Circles count={1} label="save proficiency" /><Ico><ShieldCheck /></Ico><i /></div>
          </div>
        ))}
      </div>
      <div className="pp-columns pp-fight">
        <div>
          <Head>Skills</Head>
          <ul className="pp-checklist">
            {FIFTH_EDITION_SKILLS.map((skill) => {
              const Glyph = SKILL_ICONS[skill.key]!;
              return (
                <li key={skill.key}>
                  <Circles count={1} label="proficient" />
                  <span className="pp-square"><Circles count={1} label="expertise" /></span>
                  <span><Ico><Glyph /></Ico>{skill.label}</span>
                  <span className="pp-muted pp-of"><Ability name={skill.ability} /></span>
                  <i />
                </li>
              );
            })}
          </ul>
          <p className="pp-marks" aria-hidden="true">
            <span><span className="pp-mark"><i data-on="on" /></span>Proficient</span>
            <span><span className="pp-mark"><i data-on="expert" /></span>Expertise</span>
          </p>
        </div>
        <div className="pp-stretch">
          <Head>Combat</Head>
          <div className="pp-crows">
            <div className="pp-crow">
              <Ico><Skull /></Ico>
              <strong>Death saves</strong>
              <span className="pp-marked"><Circles count={3} label="successes" /><Ico><Check /></Ico><Circles count={3} label="failures" /><Ico><X /></Ico></span>
            </div>
            <div className="pp-crow"><Ico><StateIcon name={conditionState('Exhaustion').icon} /></Ico><strong>Exhaustion</strong><Circles count={6} label="levels of exhaustion" /></div>
            <div className="pp-crow"><Ico><Star /></Ico><strong>Inspiration</strong><Circles count={1} label="inspiration" /></div>
          </div>
          <Head>Attacks</Head>
          <table className="pp-table pp-values">
            <thead><tr><th>Weapon</th><th>Hit</th><th>Damage</th><th>Range</th></tr></thead>
            <tbody>{times(5, <tr className="pp-attack-row"><td className="pp-weapon" /><td /><td /><td /></tr>)}</tbody>
          </table>
          <Head>Proficiencies and languages</Head>
          <Lines />
        </div>
      </div>
    </>
  );
}

function second(grappleSave: boolean) {
  const { lists, tail } = actionLists({} as FifthEditionCharacterData, { extraAttack: false, casts: true, speed: undefined, twoWeapon: false, grappleSave, blank: true });
  const { head, items } = lists[0]!;
  const cut = Math.ceil(items.length / 2);
  return (
    <>
      {head}
      {half(items.slice(0, cut), items.slice(cut))}
      {tail}
      <Head>Features & Traits</Head>
      <Lines />
    </>
  );
}

const fourth = () => (
  <>
    {treasureHead(<Head>Treasure</Head>)}
    <Lines line={treasureRow()} />
    <Head>Personality</Head>
    <div className="pp-quad">
      {TRAITS.map(([key, label, Glyph]) => (
        <div key={key} className="pp-box pp-tile">
          <div className="pp-label"><Glyph aria-hidden="true" />{label}</div>
          {times(3, <div className="pp-note-line" />)}
        </div>
      ))}
    </div>
    <Head>Backstory</Head>
    {times(8, <div className="pp-note-line" />)}
  </>
);

const fifth = () => (
  <>
    <Head>Spellcasting</Head>
    <div className="pp-casting-line">{['Class', 'Ability', 'Spell Save DC', 'Spell Attack'].map((label) => <Entry key={label} label={label} />)}</div>
    <Head>Spell slots</Head>
    <div className="pp-slot-lines">
      {SLOT_LEVELS.map((level) => <div key={level} className="pp-entry"><strong className="pp-small">{level}</strong><i /><span className="pp-muted pp-small">of</span><i /></div>)}
    </div>
    <Head>Spells</Head>
    <div className="pp-spell-row pp-inv-head"><span>Prepared</span><span>Level</span><span>Name</span><span>Casting time</span><span>Range</span><span>Components</span><span>Notes</span></div>
    <Lines line={<div className="pp-spell-row pp-spell-blank"><span><Circles count={1} label="prepared, to tick" /></span><span /><span /><span /><span /><span /><span /></div>} />
  </>
);

export function BlankSheet({ art = true, paper = 'a4', grappleSave = false, notes = 1 }: { notes?: number; art?: boolean; paper?: PaperSize; grappleSave?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const level = useCallback(() => {
    const pages = root.current;
    if (!pages) return;
    atFullSize(pages, () => {
      evenSymbols(pages);
      quietLineStarts(pages);
      levelSymbols(pages);
    });
  }, []);
  useLayoutEffect(level);
  useEffect(() => { void document.fonts?.ready.then(level); }, [level]);
  const words = useOriginWords();
  const pages = [first(words.One), second(grappleSave), <BlankEquipment key="e" />, fourth(), fifth(), ...Array.from({ length: notes }, () => <><Head>Notes</Head><Lines /></>)];
  return (
    <div ref={root} className="pp-pages pp-blank-sheet">
      {pages.map((page, i) => (
        <section key={i} className="print-page print-paper" data-print-part="sheet">
          <div className="pp-framed">
            {art && <PrintArt page={i + 1} paper={paper} free={0} />}
            <PageNumber page={i + 1} art={art} />
            {page}
          </div>
        </section>
      ))}
    </div>
  );
}
