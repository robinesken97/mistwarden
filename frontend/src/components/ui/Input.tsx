// ============================================
// Input / Textarea / Select — shared form control primitives
//
// Input and Textarea emit the `.input-field` style (theme-token driven) plus the
// standard disabled treatment, so migrating raw `className="input-field …"`
// elements is visually a no-op. Pair with <Field> for label + hint + error.
//
// Select is the app's own menu (Select.tsx, Mistwarden 2026-12-13): a ghost
// button 40 px high (44 on a touch screen) and a panel of rows.
// ============================================

import { forwardRef } from 'react';
import { cn } from '@/utils/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Marks the control invalid (red ring) — set automatically inside <Field error>. */
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, ...rest },
  ref
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'input-field w-full disabled:opacity-50 disabled:cursor-not-allowed',
        invalid && 'ring-2 ring-danger/60 border-transparent',
        className
      )}
      {...rest}
    />
  );
});

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid, ...rest },
  ref
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'input-field w-full resize-none disabled:opacity-50 disabled:cursor-not-allowed',
        invalid && 'ring-2 ring-danger/60 border-transparent',
        className
      )}
      {...rest}
    />
  );
});

// The select is our own menu over a hidden native select (Select.tsx).
export { Select, type SelectProps } from './Select';

/** A closed ghost select at a settings row's end: it overhangs the row's padding, its chevron's ink ends on the content edge (index.css --chevron-ink-in). */
export const GHOST_IN_ROW = 'ghost-in-row -my-2.5 -mr-[calc(.5rem+var(--chevron-ink-in))] min-h-11! w-auto shrink-0 text-base';
