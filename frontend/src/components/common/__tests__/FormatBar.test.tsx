// Added for Mistwarden on 2026-12-25.
import { useRef, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import FormatBar from '../FormatBar';

function Editor({ start, maxLength }: { start: string; maxLength?: number }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(start);
  return <><textarea ref={field} aria-label="Note" value={text} maxLength={maxLength} onChange={(e) => setText(e.target.value)} /><FormatBar field={field} /><output>{text}</output></>;
}
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => { delete (document as { execCommand?: unknown }).execCommand; });

it('formats the selection, tells the field\'s owner, and leaves the cursor in the field', () => {
  render(<Editor start="the third pier" />);
  field().setSelectionRange(4, 9);
  press('Bold');
  expect(screen.getByRole('status')).toHaveTextContent('the **third** pier');
  expect(field()).toHaveFocus();
  expect([field().selectionStart, field().selectionEnd]).toEqual([4, 13]);
});

it('puts the text in as typed text, so undo takes it back', () => {
  const typed = vi.fn(() => true);
  (document as { execCommand?: unknown }).execCommand = typed;
  render(<Editor start="Recap" />);
  press('Heading');
  expect(typed).toHaveBeenCalledExactlyOnceWith('insertText', false, '## Recap');
});

it('adds nothing that would not fit', () => {
  render(<Editor start="full" maxLength={5} />);
  field().setSelectionRange(0, 4);
  press('Bold');
  expect(field()).toHaveValue('full');
});

it('names its six buttons', () => {
  render(<Editor start="" />);
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Heading', 'Bold', 'Italic', 'List', 'Quote', 'Link']);
});
