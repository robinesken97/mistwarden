import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { Row } from '../Row';

const title = (c: HTMLElement) => c.querySelector('.row-title')!;

describe('Row pill', () => {
  it('keeps the last word and the pill in one box, the rest of the name before it', () => {
    const { container } = render(<Row title={<span className="x">Cultist Archer Order 0</span>} pill="spirit" />);
    const box = title(container).querySelector('.inline-block')!;
    expect(box).toHaveTextContent('0spirit');
    expect(box.querySelector('.row-pill')).not.toBeNull();
    expect(title(container).firstElementChild).toHaveTextContent('Cultist Archer Order');
    expect(title(container).firstElementChild).toHaveClass('x');
  });

  it('puts a one-word name and its pill together', () => {
    const { container } = render(<Row title="Ogre" pill="spirit" />);
    expect(title(container).querySelector('.inline-block')).toHaveTextContent('Ogrespirit');
  });

  it('keeps a title that is no plain text whole, the pill after it', () => {
    const { container } = render(<Row title={<><b>Ogre</b> <i>Chief</i></>} pill="spirit" />);
    expect(title(container).querySelector('.inline-block')).toBeNull();
    expect(title(container)).toHaveTextContent('Ogre Chief\u2060spirit');
  });
});
