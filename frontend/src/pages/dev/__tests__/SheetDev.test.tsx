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
    // The character keeps the heading; the form says itself in the switch under the type line (bogen-zustaende).
    expect(one('form').getByRole('heading', { level: 2 }).textContent).toBe('Aldric');
    expect(one('form').getByRole('group', { name: 'Which sheet' }).textContent).toContain('Brown Bear');
    expect(one('view').getByText('View only')).toBeTruthy();
    expect(one('aldric').queryByText('View only')).toBeNull();
    // Every case is a whole sheet: role queries over them pass the 5 s default on a loaded machine.
  }, 30_000);
});
