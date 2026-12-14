// Added for Mistwarden on 2026-12-14.
/**
 * The matchers behind `npm run lint:design-report` (scripts/design-report.ts).
 *
 * Report only: nothing here fails a build. Each finding names a place that
 * breaks the house design rules so it can be looked at; the rules measure ink,
 * so an off-scale padding found here can still be the right one.
 *
 *  - Spacing: the scale is 4 / 6 / 8 / 12 / 16 / 20 / 24 px, Tailwind steps
 *    1, 1.5, 2, 3, 4, 5, 6. Spacing utilities only (margin, padding, gap,
 *    space-*, inset/top/bottom/left/right/start/end, translate-y as a nudge),
 *    never sizes. An arbitrary value (`mt-[7px]`) is reported even on the
 *    scale; one built on a variable (`p-[var(--row-air)]`, `p-(--row-air)`) is
 *    the token route and is left alone, as is a negative margin that cancels
 *    an equal padding in the same class list (a hit area). Placement offsets
 *    (inset/top/bottom/left/right/start/end) are not the gap scale and get a
 *    bucket of their own, as do steps beyond the scale (more than 24 px, a
 *    layout reservation rather than a gap).
 *  - UI text: semicolons, the ellipsis character, the middle dot, "Challenge"
 *    where CR is meant, and tooltips whose last sentence has no final period
 *    (short labels of two to four words and single words each in a bucket of
 *    their own).
 *
 * Runs in Node (type stripping) and under Vitest, so it imports nothing but
 * the TypeScript compiler.
 */
import ts from 'typescript';

export type Rule =
  | 'spacing: arbitrary value'
  | 'spacing: literal off scale'
  | 'spacing: beyond scale (>24 px)'
  | 'spacing: position offset'
  | 'css spacing: literal off scale'
  | 'css spacing: beyond scale (>24 px)'
  | 'css spacing: position offset'
  | 'text: semicolon'
  | 'text: ellipsis character'
  | 'text: middle dot'
  | 'text: "Challenge" for CR'
  | 'tooltip: no final period'
  | 'tooltip: short label, no period'
  | 'tooltip: one word, no final period';

export const RULES: Rule[] = [
  'spacing: arbitrary value',
  'spacing: literal off scale',
  'spacing: beyond scale (>24 px)',
  'spacing: position offset',
  'css spacing: literal off scale',
  'css spacing: beyond scale (>24 px)',
  'css spacing: position offset',
  'text: semicolon',
  'text: ellipsis character',
  'text: middle dot',
  'text: "Challenge" for CR',
  'tooltip: no final period',
  'tooltip: short label, no period',
  'tooltip: one word, no final period',
];

export interface Finding {
  rule: Rule;
  line: number;
  snippet: string;
  note?: string;
}

/* ------------------------------------------------------------------ */
/* Spacing                                                             */
/* ------------------------------------------------------------------ */

/** The scale in px. */
export const SCALE_PX = [4, 6, 8, 12, 16, 20, 24];
/** The same scale as Tailwind steps (one step is 4 px). */
export const SCALE_STEPS = ['1', '1.5', '2', '3', '4', '5', '6'];

const SPACING_PREFIXES = [
  'space-x', 'space-y', 'gap-x', 'gap-y', 'gap',
  'inset-x', 'inset-y', 'inset', 'top', 'bottom', 'left', 'right', 'start', 'end',
  'translate-y',
  'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me', 'm',
  'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe', 'p',
];
const SPACING_UTILITY = new RegExp(`^(-?)(${SPACING_PREFIXES.join('|')})-(.+)$`);

export interface SpacingClass {
  /** The variants in front, `md:hover:` or empty. */
  variants: string;
  negative: boolean;
  prefix: string;
  value: string;
}

/** Splits a class on its variant colons, leaving colons inside brackets or parentheses alone. */
function splitVariants(cls: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < cls.length; i += 1) {
    const c = cls[i];
    if (c === '[' || c === '(') depth += 1;
    else if (c === ']' || c === ')') depth -= 1;
    else if (c === ':' && depth === 0) {
      parts.push(cls.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(cls.slice(start));
  return parts;
}

/** A spacing utility, or null for anything else (sizes, colours, `p-0`'s neighbours alike). */
export function parseSpacingClass(cls: string): SpacingClass | null {
  const parts = splitVariants(cls);
  const utility = parts.pop()!.replace(/^!/, '').replace(/!$/, '');
  const m = SPACING_UTILITY.exec(utility);
  if (!m) return null;
  return { variants: parts.join(':'), negative: m[1] === '-', prefix: m[2], value: m[3] };
}

/** px of a length (`7px`, `0.5rem`), or null when it is no plain px or rem length. */
export function lengthToPx(length: string): number | null {
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(length.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Math.abs(m[2] === 'rem' ? n * 16 : n);
}

const pxLabel = (px: number) => `${Number(px.toFixed(3))}px`;

/** Placement offsets: not the gap scale, reported in a bucket of their own. */
const OFFSET_PREFIXES = new Set(['inset', 'inset-x', 'inset-y', 'top', 'bottom', 'left', 'right', 'start', 'end']);

/** The largest step on the scale, in px. */
const SCALE_MAX_PX = SCALE_PX[SCALE_PX.length - 1];

/**
 * What a spacing class breaks, if anything: an arbitrary length, or a numeric
 * step off the scale. An offset goes to "position offset" whatever its kind
 * (the note says which); a numeric step beyond 24 px to "beyond scale".
 */
export function checkSpacingClass(cls: string): { rule: Rule; note: string } | null {
  const parsed = parseSpacingClass(cls);
  if (!parsed) return null;
  const hit = checkSpacingValue(parsed.value);
  if (!hit) return null;
  if (OFFSET_PREFIXES.has(parsed.prefix)) {
    return { rule: 'spacing: position offset', note: `${hit.rule === 'spacing: arbitrary value' ? 'arbitrary' : 'step'}: ${hit.note}` };
  }
  return hit;
}

function checkSpacingValue(value: string): { rule: Rule; note: string } | null {
  // `p-(--row-air)` is Tailwind v4's shorthand for a variable.
  if (/^\(--[\w-]+\)$/.test(value)) return null;

  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1);
    if (/var\(--/.test(inner) || /^--[\w-]+$/.test(inner)) return null;
    // Only lengths: `top-[50%]` positions, it does not space.
    if (!/\d(px|rem)\b/.test(inner)) return null;
    const px = lengthToPx(inner);
    if (px === null) return { rule: 'spacing: arbitrary value', note: 'computed length' };
    if (px === 0) return null;
    const step = SCALE_PX.indexOf(px);
    return {
      rule: 'spacing: arbitrary value',
      note: step >= 0 ? `${pxLabel(px)} is on the scale: use step ${SCALE_STEPS[step]} or a token` : `${pxLabel(px)} is off the scale`,
    };
  }

  if (value === 'px') return { rule: 'spacing: literal off scale', note: '1px' };
  if (!/^\d+(\.\d+)?$/.test(value)) return null; // full, auto, 1/2, …
  if (Number(value) === 0 || SCALE_STEPS.includes(value)) return null;
  const px = Number(value) * 4;
  return { rule: px > SCALE_MAX_PX ? 'spacing: beyond scale (>24 px)' : 'spacing: literal off scale', note: `step ${value} = ${pxLabel(px)}` };
}

/** The padding prefixes that put space on the sides a negative margin prefix takes back. */
const CANCELLING_PADDING: Record<string, string[]> = {
  m: ['p'], mx: ['p', 'px'], my: ['p', 'py'],
  mt: ['p', 'py', 'pt'], mb: ['p', 'py', 'pb'],
  ml: ['p', 'px', 'pl', 'ps'], mr: ['p', 'px', 'pr', 'pe'],
  ms: ['p', 'px', 'ps', 'pl'], me: ['p', 'px', 'pe', 'pr'],
};

/**
 * Every spacing finding in one class list. A negative margin with an equal
 * padding on the same sides (and the same variants) is a hit area: both are
 * left out.
 */
export function checkClassList(text: string): { cls: string; rule: Rule; note: string }[] {
  const classes = text.split(/\s+/).filter(Boolean);
  const parsed = classes.map((cls) => ({ cls, spacing: parseSpacingClass(cls) }));
  const hitArea = new Set<string>();
  for (const { cls, spacing } of parsed) {
    if (!spacing?.negative || !CANCELLING_PADDING[spacing.prefix]) continue;
    const pad = parsed.find((o) => o.spacing && !o.spacing.negative
      && o.spacing.variants === spacing.variants
      && o.spacing.value === spacing.value
      && CANCELLING_PADDING[spacing.prefix].includes(o.spacing.prefix));
    if (pad) {
      hitArea.add(cls);
      hitArea.add(pad.cls);
    }
  }
  return parsed.flatMap(({ cls }) => {
    if (hitArea.has(cls)) return [];
    const hit = checkSpacingClass(cls);
    return hit ? [{ cls, ...hit }] : [];
  });
}

/** One class token as Tailwind writes it: no spaces, no capitals outside brackets, no sentence punctuation, no final period. */
const CLASS_TOKEN = /^(?!.*\.!?$)(?:[!-]?[a-z0-9@*&>_.:%/#-]|\[[^\]\s]*\]|\([^)\s]*\))+!?$/;

/**
 * Whether a string literal reads as a class list: every word is shaped like a
 * class and at least one is a spacing utility. Keeps prose ("top 10 tips")
 * and identifiers out without knowing where the string ends up.
 */
export function looksLikeClassList(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => CLASS_TOKEN.test(w)) && words.some((w) => parseSpacingClass(w) !== null);
}

const CSS_OFFSET_PROPERTY = /^(top|bottom|left|right|inset(-(inline|block)(-(start|end))?)?)$/;
const CSS_SPACING_PROPERTY = /^(margin|padding)(-(top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end))?$|^(gap|row-gap|column-gap|top|bottom|left|right|inset|inset-inline|inset-block|inset-inline-start|inset-inline-end|inset-block-start|inset-block-end)$/;

/** Blanks comments, keeping every line break so line numbers still match. */
const blankCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

/** Removes every `var(…)` call, nested parentheses included: a variable, even with a fallback, is the token route. */
function withoutVars(value: string): string {
  let out = value;
  for (;;) {
    const i = out.indexOf('var(');
    if (i < 0) return out;
    let depth = 0;
    let j = i + 3;
    for (; j < out.length; j += 1) {
      if (out[j] === '(') depth += 1;
      else if (out[j] === ')' && (depth -= 1) === 0) break;
    }
    out = out.slice(0, i) + out.slice(j + 1);
  }
}

/**
 * Off-scale px (and rem) in the spacing declarations of a stylesheet. Custom
 * properties are the token definitions and are not checked; a value on the
 * scale is not reported, and neither is 0. Offsets (top, inset, …) go to
 * "position offset"; a declaration whose off-scale lengths are all above
 * 24 px to "beyond scale".
 */
export function checkCss(css: string): Finding[] {
  const text = blankCssComments(css);
  const findings: Finding[] = [];
  const declaration = /(?<=[{;]\s*)([-a-z]+)\s*:\s*([^;{}]+?)\s*(?=[;}])/g;
  for (const m of text.matchAll(declaration)) {
    const [, property, value] = m;
    if (property.startsWith('--') || !CSS_SPACING_PROPERTY.test(property)) continue;
    const off = [...withoutVars(value).matchAll(/-?\d*\.?\d+(px|rem)\b/g)]
      .map((l) => ({ literal: l[0], px: lengthToPx(l[0])! }))
      .filter(({ px }) => px !== 0 && !SCALE_PX.includes(px));
    if (off.length === 0) continue;
    findings.push({
      rule: CSS_OFFSET_PROPERTY.test(property) ? 'css spacing: position offset'
        : off.every(({ px }) => px > SCALE_MAX_PX) ? 'css spacing: beyond scale (>24 px)' : 'css spacing: literal off scale',
      line: text.slice(0, m.index).split('\n').length,
      snippet: `${property}: ${value.replace(/\s+/g, ' ')}`,
      note: off.map((o) => (o.literal.endsWith('rem') ? `${o.literal} = ${pxLabel(o.px)}` : o.literal)).join(', '),
    });
  }
  return findings;
}

/* ------------------------------------------------------------------ */
/* UI text                                                             */
/* ------------------------------------------------------------------ */

/** `&nbsp;`, `&amp;`, `&#8230;`: not punctuation the reader sees as such. */
export const stripEntities = (text: string) => text.replace(/&(?:[a-z][a-z0-9]*|#\d+|#x[0-9a-f]+);/gi, ' ');

/** The text rules that apply to any rendered string. */
export function checkText(raw: string): { rule: Rule; note?: string }[] {
  const text = stripEntities(raw);
  const hits: { rule: Rule; note?: string }[] = [];
  if (text.includes(';')) hits.push({ rule: 'text: semicolon' });
  if (text.includes('…')) hits.push({ rule: 'text: ellipsis character' });
  if (text.includes('·')) hits.push({ rule: 'text: middle dot' });
  if (/\bChallenge\b/.test(text)) hits.push({ rule: 'text: "Challenge" for CR' });
  return hits;
}

/**
 * A tooltip's last sentence must end with a period (or ? or !, a closing
 * quote or bracket after it allowed). One word without one is its own bucket,
 * often a name ("Bless"); so are two to four words with no clause punctuation
 * inside (a short label, "Delete campaign"). Five words or more, or a short
 * one shaped as a sentence ("Drag to resize; tap"), stay "no final period".
 */
export function checkTooltip(raw: string): Rule | null {
  const text = stripEntities(raw).replace(/\s+/g, ' ').trim();
  if (!text || !/[A-Za-z]/.test(text)) return null;
  if (/[.?!][)"'’”\]]*$/.test(text)) return null;
  const words = text.split(' ').length;
  if (words === 1) return 'tooltip: one word, no final period';
  if (words <= 4 && !/[,:;.!?\u2014\u2013]/.test(text)) return 'tooltip: short label, no period';
  return 'tooltip: no final period';
}

/** Props whose string is read by a person (spoken or shown). */
const TEXT_PROPS = new Set([
  'title', 'aria-label', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'alt', 'placeholder',
  'label', 'tooltip', 'hint', 'description', 'content', 'subtitle', 'heading', 'message', 'emptyText', 'helperText',
]);
/** Object keys whose string is shown in the UI, in a component's own data (menu items, tabs). */
const TEXT_KEYS = new Set(['title', 'ariaLabel', 'aria-label', 'label', 'tooltip', 'hint', 'description', 'placeholder', 'subtitle', 'heading', 'message']);

/** A string piece of rendered text and whether a person reads it as a tooltip. */
export interface RenderedText {
  text: string;
  line: number;
  tooltip: boolean;
  /** Ends in an interpolation, so the final period cannot be judged. */
  openEnd?: boolean;
}

const isTooltipProp = (tag: string, prop: string) =>
  prop === 'tooltip'
  || (prop === 'title' && /^[a-z]/.test(tag)) // a native element's title is the browser tooltip; a component's is a heading
  || (tag === 'Tooltip' && (prop === 'content' || prop === 'label'));

/**
 * The strings an expression can render: string and template literals reached
 * through conditionals, `&&` / `||` / `??`, parentheses and `as`. Calls stop
 * the walk, since their arguments are rarely what is shown.
 */
function renderedStrings(node: ts.Node, out: ts.Node[]): void {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) out.push(node);
  else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) renderedStrings(node.expression, out);
  else if (ts.isConditionalExpression(node)) {
    renderedStrings(node.whenTrue, out);
    renderedStrings(node.whenFalse, out);
  } else if (ts.isBinaryExpression(node) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) {
    if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) renderedStrings(node.left, out);
    renderedStrings(node.right, out);
  }
}

function stringOf(node: ts.Node): { text: string; openEnd: boolean } {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { text: node.text, openEnd: false };
  const t = node as ts.TemplateExpression;
  const spans = t.templateSpans;
  return {
    // `{}` stands for each interpolation: it trips none of the text rules.
    text: [t.head.text, ...spans.map((s) => s.literal.text)].join('{}'),
    openEnd: spans.length > 0 && spans[spans.length - 1].literal.text.trim() === '',
  };
}

const tagName = (el: ts.JsxOpeningLikeElement) => el.tagName.getText();

/** Every rendered string in a TSX/TS source: JSX text, text props, and the UI keys of object literals. */
export function renderedTexts(source: string, fileName = 'file.tsx'): RenderedText[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const out: RenderedText[] = [];
  const push = (nodes: ts.Node[], tooltip: boolean) => {
    for (const n of nodes) {
      const { text, openEnd } = stringOf(n);
      if (text.trim()) out.push({ text, line: lineOf(n), tooltip, openEnd });
    }
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      if (node.text.trim()) out.push({ text: node.text.trim(), line: sf.getLineAndCharacterOfPosition(node.getStart(sf) + node.text.search(/\S/)).line + 1, tooltip: false });
    } else if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      const found: ts.Node[] = [];
      renderedStrings(node.expression, found);
      push(found, false);
    } else if (ts.isJsxAttribute(node)) {
      const prop = node.name.getText(sf);
      if (TEXT_PROPS.has(prop) && node.initializer) {
        const tooltip = isTooltipProp(tagName(node.parent.parent), prop);
        const found: ts.Node[] = [];
        if (ts.isStringLiteral(node.initializer)) found.push(node.initializer);
        else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) renderedStrings(node.initializer.expression, found);
        push(found, tooltip);
      }
      return; // className and the rest hold no rendered text
    } else if (ts.isPropertyAssignment(node)) {
      const key = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : '';
      if (TEXT_KEYS.has(key)) {
        const found: ts.Node[] = [];
        renderedStrings(node.initializer, found);
        push(found, key === 'tooltip');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Every class-list literal in a source with its line: strings and each static part of a template. */
export function classLiterals(source: string, fileName = 'file.tsx'): { text: string; line: number }[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { text: string; line: number }[] = [];
  const add = (text: string, pos: number) => {
    if (looksLikeClassList(text)) out.push({ text, line: sf.getLineAndCharacterOfPosition(pos).line + 1 });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text, node.getStart(sf));
    else if (ts.isTemplateExpression(node)) {
      add(node.head.text, node.head.getStart(sf));
      for (const span of node.templateSpans) add(span.literal.text, span.literal.getStart(sf));
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** All findings in one TS/TSX source. */
export function checkSource(source: string, fileName: string): Finding[] {
  const findings: Finding[] = [];
  for (const { text, line } of classLiterals(source, fileName)) {
    for (const hit of checkClassList(text)) findings.push({ rule: hit.rule, line, snippet: hit.cls, note: hit.note });
  }
  for (const r of renderedTexts(source, fileName)) {
    const snippet = r.text.replace(/\s+/g, ' ').trim();
    for (const hit of checkText(r.text)) findings.push({ rule: hit.rule, line: r.line, snippet });
    if (r.tooltip && !r.openEnd) {
      const rule = checkTooltip(r.text);
      if (rule) findings.push({ rule, line: r.line, snippet });
    }
  }
  return findings;
}
