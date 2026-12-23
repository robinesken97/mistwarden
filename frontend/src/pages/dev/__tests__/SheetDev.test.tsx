import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from '@/contexts/ToastContext';
import SheetDev from '../SheetDev';

describe('SheetDev', () => {
  it('renders every case with the shared fake data, a form and a view-only one through their own props', () => {
    const { container } = render(<QueryClientProvider client={new QueryClient()}><ToastProvider><SheetDev /></ToastProvider></QueryClientProvider>);
    const one = (id: string) => within(container.querySelector<HTMLElement>(`[data-case="${id}"]`)!);
    for (const id of ['aldric', 'fighter', 'level1', 'down', 'long']) expect(one(id).getByRole('tablist')).toBeTruthy();
    expect(one('form').getByRole('heading', { level: 2 }).textContent).toBe('Brown Bear');
    expect(one('view').getByText('View only')).toBeTruthy();
    expect(one('aldric').queryByText('View only')).toBeNull();
  // It draws every state of the sheet at once: more than the default 5 seconds on a busy runner.
  }, 30_000);
});
