/**
 * A 5E character as paper: our own layout, read through the same helpers the
 * on-screen sheet uses, so the numbers match and everything the player typed
 * by hand (custom skills, extra features, items, attack notes) prints like
 * the rest. Up to three pages: the character, features and equipment, and
 * the biography when there is one. The app's symbols stand by the elements,
 * black. Styles: styles/print.css.
 */

import { Fragment, createElement, type CSSProperties } from 'react';
import { Check, Circle, CircleCheckBig, Eye, Footprints, Heart, HeartCrack, Link, Scale, Shield, ShieldCheck, Skull, Smile, Star, Trophy, X, Zap } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import { originSymbol } from '@/utils/optionIcons';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { Ability, Circles, Ico, Parts, PrintPicture } from './PrintSymbol';
import { actionLists } from './PrintActions';
import { FeatureSymbol, featureLists, useBeside } from './PrintFeatures';
import { paperText, type Found } from '../components/FeaturePointer';
import { parseFeaturePointer } from '@/utils/levelUp';
import { innateEntries } from '../components/SpellcastingBlock';
import { joinSections, PrintPages, section } from './PrintPages';
import { equipmentSection } from './PrintEquipment';
import { Flow } from './PrintFlow';
import { BARS } from '@/components/sheet-head/HeadAbilities';
import { attackGlyph } from '@/components/sheet/tab-sheet/fight/model';
import { WEAPON_FACTS, weaponFactIcon } from '@/components/ui/TermParts';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import { DieIcon } from '@/components/ui/DieButton';
import ElementIcon from '@/components/ui/ElementIcon';
import StateIcon from '@/components/ui/StateIcon';
import { conditionState } from '@/utils/tokenStates';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { groupFeatures } from '@/utils/featureGroups';
import { hitDieSize } from '@/utils/hitDice';
import { classPicture, classSymbol, itemSymbol } from '@/utils/libraryRowContent';
import { readDamageType } from '@/utils/rules/effects/res';
import type { ItemSummary } from '@/types/items';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import {
  FIFTH_EDITION_SKILLS,
  fifthEditionCustomSkillBonus,
  fifthEditionSaveBonus,
  fifthEditionSkillBonus,
  formatModifier,
  passiveScore,
  readCustomSkills,
  fifthEditionArmorClass,
  sheetClassLevels,
  fifthEditionSpeed,
  fifthEditionOtherSpeeds,
  sheetAbilityModifier,
  sheetAbilityScore,
} from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { printFeatures, standingModifiers, toldBySpellcasting } from '@/utils/printFeatures';
import { attacksPerActionOf } from '@/utils/rules/effects/attacks';
import { conditionImmunities } from '@/utils/rules/effects/res';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { hitDiceMaximum } from '@/utils/hitDice';
import { attackFacts, listedAttacks, sheetDerivedAttacks, type AttackRow } from '@/utils/sheetAttacks';
import { itemDisplayName } from '@/utils/libraryRowContent';
import type { PaperSize } from '@/utils/printSpells';
import { spellPart, type PrintSpell } from './PrintSpellbook';
import type { DerivedAttack } from '@/utils/rules/effects';
import { xpText } from '@/utils/sheetMechanics';

const ABILITIES = [
  ['STR', 'strength'],
  ['DEX', 'dexterity'],
  ['CON', 'constitution'],
  ['INT', 'intelligence'],
  ['WIS', 'wisdom'],
  ['CHA', 'charisma'],
] as const;

/** The dice as the app writes them, the damage type's symbol behind them; on paper its word stays, a tooltip does not print. */
/** The type whose symbol says it all behind the dice; undefined where the word has to stand: a damage typed as words, or a type of the table's own. */
const symbolType = (roll?: string, type?: string) => (roll && diceExpressionProblem(roll) === null ? readDamageType(type) ?? undefined : undefined);

function Damage({ roll, type }: { roll?: string; type?: string }) {
  const dice = !!roll && diceExpressionProblem(roll) === null;
  return (
    <span className={dice || !roll ? 'pp-one' : undefined}>
      {/* A damage typed as words ("1d8 (1d10 two-handed)") prints as it stands, and may break. */}
      {roll && (dice ? <DiceTerm groups={[{ expression: roll, type: readDamageType(type) }]} size={12} tap={false} /> : roll)}
      {type && !symbolType(roll, type) && <>{roll && ' '}{type}</>}
    </span>
  );
}

/** A weapon property's symbol, the app's own (ui/TermParts WEAPON_FACTS). */
function FactIcon({ word }: { word: string }) {
  const icon = weaponFactIcon(word);
  return typeof icon === 'string' ? <PrintPicture src={icon} /> : icon ? <Ico>{createElement(icon)}</Ico> : null;
}

/** An attack as its row prints it: properties that are a bare word are symbols beside the name (named under the table), a note that lists only such words too; a thrown distance takes the 5 ft's place. */
function printedAttack(attack: AttackRow) {
  const { distance, properties } = attackFacts(attack.range, attack.properties);
  const noted = (attack.notes ?? '').replace(/\.$/, '').split(',').map((word) => word.trim()).filter(Boolean);
  const bare = (word: string) => WEAPON_FACTS[word.toLowerCase()] !== undefined;
  const words = [...properties, ...(noted.every(bare) ? noted : [])].map((word) => word.replace(/^./, (letter) => letter.toUpperCase()));
  const thrown = distance === '5 ft' ? words.map((word) => /^Thrown (\d+\/\d+ ft)$/.exec(word)?.[1]).find(Boolean) : undefined;
  const facts = [...new Set(thrown ? words.map((word) => (word.startsWith('Thrown ') ? 'Thrown' : word)) : words)];
  return { attack, distance: thrown ?? distance, symbols: facts.filter(bare), rest: facts.filter((word) => !bare(word)), note: noted.every(bare) ? '' : attack.notes };
}

function Mark({ on, expert }: { on: boolean; expert?: boolean }) {
  return <span className="pp-mark" role={on || expert ? 'img' : undefined} aria-label={expert ? 'expertise' : on ? 'proficient' : undefined}><i data-on={expert ? 'expert' : on ? 'on' : undefined} /></span>;
}

/** Seven tiles (darkvision) are too narrow for these words. */
const SHORT_LABELS: Record<string, string> = { 'Armor Class': 'AC', Proficiency: 'Prof.' };

const TRAITS = [['traits', 'Traits', Smile], ['ideals', 'Ideals', Scale], ['bonds', 'Bonds', Link], ['flaws', 'Flaws', HeartCrack]] as const;

/** Whole paragraphs gathered up to about a third of a page each. */
function chunks(text: string): string[] {
  return text.trim().split(/\n{2,}/).reduce<string[]>((done, part) => {
    const last = done[done.length - 1];
    if (last !== undefined && last.length + part.length < 2500) done[done.length - 1] = `${last}\n\n${part}`;
    else done.push(part);
    return done;
  }, []);
}

/** One row per class's hit dice, from three classes on one per die size, the largest first. */
function hitDiceRows(data: FifthEditionCharacterData, classes: number): Array<{ die: string; max: number; of?: string }> {
  const rows = (data.hitDice ?? []).map((hd) => ({ die: hd.die ?? hd.total ?? '', max: hitDiceMaximum(hd) ?? hd.remaining, of: hd.class }));
  if (classes < 3) return rows;
  const sizes = new Map<string, number>();
  for (const { die, max } of rows) sizes.set(die, (sizes.get(die) ?? 0) + max);
  return [...sizes].map(([die, max]) => ({ die, max })).sort((a, b) => hitDieSize(b.die)! - hitDieSize(a.die)!);
}

/** `derived`: the worked-out attacks, as the page read them with the library (utils/sheetAttacks.ts); absent, the SRD weapon table alone. `art`: the frame and night scene behind the pages. */
export function PrintSheet({ character, derived, linked, texts = [], art = true, paper = 'a4', spells, grappleSave = false }: { character: Character; grappleSave?: boolean; derived?: DerivedAttack[]; linked?: ReadonlyArray<ItemSummary | null>; texts?: ReadonlyArray<Found | null | undefined>; art?: boolean; paper?: PaperSize; spells?: PrintSpell[] }) {
  const data = character.data as FifthEditionCharacterData;
  const stats = data.stats;
  const proficiencies = readProficiencyGroups(data);
  const features = collectSheetFeatures(data);
  const featureGroup = new Map(groupFeatures(data, features).flatMap((group) => group.items.map((item) => [item.index, group] as const)));
  const classNames = (data.classes ?? []).length ? data.classes!.map((c) => c.name) : [data.class ?? ''];
  const customSkills = readCustomSkills(data);
  const passive = passiveScore(fifthEditionSkillBonus(data, 'perception') + (data.passivePerceptionBonus ?? 0));
  const attacks = listedAttacks(data, derived ?? sheetDerivedAttacks(data));
  const rows = attacks.map(printedAttack);
  // The off-hand attack directly under its weapon's own row: "Off-hand", marked with what that row has not (the bonus action).
  const printed = rows.map((row, i) => {
    const main = rows[i - 1];
    const name = itemDisplayName(row.attack.name);
    return main && row.attack.name === `${main.attack.name} (Off-hand)` ? { ...row, name: 'Off-hand', symbols: row.symbols.filter((word) => !main.symbols.includes(word)) } : { ...row, name };
  });
  const types = [...new Set(attacks.flatMap((row) => [symbolType(row.damageRoll, row.damageType), ...(row.additionalDamage ?? []).map((extra) => symbolType(extra.damageRoll, extra.damageType))]).filter((type) => type !== undefined))];
  const named = [...new Set(printed.flatMap((row) => row.symbols))];
  const casting = spellPart(data, spells ?? []);
  const looks = (['age', 'height', 'weight', 'eyes', 'skin', 'hair'] as const)
    .filter((key) => data.appearance?.[key] != null && String(data.appearance[key]).trim() !== '')
    .map((key) => `${key.charAt(0).toUpperCase()}${key.slice(1)}: ${data.appearance![key]}`);
  const traits = TRAITS.filter(([key]) => data.personality?.[key]?.trim());
  const allies = data.alliesAndOrganizations?.name?.trim() || data.alliesAndOrganizations?.description?.trim();

  const mods = standingModifiers(data);
  const immune = conditionImmunities(mods).map((c) => c.condition.replace(/^./, (letter) => letter.toUpperCase()));
  // Damage resistances and immunities with their symbols, the immunity to conditions in the same "Immune" part.
  const defences = ([['Resistant', 'resistance'], ['Immune', 'immunity'], ['Vulnerable', 'vulnerability']] as const).flatMap(([word, level]) => {
    const damage = [...new Set(mods.flatMap(({ modifier: m }) => (m.kind === 'resist' && m.level === level ? m.damage : [])))];
    const names = [
      ...damage.map((type) => <span key={type} className="pp-one" data-damage={type}><Ico><DamageTypeIcon type={type} size={12} /></Ico>{type.replace(/^./, (letter) => letter.toUpperCase())}</span>),
      // A condition the app has no symbol for (magical sleep) stands as words.
      ...(level === 'immunity' ? immune : []).map((name) => <span key={name} className="pp-one">{conditionState(name).icon !== conditionState('').icon && <Ico><StateIcon name={conditionState(name).icon} /></Ico>}{name}</span>),
    ];
    return names.length ? [{ word, symbol: level === 'resistance' ? <Shield /> : <ElementIcon name={level === 'immunity' ? 'immune' : 'vulnerable'} />, names }] : [];
  });
  const perAction = attacksPerActionOf(mods, data)?.count ?? 1;
  const speeds = fifthEditionOtherSpeeds(data, undefined, mods).map(({ kind, feet }) => `${kind} ${feet}`).join(', ');
  const feats = printFeatures(data, texts);
  // With no spellbook printed, the spells a feature or species gives are listed with the feats, their uses to tick.
  if (!spells) {
    const rows = [...feats.own, ...feats.other];
    feats.other.push(...innateEntries(data).map((i, n) => {
      const max = i.uses?.max;
      return { index: -1 - n, name: i.spell!, group: rows.find((r) => r.name === i.source)?.group, ...(max && (max > 6 ? { of: max } : { circles: max })), per: i.uses?.recharge };
    }));
  }
  const said = (value: string) => !/^(none)?$/i.test(value.trim());
  // Armor, weapons, tools and languages, a row each, on page one only.
  const trained = [
    ...([['Armor', 'shield', proficiencies.armor], ['Weapons', 'weapon', proficiencies.weapons], ['Tools', 'tool', proficiencies.tools]] as const)
      .filter(([, , value]) => said(value))
      .map(([label, kind, value]) => ({ label, symbol: <PrintPicture src={itemSymbol(kind).src} />, value })),
    ...(said(proficiencies.languages) ? [{ label: 'Languages', symbol: <Ico><ElementIcon name="languages" /></Ico>, value: proficiencies.languages }] : []),
  ];
  const trainedBlock = trained.length > 0 ? (
    <>
      <h2 className="pp-h print-heading">{said(proficiencies.languages) ? 'Proficiencies and languages' : 'Proficiencies'}</h2>
      <div className="pp-crows">
        {trained.map(({ label, symbol, value }) => (
          <div key={label} className="pp-crow">{symbol}<strong>{label}</strong><span>{value}</span></div>
        ))}
      </div>
    </>
  ) : null;

  // [label, symbol, value, note]; no value: the field is written in by hand.
  const tiles: Array<[string, typeof Shield, string | null, string?]> = [];
  if (data.armorClass !== undefined) tiles.push(['Armor Class', Shield, String(fifthEditionArmorClass(data).value ?? data.armorClass)]);
  if (data.hp) tiles.push(['Hit Points', Heart, null, `of ${data.hp.maximum}`]);
  if (data.speed !== undefined) tiles.push(['Speed', Footprints, `${fifthEditionSpeed(data, undefined, mods).value ?? data.speed} ft`, speeds || undefined]);
  if (stats?.dexterity) tiles.push(['Initiative', Zap, formatModifier(fifthEditionInitiativeModifier(data))]);
  tiles.push(['Proficiency', CircleCheckBig, formatModifier(data.proficiencyBonus)]);
  tiles.push(['Passive Perc.', SKILL_ICONS.perception!, String(passive)]);
  if ((data.darkvisionFeet ?? 0) > 0) tiles.push(['Darkvision', Eye, `${data.darkvisionFeet} ft`]);

  const identity = [
    <>Level {data.level}</>,
    data.race && <><PrintPicture src={originSymbol('species', { name: data.race }).src} />{data.race}</>,
    ...(!data.class ? [] : classNames.length > 1
      // Each class is a part of its own: a line breaks between parts only.
      ? sheetClassLevels(data).map((c) => <><PrintPicture src={classSymbol({ name: c.name }).src} />{c.name} {c.level}</>)
      : [<><PrintPicture src={classSymbol({ name: classNames[0]! }).src} />{data.class}</>]),
    data.background && <><Ico>{createElement(optionIcon('background', data.background))}</Ico>{data.background}</>,
    data.alignment,
    data.experiencePoints !== undefined && <><Ico><Trophy /></Ico>XP {xpText(data.experiencePoints)}</>,
  ];
  // The player stands beside the name and wraps with its last word only.
  const name = data.characterName || character.name || 'Unnamed Character';
  const lastWord = name.lastIndexOf(' ') + 1;

  const headBlock = (
        <header key="head" className="print-keep pp-head">
          <div className="pp-title">
            {data.playerName?.trim() ? (
              <>{name.slice(0, lastWord)}<span className="pp-last"><span>{name.slice(lastWord)}</span><span className="pp-player"><span>{data.playerName}</span></span></span></>
            ) : name}
          </div>
          <div className="pp-subtitle"><Parts parts={identity} /></div>
          {/* The hit points' tile holds two fields and takes the room of almost two; the longest label a little more than one. */}
          <div className="pp-tiles" data-tight={tiles.length >= 6 || undefined} style={{ '--pp-cols': tiles.map(([label]) => (label === 'Hit Points' ? '1.6fr' : label === 'Passive Perc.' ? '1.2fr' : label === 'Darkvision' ? '1.12fr' : '1fr')).join(' ') } as CSSProperties}>
            {tiles.map(([label, Glyph, value, note]) => (
              <div key={label} className="pp-tile pp-box">
                <div className="pp-label"><Glyph aria-hidden="true" />{tiles.length >= 7 ? SHORT_LABELS[label] ?? label : label}</div>
                {value === null ? (
                  <div className="pp-fields pp-muted pp-small"><span>{note}</span><span>Temp</span></div>
                ) : (
                  <div className="pp-tile-mid">
                    <div className="pp-tile-value">{value}</div>
                    {note && <div className="pp-muted pp-small">{note}</div>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </header>
  );
  const abilitiesBlock = (
        <Fragment key="abilities">
        {stats && (
          <>
            <h2 className="pp-h print-heading">
              <span>
                <Ico><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d={BARS} /></svg></Ico>
                Abilities and saving throws
              </span>
            </h2>
            <div className="pp-abilities print-keep">
              {ABILITIES.map(([label, key]) => {
                const stat = stats[key];
                const save = data.savingThrows?.[key];
                return (
                  <div key={key} className="pp-ability">
                    <div className="pp-label"><AbilityIcon ability={key} />{label}</div>
                    <div className="pp-ability-score">{stat ? sheetAbilityScore(data, key, stat.score) : '—'}</div>
                    <div>{stat ? formatModifier(sheetAbilityModifier(data, key)) : ''}</div>
                    <div className="pp-muted pp-small">
                      <Mark on={save?.proficient === true} /> <Ico><ShieldCheck /></Ico>Save {formatModifier(fifthEditionSaveBonus(data, key))}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
        </Fragment>
  );
  const skillsColumn = (
    <>
            <h2 className="pp-h print-heading">Skills</h2>
            <ul className="pp-checklist print-keep">
              {FIFTH_EDITION_SKILLS.map((skill) => {
                const own = data.skills?.[skill.key as keyof NonNullable<typeof data.skills>];
                const Glyph = SKILL_ICONS[skill.key] ?? Circle;
                return (
                  <li key={skill.key} data-trained={own?.proficient === true || own?.expertise === true || undefined}>
                    <Mark on={own?.proficient === true} expert={own?.expertise === true} />
                    <span><Ico><Glyph /></Ico>{skill.label}</span>
                    <span className="pp-muted pp-of"><Ability name={skill.ability} /></span>
                    <span className="pp-num">{formatModifier(fifthEditionSkillBonus(data, skill.key))}</span>
                  </li>
                );
              })}
              {customSkills.map((custom, idx) => (
                <li key={`custom-${idx}`} data-trained={custom.proficient === true || custom.expertise === true || undefined}>
                  <Mark on={custom.proficient === true} expert={custom.expertise === true} />
                  <span><PrintPicture src={classPicture({ name: classNames[0]! })} />{custom.name}</span>
                  <span className="pp-num">{formatModifier(fifthEditionCustomSkillBonus(data, custom))}</span>
                </li>
              ))}
            </ul>
            <p className="pp-marks" aria-hidden="true"><span><Mark on />Proficient</span><span><Mark on expert />Expertise</span></p>
    </>
  );
  const combatColumn = (
    <>
            <h2 className="pp-h print-heading">Combat</h2>
            {/* As the Skills beside it: symbol, name, then every circle from one line; rows as high as the Skills'. */}
            <div className="print-keep pp-crows">
              {hitDiceRows(data, classNames.length).map(({ die, max, of }, i, rows) => {
                const size = hitDieSize(die);
                const face = ([4, 6, 8, 10, 12, 20] as const).find((n) => n === size);
                return (
                  <div key={i} className="pp-crow">
                    <Ico>{face && <DieIcon face={face} />}</Ico>
                    <span><strong>Hit dice</strong> {die}</span>
                    <Circles count={max} label="hit dice" />
                    {rows.length > 1 && of && <span className="pp-muted"><PrintPicture src={classPicture({ name: of })} />{of}</span>}
                  </div>
                );
              })}
              <div className="pp-crow">
                <Ico><Skull /></Ico>
                <strong>Death saves</strong>
                <span className="pp-marked"><Circles count={3} label="successes" /><Ico><Check /></Ico><Circles count={3} label="failures" /><Ico><X /></Ico></span>
              </div>
              <div className="pp-crow"><Ico><StateIcon name={conditionState('Exhaustion').icon} /></Ico><strong>Exhaustion</strong><Circles count={6} label="levels of exhaustion" /></div>
              <div className="pp-crow"><Ico><Star /></Ico><strong>Inspiration</strong><Circles count={1} label="inspiration" /></div>
              {defences.map(({ word, symbol, names }) => (
                <div key={word} className="pp-crow"><Ico>{symbol}</Ico><strong>{word}</strong><span>{names.map((name, i) => <Fragment key={i}>{i > 0 && ', '}{name}</Fragment>)}</span></div>
              ))}
            </div>
            <h2 className="pp-h print-heading">{perAction > 1 ? <span>Attacks <span className="pp-muted pp-small">{perAction} per action</span></span> : 'Attacks'}</h2>
            {attacks.length > 0 ? (
              <>
              <table className="pp-table pp-values">
                <thead><tr><th>Weapon</th><th>Hit</th><th>Damage</th><th>Range</th></tr></thead>
                <tbody>
                  {printed.map(({ attack, name, distance, symbols, rest, note }, idx) => (
                    <tr key={idx}>
                      <td className="pp-weapon">
                        <PrintPicture src={attackGlyph(attack.name, undefined, data.inventory ?? [], linked, attack.properties)} />
                        <span className="inline-block">{name}</span>
                        {symbols.length > 0 && <>{' '}<span className="pp-facts" role="img" aria-label={symbols.join(', ')}>{symbols.map((word) => <FactIcon key={word} word={word} />)}</span></>}
                        {rest.length > 0 && <div className="pp-muted">{rest.join(', ')}</div>}
                        {note && <div className="pp-muted">{note}</div>}
                      </td>
                      <td>{formatModifier(attack.attackBonus)}</td>
                      <td>
                        {attack.damageRoll || attack.damageType ? <Damage roll={attack.damageRoll} type={attack.damageType} /> : '—'}
                        {(attack.additionalDamage ?? []).map((extra, i) => (
                          <div key={i} className="pp-muted whitespace-nowrap">+ <Damage roll={extra.damageRoll} type={extra.damageType} />{extra.label && ` ${extra.label}`}</div>
                        ))}
                      </td>
                      <td className="whitespace-nowrap">{distance ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {types.length + named.length > 0 && (
                <p className="pp-marks pp-marks-grid" aria-hidden="true">
                  {types.map((type) => <span key={type} data-damage={type}><DamageTypeIcon type={type} size={12} />{type.replace(/^./, (letter) => letter.toUpperCase())}</span>)}
                  {named.map((word) => <span key={word}><FactIcon word={word} />{word}</span>)}
                </p>
              )}
              </>
            ) : (
              <p className="pp-muted">None recorded</p>
            )}
    </>
  );
  const { probe, beside } = useBeside({ skills: skillsColumn, combat: combatColumn, extra: trainedBlock });
  const first = [
        headBlock,
        abilitiesBlock,
        <div key="columns" className="pp-columns pp-fight">
          <div>{skillsColumn}</div>
          <div><div className="pp-flowroot">{combatColumn}</div>{beside && trainedBlock && <div className="pp-flowroot">{trainedBlock}</div>}</div>
        </div>,
        !beside && trainedBlock && <Fragment key="trained">{trainedBlock}</Fragment>,
        featureLists(feats, classNames.length === 1 ? classNames[0] : undefined),
  ];
  // One block per feature, so that a long list runs on a next page between two of them. A bare name says nothing a
  // second time: it has its row on page one or is counted in a number there.
  const onPageOne = new Map([...feats.own, ...feats.other].map((f) => [f.index, f]));
  const toldOnPageOne = (idx: number, text: string) => {
    const row = onPageOne.get(idx);
    // A short line that only writes the feet short says it all.
    const bare = (words: string) => words.toLowerCase().replace(/\b(feet|foot)\b/g, 'ft').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    // Two texts with nothing left to compare (a script without letters we know) are not the same text.
    return !!row && !!bare(text) && bare(text) === bare(row.line ?? '');
  };
  const featureText = features.flatMap((feature, idx) => {
    const text = paperText(texts[idx], feature.description ?? '');
    // The Spellcasting block replaces the rules' own text alone: one the player typed stays.
    const told = toldBySpellcasting(data, feature.name) && (!feature.description?.trim() || !!feature.origin || !!parseFeaturePointer(feature.description));
    return !text.trim() || told || toldOnPageOne(idx, text) ? [] : [
      <div key={idx} className="print-keep pp-text pp-md">
        <Flow terms text={text} lead={<><FeatureSymbol name={feature.name} group={featureGroup.get(idx)} /><strong><em>{feature.name}.</em></strong>{' '}</>} />
      </div>,
    ];
  });
  if (data.additionalFeaturesAndTraits) featureText.push(<p key="more" className="pp-text">{data.additionalFeaturesAndTraits}</p>);
  if (featureText.length === 0 && features.length === 0) featureText.push(<p key="none" className="pp-muted">None recorded</p>);
  // A long backstory in pieces of whole paragraphs, so that each holds on a page.
  const framed = (story: string) => chunks(story).map((chunk, i) => <div key={i} className="pp-box print-keep pp-md"><Flow text={chunk} always={story.length >= 600} /></div>);
  const later = joinSections([
    { blocks: [actionLists(data, { extraAttack: perAction > 1, twoWeapon: mods.some(({ modifier: m }) => m.kind === 'offhandAbility'), grappleSave, casts: casting.blocks.length > 0, speed: Number.parseInt(String(fifthEditionSpeed(data, undefined, mods).value ?? data.speed), 10) || undefined })], heads: new Map() },
    section('features', 'Features & Traits', featureText),
    equipmentSection(character, linked),
    section('looks', 'Appearance', looks.length > 0 ? [<p key="looks" className="print-keep pp-center"><Parts parts={looks} /></p>] : []),
    section('traits', 'Personality', traits.length > 0 ? [
      <div key="traits" className="pp-quad print-keep">
        {traits.map(([key, label, Glyph]) => {
          // Several entries are a list; one of more than about two lines of a tile reads from the left.
          const entries = data.personality![key]!.split(/\n+/).map((entry) => entry.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean);
          return (
            <div key={key} className="pp-box pp-tile">
              <div className="pp-label"><Glyph aria-hidden="true" />{label}</div>
              {entries.length > 1
                ? <ul className="pp-text pp-entries">{entries.map((entry, i) => <li key={i}>{entry}</li>)}</ul>
                : <div className="pp-text" data-long={entries.join('').length > 110 || undefined}>{entries}</div>}
            </div>
          );
        })}
      </div>,
    ] : []),
    section('backstory', 'Backstory', data.backstory?.trim() ? framed(data.backstory) : []),
    section('allies', 'Allies & Organizations', allies ? [<div key="allies" className="pp-box print-keep"><p className="pp-text"><strong>{data.alliesAndOrganizations!.name}</strong> {data.alliesAndOrganizations!.description}</p></div>] : []),
    // Spellcasting stands directly over the spells, never on page one.
    casting,
  ]);

  // One flow: every block right under the one before, a new page only where the old one is full.
  return <PrintPages art={art} paper={paper} groups={[[...first, ...later.blocks]]} heads={later.heads} probe={probe} offFirst={casting.blocks[0]} />;
}
