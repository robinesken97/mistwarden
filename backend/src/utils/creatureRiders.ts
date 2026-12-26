// Added for Mistwarden on 2026-12-25.
/**
 * What a 5E stat block entry does besides its attack roll and base damage, read
 * from its text as structured follow-ups ("riders"): a condition with its save
 * and duration, extra or ongoing damage, a grapple's escape DC, a hit point
 * maximum or ability score reduction, a curse, and the save an area (a breath, a gaze, a frightening
 * presence) asks of each creature in it. Traits are read as well as actions
 * (the Basilisk's Petrifying Gaze is a trait).
 *
 * Pure: utils/hitFollowUps.ts plans with it, services/hitFollowUps.ts runs the plan. The wording read is the SRD 5.1's creature
 * entries, sentence by sentence, and only a sentence that matches whole is
 * read: everything else, and every part of a read sentence that no field holds
 * ("aware of it", "of the dragon's choice"), comes back as `unread` text for
 * the DM to judge. Never a guess.
 *
 * `when` marks the entries that act by themselves at a moment (services/monsterTraits.ts runs a trait's).
 *
 * An attack's extra damage ("plus 7 (2d6) fire damage") is given here and is
 * also one of the sheet row's `damageParts` (rules/transform.ts formAttacks):
 * whoever runs the riders must not roll it twice.
 */

import { baseEntryName, type NameDescription } from './creatureActions';
import { DAMAGE_TYPES, DICE_SIDES, EFFECT_CONDITIONS, type AbilityKey, type DamageType, type DiceFormula, type Effect, type EffectCondition, type EffectDuration, type TurnHook } from './rules/effects/model';
import type { CreatureSize } from './rules/targetContext';

/** `hit`: the entry is an attack and hit; `failedSave`: it rolls none, the follow-up comes from the save (where `save` is given). */
export type RiderTrigger = 'hit' | 'failedSave';
/** `dice` null: a flat amount. `average` is the number the text prints. */
export interface RiderDamage { dice: string | null; average: number; type: DamageType }
export type RiderDuration =
  | { rounds: number }
  /** `manual`: ended by a cure, a spell or by hand; `grappleEnds`: as long as the grapple. */
  | { until: 'manual' | 'grappleEnds' }
  /** Until the start or end of the next turn of the creature hit (`target`) or of the one whose entry this is (`source`). */
  | { until: 'turnStart' | 'turnEnd'; of: 'target' | 'source' };
export interface RiderArea { shape: 'cone' | 'line' | 'radius' | 'space'; feet?: number; width?: number }

export interface CreatureRider {
  /** The entry's name without its notes, or the breath weapon's own where one entry holds several. */
  name: string;
  trigger: RiderTrigger;
  /** With a save, what follows applies on a failed one; `half`: the damage is halved on a successful one. */
  save?: { ability: AbilityKey; dc: number; half: boolean };
  /** Every creature in it makes the save. */
  area?: RiderArea;
  /** "Large or smaller". */
  maxSize?: CreatureSize;
  /** "If the target is a creature other than an elf or undead": `is` creature, `not` elf and undead. */
  targetFilter?: { is?: 'creature' | 'humanoid'; not?: string[] };
  conditions: EffectCondition[];
  /** The one of `conditions` the others last with ("Until this poison ends, the target is unconscious"): without it there are none. */
  hangsOn?: 'grappled' | 'poisoned';
  duration?: RiderDuration;
  /** The same save again, as a turn starts or ends. `once`: at the next one only; `onFail`: what failing it gives. */
  repeatSave?: { at: 'turnStart' | 'turnEnd'; once?: true; onFail?: EffectCondition };
  damage: RiderDamage[];
  /** Damage as each turn of `of` starts. */
  ongoingDamage: Array<RiderDamage & { of: 'target' | 'source' }>;
  escapeDc?: number;
  /** Where breaking free is a check of one ability (a web), not a grapple escape. */
  escapeAbility?: AbilityKey;
  hpMaxReduction?: { by: 'damageTaken'; type?: DamageType; until?: 'longRest' | 'manual'; diesAtZero?: true };
  /** "The target's Strength score is reduced by 1d4". */
  scoreReduction?: { ability: AbilityKey; dice: string; until?: 'shortRest'; diesAtZero?: true };
  /** A curse by its name, until a remove curse spell; `daily`: the dice its hit point maximum loses every 24 hours (mummy rot). */
  curse?: { name: string; daily?: string };
  /** The moment the save is asked: as a creature's turn starts in the area (Stench, a gaze), or as the creature whose entry this is dies (Death Burst). */
  when?: 'turnStart' | 'death';
  /** With `when`: the creature may force the save, or not (a gaze). */
  forces?: true;
  /** With `when`: what must hold besides, in the text's words, for the DM to judge; each stands in `unread` too. */
  provisos?: string[];
  /** With `when`: a creature that succeeds is safe from this entry of this creature that many rounds. */
  immuneRounds?: number;
}

export interface RidersRead { riders: CreatureRider[]; unread: string[] }

const ABILITIES: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const SIZE = '(Tiny|Small|Medium|Large|Huge|Gargantuan)';
const ABILITY = `(${Object.keys(ABILITIES).join('|')})`;
const TYPE = `(?:${DAMAGE_TYPES.join('|')})`;
const COND = `(?:${EFFECT_CONDITIONS.join('|')})`;
/** "10 (3d6) poison damage" or "1 piercing damage". */
const PART = String.raw`(?:\d+ \(\d+d\d+(?: ?[+-] ?\d+)?\)|\d+) ${TYPE} damage`;
const PARTS = `${PART}(?: plus ${PART})*`;
const CONDS = `(?:(?:magically |knocked )?${COND}(?:,? (?:and )?(?:knocked )?${COND})*)`;
const DURATION = String.raw`(?: for \d+ (?:minutes?|hours?|day)| until the (?:start|end) of (?:its|the [a-z' -]+?'s) next turn| until the disease is cured| until magic such as the lesser restoration spell removes the blindness)`;
const SUBJECT = '(?:the target|the creature|that creature|that target|it)';
const FEET = String.raw`(?:ft\.|feet)`;

const re = (source: string): RegExp => new RegExp(source, 'i');

const damageIn = (text: string): RiderDamage[] =>
  [...text.matchAll(new RegExp(String.raw`(\d+)(?: \((\d+d\d+(?: ?[+-] ?\d+)?)\))? (${TYPE}) damage`, 'gi'))].map((m) => (
    { dice: m[2]?.replace(/\s/g, '') ?? null, average: Number(m[1]), type: m[3].toLowerCase() as DamageType }));

const conditionsIn = (text: string): EffectCondition[] =>
  [...text.matchAll(new RegExp(String.raw`\b${COND}\b`, 'gi'))].map((m) => m[0].toLowerCase() as EffectCondition);

/** A matched DURATION as data; undefined for one the effect model's 24 hours cannot hold. */
function durationOf(text: string): RiderDuration | undefined {
  const span = /for (\d+) (minute|hour|day)/i.exec(text);
  if (span) {
    const rounds = Number(span[1]) * { minute: 10, hour: 600, day: 14400 }[span[2].toLowerCase() as 'minute' | 'hour' | 'day'];
    return rounds >= 1 && rounds <= 14400 ? { rounds } : undefined;
  }
  const turn = /until the (start|end) of (its|the [a-z' -]+?'s) next turn/i.exec(text);
  if (turn) {
    return { until: turn[1].toLowerCase() === 'start' ? 'turnStart' : 'turnEnd', of: /^(its|the creature's|the target's)$/i.test(turn[2]) ? 'target' : 'source' };
  }
  return { until: 'manual' };
}

type Outcome = Partial<Pick<CreatureRider, 'conditions' | 'duration' | 'damage' | 'hpMaxReduction' | 'curse'>> & { half?: true };

/** What follows "... saving throw" in a sentence, without its full stop: '' where the next sentence says it, null where it is not read. */
function outcomeOf(rest: string): Outcome | null {
  const text = rest.replace(/^ against (?:this magic|disease|being magically petrified)/i, '');
  if (!text) return {};
  const halved = re(`^, taking (${PARTS}) on a failed save, or half as much damage on a successful one$`).exec(text);
  if (halved) return { damage: damageIn(halved[1]), half: true };
  const or = re(`^ or (?:(?:be|become|fall) (${CONDS})(?: by the [a-z]+)?(${DURATION})?|take (${PARTS})(?: and (?:be|become) (${CONDS})(${DURATION})?)?)$`).exec(text);
  if (or) {
    const [, conds, span, damage, andConds, andSpan] = or;
    const lasts = span ?? andSpan;
    const duration = lasts ? durationOf(lasts) : undefined;
    if (lasts && !duration) return null;
    return { ...(damage && { damage: damageIn(damage) }), conditions: conditionsIn(conds ?? andConds ?? ''), ...(duration && { duration }) };
  }
  if (/^ or (?:its hit point maximum is reduced|have its hit point maximum reduced) by an amount equal to the damage taken$/i.test(text)) {
    return { hpMaxReduction: { by: 'damageTaken' } };
  }
  const cursed = /^ or be cursed with ([a-z ]+)$/i.exec(text);
  // "Were bear lycanthropy" is the SRD's werebear.
  if (cursed) return { curse: { name: capital(cursed[1].replace(/^were /i, 'were')) } };
  return null;
}

type Who = Pick<CreatureRider, 'maxSize' | 'targetFilter'>;

/** "If the target is a Large or smaller creature, ..." taken off a sentence. */
function targetPrefix(sentence: string): { who: Who; rest: string } {
  const size = re(`^If (?:the target|it) is (?:an? )?${SIZE} or smaller(?: creature)?, `).exec(sentence);
  if (size) return { who: { maxSize: capital(size[1]) as CreatureSize }, rest: sentence.slice(size[0].length) };
  const kind = /^If the target is an? (creature|humanoid)(?: other than an? ([a-z]+)((?: or (?:an? )?[a-z]+)*))?, /i.exec(sentence);
  if (kind) {
    const not = kind[2] ? [kind[2], ...(kind[3] ?? '').split(/ or (?:an? )?/).filter(Boolean)].map((w) => w.toLowerCase()) : [];
    return { who: { targetFilter: { is: kind[1].toLowerCase() as 'creature' | 'humanoid', ...(not.length && { not }) } }, rest: sentence.slice(kind[0].length) };
  }
  return { who: {}, rest: sentence };
}

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** A rider being read, with the sentences it came from: unread again where it ends up giving nothing. */
interface Draft { rider: CreatureRider; from: string[] }

const gives = (r: CreatureRider): boolean =>
  !!(r.conditions.length || r.damage.length || r.ongoingDamage.length || r.hpMaxReduction || r.scoreReduction || r.curse || r.escapeDc !== undefined);

/** One stretch of text under one name: an entry, or one breath weapon of an entry that holds several. */
function readPart(name: string, text: string): RidersRead {
  const drafts: Draft[] = [];
  const unread: string[] = [];
  let area: { area: RiderArea; sentence: string; used: boolean } | null = null;
  let body = text;
  let header: Who = {};
  const attack = /^((?:Melee|Ranged|Melee or Ranged) (?:Weapon|Spell) Attack:.*?)\bHit: ?(.*)$/i.exec(text);
  const trigger: RiderTrigger = attack ? 'hit' : 'failedSave';

  const draft = (sentence: string, fields: Partial<CreatureRider>): Draft => {
    const made: Draft = { rider: { name, trigger, conditions: [], damage: [], ongoingDamage: [], ...header, ...fields }, from: [sentence] };
    drafts.push(made);
    return made;
  };
  const last = (fits: (r: CreatureRider) => boolean): Draft | undefined => [...drafts].reverse().find((d) => fits(d.rider));
  const extend = (d: Draft, sentence: string, fields: Partial<CreatureRider>): void => {
    Object.assign(d.rider, fields);
    d.from.push(sentence);
  };
  const leftOver = (...parts: Array<string | undefined>): string[] => {
    const clauses = parts.flatMap((p) => p?.replace(/^[\s,]+(?:and )?/, '').replace(/\.$/, '').trim() || []);
    unread.push(...clauses);
    return clauses;
  };
  /** The save just drafted is asked at this moment, with what the DM judges of it. */
  const markWhen = (when: NonNullable<CreatureRider['when']>, provisos: string[], forces = false): void => {
    Object.assign(drafts[drafts.length - 1].rider, { when, ...(forces && { forces }), ...(provisos.length > 0 && { provisos }) });
  };
  /** "When the mephit dies, it explodes ...": the saves after it are asked as it dies. `said` until one is. */
  let dying: { said: string | null } | null = null;

  /** The save of an area or of one target, with what failing it gives. */
  const saveDraft = (sentence: string, ability: string, dc: string, rest: string, fields: Partial<CreatureRider>): boolean => {
    const outcome = outcomeOf(rest);
    if (!outcome) return false;
    const { half, ...gained } = outcome;
    draft(sentence, { save: { ability: ABILITIES[ability.toLowerCase()], dc: Number(dc), half: !!half }, ...fields, ...gained });
    return true;
  };

  if (attack) {
    const [, head, hit] = attack;
    const target = re(`, one (?:target|creature|${SIZE} or smaller creature)\\. ?$`).exec(head);
    if (!target) leftOver(head);
    else if (target[1]) header = { maxSize: capital(target[1]) as CreatureSize };
    body = hit;
    // The base damage is the attack's own; what "plus" adds is a follow-up.
    const base = re(`^${PART}(?:,? or ${PART} if used with two hands(?: to make a melee attack)?)?`).exec(body);
    if (base) {
      body = body.slice(base[0].length);
      // Only where nothing hangs on it: "... damage if the target is grappled" is not read, and stays whole.
      const extra = re(`^(?:,? plus ${PART})+(?=$|\\.|, and )`).exec(body);
      if (extra) {
        draft(extra[0], { damage: damageIn(extra[0]) });
        body = body.slice(extra[0].length);
      }
      body = body.replace(/^[\s,.]+(?:and )?/, '');
    }
  }

  let conditional = false;
  const readSentence = (sentence: string): boolean => {
    let s = sentence.replace(/\.$/, '');
    let m: RegExpExecArray | null;

    // ── The moment of its death, alone or ahead of the save ("When the balor dies, it explodes, and each creature ...") ──
    m = /^When the [a-z' -]+? dies, it explodes(?: in an? [a-z ]+)?(?:$|, and (each creature .*)$)/i.exec(s);
    if (m) {
      dying = { said: m[1] ? null : sentence };
      if (!m[1]) return true;
      s = capital(m[1].slice(0, 4)) + m[1].slice(4);
    }

    // ── An area's shape, ahead of the sentence that asks the save ──
    if ((/^The [a-z' -]+? (?:exhales|spits) /i.test(s) || /^An? \d+-foot(?:-radius cloud| radius of) .* extends out from /i.test(s)) && !/\bDC\b/.test(s)) {
      const [main, proviso] = s.split(', provided that ');
      // Not after a digit and a space: "a 1 5-foot cone" is a broken 15, not a 5.
      const line = /(?<!\d )\b(\d+)-foot line that is (\d+) (?:ft\.|feet) wide/i.exec(main) ?? /\bline (?:of [a-z]+ )?that is (\d+) (?:ft\.|feet) long and (\d+) (?:ft\.|feet) wide/i.exec(main);
      const cone = /(?<!\d )\b(\d+)-? ?foot cone\b/i.exec(main);
      const radius = /(?<!\d )\b(\d+)-foot(?:-radius cloud| radius of)\b/i.exec(main);
      const shape: RiderArea | null = line ? { shape: 'line', feet: Number(line[1]), width: Number(line[2]) }
        : cone ? { shape: 'cone', feet: Number(cone[1]) }
          : radius ? { shape: 'radius', feet: Number(radius[1]) } : null;
      if (!shape) return false;
      area = { area: shape, sentence, used: false };
      if (proviso) leftOver(`provided that ${proviso}`);
      return true;
    }

    // ── A save for each creature in an area ──
    m = re(`^(?:Each|Any) (?:non-([a-z]+) )?creature (of the [a-z' -]+?'s choice )?(?:that is )?(hostile to the [a-z' -]+? )?(that starts its turn )?(?:(in that (?:area|line))|within (\\d+) ${FEET}(?: of (?:it|the [a-z -]+?))?|in the [a-z' -]+?'s (space)|in a (\\d+) ?-foot radius)((?: and | that )[^.]*?)? must (?:then )?(?:make|succeed on) a DC (\\d+) ${ABILITY} saving throw(.*?)(, unless [^,]+)?$`).exec(s);
    if (m) {
      const [, non, choice, hostile, turnStart, inThat, within, space, inRadius, extra, dc, ability, rest, unless] = m;
      const feet = within ?? inRadius;
      const not = [non, /that isn't an? ([a-z]+)/i.exec(extra ?? '')?.[1]].filter((w): w is string => !!w).map((w) => w.toLowerCase());
      const shape: RiderArea | undefined = inThat ? area?.area : space ? { shape: 'space' } : { shape: 'radius', feet: Number(feet) };
      if (!saveDraft(sentence, ability, dc, rest, { ...(shape && { area: shape }), ...(not.length && { targetFilter: { not } }) })) return false;
      if (inThat && area) {
        area.used = true;
        drafts[drafts.length - 1].from.push(area.sentence);
      }
      const provisos = leftOver(choice, hostile, extra?.replace(/(?: and)? that isn't an? [a-z]+/i, ''), unless);
      if (turnStart) markWhen('turnStart', provisos);
      else if (dying) {
        markWhen('death', provisos);
        if (dying.said) drafts[drafts.length - 1].from.push(dying.said);
        dying.said = null;
      }
      return true;
    }
    // A gaze (Basilisk).
    m = re(`^If a creature starts its turn within (\\d+) ${FEET} of the [a-z -]+?( and [^,]+)?, the [a-z -]+? can force the creature to make a DC (\\d+) ${ABILITY} saving throw( if [^.]+)?$`).exec(s);
    if (m) {
      const [, feet, sight, dc, ability, proviso] = m;
      saveDraft(sentence, ability, dc, '', { area: { shape: 'radius', feet: Number(feet) } });
      markWhen('turnStart', leftOver(sight, proviso), true);
      return true;
    }

    // A gaze (Medusa).
    m = re(`^When a creature that can see the [a-z']+? eyes starts its turn within (\\d+) ${FEET} of the [a-z -]+?, the [a-z -]+? can force it to make a DC (\\d+) ${ABILITY} saving throw( if [^.]+)?$`).exec(s);
    if (m) {
      const [, feet, dc, ability, proviso] = m;
      saveDraft(sentence, ability, dc, '', { area: { shape: 'radius', feet: Number(feet) } });
      markWhen('turnStart', leftOver('that can see the eyes', proviso), true);
      return true;
    }

    // ── The target of the attack, or of the action ──
    // Outside an attack only "The target ...", and not after a condition ("If the boar moves ..."): it would be that one's target.
    // A gaze at one target: "If the target can see the mummy, it must succeed on ...". Whether it can is the DM's to say.
    const sight = /^If the target can see (?:it|the [a-z' -]+?)(?=, )/i.exec(s)?.[0];
    const named = !!attack || ((!!sight || /^The target /i.test(s)) && !conditional);
    const { who, rest } = named ? targetPrefix(sight ? s.slice(sight.length + 2) : s) : { who: {}, rest: '' };
    m = re(`^${SUBJECT} (?:must succeed on|must make) (?:on )?a DC (\\d+) ${ABILITY} saving throw(.*)$`).exec(rest);
    if (m) {
      if (!saveDraft(sentence, m[2], m[1], m[3], who)) return false;
      leftOver(sight);
      return true;
    }
    if (sight) return false;
    m = re(`^${SUBJECT} is (?:also )?grappled \\(escape DC (\\d+)\\)( and restrained until the grapple ends)?$`).exec(rest);
    if (m) {
      draft(sentence, { ...who, conditions: m[2] ? ['grappled', 'restrained'] : ['grappled'], ...(m[2] && { hangsOn: 'grappled' as const }), escapeDc: Number(m[1]), duration: { until: 'grappleEnds' } });
      return true;
    }
    if (re(`^${SUBJECT} is restrained by webbing$`).test(rest)) {
      draft(sentence, { ...who, conditions: ['restrained'] });
      return true;
    }

    // ── What a later sentence adds to one of those ──
    m = re(`^As an action, the restrained (?:creature|target) can make a DC (\\d+) ${ABILITY} check, (?:escaping from|bursting) the webbing on a success$`).exec(s);
    const webbed = last((r) => r.conditions.includes('restrained') && r.escapeDc === undefined);
    if (m && webbed) {
      extend(webbed, sentence, { escapeDc: Number(m[1]), escapeAbility: ABILITIES[m[2].toLowerCase()] });
      return true;
    }
    m = re(`^Until (?:this|the) (grapple|poison) ends, (?:the target|the creature) is (${CONDS})((?:, the |,? and ).*)?$`).exec(s);
    if (m) {
      const held = last((r) => (m![1].toLowerCase() === 'grapple' ? r.escapeDc !== undefined && r.conditions.includes('grappled') : r.conditions.includes('poisoned')));
      if (!held) return false;
      const ongoing = re(`^ and takes (${PART}) at the start of each of its turns$`).exec(m[3] ?? '');
      extend(held, sentence, {
        conditions: [...new Set([...held.rider.conditions, ...conditionsIn(m[2])])],
        hangsOn: m[1].toLowerCase() === 'grapple' ? 'grappled' : 'poisoned',
        ...(ongoing && { ongoingDamage: damageIn(ongoing[1]).map((d) => ({ ...d, of: 'target' as const })) }),
      });
      if (!ongoing) leftOver(m[3]);
      return true;
    }
    m = /^(?:The|A) (?:poisoned |frightened |blinded )?(?:target|creature) can repeat the saving throw (?:at the (start|end) of|on) each of its turns, (?:(with disadvantage if the [a-z -]+? is within line of sight), )?ending the (?:effect|frightened condition) on itself (?:on a success|with a successful save)$/i.exec(s);
    const saved = last((r) => !!r.save && r.conditions.length > 0);
    if (m && saved) {
      extend(saved, sentence, { repeatSave: { at: m[1]?.toLowerCase() === 'start' ? 'turnStart' : 'turnEnd' } });
      leftOver(m[2]);
      return true;
    }
    // A save that asked for no more in its own sentence ("On a failed save, ...").
    m = re(`^(?:On a (?:failed save|failure), (?:the creature|a target|the target)|Otherwise, a creature that fails the save) (?:magically )?(?:begins to turn to stone and is (restrained)|is (${CONDS})(${DURATION})?)$`).exec(s);
    const pending = last((r) => !!r.save && !gives(r));
    if (m && pending) {
      const duration = m[3] ? durationOf(m[3]) : undefined;
      if (m[3] && !duration) return false;
      extend(pending, sentence, { conditions: conditionsIn(m[1] ?? m[2]), ...(duration && { duration }) });
      return true;
    }
    m = /^(?:It|The restrained (?:creature|target)) must repeat the saving throw at the end of its next turn(, becoming petrified on a failure or ending the effect on a success)?$/i.exec(s);
    if (m && saved) {
      extend(saved, sentence, { repeatSave: { at: 'turnEnd', once: true, ...(m[1] && { onFail: 'petrified' as const }) } });
      return true;
    }
    // Safe from it after a success: kept only where the server asks the save (`when`); else the DM reads it.
    const asked = last((r) => r.when !== undefined);
    m = /^(?:On a successful saving throw|If a creature's saving throw is successful), the creature is immune to the [a-z' -]+? for (?:the next )?24 hours$/i.exec(s);
    if (m && asked) {
      extend(asked, sentence, { immuneRounds: 14400 });
      return true;
    }
    const again = last((r) => !!r.repeatSave?.once);
    if (again && /^On a success, the effect ends(?: on the target)?$/i.test(s)) {
      again.from.push(sentence);
      return true;
    }
    if (again && /^On a failure, the (?:creature|target) is petrified (?:for 24 hours|until freed by the greater restoration spell or other magic)$/i.test(s)) {
      extend(again, sentence, { repeatSave: { ...again.rider.repeatSave!, onFail: 'petrified' } });
      // How long the petrification lasts has no field of its own.
      leftOver(/ (?:for|until) .*$/i.exec(s)?.[0].replace(/^ /, 'petrified '));
      return true;
    }
    const poisoned = last((r) => r.conditions.includes('poisoned'));
    if (poisoned && /^The poison lasts until it is removed by the lesser restoration spell or similar magic$/i.test(s)) {
      extend(poisoned, sentence, { duration: { until: 'manual' } });
      return true;
    }
    m = re(`^While poisoned in this way, (?:the target (can't regain hit points), and it|a target) takes (${PART}) at the start of each of its turns$`).exec(s);
    if (m && poisoned) {
      extend(poisoned, sentence, { ongoingDamage: damageIn(m[2]).map((d) => ({ ...d, of: 'target' as const })) });
      leftOver(m[1]);
      return true;
    }
    m = re(`^(Until a creature takes an action to douse the fire), the target takes (${PART}) at the start of each of its turns$`).exec(s);
    if (m) {
      draft(sentence, { ongoingDamage: damageIn(m[2]).map((d) => ({ ...d, of: 'target' as const })), duration: { until: 'manual' } });
      leftOver(m[1]);
      return true;
    }

    // ── Hit point maximum ──
    m = re(`^The target's hit point maximum is reduced by an amount equal to the (?:(${TYPE}) )?damage taken(, and the [a-z -]+? regains hit points equal to that amount)?$`).exec(s);
    if (m) {
      const type = m[1]?.toLowerCase() as DamageType | undefined;
      const reduction = { by: 'damageTaken' as const, ...(type && { type }) };
      const dealt = last((r) => r.damage.some((d) => !type || d.type === type));
      if (dealt) extend(dealt, sentence, { hpMaxReduction: reduction });
      else if (attack) draft(sentence, { hpMaxReduction: reduction });
      else return false;
      leftOver(m[2]);
      return true;
    }

    // ── An ability score (Shadow), a curse (Mummy) ──
    m = re(`^The target's ${ABILITY} score is reduced by (\\d+d\\d+)$`).exec(s);
    if (m && attack) {
      draft(sentence, { scoreReduction: { ability: ABILITIES[m[1].toLowerCase()], dice: m[2] } });
      return true;
    }
    const drained = last((r) => !!r.scoreReduction);
    if (drained) {
      const { scoreReduction } = drained.rider;
      m = re(`^The target dies if this reduces its ${ABILITY} to 0$`).exec(s);
      if (m && ABILITIES[m[1].toLowerCase()] === scoreReduction!.ability) {
        extend(drained, sentence, { scoreReduction: { ...scoreReduction!, diesAtZero: true } });
        return true;
      }
      if (/^Otherwise, the reduction lasts until the target finishes a short or long rest$/i.test(s)) {
        extend(drained, sentence, { scoreReduction: { ...scoreReduction!, until: 'shortRest' } });
        return true;
      }
    }
    const cursed = last((r) => !!r.curse);
    if (cursed) {
      m = /^The cursed target (can't regain hit points), and its hit point maximum decreases by \d+ \((\d+d\d+)\) for every 24 hours that elapse$/i.exec(s);
      if (m) {
        extend(cursed, sentence, { curse: { ...cursed.rider.curse!, daily: m[2] } });
        leftOver(m[1]);
        return true;
      }
      m = /^If the curse reduces the target's hit point maximum to 0, the target dies, and (its body turns to dust)$/i.exec(s);
      if (m) {
        cursed.from.push(sentence);
        leftOver(m[1]);
        return true;
      }
      if (/^The curse lasts until removed by the remove curse spell or other magic$/i.test(s)) {
        cursed.from.push(sentence);
        return true;
      }
    }

    const reduced = last((r) => !!r.hpMaxReduction);
    if (!reduced) return false;
    m = /^(?:This|The) reduction lasts until (?:(the (?:target|creature) finishes a long rest)|removed by the greater restoration spell or other magic)$/i.exec(s);
    if (m) {
      extend(reduced, sentence, { hpMaxReduction: { ...reduced.rider.hpMaxReduction!, until: m[1] ? 'longRest' : 'manual' } });
      return true;
    }
    if (/^The target dies if this (?:effect|attack) reduces its hit point maximum to 0$/i.test(s)) {
      extend(reduced, sentence, { hpMaxReduction: { ...reduced.rider.hpMaxReduction!, diesAtZero: true } });
      return true;
    }
    return false;
  };

  for (const sentence of body.split(/(?<=\.) (?=[A-Z])/).map((x) => x.trim()).filter(Boolean)) {
    if (!readSentence(sentence)) unread.push(sentence);
    conditional ||= /^(?:If|When|Whenever) /.test(sentence);
  }
  const unsaid = (dying as { said: string | null } | null)?.said;
  if (unsaid) unread.push(unsaid);
  const unused = area as { sentence: string; used: boolean } | null;
  if (unused && !unused.used) unread.push(unused.sentence);
  for (const d of drafts) if (!gives(d.rider)) unread.push(...d.from);
  return { riders: drafts.map((d) => d.rider).filter(gives), unread };
}

/** The follow-ups of one trait or action of a stat block, and the text of it that is not read. */
export function ridersOf(entry: NameDescription): RidersRead {
  const text = entry.description.replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  // "**Fire Breath.** ... **Sleep Breath.** ...": one entry, several breath weapons.
  const pieces = text.split(/\*\*([^*]+?)\.?\*\*/);
  const parts = [{ name: baseEntryName(entry.name), text: pieces[0] }];
  for (let i = 1; i < pieces.length; i += 2) parts.push({ name: pieces[i].trim(), text: pieces[i + 1] });
  const read = parts.filter((p) => p.text.trim()).map((p) => readPart(p.name, p.text.trim()));
  return { riders: read.flatMap((r) => r.riders), unread: read.flatMap((r) => r.unread) };
}

/** What an effect of these conditions is called: after the condition, never after the entry that gave it, as every player sent the creature reads it. */
export function followUpEffectName(conditions: readonly EffectCondition[]): string {
  const first = conditions.includes('grappled') ? 'grappled' : conditions[0];
  return first ? capital(first) : 'Hit effect';
}

/** The source of such an effect. A grapple's is a contest's (services/turnEconomy.ts), so it ends with the grappler's reach (services/reactions.ts grapplesAfterMove). */
export const followUpEffectSource = (conditions: readonly EffectCondition[]): Effect['source'] =>
  ({ kind: 'condition', name: conditions.includes('grappled') ? 'Grapple' : followUpEffectName(conditions) });

const diceOf = (dice: string | null): DiceFormula | null => {
  const m = /^(\d+)d(\d+)$/.exec(dice ?? '');
  return m && (DICE_SIDES as readonly number[]).includes(Number(m[2])) ? { count: Number(m[1]), sides: Number(m[2]) as DiceFormula['sides'] } : null;
};

/** Whose turns count an effect of this rider down: the creature hit, or the one whose entry it is. */
export const riderClock = (rider: Pick<CreatureRider, 'duration'>): 'target' | 'source' =>
  (rider.duration && 'of' in rider.duration ? rider.duration.of : 'source');

/**
 * What a rider leaves on the creature (its conditions and ongoing damage, with their duration, repeat save and escape DC) as
 * an effect of the model (effects/model.ts), or null where it leaves nothing. An end with a creature's turn runs on that
 * creature's clock (riderClock). A save made once that leads to another condition is said when it is due, for the DM to act
 * on. The rider's other damage, size and target limits and what it lowers for longer or curses with stay on the rider, for whoever applies it.
 */
export function riderEffect(rider: CreatureRider): Effect | null {
  const { conditions, duration, ongoingDamage, repeatSave, save, escapeDc, escapeAbility } = rider;
  if (!conditions.length && !ongoingDamage.length) return null;
  const hooks: TurnHook[] = ongoingDamage.map((d) => {
    const dice = diceOf(d.dice);
    return { at: 'turnStart', of: d.of, action: dice ? { damage: dice, type: d.type } : { prompt: `takes ${d.dice ?? d.average} ${d.type} damage` } };
  });
  if (repeatSave && save) {
    hooks.push({
      at: repeatSave.at, of: 'target',
      action: repeatSave.once
        ? { prompt: `repeats the saving throw once: ${repeatSave.onFail ? `${repeatSave.onFail} on a failure, ` : ''}a success ends it` }
        : { save: { ability: save.ability, dc: save.dc }, onSuccess: 'end' },
    });
  }
  if (duration && 'of' in duration && duration.until === 'turnEnd') hooks.push({ at: 'turnEnd', of: duration.of, action: { end: true } });
  const lasts: EffectDuration | undefined = !duration ? undefined
    : 'rounds' in duration ? { rounds: duration.rounds }
      : 'of' in duration ? { rounds: duration.until === 'turnEnd' ? 2 : 1 } : { until: 'manual' };
  return {
    name: conditions.length ? followUpEffectName(conditions) : 'Ongoing damage',
    source: conditions.length ? followUpEffectSource(conditions) : { kind: 'condition', name: 'Ongoing damage' },
    modifiers: conditions.map((condition) => ({ kind: 'condition', condition })),
    ...(lasts && { duration: lasts }),
    ...(hooks.length > 0 && { hooks }),
    tone: 'harmful',
    ...(escapeDc !== undefined && { escape: { dc: escapeDc, ...(escapeAbility && { ability: escapeAbility }) } }),
  };
}
