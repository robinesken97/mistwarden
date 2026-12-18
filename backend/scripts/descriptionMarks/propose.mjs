// Added for Mistwarden on 2026-12-18 (R9, hand-checked element marks).
// ============================================
// The CANDIDATE finder for description marks. A regex only PROPOSES here: nothing it finds is a mark until build.mjs has either
// accepted it as `safe` (a pattern whose every SRD hit was read and found to be the element: a dice term, a number with a unit of
// length, "<type> damage", "<ability> saving throw") or a decision in decisions.json has said so after a person read the sentence.
// A `review` candidate with no decision is NOT marked and goes to the `uncertain` list.
// ============================================

export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
export const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
export const CONDITIONS = {
  blinded: 'blinded', charmed: 'charmed', deafened: 'deafened', exhausted: 'exhausted', exhaustion: 'exhausted', frightened: 'frightened',
  grappled: 'grappled', incapacitated: 'incapacitated', invisible: 'invisible', paralyzed: 'paralyzed', petrified: 'petrified',
  poisoned: 'poisoned', prone: 'prone', restrained: 'restrained', stunned: 'stunned', unconscious: 'unconscious',
};
export const SKILLS = {
  acrobatics: 'acrobatics', 'animal handling': 'animalHandling', arcana: 'arcana', athletics: 'athletics', deception: 'deception', history: 'history',
  insight: 'insight', intimidation: 'intimidation', investigation: 'investigation', medicine: 'medicine', nature: 'nature', perception: 'perception',
  performance: 'performance', persuasion: 'persuasion', religion: 'religion', 'sleight of hand': 'sleightOfHand', stealth: 'stealth', survival: 'survival',
};

/** "Animal Handling" -> "animal-handling": the key of a spell's name. */
export const spellKey = (name) => name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @returns {Array<{start:number,end:number,kind:string,ref:string,word:string,conf:'safe'|'review',why:string}>} sorted, overlaps resolved. */
export function propose(text, spellNames = [], selfName = '') {
  const out = [];
  const add = (m, kind, ref, conf, why, group = 0) => {
    const word = group === 0 ? m[0] : m[group];
    const start = group === 0 ? m.index : m.index + m[0].indexOf(word);
    out.push({ start, end: start + word.length, kind, ref, word, conf, why });
  };
  const all = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };

  // Dice: "8d6", "1d4", "d20". d100 and d3 have no die symbol in the app.
  all(/\b\d*d(\d+)(?=s?\b)/gi, (m) => {
    const faces = Number(m[1]);
    if ([4, 6, 8, 10, 12, 20].includes(faces)) add(m, 'die', `d${faces}`, 'safe', 'dice term');
    else add(m, 'die', `d${faces}`, 'review', 'a die the app has no symbol for');
  });

  // Distances: a number and a unit of length, with the hyphenated tail ("20-foot-radius", "5-foot-wide").
  all(/\b\d[\d,]*(?:\/\d+)?[-­ ]+(?:foot|feet|ft\.?|miles?|yards?|inch(?:es)?)(?:[-­]+(?:radius|diameter|long|wide|high|tall|deep|thick|square|cube|wall))*(?: radius)?(?![a-z])/gi, (m) => add(m, 'distance', 'distance', 'safe', 'number + unit of length'));
  all(/\bhalf[- ]mile(?: radius)?\b/gi, (m) => add(m, 'distance', 'distance', 'safe', 'half-mile'));
  all(/\b(?:a|an|one|half a) (?:mile|inch|foot|yard)\b/gi, (m) => add(m, 'distance', 'distance', 'review', 'a length without a number'));

  // Saving throws: "<ability> saving throw" is one mark (the ability sits in its ref); a bare "saving throw" is the element without an ability.
  all(new RegExp(`\\b(${ABILITIES.join('|')})(?: or (?:${ABILITIES.join('|')}))? saving throws?\\b`, 'gi'), (m) => add(m, 'savingThrow', m[1].toLowerCase(), 'safe', 'ability + saving throw'));
  all(/\bsaving throws?\b/gi, (m) => add(m, 'savingThrow', 'any', 'safe', 'saving throw without an ability'));
  all(/\b(?:failed|successful|failing|successful) saves?\b/gi, (m) => add(m, 'savingThrow', 'any', 'safe', 'failed/successful save'));
  all(/\b(?:save|saves)\b/gi, (m) => add(m, 'savingThrow', 'any', 'review', 'the word "save"'));

  // Abilities (a word of its own: "your Strength", "Wisdom (Perception) check", "Charisma score").
  all(new RegExp(`\\b(${ABILITIES.join('|')})\\b`, 'gi'), (m) => add(m, 'ability', m[1].toLowerCase(), 'safe', 'ability word'));

  // Damage types: "<type> damage", and a list of types that ends in "damage" are safe; the bare word is not.
  const typeList = `(?:${DAMAGE_TYPES.join('|')})`;
  all(new RegExp(`\\b${typeList}\\b`, 'gi'), (m) => {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 160);
    const listEnd = new RegExp(`^(?:(?:,\\s*(?:or |and )?|\\s+(?:or|and)\\s+)${typeList})*\\s+damage\\b`, 'i');
    const safe = listEnd.test(after);
    add(m, 'damageType', m[0].toLowerCase(), safe ? 'safe' : 'review', safe ? '<type> damage' : 'a damage type word without "damage"');
  });

  // Conditions (the 5E conditions, as the app's state symbols have them).
  all(new RegExp(`\\b(${Object.keys(CONDITIONS).join('|')})\\b`, 'gi'), (m) => add(m, 'condition', CONDITIONS[m[1].toLowerCase()], 'safe', 'condition word'));

  // Skills: a capitalised skill name is the skill; a lowercase one is a common word until read.
  all(new RegExp(`\\b(${Object.keys(SKILLS).join('|')})\\b`, 'gi'), (m) => {
    const capital = /[A-Z]/.test(m[1][0]);
    const inParens = text[m.index - 1] === '(' && text[m.index + m[0].length] === ')';
    add(m, 'skill', SKILLS[m[1].toLowerCase()], capital || inParens ? 'safe' : 'review', capital ? 'capitalised skill' : 'a skill name in lowercase');
  });

  // Sheet elements with a symbol of their own.
  all(/\bhit points?\b/gi, (m) => add(m, 'hitPoints', 'hitPoints', 'safe', 'hit points'));
  all(/(?<![A-Za-z])hp\b/g, (m) => add(m, 'hitPoints', 'hitPoints', 'safe', 'hp'));
  all(/\bArmor Class\b|\bAC\b/g, (m) => add(m, 'armorClass', 'armorClass', 'safe', 'Armor Class'));
  all(/\barmor class\b/gi, (m) => { if (!out.some((o) => o.start === m.index)) add(m, 'armorClass', 'armorClass', 'review', 'armor class in lowercase'); });
  all(/\badvantage\b/gi, (m) => add(m, 'advantage', 'advantage', 'safe', 'advantage'));
  all(/\bdisadvantage\b/gi, (m) => add(m, 'advantage', 'disadvantage', 'safe', 'disadvantage'));
  all(/\bspeed\b/gi, (m) => add(m, 'speed', 'speed', 'review', 'the word "speed"'));
  all(/\bproficien(?:cy|cies|t)\b/gi, (m) => add(m, 'proficiency', 'proficiency', 'safe', 'proficiency'));
  all(/\bconcentrat(?:ion|ing)\b/gi, (m) => add(m, 'state', 'concentrating', 'safe', 'concentration'));
  all(/\bconcentrates?\b/gi, (m) => add(m, 'state', 'concentrating', 'review', 'concentrate (verb)'));

  // Actions and movement kinds.
  const actionWords = [
    ['dash', /\bDash\b/g], ['disengage', /\bDisengage\b/g], ['dodge', /\bDodge\b/g], ['hide', /\bHide\b/g], ['useObject', /\bUse an Object\b/g], ['standUp', /\bstand(?:s|ing)? up\b/gi],
    ['grapple', /\bgrappl(?:e|es|ing)\b/gi],
    ['climb', /\bclimb(?:s|ing)?\b/gi], ['swim', /\bswim(?:s|ming)?\b/gi], ['fly', /\bfl(?:y|ies|ying|ew|own)\b/gi], ['fall', /\bfall(?:s|ing)?\b/gi],
    ['shove', /\bshov(?:e|es|ing)\b/gi],
  ];
  for (const [ref, re] of actionWords) all(re, (m) => add(m, 'action', ref, 'review', 'an action or movement word'));
  all(/\b(?:Dash|Disengage|Dodge|Help|Hide|Search|Ready|Use an Object) action\b/gi, (m) => {
    const word = m[0].replace(/ action$/i, '');
    const ref = { dash: 'dash', disengage: 'disengage', dodge: 'dodge', help: 'help', hide: 'hide', search: 'search', ready: 'ready', 'use an object': 'useObject' }[word.toLowerCase()];
    // marks the action's name, not the word "action"
    add({ 0: word, index: m.index }, 'action', ref, 'safe', 'named action');
  });

  // Area shapes after a length ("20-foot-radius sphere", "15-foot cone"): the shape noun only, the length is a distance mark.
  all(/(?:\b(?:foot|feet|ft\.?|miles?|radius|long|wide|high|tall)\b(?:[ ,-]+(?:and )?(?:\d[\d,]*[- ](?:foot|feet)(?:-[a-z]+)?|that is|\d+ feet \w+|\w+))?[ ,-]+)(sphere|hemisphere|cone|cube|cylinder|line|circle|square|cubes|squares)\b/gi,
    (m) => add(m, 'area', m[1].toLowerCase().replace(/s$/, ''), 'review', 'a shape word after a length', 1));

  // Other spells' names, whole words, any case. Marked as `safe` only where the sentence names the SPELL: the name followed by "spell(s)", or a name of two words or more
  // that is not a plain phrase. A spell's own name inside its own text, and a one-word name that is also a common word ("light", "shield", "command"), stay plain words
  // unless a decision says otherwise.
  const PLAIN_PHRASES = new Set(['magic weapon', 'gaseous form', 'teleportation circle', 'plant growth']);
  const NOT_SPELLS_BEFORE_SPELL = new Set(['divination']); // "divination spells" is the school
  for (const name of spellNames) {
    const re = new RegExp(`(?<![\\w-])${escape(name)}(?![\\w-])`, 'gi');
    const multi = name.trim().split(/\s+/).length > 1;
    const self = name === selfName;
    all(re, (m) => {
      const followedBySpell = /^\s+spells?\b/i.test(text.slice(m.index + m[0].length));
      let safe = false;
      if (followedBySpell) safe = !NOT_SPELLS_BEFORE_SPELL.has(name.toLowerCase());
      else if (multi && !self && !PLAIN_PHRASES.has(name.toLowerCase())) safe = true;
      add(m, 'spell', spellKey(name), safe ? 'safe' : 'review', safe ? 'the name of a spell' : 'a spell name that is also plain words, or the spell\'s own name');
    });
  }

  return resolve(out);
}

/** Overlaps: a longer candidate wins over a shorter inside it (a spell name over its words), an equal span keeps the first kind found. */
function resolve(list) {
  const sorted = [...list].sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const kept = [];
  for (const c of sorted) {
    const last = kept[kept.length - 1];
    if (last && c.start < last.end) {
      // c overlaps last: keep the longer; the saving-throw phrase over its ability word; otherwise the first.
      if (c.end - c.start > last.end - last.start && c.start <= last.start) kept[kept.length - 1] = c;
      continue;
    }
    kept.push(c);
  }
  return kept;
}
