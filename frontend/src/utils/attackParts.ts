// Added for Mistwarden on 2026-12-14.
/**
 * An attack's breakdown and description as structured parts, so a view can draw each part with its own symbol.
 * The sheet's English lines (derivedAttackLines, the sentence above an attack's rolls) are these parts as text:
 * `attackLineText` and `attackSentenceText` are the only places that word them.
 */

import { ABILITY_LABELS, formatModifier } from '@/utils/rules/fifthEdition';
import { itemDisplayName, type DerivedAttack, type EffectSource } from '@/utils/rules/effects';
import type { FifthEditionAttack } from '@/types/game-systems/fifthEdition';

export interface AttackTerm {
  /**
   * What the term is: an ability ('str'), the proficiency bonus, a die ('1d8'), a flat number, a spell, a feature, an item (a weapon),
   * an effect (a flat bonus such as Archery, or a source of another kind: its term does not say where it comes from),
   * the attack itself (not an item), or free text (a weapon property, a note).
   */
  type: 'ability' | 'proficiency' | 'die' | 'flat' | 'spell' | 'feature' | 'item' | 'effect' | 'attack' | 'text';
  /** What a symbol is picked by: the ability key, a library item id, an effect name, 'melee' / 'ranged', 'reach' / 'range'. */
  key?: string;
  label: string;
  /** The amount as written: "+4", "1d8", "+1d6", "150". */
  value?: string;
}

export type AttackPartKind =
  // The breakdown lines (derivedAttackLines).
  | 'toHit' | 'damage' | 'source' | 'notProficient' | 'rollDie' | 'rider'
  // The sentence above the rolls (attackSentenceParts).
  | 'name' | 'attackKind' | 'reach' | 'properties' | 'note' | 'featureNote';

export interface AttackPart {
  kind: AttackPartKind;
  /** The worked-out number: the bonus to hit ("+7") or the damage roll ("1d8+4"). */
  total?: string;
  terms: AttackTerm[];
  damageType?: string;
  /** A rider: whether its dice are in the damage. */
  on?: boolean;
}

/** One of the worked-out terms, typed by what it is made of (the terms carry a label and an amount only). */
function termOf(attack: DerivedAttack, t: { label: string; amount: number }): AttackTerm {
  const value = formatModifier(t.amount);
  if (t.label === ABILITY_LABELS[attack.ability]) return { type: 'ability', key: attack.ability, label: t.label, value };
  if (t.label === 'Proficiency') return { type: 'proficiency', label: t.label, value };
  // The weapon's own bonus is labelled by its shown name.
  if (t.label === itemDisplayName(attack.name)) return { type: attack.source === 'feature' ? 'feature' : 'item', label: t.label, value };
  return { type: 'effect', label: t.label, value };
}

/** An effect's term typed by the kind of its source (stored on the effect: a spell, a feature or an item); any other kind is an effect. */
function sourcedTerm(source: EffectSource, label: string): AttackTerm {
  const type = source.kind === 'spell' || source.kind === 'feature' || source.kind === 'item' ? source.kind : 'effect';
  return { type, key: source.id ?? source.name, label };
}

/** What a worked-out attack's numbers are made of, one part per line. */
export function derivedAttackParts(attack: DerivedAttack): AttackPart[] {
  const dice = attack.damageRoll.match(/^\d*d\d+/)?.[0];
  const { source, derivedFrom } = attack;
  const origin: AttackTerm = source === 'library' ? { type: 'item', ...(derivedFrom.libraryItemId && { key: derivedFrom.libraryItemId }), label: 'Item Library' }
    : source === 'srd' ? { type: 'item', key: 'srd', label: 'SRD weapon table' }
    : { type: 'feature', ...(derivedFrom.feature && { key: derivedFrom.feature }), label: derivedFrom.feature ?? 'Feature' };
  return [
    { kind: 'toHit', total: formatModifier(attack.attackBonus), terms: attack.toHit.terms.map((t) => termOf(attack, t)) },
    {
      kind: 'damage',
      total: attack.damageRoll,
      terms: [...(dice ? [{ type: 'die' as const, label: dice, value: dice }] : []), ...attack.damage.terms.map((t) => termOf(attack, t))],
      ...(attack.damageType && { damageType: attack.damageType }),
    },
    { kind: 'source', terms: [origin] },
    ...(attack.proficient ? [] : [{ kind: 'notProficient' as const, terms: [{ type: 'proficiency' as const, label: 'Proficiency' }] }]),
    ...attack.toHitDice.map((d) => ({ kind: 'rollDie' as const, terms: [sourcedTerm(d.source, d.label), { type: 'die' as const, label: d.dice, value: d.dice }] })),
    ...attack.riders.map((r): AttackPart => ({
      kind: 'rider',
      terms: [
        r.source ? sourcedTerm(r.source, r.name) : { type: 'effect', key: r.effectName, label: r.name },
        ...('expression' in r.damage ? [{ type: 'die' as const, label: r.damage.expression, value: r.damage.expression }] : []),
      ],
      ...(r.type && { damageType: r.type }),
      on: r.on,
    })),
  ];
}

const termsText = (terms: readonly AttackTerm[]) => terms.map((t) => `${t.label} ${t.value}`).join(' + ');

/** A breakdown part as its sheet line ("To hit +7 = Dexterity +4 + Proficiency +3"). */
export function attackLineText(part: AttackPart): string {
  const [first, second] = part.terms;
  switch (part.kind) {
    case 'toHit': return `To hit ${part.total} = ${termsText(part.terms)}`;
    case 'damage': {
      // The dice lead; the line keeps its " + " after them even where no flat term follows ("1d4 = 1d4 + ").
      const die = part.terms.find((t) => t.type === 'die');
      return `Damage ${part.total} = ${die ? `${die.value} + ` : ''}${termsText(part.terms.filter((t) => t !== die))}`;
    }
    case 'source': return `Dice from ${first.label}`;
    case 'notProficient': return 'Not proficient, so no proficiency bonus';
    case 'rollDie': return second.value!.startsWith('-') ? `${first.label} takes ${second.value!.slice(1)} off the roll, not off this number` : `${first.label} adds ${second.value} to the roll, not to this number`;
    case 'rider': return second ? `${first.label} ${second.value} ${part.on ? 'is added on a hit' : 'is not included'}` : `${first.label} is not included`;
    default: return part.terms.map((t) => t.label).join(' ');
  }
}

/** The attack's row as the sentence reads it: a stored row or a worked-out one. */
export type AttackSentenceRow = Pick<FifthEditionAttack, 'name' | 'attackBonus' | 'damageRoll' | 'damageType' | 'range' | 'properties' | 'notes'>;

const signedBonus = (bonus: number): string => (bonus >= 0 ? `+${bonus}` : `${bonus}`);

/**
 * The sentence above an attack's rolls as parts: name (an equipped item or not), attack kind, to hit, reach or range, the hit's damage
 * with its type, weapon properties, the row's own notes, then the features' lines (`notes`, attackNotes `prose`).
 */
export function attackSentenceParts(attack: AttackSentenceRow, options: { fromItem?: boolean; notes?: readonly string[] } = {}): AttackPart[] {
  const melee = attack.range == null || attack.range <= 10;
  const kind = attack.range == null ? 'Weapon Attack' : melee ? 'Melee Weapon Attack' : 'Ranged Weapon Attack';
  const properties = attack.properties?.filter(Boolean) ?? [];
  return [
    { kind: 'name', terms: [{ type: options.fromItem ? 'item' : 'attack', label: itemDisplayName(attack.name) }] },
    { kind: 'attackKind', terms: [{ type: 'attack', ...(attack.range != null && { key: melee ? 'melee' : 'ranged' }), label: kind }] },
    { kind: 'toHit', total: signedBonus(attack.attackBonus), terms: [] },
    ...(attack.range == null ? [] : [{ kind: 'reach' as const, terms: [{ type: 'flat' as const, key: melee ? 'reach' : 'range', label: melee ? 'reach' : 'range', value: String(attack.range) }] }]),
    ...(attack.damageRoll ? [{ kind: 'damage' as const, total: attack.damageRoll, terms: [], ...(attack.damageType && { damageType: attack.damageType }) }] : []),
    ...(properties.length > 0 ? [{ kind: 'properties' as const, terms: properties.map((label) => ({ type: 'text' as const, label })) }] : []),
    ...(attack.notes ? [{ kind: 'note' as const, terms: [{ type: 'text' as const, label: attack.notes }] }] : []),
    ...(options.notes ?? []).map((line) => ({ kind: 'featureNote' as const, terms: [{ type: 'feature' as const, label: line }] })),
  ];
}

/** The sentence's parts as the sheet writes it ("Longbow (equipped item). Ranged Weapon Attack: +7 to hit, range 150 ft. Hit: 1d8+4 piercing damage."). */
export function attackSentenceText(parts: readonly AttackPart[]): string {
  const fragment = (p: AttackPart): string => {
    const [t] = p.terms;
    switch (p.kind) {
      case 'name': return `${t.label}${t.type === 'item' ? ' (equipped item)' : ''}.`;
      case 'attackKind': return `${t.label}:`;
      case 'toHit': return `${p.total} to hit`;
      case 'reach': return `, ${t.label} ${t.value} ft.`;
      case 'damage': return `Hit: ${p.total}${p.damageType ? ` ${p.damageType}` : ''} damage.`;
      case 'properties': return `${p.terms.map((x) => x.label).join(', ')}.`;
      case 'note': return t.label;
      case 'featureNote': return `${t.label}.`;
      default: return attackLineText(p);
    }
  };
  // The reach follows "to hit" with a comma; every other part follows its neighbour after a space.
  return parts.map((p, i) => (i === 0 || p.kind === 'reach' ? '' : ' ') + fragment(p)).join('');
}
