/**
 * Names of the rules are written with a capital in our own texts (rules §6): classes, "Natural 1" and "Natural 20".
 * Reads every sentence-like string and JSX text of the frontend, the backend and the MCP server. Rules text from the
 * SRD or a book, keys and stored values stay as they are.
 * It sees written sentences only, not a word passed into one (`casts('Bard', ...)`).
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';

const SOURCES = Object.entries(
  import.meta.glob(['/src/**/*.{ts,tsx}', '../../../backend/src/**/*.ts', '../../../mcp/src/**/*.ts', '!/src/test/**', '!/src/pages/dev/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
).filter(([file]) => !/__tests__|\.test\./.test(file)).map(([file, code]) => [file.replace(/^(\.\.\/)+|^\/src\//, ''), code] as const);

const SMALL = /(?<![\w:./-])(?:barbarian|bard|cleric|druid|fighter|monk|paladin|ranger|rogue|sorcerer|warlock|wizard)s?(?![\w:/-])|\bnatural (?:1|20|ones?|twenty)\b/;

/** Files whose hit is no text of ours, and why. */
const ALLOWED: Record<string, string> = {
  'backend/src/services/featureMarks.ts': 'the label an item text is matched against, lowercased',
  'backend/src/services/setupToken.ts': 'the setup wizard, no class',
  'pages/SetupWizardPage.tsx': 'the setup wizard, no class',
};

/** Strings no reader meets: imports, classes and drawings, selectors, logs, thrown errors. */
function unread(node: ts.Node): boolean {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isImportDeclaration(p)) return true;
    if (ts.isJsxAttribute(p) && /^(className|style|d|viewBox|points|transform|data-.*)$/i.test(p.name.getText())) return true;
    if (ts.isCallExpression(p) && /^(console\.\w+|cn|clsx|logger\.\w+)$|querySelector|\.closest$|\.matches$/.test(p.expression.getText())) return true;
    if (ts.isNewExpression(p) && /^(RegExp)$/.test(p.expression.getText())) return true;
  }
  return false;
}

function hits(file: string, code: string): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    const text = ts.isJsxText(node) ? node.text
      : ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : undefined;
    // A lone word is a key or a stored value; a sentence has a space.
    if (text !== undefined && text.trim().includes(' ') && SMALL.test(text) && !unread(node)) found.push(text.replace(/\s+/g, ' ').trim());
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const all = SOURCES.map(([file, code]) => ({ file, texts: hits(file, code) }));

describe('names of the rules', () => {
  it('finds the files it guards', () => {
    expect(all.filter((f) => f.file.startsWith('backend/')).length).toBeGreaterThan(100);
    expect(all.length).toBeGreaterThan(500);
  });

  it('are written with a capital in our own texts', () => {
    expect(all.filter((f) => !ALLOWED[f.file]).flatMap((f) => f.texts.map((t) => `${f.file}: ${t}`))).toEqual([]);
  });

  it('keeps no allowance that nothing needs', () => {
    expect(Object.keys(ALLOWED).filter((k) => !all.find((f) => f.file === k)?.texts.length)).toEqual([]);
  });
});
