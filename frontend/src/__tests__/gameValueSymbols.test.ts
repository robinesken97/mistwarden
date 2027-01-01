/**
 * A choice of a game value shows its symbol (rules §5, "one look per game element").
 *
 * jsdom cannot say which lists offer game values, so this reads every component's markup: each shared `Select` whose name
 * says it picks one (an ability, a skill, a die, a damage type, a condition, a school, an element, a save, a kind of
 * creature) has an `optionIcon`, and each choice row of one, or of advantage and disadvantage, draws symbols in its
 * options. A symbol's size is the closed box's 14 or the menu's 16, never one size for both (a list of one size).
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';

const SOURCES = Object.fromEntries(
  Object.entries(
    import.meta.glob(['/src/components/**/*.tsx', '!/src/**/__tests__/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  ).filter(([file]) => !file.includes('/__tests__/') && !file.includes('.test.'))
);

const GAME = /\b(abilit\w*|skill|die|damage type|conditions?|school|element|saving throw|save with|kind of creature)\b/i;
// A symbol that is drawn, not a word that only holds "Icon" or "Arrow" (a chevron's class, an ArrowLeft key).
const SYMBOL = /optionIcon=|\b(withSymbol|nameOption|nameSymbol|elementSymbol)\(|<\w*(Icon|Glyph)\b|<(ArrowBig\w+|ModeArrow)\b|\bicon: /;
/** A wrapper's own list, named by what it is handed (`aria-label={label}`): its callers may hand it a game value. */
const FORWARDED = /^(label|name)$/;

/** `file:label` that needs none, and why. */
const ALLOWED: Record<string, string> = {
  'character/builder/lists.tsx:Hit die': 'the builder, held by level-up-look',
  'character/builder/originSteps.tsx:Background skill': 'the builder, held by level-up-look',
  'character/builder/abilitySkillSteps.tsx:Ability': 'the builder, held by level-up-look',
  'campaign/tokenCard/ConditionSource.tsx:From, ${condition': 'picks the creature it comes from, not a condition',
  'character-sheets/horror-d100/components/SkillsList.tsx:skill to add': 'an old system without the rules',
  'campaign/RulesSettings.tsx:Inspiration effect': 'a settings row has no symbols (rules §5)',
  // Forwarded names (`aria-label={label}`), looked at one by one: none of these lists is a game value.
  'campaign/AtmosphereWeather.tsx:label': 'how strong the wind and how dense the weather is',
  'campaign/AutomationTiles.tsx:label': 'a settings row: how the app does it',
  'campaign/EditorSections.tsx:label': 'the tabs of an editor',
  'campaign/RulesSettings.tsx:label': 'a settings row has no symbols (rules §5)',
  'campaign/RulesetControls.tsx:label': 'a settings row has no symbols (rules §5)',
  'campaign/map/cardParts.tsx:label': 'map settings (texture, atmosphere, new walls)',
  'character-sheets/fantasy-d20/FantasyD20CharacterEditor.tsx:label': 'an old system without the rules',
  'character-sheets/fifth-edition/components/ListChoice.tsx:label': 'class lists in the builder and level-up, held by level-up-look',
  'ui/QuantitySelect.tsx:label': 'a number',
  'character-sheets/fantasy-d20/FantasyD20CharacterEditor.tsx:Spellcasting Key Attribute': 'an old system without the rules',
  'campaign/npc-stat-blocks/FantasyD20ProficiencyEditor.tsx:Add a trained skill': 'an old system without the rules',
};

/** Every `Select` and `ChoiceSegments`, with its name and all that its options are written with. */
function choices(file: string, code: string) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts = new Map<string, string>();
  const found: Array<{ tag: string; name: string; text: string }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) consts.set(node.name.text, node.getText());
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
      const open = ts.isJsxElement(node) ? node.openingElement : node;
      const tag = open.tagName.getText();
      if (tag === 'Select' || tag === 'ChoiceSegments') {
        const attr = (name: string) => open.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name)?.initializer?.getText() ?? '';
        const options = attr('options').replace(/^\{|\}$/g, '');
        const name = (attr('aria-label') || attr('label')).replace(/^["{`]+|["`}]+$/g, '').replace(/\$\{[^}]*\}/g, '').replace(/ \d*$/, '').trim();
        found.push({ tag, name, text: `${node.getText()} ${consts.get(options) ?? ''}` });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const all = Object.entries(SOURCES).flatMap(([file, code]) => choices(file, code).map((c) => ({ ...c, at: `${file.replace('/src/components/', '')}:${c.name}` })));

describe('a choice of a game value', () => {
  it('finds the lists it guards', () => {
    expect(all.filter((c) => GAME.test(c.name)).length).toBeGreaterThan(10);
  });

  it('draws a symbol on every option', () => {
    const bare = all.filter((c) => (GAME.test(c.name) || FORWARDED.test(c.name) || /Disadvantage/.test(c.text)) && !SYMBOL.test(c.text) && !Object.keys(ALLOWED).some((key) => c.at.startsWith(key)));
    expect(bare.map((c) => `${c.tag} ${c.at}`)).toEqual([]);
  });

  it('draws them in one size per list: 14 in the closed box, 16 in the menu', () => {
    // A symbol with a written size of its own in an optionIcon would be the same in both.
    const fixed = all.filter((c) => /optionIcon=\{[^]*?size=\{1[46]\}/.test(c.text) && !(c.at in ALLOWED) && !c.at.startsWith('character/builder/'));
    expect(fixed.map((c) => `${c.tag} ${c.at}`)).toEqual([]);
  });
});
