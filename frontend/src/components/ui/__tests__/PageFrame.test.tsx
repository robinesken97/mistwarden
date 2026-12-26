/**
 * A loading page's board waits about 400 ms and then shows what it has; the
 * loading words are read out all along. jsdom lays nothing out, so this holds
 * the classes to the keyframes they name.
 */
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { LayoutGrid } from 'lucide-react';
import PageFrame from '../PageFrame';

it('holds a loading board back by an animation delay only, never for good', () => {
  const { container } = render(<PageFrame icon={LayoutGrid} title="Home">x</PageFrame>);
  const classes = container.querySelector('main')!.className;
  const css = readFileSync('src/index.css', 'utf8');
  for (const name of ['page-wait-card', 'page-wait-body']) {
    expect(classes).toContain(`animate-[${name}_1ms_400ms_backwards]`);
    expect(css).toContain(`@keyframes ${name}`);
  }
  expect(classes).not.toContain('invisible');
  expect(classes).toContain('[&_[data-page-loading]]:visible');
});
