/**
 * A 5E character as paper: our own layout, read through the same helpers the
 * on-screen sheet uses, so the numbers match and everything the player typed
 * by hand (custom skills, extra features, items, attack notes) prints like
 * the rest. Up to three pages: the character, features and equipment, and
 * the biography when there is one. The app's symbols stand by the elements,
 * black. Styles: styles/print.css.
 */

import { Fragment, createElement } from 'react';
import { Circle, CircleCheckBig, Coins, Crosshair, Eye, Feather, Footprints, Heart, Shield, ShieldCheck, Star, Zap } from 'lucide-react';
import { optionIcon } from '@/components/campaign/OptionIcon';
import { SKILL_ICONS } from '@/components/character-sheets/fifth-edition/components/skillIcons';
import { Ico, Parts, PrintPicture } from './PrintSymbol';
import { PrintPages } from './PrintPages';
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
import { groupFeatures, type FeatureGroup } from '@/utils/featureGroups';
import { hitDieSize } from '@/utils/hitDice';
import { carriedGlyph, classPicture, itemSymbol, smiteIcon } from '@/utils/libraryRowContent';
import { readDamageType } from '@/utils/rules/effects/res';
import type { ItemSummary } from '@/types/items';
import { showsItemWeight } from '@/utils/encumbrance';
import type { Character } from '@/types';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import {
  FIFTH_EDITION_SKILLS,
  exhaustionLevel,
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
  fifthEditionSpeed,
  sheetAbilityModifier,
  sheetAbilityScore,
} from '@/utils/rules/fifthEdition';
import { fifthEditionInitiativeModifier } from '@/utils/rules/initiative';
import { collectSheetFeatures } from '@/utils/featureEntries';
import { readProficiencyGroups } from '@/utils/proficiencies';
import { hitDiceMaximum } from '@/utils/hitDice';
import { ORDINAL } from '@/utils/featureUses';
import { inspirationCount } from '@/utils/inspiration';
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

const SHORT: Record<string, string> = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
const BY_SHORT = Object.fromEntries(ABILITIES.map(([label, key]) => [label.toLowerCase(), key]));

/** An ability as the app writes it: its symbol and three letters; a word that names none stays as it is. */
function Ability({ name }: { name: string }) {
  const short = name.trim().slice(0, 3).toLowerCase();
  const key = BY_SHORT[short];
  return key ? <><Ico><AbilityIcon ability={key} /></Ico>{SHORT[short]}</> : <>{name || '—'}</>;
}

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

/** A feature's symbol as its row in the Features tab has it: a smite's sword, its class's picture, else its origin's icon. */
function FeatureSymbol({ name, group }: { name: string; group: FeatureGroup | undefined }) {
  const Smite = smiteIcon(name);
  if (Smite) return <Ico>{createElement(Smite)}</Ico>;
  if (!group || group.kind === 'Other') return <Ico><Feather /></Ico>;
  if (group.kind === 'Class' || group.kind === 'Subclass') {
    const picture = classPicture({ name: group.kind === 'Class' ? group.name : group.ofClass ?? '' });
    if (picture) return <PrintPicture src={picture} />;
  }
  const kind = group.kind === 'Subclass' || group.kind === 'Class' ? 'class' : group.kind === 'Species' ? 'species' : group.kind === 'Background' ? 'background' : 'feat';
  return <Ico>{createElement(optionIcon(kind, group.name))}</Ico>;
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

/** `derived`: the worked-out attacks, as the page read them with the library (utils/sheetAttacks.ts); absent, the SRD weapon table alone. `art`: the frame and night scene behind the pages. */
export function PrintSheet({ character, derived, linked, art = true, paper = 'a4' }: { character: Character; derived?: DerivedAttack[]; linked?: ReadonlyArray<ItemSummary | null>; art?: boolean; paper?: PaperSize }) {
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
  const bio = looks.length > 0 || traits.length > 0 || data.backstory?.trim() || allies || data.treasure?.trim();

  const tiles: Array<[string, typeof Shield, string, string?]> = [];
  if (data.armorClass !== undefined) tiles.push(['Armor Class', Shield, String(fifthEditionArmorClass(data).value ?? data.armorClass)]);
  if (data.hp) tiles.push(['Hit Points', Heart, `${data.hp.current} / ${data.hp.maximum}`, data.hp.temporary > 0 ? `+${data.hp.temporary} temporary` : undefined]);
  if (data.speed !== undefined) tiles.push(['Speed', Footprints, `${fifthEditionSpeed(data).value ?? data.speed} ft`]);
  if (stats?.dexterity) tiles.push(['Initiative', Zap, formatModifier(fifthEditionInitiativeModifier(data))]);
  tiles.push(['Proficiency', CircleCheckBig, formatModifier(data.proficiencyBonus)]);
  tiles.push(['Passive Perc.', SKILL_ICONS.perception!, String(passive)]);
  if ((data.darkvisionFeet ?? 0) > 0) tiles.push(['Darkvision', Eye, `${data.darkvisionFeet} ft`]);

  const identity = [
    data.background && <><Ico>{createElement(optionIcon('background', data.background))}</Ico>Background: {data.background}</>,
    data.alignment,
    data.playerName && `Player: ${data.playerName}`,
    data.experiencePoints !== undefined && `XP ${xpText(data.experiencePoints)}`,
  ].filter(Boolean);

  const first = [
        <header key="head" className="print-keep">
          <div className="pp-title">{data.characterName || character.name || 'Unnamed Character'}</div>
          <div className="pp-subtitle">Level {data.level} {data.race} <PrintPicture src={classPicture({ name: classNames[0]! })} />{data.class}</div>
          {identity.length > 0 && <div className="pp-muted"><Parts parts={identity} /></div>}
          <div className="pp-tiles">
            {tiles.map(([label, Glyph, value, note]) => (
              <div key={label} className="pp-tile pp-box">
                <div className="pp-label"><Glyph aria-hidden="true" />{label}</div>
                <div className="pp-tile-value">{value}</div>
                {note && <div className="pp-muted pp-small">{note}</div>}
              </div>
            ))}
          </div>
        </header>,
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
        </Fragment>,
        <div key="columns" className="pp-columns">
          <div>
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
          </div>
          <div>
            <h2 className="pp-h print-heading">Combat</h2>
            <div className="print-keep pp-mid">
              {(data.hitDice ?? []).length > 0 && (
                <p>
                  <strong>Hit dice </strong>
                  <Parts parts={data.hitDice!.map((hd) => {
                    const max = hitDiceMaximum(hd);
                    const size = hitDieSize(hd.die ?? hd.total ?? '');
                    const face = ([4, 6, 8, 10, 12, 20] as const).find((n) => n === size);
                    return <>{face && <Ico><DieIcon face={face} /></Ico>}{hd.remaining}{max === null ? '' : `/${max}`} {hd.die ?? hd.total ?? ''}{hd.class ? ` (${hd.class})` : ''}</>;
                  })} />
                </p>
              )}
              <p>
                <strong>Death saves </strong>
                <Parts parts={([['successes', data.deathSaves?.successes], ['failures', data.deathSaves?.failures]] as const).map(([word, count]) => (
                  <><Ico><DieIcon face={20} /></Ico>{word} {'○○○'.split('').map((c, i) => (i < (count ?? 0) ? '●' : c)).join('')}</>
                ))} />
              </p>
              <p>
                <strong>Conditions </strong>
                    {(data.conditions ?? []).length > 0
                      ? data.conditions!.map((name, i) => <Fragment key={name}>{i > 0 && ' '}<span className="pp-one"><Ico><StateIcon name={conditionState(name).icon} /></Ico>{name}{i < data.conditions!.length - 1 && ','}</span></Fragment>)
                      : 'none'}
              </p>
              <p>
                <Parts parts={[
                  <><Ico><StateIcon name={conditionState('Exhaustion').icon} /></Ico><strong>Exhaustion </strong>{exhaustionLevel(data.exhaustionLevel)}</>,
                  data.inspiration !== undefined && <><Ico><Star /></Ico><strong>Inspiration </strong>{inspirationCount(data.inspiration)}</>,
                ]} />
              </p>
            </div>
            <h2 className="pp-h print-heading">Attacks</h2>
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
                          <div key={i} className="pp-muted"><span className="whitespace-nowrap">+ <Damage roll={extra.damageRoll} type={extra.damageType} /></span>{extra.label && <>{' '}<span className="block whitespace-nowrap">{extra.label}</span></>}</div>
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
          </div>
        </div>,
        <Fragment key="casting">
        {caster && (
          <>
            <h2 className="pp-h print-heading">Spellcasting</h2>
            <div className="print-keep pp-mid">
              {[
                { name: data.spellcasting?.class, ability: data.spellcasting?.ability ?? '', sheet: data, extra: others.length === 0 && prepared },
                ...others.map((other) => ({ ...other, extra: false as const })),
              ].map(({ name, ability, sheet, extra }) => (
                <p key={name ?? ''}>
                  {name && <strong className="block"><PrintPicture src={classPicture({ name })} />{name}</strong>}{' '}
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
              {slots.length > 0 && (
                <p className="pp-slots"><strong className="block">Slots</strong><Parts parts={slots.map(([level, total]) => `${level}: ${'○'.repeat(Math.min(total, 9))}`)} /></p>
              )}
            </div>
          </>
        )}
        </Fragment>,
  ];
  // One block per feature, so that a long list runs on a next page between two of them.
  const featureText = features.map((feature, idx) => (
    <p key={idx} className="print-keep pp-text">
      <FeatureSymbol name={feature.name} group={featureGroup.get(idx)} />
      <strong><em>{feature.name}{feature.description ? '.' : ''}</em></strong>
      {feature.description && <> {feature.description}</>}
    </p>
  ));
  const featureBlocks = featureText.length > 0 ? featureText : [<p key="none" className="pp-muted">None recorded</p>];
  const second = [
        <Fragment key="proficiencies">
        <h2 className="pp-h print-heading">Proficiencies &amp; Languages</h2>
        <dl className="pp-dl print-keep">
          {([['Armor', proficiencies.armor], ['Weapons', proficiencies.weapons], ['Tools', proficiencies.tools], ['Languages', proficiencies.languages]] as const).map(([label, value]) => (
            <div key={label} style={{ display: 'contents' }}>
              <dt>{label === 'Languages' ? <Ico><ElementIcon name="languages" /></Ico> : <PrintPicture src={itemSymbol(label === 'Armor' ? 'shield' : label === 'Weapons' ? 'weapon' : 'tool').src} />}{label}</dt>
              <dd>{value.trim() || '—'}</dd>
            </div>
          ))}
        </dl>
        </Fragment>,
        <Fragment key="features">
        <h2 className="pp-h print-heading">Features &amp; Traits</h2>
        {featureBlocks[0]}
        </Fragment>,
        ...featureBlocks.slice(1),
        data.additionalFeaturesAndTraits && <p key="more" className="pp-text">{data.additionalFeaturesAndTraits}</p>,
        <Fragment key="equipment">
        <h2 className="pp-h print-heading">Equipment</h2>
        {inventory.length > 0 ? (
          <table className="pp-table">
            <thead><tr><th>Qty</th><th>Item</th>{weighs && <th>Weight</th>}<th>Notes</th></tr></thead>
            <tbody>
              {inventory.map(({ item, linked: entry }, idx) => (
                <tr key={idx}>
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
              ))}
            </tbody>
          </table>
        ) : <p className="pp-muted">None recorded</p>}
        {currency && (
          <p className="print-keep" style={{ marginTop: '2mm' }}>
            <Ico><Coins /></Ico><strong>Coins </strong>
            <Parts parts={(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => `${currency[coin] ?? 0} ${coin}`)} />
          </p>
        )}
        </Fragment>,
  ];
  const story = bio ? [
        looks.length > 0 && (
          <Fragment key="looks">
            <h2 className="pp-h print-heading">Appearance</h2>
            <p className="print-keep"><Parts parts={looks} /></p>
          </Fragment>
        ),
        traits.length > 0 && (
          <Fragment key="traits">
            <h2 className="pp-h print-heading">Personality</h2>
            <dl className="pp-dl print-keep">
              {traits.map((key) => (
                <div key={key} style={{ display: 'contents' }}><dt>{key.charAt(0).toUpperCase() + key.slice(1)}</dt><dd className="pp-text">{data.personality![key]}</dd></div>
              ))}
            </dl>
          </Fragment>
        ),
        data.backstory?.trim() && (<Fragment key="backstory"><h2 className="pp-h print-heading">Backstory</h2><p className="pp-text">{data.backstory}</p></Fragment>),
        allies && (
          <Fragment key="allies">
            <h2 className="pp-h print-heading">Allies &amp; Organizations</h2>
            <p className="pp-text"><strong>{data.alliesAndOrganizations!.name}</strong> {data.alliesAndOrganizations!.description}</p>
          </Fragment>
        ),
        data.treasure?.trim() && (<Fragment key="treasure"><h2 className="pp-h print-heading">Treasure</h2><p className="pp-text">{data.treasure}</p></Fragment>),
  ] : [];

  return <PrintPages art={art} paper={paper} groups={[first, second, story]} />;
}
