import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Ban, HeartCrack } from 'lucide-react';
import { ELEMENT_ICON_GLYPHS } from '@/components/campaign/map/elementIconData';
import ConsequenceMark, { CONSEQUENCE_MARKS, type MarkKind } from '../ConsequenceMark';
import DcPart from '../DcPart';
import ElementIcon, { ELEMENT_LUCIDE, type ElementIconName } from '../ElementIcon';

const NAMES: ElementIconName[] = ['reaction', 'pointer', 'half', 'resisted', 'immune', 'vulnerable', 'upcast', 'cloak', 'dc', 'dice', 'languages'];

describe('ElementIcon', () => {
  it('draws Robin\'s eleven picks, each from exactly one definition', () => {
    expect([...Object.keys(ELEMENT_ICON_GLYPHS), ...Object.keys(ELEMENT_LUCIDE)].sort()).toEqual([...NAMES].sort());
    for (const name of NAMES) expect(render(<ElementIcon name={name} />).container.querySelector('svg'), name).not.toBeNull();
  });

  it('uses the installed lucide components for the Lucide picks', () => {
    expect(ELEMENT_LUCIDE.immune).toBe(Ban);
    expect(ELEMENT_LUCIDE.vulnerable).toBe(HeartCrack);
  });

  it('is hidden from screen readers beside its word and names itself alone', () => {
    for (const name of ['reaction', 'immune'] as const) {
      const { container, rerender } = render(<ElementIcon name={name} />);
      expect(container.querySelector('svg'), name).toHaveAttribute('aria-hidden', 'true');
      rerender(<ElementIcon name={name} label="Named" />);
      expect(container.querySelector('svg'), name).toHaveAttribute('aria-label', 'Named');
    }
  });

  it('keeps every filled shape on the 24-unit grid around its centre', () => {
    for (const glyph of Object.values(ELEMENT_ICON_GLYPHS)) {
      expect(Math.abs(glyph.x)).toBeLessThan(2);
      expect(Math.abs(glyph.y)).toBeLessThan(2);
    }
  });
});

describe('ConsequenceMark', () => {
  it('maps each consequence to its own symbol and says its name', () => {
    const icons = (Object.keys(CONSEQUENCE_MARKS) as MarkKind[]).map((kind) => CONSEQUENCE_MARKS[kind].icon);
    expect(icons).toEqual(['half', 'resisted', 'immune', 'vulnerable']);
    for (const kind of Object.keys(CONSEQUENCE_MARKS) as MarkKind[]) {
      const { container } = render(<ConsequenceMark kind={kind} />);
      expect(container.querySelector('[role="img"]'), kind).toHaveAttribute('aria-label', CONSEQUENCE_MARKS[kind].word);
      expect(container.querySelector('svg'), kind).not.toBeNull();
    }
  });
});

describe('DcPart', () => {
  it('leads with the DC target symbol', () => {
    const { container } = render(<DcPart dc={15} />);
    expect(container.querySelector('[data-dc] svg')).not.toBeNull();
    expect(container.textContent).toContain('DC 15');
  });
});
