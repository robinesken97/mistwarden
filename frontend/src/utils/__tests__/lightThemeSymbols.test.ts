// Added for Mistwarden on 2026-12-20.
/**
 * A light theme turns the round symbol discs light, so their white symbol
 * files are painted in the theme's ink and their ring darkened (index.css,
 * .symbol-disc). Neither may leave a symbol or a ring that cannot be seen: the
 * filter is there whatever the page's HTML holds, and a browser without
 * relative colours keeps the colour mixed toward the ink.
 */

import { describe, it, expect, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { ClassRing } from '../../components/character/builder/originSteps';
import indexCss from '../../index.css?raw';
import { PRESET_THEMES, applyThemeColors } from '../../themes';

afterEach(() => {
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-scheme');
  document.querySelectorAll('svg').forEach((svg) => svg.remove());
});

describe('a light theme never hides the symbols of its discs', () => {
  it('has the ink filter, in the theme on screen', () => {
    const light = PRESET_THEMES.find((theme) => theme.id === 'cozy-default')!;
    applyThemeColors(light.colors);
    const flood = document.querySelector('#ms-symbol-ink feFlood');
    expect(flood?.getAttribute('flood-color')).toBe(`rgb(${light.colors.ink.split(' ').join(', ')})`);

    const other = PRESET_THEMES.find((theme) => theme.id === 'slate-modern')!;
    applyThemeColors(other.colors);
    expect(document.querySelectorAll('#ms-symbol-ink')).toHaveLength(1);
    expect(document.querySelector('#ms-symbol-ink feFlood')?.getAttribute('flood-color')).toBe(`rgb(${other.colors.ink.split(' ').join(', ')})`);
  });

  it('keeps every relative colour behind @supports, so a browser without them keeps the mixed one', () => {
    // A custom property, or a property whose value has var(), takes a value it cannot compute and loses the one before it:
    // the ring and the pill would have no colour at all. Each oklch(from ...) sits in an @supports block that asks for it.
    const blocks = [...indexCss.matchAll(/@supports \(color: oklch\(from red min\(l, 0\.6\) c h\)\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
    const inside = blocks.join('\n').match(/oklch\(from /g)?.length ?? 0;
    const everywhere = indexCss.match(/oklch\(from /g)?.length ?? 0;
    expect(blocks.length).toBeGreaterThan(0);
    expect(inside).toBe(everywhere - blocks.length);
  });
});

describe('a ring token on a light disc', () => {
  it('is drawn as it is: its rule follows the darkening and wins over it', () => {
    const darkened = indexCss.indexOf("[data-scheme='light'] .symbol-disc { --disc-ring: oklch(");
    const asItIs = indexCss.indexOf("[data-scheme='light'] .symbol-disc[style*='-ring-'] { --disc-ring: var(--ring); }");
    expect(darkened).toBeGreaterThan(-1);
    expect(asItIs).toBeGreaterThan(darkened);
  });
});

describe('a class ring in its own colour', () => {
  it('takes the disc rule, so a light theme darkens it', () => {
    const ring = render(createElement(ClassRing, { name: 'Paladin' })).container.firstElementChild as HTMLElement;
    expect(ring.classList).toContain('symbol-disc');
    expect(ring.classList).toContain('border-(--disc-ring)');
    expect(ring.style.getPropertyValue('--ring')).toBe('#f0d98a');
  });
});
