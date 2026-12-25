/**
 * Interface texts carry no ellipsis and no semicolon, and no middle dot between parts (rules §6 and §2). A list of game
 * values is no comma sentence either: its elements are drawn as parts, each with its symbol (§5).
 * Reads every string and JSX text outside tests, dev pages and the systems without the rules.
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';

const SOURCES = Object.entries(
  import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/__tests__/**', '!/src/**/*.test.*', '!/src/test/**', '!/src/pages/dev/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
).filter(([file]) => !/fantasy-?d20|horror-?d100|flexible/i.test(file)).map(([file, code]) => [file.replace('/src/', ''), code] as const);

const BAD_TEXT = /…|[A-Za-z0-9 ]\.\.\.(?![\w[\]{])|\b[A-Za-z0-9)]+; [A-Za-z]| [·•] |^ ?[·•] | [·•]$|^[·•]$/;
const GAME_LIST = /skill|spell|cantrip|feature|propert|weapon|condition|trait|language|\btools?\b|equipment/i;

/** Files whose hit is no interface text of this kind, and why. */
const TEXT_ALLOWED: Record<string, string> = {
  'utils/logLine.ts': 'the log line as it is sent and stored, drawn as parts',
  'utils/rollKinds.ts': 'the label of a roll as it is sent and stored',
  'utils/sheetMechanics.ts': 'the label of a roll as it is sent and stored',
  'utils/effectView.ts': 'no screen draws it',
  'utils/libraryRowMeta.ts': 'split into parts by the row that draws it',
  'components/campaign/log/rollEntry.ts': 'splits the sent label',
  'components/character/useSheetActions.tsx': 'the label of a roll as it is sent and stored',
  'components/character/play/PlayRollLog.tsx': 'splits the sent label',
  'components/campaign/map/namePlates.ts': 'cuts a name that does not fit its plate on the map',
  'utils/reapplyEdits.ts': 'cuts a long value in a message',
  'components/campaign/map/paint/savePaint.ts': 'a log line for the developer',
  'components/common/AboutDialog.tsx': 'the licence, as written',
  'components/character/NewCharacterModal.tsx': 'bullets before error lines, no separator',
  'components/character-sheets/fifth-edition/levelUp/LevelUpWizard.tsx': 'held by level-up-look',
  'components/character/builder/NewCharacterChooser.tsx': 'held by level-up-look',
  'components/sheet/tab-spells/SpellLine.tsx': 'held by spell-classes',
  'pages/CharacterPrintPage.tsx': 'held by the print work',
};
const JOIN_ALLOWED: Record<string, string> = {
  'components/campaign/CharacterRollPicker.tsx': 'the reasons inside one sentence of an automatic failure',
  'components/campaign/ItemEffects.tsx': 'what a closed several-choice select shows',
  'components/campaign/ItemLibrary.tsx': 'one part of a row, the weapon\'s properties',
  'components/campaign/SpellLibrary.tsx': 'one value of the fact list',
  'components/campaign/map/trapRules.ts': 'the words of a closed trap rule',
  'components/campaign/npc-stat-blocks/statBlockProficiency.ts': 'a stat block line as printed',
  'components/character-sheets/fifth-edition/FifthEditionCharacterEditor.tsx': 'the text of an input field',
  'components/character-sheets/fifth-edition/components/ActiveEffects.tsx': 'the slots left, in one note',
  'components/character-sheets/fifth-edition/components/AttacksList.tsx': 'the spoken sentence of an attack',
  'components/character-sheets/fifth-edition/components/SpellcastingBlock.tsx': 'the terms of a roll in words',
  'components/character-sheets/fifth-edition/components/useSpellCast.tsx': 'the terms of a roll as sent',
  'components/character/builder/CharacterBuilder.tsx': 'held by level-up-look',
  'components/character/builder/abilitySkillSteps.tsx': 'held by level-up-look',
  'components/character/builder/originSteps.tsx': 'held by level-up-look',
  'components/sheet/tab-inventory/index.tsx': 'one value of the fact list',
  'utils/featureUses.ts': 'a line of what changed, as sent',
  'utils/itemEffects.ts': 'an effect in words',
  'utils/libraryRows.ts': 'one part of a row, the weapon\'s properties',
  'utils/proficiencies.ts': 'the lists as the text of a sheet field',
  'utils/rollModes.ts': 'the reasons inside one sentence of an automatic failure',
  'utils/sheetForm/sheetFormFields.ts': 'the text of a form field',
};

/** Strings no reader meets: imports, classes and drawings, selectors, logs, thrown errors. */
function unread(node: ts.Node): boolean {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isImportDeclaration(p)) return true;
    if (ts.isJsxAttribute(p) && /^(className|style|d|viewBox|points|transform|data-.*)$/i.test(p.name.getText())) return true;
    if (ts.isCallExpression(p) && /^(console\.\w+|cn|clsx|logger\.\w+)$|querySelector|\.closest$|\.matches$/.test(p.expression.getText())) return true;
    if (ts.isNewExpression(p) && /Error$/.test(p.expression.getText())) return true;
  }
  return false;
}

function read(file: string, code: string) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const texts: string[] = [];
  const joins: string[] = [];
  const visit = (node: ts.Node) => {
    const text = ts.isJsxText(node) ? node.text.replace(/&[a-z]+;/g, '')
      : ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : undefined;
    if (text !== undefined && BAD_TEXT.test(text) && !unread(node)) texts.push(text.replace(/\s+/g, ' ').trim());
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'join'
      && node.arguments[0] && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === ', ' && GAME_LIST.test(node.expression.expression.getText())) joins.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { texts, joins };
}

const all = SOURCES.map(([file, code]) => ({ file, ...read(file, code) }));

describe('interface texts', () => {
  it('finds the files it guards', () => {
    expect(all.length).toBeGreaterThan(200);
  });

  it('have no ellipsis, semicolon or middle dot', () => {
    expect(all.filter((f) => !TEXT_ALLOWED[f.file]).flatMap((f) => f.texts.map((t) => `${f.file}: ${t}`))).toEqual([]);
  });

  it('join no list of game values with commas', () => {
    expect(all.filter((f) => !JOIN_ALLOWED[f.file]).flatMap((f) => f.joins.map((j) => `${f.file}: ${j.replace(/\s+/g, ' ')}`))).toEqual([]);
  });

  it('keeps no allowance that nothing needs', () => {
    const needless = [...Object.keys(TEXT_ALLOWED).filter((k) => !all.find((f) => f.file === k)?.texts.length), ...Object.keys(JOIN_ALLOWED).filter((k) => !all.find((f) => f.file === k)?.joins.length)];
    expect(needless).toEqual([]);
  });
});
