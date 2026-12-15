// Added for Mistwarden on 2026-12-14.
/**
 * Design report: lists every place in the frontend whose spacing or UI text
 * is off the house rules, grouped by rule, with a count per rule.
 *
 *   npm run lint:design-report
 *   npm run lint:design-report -- --limit 30    (at most 30 places per rule)
 *   npm run lint:design-report -- --rule spacing (only rules whose name contains "spacing")
 *
 * Report only: it always exits 0, writes no file and changes nothing. Wording
 * is "literal off scale" or "arbitrary value": the rules measure ink, so an
 * off-scale value can still be the right one. The matchers are in
 * design-report-rules.ts, with their test in __tests__/.
 *
 * Scope: spacing in every class list of src (tests left out) and in every
 * stylesheet of src; UI text in the components, pages, hooks and contexts,
 * where it is rendered (data, parsers, services and tests are not UI).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, checkCss, checkSource, type Finding, type Rule } from './design-report-rules.ts';

const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(FRONTEND, 'src');
/** Folders of src whose strings are rendered UI. */
const UI_DIRS = ['components', 'pages', 'hooks', 'contexts'].map((d) => join(SRC, d));

const isTest = (file: string) => /(^|\/)(__tests__|test)\//.test(relative(SRC, file)) || /\.(test|spec)\.[tj]sx?$/.test(file);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    return e.isDirectory() ? walk(path) : [path];
  });
}

function main(argv: string[]): void {
  const limitAt = argv.indexOf('--limit');
  const limit = limitAt >= 0 ? Number(argv[limitAt + 1]) : Infinity;
  const ruleAt = argv.indexOf('--rule');
  const ruleFilter = ruleAt >= 0 ? argv[ruleAt + 1] : '';

  const byRule = new Map<Rule, { file: string; finding: Finding }[]>(RULES.map((r) => [r, []]));
  const add = (file: string, findings: Finding[]) => {
    for (const finding of findings) byRule.get(finding.rule)!.push({ file: relative(FRONTEND, file), finding });
  };

  const files = walk(SRC).filter((f) => !isTest(f));
  for (const file of files) {
    if (file.endsWith('.css')) {
      add(file, checkCss(readFileSync(file, 'utf8')));
    } else if (/\.tsx?$/.test(file) && !file.endsWith('.d.ts')) {
      const findings = checkSource(readFileSync(file, 'utf8'), file);
      const ui = UI_DIRS.some((d) => file.startsWith(d + '/'));
      add(file, ui ? findings : findings.filter((f) => f.rule.startsWith('spacing')));
    }
  }

  const shown = RULES.filter((r) => r.includes(ruleFilter));
  for (const rule of shown) {
    const hits = byRule.get(rule)!;
    console.log(`\n## ${rule} (${hits.length})\n`);
    for (const { file, finding } of hits.slice(0, limit)) {
      const snippet = finding.snippet.length > 100 ? `${finding.snippet.slice(0, 97)}...` : finding.snippet;
      console.log(`${file}:${finding.line}  ${snippet}${finding.note ? `  (${finding.note})` : ''}`);
    }
    if (hits.length > limit) console.log(`… and ${hits.length - limit} more`);
  }

  console.log('\n## Count per rule\n');
  for (const rule of shown) console.log(`${String(byRule.get(rule)!.length).padStart(5)}  ${rule}`);
  console.log('\nReport only: nothing here fails a build.');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error('design report could not run:', error);
}
process.exitCode = 0;
