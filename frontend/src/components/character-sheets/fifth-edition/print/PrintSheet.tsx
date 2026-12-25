/**
 * A 5E character as paper: our own layout, read through the same helpers the
 * on-screen sheet uses, so the numbers match and everything the player typed
 * by hand (custom skills, extra features, items, attack notes) prints like
 * the rest. Up to three pages: the character, features and equipment, and
 * the biography when there is one. The app's symbols stand by the elements,
 * black. Styles: styles/print.css.
 */

import { Fragment, createElement, type CSSProperties, type ReactNode } from 'react';
import { Check, Circle, CircleCheckBig, Coins, Crosshair, Eye, Footprints, Heart, Shield, ShieldCheck, Star, X, Zap } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { Ability, Circles, Ico, Parts, PrintPicture } from './PrintSymbol';
import { FeatureSymbol, usePageOne } from './PrintFeatures';
import Markdown from '@/components/common/Markdown';
import { paperText, type Found } from '../components/FeaturePointer';
import { joinSections, PrintPages, section, type Section } from './PrintPages';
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
import { carriedGlyph, classPicture, itemSymbol } from '@/utils/libraryRowContent';
import { readDamageType } from '@/utils/rules/effects/res';
import type { ItemSummary } from '@/types/items';
import { showsItemWeight } from '@/utils/encumbrance';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import {
  FIFTH_EDITION_SKILLS,
  fifthEditionCustomSkillBonus,
  fifthEditionSaveBonus,
  fifthEditionSkillBonus,
  fifthEditionSpellAttackBonus,
  fifthEditionSpellSaveDC,
  formatModifier,
  hasSpellcasting,
  passiveScore,
  readCustomSkills,
  countsAsPrepared,
  fifthEditionArmorClass,
  fifthEditionPreparedMax,
  slotChips,
  sheetClassLevels,
  fifthEditionSpeed,
  fifthEditionOtherSpeeds,
  sheetAbilityModifier,
  sheetAbilityScore,
} from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { printFeatures, standingModifiers } from '@/utils/printFeatures';
import { attacksPerActionOf } from '@/utils/rules/effects/attacks';
import { conditionImmunities } from '@/utils/rules/effects/res';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { hitDiceMaximum } from '@/utils/hitDice';
import { ORDINAL } from '@/utils/featureUses';
import { attackFacts, listedAttacks, sheetDerivedAttacks, type AttackRow } from '@/utils/sheetAttacks';
import { itemDisplayName } from '@/utils/libraryRowContent';
import { otherCastingSheets, type PaperSize } from '@/utils/printSpells';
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

/** `derived`: the worked-out attacks, as the page read them with the library (utils/sheetAttacks.ts); absent, the SRD weapon table alone. `art`: the frame and night scene behind the pages. */
export function PrintSheet({ character, derived, linked, texts = [], art = true, paper = 'a4', after }: { character: Character; derived?: DerivedAttack[]; linked?: ReadonlyArray<ItemSummary | null>; texts?: ReadonlyArray<Found | null | undefined>; art?: boolean; paper?: PaperSize; after?: Section }) {
  const data = character.data as FifthEditionCharacterData;
  // Weight only where the character's campaign tracks encumbrance (p12).
  const weighs = showsItemWeight(character.campaign);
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
  const inventory = (data.inventory ?? []).flatMap((item, at) => (item && item.name ? [{ item, linked: linked?.[at] }] : []));
  const currency = data.currency;
  const caster = hasSpellcasting(data);
  const preparedLimit = fifthEditionPreparedMax(data);
  const prepared = preparedLimit.prepares && `Prepared ${(data.spellcasting?.spells ?? []).filter(countsAsPrepared).length}${preparedLimit.max !== undefined ? ` / ${preparedLimit.max}` : ''}`;
  const others = otherCastingSheets(data);
  const slots = slotChips(data).map((chip) => [chip.label === 'Pact' ? `Pact (${chip.level})` : ORDINAL[Number(chip.label) - 1] ?? chip.label, chip.total] as const);
  const looks = (['age', 'height', 'weight', 'eyes', 'skin', 'hair'] as const)
    .filter((key) => data.appearance?.[key] != null && String(data.appearance[key]).trim() !== '')
    .map((key) => `${key.charAt(0).toUpperCase()}${key.slice(1)}: ${data.appearance![key]}`);
  const traits = (['traits', 'ideals', 'bonds', 'flaws'] as const).filter((key) => data.personality?.[key]?.trim());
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
    return names.length ? [<><strong>{word} </strong>{names.map((name, i) => <Fragment key={i}>{i > 0 && ', '}{name}</Fragment>)}</>] : [];
  });
  const perAction = attacksPerActionOf(mods, data)?.count ?? 1;
  const speeds = fifthEditionOtherSpeeds(data, undefined, mods).map(({ kind, feet }) => `${kind} ${feet}`).join(', ');
  const feats = printFeatures(data, texts);
  const lines = [['Languages', proficiencies.languages], ['Tools', proficiencies.tools]].filter(([, value]) => !/^(none)?$/i.test(value!.trim()));

  // [label, symbol, value, note]; no value: the field is written in by hand.
  const tiles: Array<[string, typeof Shield, string | null, string?]> = [];
  if (data.armorClass !== undefined) tiles.push(['Armor Class', Shield, String(fifthEditionArmorClass(data).value ?? data.armorClass)]);
  if (data.hp) tiles.push(['Hit Points', Heart, null, `of ${data.hp.maximum}`]);
  if (data.speed !== undefined) tiles.push(['Speed', Footprints, `${fifthEditionSpeed(data).value ?? data.speed} ft`, speeds || undefined]);
  if (stats?.dexterity) tiles.push(['Initiative', Zap, formatModifier(fifthEditionInitiativeModifier(data))]);
  tiles.push(['Proficiency', CircleCheckBig, formatModifier(data.proficiencyBonus)]);
  tiles.push(['Passive Perc.', SKILL_ICONS.perception!, String(passive)]);
  if ((data.darkvisionFeet ?? 0) > 0) tiles.push(['Darkvision', Eye, `${data.darkvisionFeet} ft`]);

  const identity = [
    <>Level {data.level} {data.race}</>,
    data.class && <><PrintPicture src={classPicture({ name: classNames[0]! })} />{classNames.length > 1 ? sheetClassLevels(data).map((c) => `${c.name} ${c.level}`).join(' / ') : data.class}</>,
    data.background && <><Ico>{createElement(optionIcon('background', data.background))}</Ico>{data.background}</>,
    data.alignment,
    data.experiencePoints !== undefined && `XP ${xpText(data.experiencePoints)}`,
    data.playerName && `Player ${data.playerName}`,
  ];

  const headBlock = (
        <header key="head" className="print-keep pp-head">
          <div className="pp-title">{data.characterName || character.name || 'Unnamed Character'}</div>
          <div className="pp-subtitle"><Parts parts={identity} /></div>
          {/* The hit points' tile holds two fields and takes the room of almost two; the longest label a little more than one. */}
          <div className="pp-tiles" data-tight={tiles.length >= 6 || undefined} style={{ '--pp-cols': tiles.map(([label]) => (label === 'Hit Points' ? '1.6fr' : label === 'Passive Perc.' ? '1.2fr' : label === 'Darkvision' ? '1.12fr' : '1fr')).join(' ') } as CSSProperties}>
            {tiles.map(([label, Glyph, value, note]) => (
              <div key={label} className="pp-tile pp-box">
                <div className="pp-label"><Glyph aria-hidden="true" />{tiles.length >= 7 ? SHORT_LABELS[label] ?? label : label}</div>
                {value === null ? (
                  <div className="pp-fields pp-muted pp-small"><span>{note}</span><span>Temp</span></div>
                ) : (
                  <>
                    <div className="pp-tile-value">{value}</div>
                    {note && <div className="pp-muted pp-small">{note}</div>}
                  </>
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
            <ul className="pp-checklist print-keep" style={{ columns: 1 }}>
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
            {lines.map(([label, value]) => <p key={label} className="pp-line-mid"><strong>{label} </strong>{value}</p>)}
    </>
  );
  const combatColumn = (
    <>
            <h2 className="pp-h print-heading">Combat</h2>
            <div className="print-keep pp-mid">
              <p className="pp-castline">
                  {(data.hitDice ?? []).map((hd, i) => {
                    const max = hitDiceMaximum(hd) ?? hd.remaining;
                    const size = hitDieSize(hd.die ?? hd.total ?? '');
                    const face = ([4, 6, 8, 10, 12, 20] as const).find((n) => n === size);
                    return <span key={i}>{i === 0 && <strong>Hit dice </strong>}{face && <Ico><DieIcon face={face} /></Ico>}{hd.die ?? hd.total ?? ''} <Circles count={max} label="hit dice" />{(data.hitDice!.length > 1 && hd.class) ? ` ${hd.class}` : ''}</span>;
                  })}
                  <span><strong>Death saves </strong><Ico><Check /></Ico><Circles count={3} label="successes" /> <Ico><X /></Ico><Circles count={3} label="failures" /></span>
              </p>
              <p className="pp-castline">
                  <span><Ico><StateIcon name={conditionState('Exhaustion').icon} /></Ico><strong>Exhaustion </strong><Circles count={6} label="levels of exhaustion" /></span>
                  <span><Ico><Star /></Ico><strong>Inspiration </strong><Circles count={1} label="inspiration" /></span>
              </p>
              {defences.length > 0 && <p><Parts parts={defences} /></p>}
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
  const pageOne = usePageOne({ lists: feats, fallback: classNames.length === 1 ? classNames[0] : undefined, lead: [headBlock, abilitiesBlock], skills: skillsColumn, combat: combatColumn });
  const first = [
        headBlock,
        abilitiesBlock,
        <Fragment key="columns">{pageOne.columns}</Fragment>,
  ];
  // One block per feature, so that a long list runs on a next page between two of them.
  const onPageOne = new Map([...feats.own, ...feats.other].map((f) => [f.index, f]));
  const toldOnPageOne = (idx: number, text: string) => {
    const row = onPageOne.get(idx);
    return !!row && (!text.trim() || text.trim() === row.line);
  };
  const featureText = features.flatMap((feature, idx) => {
    const text = paperText(texts[idx], feature.description ?? '');
    return toldOnPageOne(idx, text) ? [] : [
      <div key={idx} className="print-keep pp-text pp-md">
        <FeatureSymbol name={feature.name} group={featureGroup.get(idx)} />
        <strong><em>{feature.name}{text ? '.' : ''}</em></strong>
        {text && <> <Markdown>{text}</Markdown></>}
      </div>,
    ];
  });
  if (data.additionalFeaturesAndTraits) featureText.push(<p key="more" className="pp-text">{data.additionalFeaturesAndTraits}</p>);
  if (featureText.length === 0 && features.length === 0) featureText.push(<p key="none" className="pp-muted">None recorded</p>);
  // A table a row, so that a long one runs on between two: fixed widths keep the columns one under another.
  const table = (part: 'thead' | 'tbody', key: number | string, row: ReactNode) => (
    <table key={key} className="pp-table pp-items">
      <colgroup>
        <col style={{ width: '9%' }} />
        <col style={{ width: weighs ? '43%' : '46%' }} />
        {weighs && <col style={{ width: '12%' }} />}
        <col />
      </colgroup>
      {part === 'thead' ? <thead>{row}</thead> : <tbody>{row}</tbody>}
    </table>
  );
  const items = inventory.map(({ item, linked: entry }, idx) => table('tbody', idx, (
    <tr>
      <td>{item.quantity ?? 1}</td>
      <td>
        <PrintPicture src={carriedGlyph(item, entry)} />
        {itemDisplayName(item.name)}
        {item.equipped && <span className="pp-tag">equipped</span>}
        {item.requiresAttunement && <span className="pp-tag">{item.attuned ? 'attuned' : 'attunement'}</span>}
      </td>
      {weighs && <td>{item.weight != null ? `${item.weight} lb` : ''}</td>}
      <td className="pp-text">{item.notes ?? ''}</td>
    </tr>
  )));
  const coins = currency && (
    <p key="coins" className="print-keep" style={{ marginTop: '2mm' }}>
      <Ico><Coins /></Ico><strong>Coins </strong>
      <Parts parts={(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => `${currency[coin] ?? 0} ${coin}`)} />
    </p>
  );
  const paragraphs = (text: string) => text.split(/\n{2,}/).map((part, i) => <p key={i} className="pp-text">{part}</p>);
  const later = joinSections([
    pageOne,
    { blocks: caster ? [
        <div key="casting" className="print-keep pp-flowroot">
          <h2 className="pp-h print-heading">Spellcasting</h2>
          <div className="print-keep pp-mid">
            {[
              { name: data.spellcasting?.class, ability: data.spellcasting?.ability ?? '', sheet: data, extra: others.length === 0 && prepared },
              ...others.map((other) => ({ ...other, extra: false as const })),
            ].map(({ name, ability, sheet, extra }, at) => (
              <p key={name ?? ''}>
                {(name || (at === 0 && slots.length > 0)) && (
                  <span className="pp-castline">
                    {name && <strong><PrintPicture src={classPicture({ name })} />{name}</strong>}
                    {/* The slots are of all classes together: beside the first class. */}
                    {at === 0 && slots.length > 0 && (
                      <span className="pp-slots"><strong>Slots </strong><Parts parts={slots.map(([level, total]) => <>{level} <Circles count={Math.min(total, 9)} label={`${level} level slots`} /></>)} /></span>
                    )}
                  </span>
                )}{' '}
                <Parts parts={[
                  <>Ability <Ability name={ability} /></>,
                  <><Ico><ShieldCheck /></Ico>Save DC {fifthEditionSpellSaveDC(sheet)}</>,
                  <><Ico><Crosshair /></Ico>Attack {formatModifier(fifthEditionSpellAttackBonus(sheet))}</>,
                  extra,
                ]} />
              </p>
            ))}
            {/* The count is of all classes together. */}
            {others.length > 0 && prepared && <p>{prepared}</p>}
          </div>
        </div>,
    ] : [], heads: new Map() },
    section('proficiencies', 'Proficiencies & Languages', [
      <dl key="list" className="pp-dl print-keep">
        {([['Armor', proficiencies.armor], ['Weapons', proficiencies.weapons], ['Tools', proficiencies.tools], ['Languages', proficiencies.languages]] as const).map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label === 'Languages' ? <Ico><ElementIcon name="languages" /></Ico> : <PrintPicture src={itemSymbol(label === 'Armor' ? 'shield' : label === 'Weapons' ? 'weapon' : 'tool').src} />}{label}</dt>
            <dd>{value.trim() || '—'}</dd>
          </div>
        ))}
      </dl>,
    ]),
    section('features', 'Features & Traits', featureText),
    section('equipment', 'Equipment', inventory.length > 0 ? [...items, coins] : [<p key="none" className="pp-muted">None recorded</p>, coins],
      inventory.length > 0 ? table('thead', 'head', <tr><th>Qty</th><th>Item</th>{weighs && <th>Weight</th>}<th>Notes</th></tr>) : undefined),
    section('looks', 'Appearance', looks.length > 0 ? [<p key="looks" className="print-keep"><Parts parts={looks} /></p>] : []),
    section('traits', 'Personality', traits.length > 0 ? [
      <dl key="traits" className="pp-dl print-keep">
        {traits.map((key) => (
          <div key={key} style={{ display: 'contents' }}><dt>{key.charAt(0).toUpperCase() + key.slice(1)}</dt><dd className="pp-text">{data.personality![key]}</dd></div>
        ))}
      </dl>,
    ] : []),
    section('backstory', 'Backstory', data.backstory?.trim() ? paragraphs(data.backstory) : []),
    section('allies', 'Allies & Organizations', allies ? [<p key="allies" className="pp-text"><strong>{data.alliesAndOrganizations!.name}</strong> {data.alliesAndOrganizations!.description}</p>] : []),
    section('treasure', 'Treasure', data.treasure?.trim() ? paragraphs(data.treasure) : []),
    ...(after ? [after] : []),
  ]);

  // One flow: every block right under the one before, a new page only where the old one is full.
  return <PrintPages art={art} paper={paper} groups={[[...first, ...later.blocks]]} heads={later.heads} probe={pageOne.probe} />;
}
