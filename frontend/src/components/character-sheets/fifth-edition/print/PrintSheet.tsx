/**
 * A 5E character as paper: our own layout, read through the same helpers the
 * on-screen sheet uses, so the numbers match and everything the player typed
 * by hand (custom skills, extra features, items, attack notes) prints like
 * the rest. Up to three pages: the character, features and equipment, and
 * the biography when there is one. Styles: styles/print.css.
 */

import { showsItemWeight } from '@/utils/encumbrance';
import { ShieldCheck } from 'lucide-react';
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
import { inspirationCount } from '@/utils/inspiration';
import { attackFacts, listedAttacks, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { itemDisplayName } from '@/utils/libraryRowContent';
import { otherCastingSheets } from '@/utils/printSpells';
import type { DerivedAttack } from '@/utils/rules/effects';
import { xpText } from '@/utils/sheetMechanics';

/** The save's symbol before a save DC (rules §5), black like the text on paper. */
const SAVE_SHIELD = <ShieldCheck aria-hidden="true" className="mr-1 inline-block size-3.5 align-[-0.125em]" />;

const ABILITIES = [
  ['STR', 'strength'],
  ['DEX', 'dexterity'],
  ['CON', 'constitution'],
  ['INT', 'intelligence'],
  ['WIS', 'wisdom'],
  ['CHA', 'charisma'],
] as const;

const SHORT: Record<string, string> = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };

function Mark({ on, expert }: { on: boolean; expert?: boolean }) {
  return <span aria-label={expert ? 'expertise' : on ? 'proficient' : undefined}>{expert ? '◉' : on ? '●' : '○'}</span>;
}

/** `derived`: the worked-out attacks, as the page read them with the library (utils/sheetAttacks.ts); absent, the SRD weapon table alone. */
export function PrintSheet({ character, derived }: { character: Character; derived?: DerivedAttack[] }) {
  const data = character.data as FifthEditionCharacterData;
  // Weight only where the character's campaign tracks encumbrance (p12).
  const weighs = showsItemWeight(character.campaign);
  const stats = data.stats;
  const proficiencies = readProficiencyGroups(data);
  const features = collectSheetFeatures(data);
  const customSkills = readCustomSkills(data);
  const passive = passiveScore(fifthEditionSkillBonus(data, 'perception') + (data.passivePerceptionBonus ?? 0));
  const attacks = listedAttacks(data, derived ?? sheetDerivedAttacks(data));
  const inventory = (data.inventory ?? []).filter((item) => item && item.name);
  const currency = data.currency;
  const caster = hasSpellcasting(data);
  const preparedLimit = fifthEditionPreparedMax(data);
  const prepared = preparedLimit.prepares && `Prepared ${(data.spellcasting?.spells ?? []).filter(countsAsPrepared).length}${preparedLimit.max !== undefined ? ` / ${preparedLimit.max}` : ''}`;
  const others = otherCastingSheets(data);
  const slots = slotChips(data).map((chip) => [chip.label === 'Pact' ? `Pact (${chip.level})` : chip.label, chip.total] as const);
  const looks = (['age', 'height', 'weight', 'eyes', 'skin', 'hair'] as const)
    .filter((key) => data.appearance?.[key] != null && String(data.appearance[key]).trim() !== '')
    .map((key) => `${key.charAt(0).toUpperCase()}${key.slice(1)}: ${data.appearance![key]}`);
  const traits = (['traits', 'ideals', 'bonds', 'flaws'] as const).filter((key) => data.personality?.[key]?.trim());
  const allies = data.alliesAndOrganizations?.name?.trim() || data.alliesAndOrganizations?.description?.trim();
  const bio = looks.length > 0 || traits.length > 0 || data.backstory?.trim() || allies || data.treasure?.trim();

  const tiles: Array<[string, string, string?]> = [];
  if (data.armorClass !== undefined) tiles.push(['Armor Class', String(fifthEditionArmorClass(data).value ?? data.armorClass)]);
  if (data.hp) tiles.push(['Hit Points', `${data.hp.current} / ${data.hp.maximum}`, data.hp.temporary > 0 ? `+${data.hp.temporary} temporary` : undefined]);
  if (data.speed !== undefined) tiles.push(['Speed', `${fifthEditionSpeed(data).value ?? data.speed} ft`]);
  if (stats?.dexterity) tiles.push(['Initiative', formatModifier(fifthEditionInitiativeModifier(data))]);
  tiles.push(['Proficiency', formatModifier(data.proficiencyBonus)]);
  tiles.push(['Passive Perc.', String(passive)]);
  if ((data.darkvisionFeet ?? 0) > 0) tiles.push(['Darkvision', `${data.darkvisionFeet} ft`]);

  const identity = [
    data.background && `Background: ${data.background}`,
    data.alignment,
    data.playerName && `Player: ${data.playerName}`,
    data.experiencePoints !== undefined && `XP ${xpText(data.experiencePoints)}`,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <section className="print-page print-paper" data-print-part="sheet">
        <header className="print-keep">
          <div className="pp-title">{data.characterName || character.name || 'Unnamed Character'}</div>
          <div className="pp-subtitle">Level {data.level} {data.race} {data.class}</div>
          {identity && <div className="pp-muted">{identity}</div>}
          <div className="pp-tiles">
            {tiles.map(([label, value, note]) => (
              <div key={label} className="pp-tile pp-box">
                <div className="pp-label">{label}</div>
                <div className="pp-tile-value">{value}</div>
                {note && <div className="pp-muted pp-small">{note}</div>}
              </div>
            ))}
          </div>
        </header>

        {stats && (
          <>
            <h2 className="pp-h print-heading">Abilities &amp; Saving Throws</h2>
            <div className="pp-abilities print-keep">
              {ABILITIES.map(([label, key]) => {
                const stat = stats[key];
                const save = data.savingThrows?.[key];
                return (
                  <div key={key} className="pp-ability">
                    <div className="pp-label">{label}</div>
                    <div className="pp-ability-score">{stat ? sheetAbilityScore(data, key, stat.score) : '—'}</div>
                    <div>{stat ? formatModifier(sheetAbilityModifier(data, key)) : ''}</div>
                    <div className="pp-muted pp-small">
                      <Mark on={save?.proficient === true} /> Save {formatModifier(fifthEditionSaveBonus(data, key))}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="pp-columns">
          <div>
            <h2 className="pp-h print-heading">Skills</h2>
            <ul className="pp-checklist print-keep" style={{ columns: 1 }}>
              {FIFTH_EDITION_SKILLS.map((skill) => {
                const own = data.skills?.[skill.key as keyof NonNullable<typeof data.skills>];
                return (
                  <li key={skill.key}>
                    <Mark on={own?.proficient === true} expert={own?.expertise === true} />
                    <span>{skill.label} <span className="pp-muted">({SHORT[skill.ability]})</span></span>
                    <span className="pp-num">{formatModifier(fifthEditionSkillBonus(data, skill.key))}</span>
                  </li>
                );
              })}
              {customSkills.map((custom, idx) => (
                <li key={`custom-${idx}`}>
                  <Mark on={custom.proficient === true} expert={custom.expertise === true} />
                  <span>{custom.name}</span>
                  <span className="pp-num">{formatModifier(fifthEditionCustomSkillBonus(data, custom))}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="pp-h print-heading">Combat</h2>
            <div className="print-keep">
              {(data.hitDice ?? []).length > 0 && (
                <p>
                  <strong>Hit dice </strong>
                  {data.hitDice!.map((hd, idx) => {
                    const max = hitDiceMaximum(hd);
                    return <span key={idx}>{idx > 0 && ', '}{hd.remaining}{max === null ? '' : `/${max}`} {hd.die ?? hd.total ?? ''}{hd.class ? ` (${hd.class})` : ''}</span>;
                  })}
                </p>
              )}
              <p>
                <strong>Death saves </strong>
                successes {'○○○'.split('').map((c, i) => (i < (data.deathSaves?.successes ?? 0) ? '●' : c)).join('')}
                {' · '}failures {'○○○'.split('').map((c, i) => (i < (data.deathSaves?.failures ?? 0) ? '●' : c)).join('')}
              </p>
              <p>
                <strong>Conditions </strong>{(data.conditions ?? []).length > 0 ? data.conditions!.join(', ') : 'none'}
                {' · '}<strong>Exhaustion </strong>{exhaustionLevel(data.exhaustionLevel)}
                {data.inspiration !== undefined && <>{' · '}<strong>Inspiration </strong>{inspirationCount(data.inspiration)}</>}
              </p>
            </div>
            <h2 className="pp-h print-heading">Attacks</h2>
            {attacks.length > 0 ? (
              <table className="pp-table">
                <thead><tr><th>Weapon</th><th>Hit</th><th>Damage</th><th>Range</th></tr></thead>
                <tbody>
                  {attacks.map((attack, idx) => {
                    const { distance, properties } = attackFacts(attack.range, attack.properties);
                    return (
                    <tr key={idx}>
                      <td>
                        {itemDisplayName(attack.name)}
                        {properties.length > 0 && <div className="pp-muted">{properties.join(', ')}</div>}
                        {attack.notes && <div className="pp-muted">{attack.notes}</div>}
                      </td>
                      <td>{formatModifier(attack.attackBonus)}</td>
                      <td>
                        {[attack.damageRoll, attack.damageType].filter(Boolean).join(' ') || '—'}
                        {(attack.additionalDamage ?? []).map((extra, i) => (
                          <div key={i} className="pp-muted">+ {[extra.damageRoll, extra.damageType, extra.label && `(${extra.label})`].filter(Boolean).join(' ')}</div>
                        ))}
                      </td>
                      <td>{distance ?? '—'}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="pp-muted">None recorded</p>
            )}
            {caster && (
              <>
                <h2 className="pp-h print-heading">Spellcasting</h2>
                <div className="print-keep">
                  <p>
                    {data.spellcasting?.class && <><strong>{data.spellcasting.class}</strong>{' · '}</>}
                    Ability {data.spellcasting?.ability || '—'}
                    {' · '}{SAVE_SHIELD}Save DC {fifthEditionSpellSaveDC(data)}
                    {' · '}Attack {formatModifier(fifthEditionSpellAttackBonus(data))}
                    {others.length === 0 && prepared && <>{' · '}{prepared}</>}
                  </p>
                  {others.map(({ name, ability, sheet }) => (
                    <p key={name}>
                      <strong>{name}</strong>
                      {' · '}Ability {ability}
                      {' · '}{SAVE_SHIELD}Save DC {fifthEditionSpellSaveDC(sheet)}
                      {' · '}Attack {formatModifier(fifthEditionSpellAttackBonus(sheet))}
                    </p>
                  ))}
                  {/* The count is of all classes together. */}
                  {others.length > 0 && prepared && <p>{prepared}</p>}
                  {slots.length > 0 && (
                    <p><strong>Slots </strong>{slots.map(([level, total]) => `${level}: ${'○'.repeat(Math.min(total, 9))}`).join('   ')}</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="print-page print-paper" data-print-part="sheet">
        <h2 className="pp-h print-heading">Proficiencies &amp; Languages</h2>
        <dl className="pp-dl print-keep">
          {([['Armor', proficiencies.armor], ['Weapons', proficiencies.weapons], ['Tools', proficiencies.tools], ['Languages', proficiencies.languages]] as const).map(([label, value]) => (
            <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{value.trim() || '—'}</dd></div>
          ))}
        </dl>

        <h2 className="pp-h print-heading">Features &amp; Traits</h2>
        {features.length > 0 ? features.map((feature, idx) => (
          <p key={idx} className="print-keep pp-text">
            <strong><em>{feature.name}{feature.description ? '.' : ''}</em></strong>
            {feature.description && <> {feature.description}</>}
          </p>
        )) : <p className="pp-muted">None recorded</p>}
        {data.additionalFeaturesAndTraits && <p className="pp-text">{data.additionalFeaturesAndTraits}</p>}

        <h2 className="pp-h print-heading">Equipment</h2>
        {inventory.length > 0 ? (
          <table className="pp-table">
            <thead><tr><th>Qty</th><th>Item</th>{weighs && <th>Weight</th>}<th>Notes</th></tr></thead>
            <tbody>
              {inventory.map((item, idx) => (
                <tr key={idx}>
                  <td>{item.quantity ?? 1}</td>
                  <td>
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
            <strong>Coins </strong>
            {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((coin) => `${currency[coin] ?? 0} ${coin}`).join(' · ')}
          </p>
        )}
      </section>

      {bio && (
        <section className="print-page print-paper" data-print-part="sheet">
          {looks.length > 0 && (
            <>
              <h2 className="pp-h print-heading">Appearance</h2>
              <p className="print-keep">{looks.join(' · ')}</p>
            </>
          )}
          {traits.length > 0 && (
            <>
              <h2 className="pp-h print-heading">Personality</h2>
              <dl className="pp-dl print-keep">
                {traits.map((key) => (
                  <div key={key} style={{ display: 'contents' }}><dt>{key.charAt(0).toUpperCase() + key.slice(1)}</dt><dd className="pp-text">{data.personality![key]}</dd></div>
                ))}
              </dl>
            </>
          )}
          {data.backstory?.trim() && (<><h2 className="pp-h print-heading">Backstory</h2><p className="pp-text">{data.backstory}</p></>)}
          {allies && (
            <>
              <h2 className="pp-h print-heading">Allies &amp; Organizations</h2>
              <p className="pp-text"><strong>{data.alliesAndOrganizations!.name}</strong> {data.alliesAndOrganizations!.description}</p>
            </>
          )}
          {data.treasure?.trim() && (<><h2 className="pp-h print-heading">Treasure</h2><p className="pp-text">{data.treasure}</p></>)}
        </section>
      )}
    </>
  );
}
