// Added for Mistwarden on 2026-12-14.
/**
 * The matchers of the design report (scripts/design-report-rules.ts): what
 * each rule finds, and the look-alikes it must leave alone.
 */
import { describe, it, expect } from 'vitest';
import {
  checkClassList, checkCss, checkSource, checkSpacingClass, checkText, checkTooltip, looksLikeClassList,
} from '../design-report-rules.ts';

const rulesOf = (source: string) => checkSource(source, 'Probe.tsx').map((f) => `${f.rule} | ${f.snippet}`);

describe('spacing classes', () => {
  it('reports arbitrary lengths, on the scale or not', () => {
    expect(checkSpacingClass('mt-[7px]')?.rule).toBe('spacing: arbitrary value');
    expect(checkSpacingClass('gap-[10px]')?.note).toBe('10px is off the scale');
    expect(checkSpacingClass('md:py-[3px]')?.rule).toBe('spacing: arbitrary value');
    expect(checkSpacingClass('px-[8px]')?.note).toBe('8px is on the scale: use step 2 or a token');
    expect(checkSpacingClass('-translate-y-[1px]')?.rule).toBe('spacing: arbitrary value');
    expect(checkSpacingClass('pb-[calc(8px+env(safe-area-inset-bottom))]')?.note).toBe('computed length');
  });

  it('reports numeric steps off the scale and px', () => {
    for (const cls of ['p-0.5', 'mt-2.5', 'gap-3.5', 'hover:pl-2.5', 'mb-px', '-mt-0.5', 'translate-y-0.5']) {
      expect(checkSpacingClass(cls)?.rule, cls).toBe('spacing: literal off scale');
    }
  });

  it('puts steps above 24 px in "beyond scale"', () => {
    for (const cls of ['px-7', 'p-8', 'space-y-10', 'md:pr-28', '-mt-9']) {
      expect(checkSpacingClass(cls)?.rule, cls).toBe('spacing: beyond scale (>24 px)');
    }
    expect(checkSpacingClass('pl-[54px]')?.rule).toBe('spacing: arbitrary value');
  });

  it('puts placement offsets in "position offset", arbitrary or numeric', () => {
    expect(checkSpacingClass('top-[0.375rem]')).toEqual({ rule: 'spacing: position offset', note: 'arbitrary: 6px is on the scale: use step 1.5 or a token' });
    expect(checkSpacingClass('right-[74px]')?.rule).toBe('spacing: position offset');
    expect(checkSpacingClass('top-11')).toEqual({ rule: 'spacing: position offset', note: 'step: step 11 = 44px' });
    expect(checkSpacingClass('-inset-x-0.5')?.rule).toBe('spacing: position offset');
    expect(checkSpacingClass('end-px')?.rule).toBe('spacing: position offset');
    expect(checkSpacingClass('top-2')).toBeNull();
  });

  it('leaves the scale, tokens, zero, positions and sizes alone', () => {
    for (const cls of [
      'p-1', 'mt-1.5', 'gap-2', 'px-3', 'py-4', 'space-x-5', 'inset-6', 'p-0', 'm-auto',
      'p-[var(--row-air)]', 'gap-(--row-l2)', 'mt-[calc(var(--row-tb)+2px)]', 'px-[--gutter]',
      'top-1/2', '-translate-y-1/2', 'left-full', 'top-[50%]', 'inset-x-0',
      'w-7', 'h-[13px]', 'size-10', 'min-w-[90px]', 'max-h-[3px]', 'text-[11px]', 'rounded-[3px]', 'leading-7',
    ]) {
      expect(checkSpacingClass(cls), cls).toBeNull();
    }
  });

  it('leaves a negative margin that cancels an equal padding (a hit area), and reports one that does not', () => {
    expect(checkClassList('-m-2.5 p-2.5 rounded')).toEqual([]);
    expect(checkClassList('-mx-1 px-1')).toEqual([]);
    expect(checkClassList('-my-0.5 py-0.5')).toEqual([]);
    expect(checkClassList('-mt-0.5 p-2').map((h) => h.cls)).toEqual(['-mt-0.5']);
    expect(checkClassList('-mx-2.5 py-2.5').map((h) => h.cls)).toEqual(['-mx-2.5', 'py-2.5']);
    expect(checkClassList('md:-m-2.5 p-2.5').map((h) => h.cls)).toEqual(['md:-m-2.5', 'p-2.5']);
  });

  it('reads class lists, not prose or identifiers', () => {
    expect(looksLikeClassList('flex items-center gap-2.5 px-3')).toBe(true);
    expect(looksLikeClassList('Top 10 tips')).toBe(false);
    expect(looksLikeClassList('top-10 of the list.')).toBe(false);
    expect(looksLikeClassList('font-semibold text-sm')).toBe(false);
  });
});

describe('spacing in stylesheets', () => {
  it('reports off-scale px and rem in spacing declarations', () => {
    const css = '.a {\n  padding: 0 10px;\n  margin-top: .125rem;\n  top: 7.5px;\n  padding-right: 2.25rem;\n  padding: 36px 10px;\n}\n';
    expect(checkCss(css).map((f) => [f.line, f.rule, f.note])).toEqual([
      [2, 'css spacing: literal off scale', '10px'],
      [3, 'css spacing: literal off scale', '.125rem = 2px'],
      [4, 'css spacing: position offset', '7.5px'],
      [5, 'css spacing: beyond scale (>24 px)', '2.25rem = 36px'],
      [6, 'css spacing: literal off scale', '36px, 10px'],
    ]);
  });

  it('leaves token definitions, variables, the scale, zero, sizes and comments alone', () => {
    const css = [
      ':root { --row-air: 10px; --gap: 7px; }',
      '.b { padding: 8px 12px; margin: 0; gap: 1rem; width: 13px; font-size: 11px; }',
      '.c { margin-top: var(--row-air, 10px); }',
      '/* padding: 3px; */',
      '.d:hover { padding: 4px }',
    ].join('\n');
    expect(checkCss(css)).toEqual([]);
  });
});

describe('UI text', () => {
  it('finds semicolons, ellipses, middle dots and "Challenge"', () => {
    expect(checkText('Drag to resize; tap to switch').map((h) => h.rule)).toEqual(['text: semicolon']);
    expect(checkText('Loading…').map((h) => h.rule)).toEqual(['text: ellipsis character']);
    expect(checkText('Pasted link · plays for everyone').map((h) => h.rule)).toEqual(['text: middle dot']);
    expect(checkText('Challenge 5').map((h) => h.rule)).toEqual(['text: "Challenge" for CR']);
  });

  it('leaves HTML entities and three plain dots alone', () => {
    expect(checkText('A&nbsp;map&apos;s night picture')).toEqual([]);
    expect(checkText('Tap &#8230; then go')).toEqual([]);
    expect(checkText('Wait...')).toEqual([]);
  });

  it('asks a tooltip for a final period, with single words and short labels in their own buckets', () => {
    expect(checkTooltip('Put the panels back in the corner')).toBe('tooltip: no final period');
    expect(checkTooltip('Fold the step away')).toBe('tooltip: short label, no period');
    expect(checkTooltip('Delete campaign')).toBe('tooltip: short label, no period');
    expect(checkTooltip('Undo (Ctrl+Z)')).toBe('tooltip: short label, no period');
    expect(checkTooltip('Drag to resize; tap')).toBe('tooltip: no final period');
    expect(checkTooltip('Pinned: stays open')).toBe('tooltip: no final period');
    expect(checkTooltip('Close')).toBe('tooltip: one word, no final period');
    expect(checkTooltip('Fold the step away.')).toBeNull();
    expect(checkTooltip('Leave the table?')).toBeNull();
    expect(checkTooltip('Shows it (DM only.)')).toBeNull();
    expect(checkTooltip('12')).toBeNull();
  });

  it('checks only what is rendered: JSX text, text props, native titles and Tooltip content', () => {
    const source = `
      // A comment; with a semicolon and Challenge · in it.
      const parsed = 'a;b'.split(';');
      export function Probe({ busy }: { busy: boolean }) {
        return (
          <div className="flex gap-[10px] p-2" title="Fold the panel away for now">
            Saving…
            {busy ? 'Wait; please' : 'Ready'}
            <Modal title="Settings" aria-label="Close panel" />
            <Tooltip content={\`Roll \${2} dice\`}><span title={\`HP \${3}\`} /></Tooltip>
            <code>{format('x;y')}</code>
          </div>
        );
      }`;
    expect(rulesOf(source)).toEqual([
      'spacing: arbitrary value | gap-[10px]',
      'tooltip: no final period | Fold the panel away for now',
      'text: ellipsis character | Saving…',
      'text: semicolon | Wait; please',
      'tooltip: short label, no period | Roll {} dice',
    ]);
  });

  it('reads UI keys of object literals as rendered text', () => {
    expect(rulesOf(`const TABS = [{ label: 'Notes · DM', tooltip: 'Open notes', id: 'a;b' }];`)).toEqual([
      'text: middle dot | Notes · DM',
      'tooltip: short label, no period | Open notes',
    ]);
  });
});
