/**
 * The sign-up page and the setup wizard show one password strength indicator.
 *
 * Each page drew its own copy of it. Both now render PasswordStrengthIndicator;
 * the sign-up page adds the id its password field names and announces the
 * change. These pin what each page shows and fail if the two drift apart.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { AuthContextType } from '@/types/user.types';

vi.mock('framer-motion', () => {
  const MotionDiv = (props: Record<string, unknown>) => {
    const { children, ...rest } = props as { children?: unknown } & Record<string, unknown>;
    const plain = Object.fromEntries(Object.entries(rest).filter(([k]) => !/^(initial|animate|exit|transition|layout|whileHover|whileTap)$/.test(k)));
    return <div {...(plain as Record<string, unknown>)}>{children as never}</div>;
  };
  return {
    useDragControls: () => ({ start: () => {} }),
    useReducedMotionConfig: () => false,
    motion: new Proxy({}, { get: () => MotionDiv }),
    AnimatePresence: ({ children }: { children?: unknown }) => <>{children as never}</>,
  };
});
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ mascotUrl: '/mascot.png' }) }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: (): Partial<AuthContextType> => ({ authenticated: false, loading: false, register: vi.fn(), adoptSession: vi.fn() }),
}));
vi.mock('@/services/api', () => ({
  api: { getRegistrationStatus: vi.fn().mockResolvedValue({ allowRegistration: true }) },
}));
const setupService = vi.hoisted(() => ({
  checkSetupStatus: vi.fn().mockResolvedValue({ setupCompleted: false, hasUsers: false, needsSetup: true }),
  initializeSetup: vi.fn(),
}));
vi.mock('@/services/setup.service', () => ({ setupService, default: setupService }));

import RegisterPage from '../auth/RegisterPage';
import SetupWizardPage from '../SetupWizardPage';

/** The indicator's markup: the block that holds "Password strength:". */
function indicator(): HTMLElement {
  return screen.getByText(/^Password strength:/).parentElement!;
}

function onRegister(password: string): HTMLElement {
  render(<MemoryRouter><RegisterPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  return indicator();
}

async function onSetup(password: string): Promise<HTMLElement> {
  render(<MemoryRouter><SetupWizardPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /next/i }));
  await screen.findByText('Create admin account');
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  return indicator();
}

const PASSWORDS: [string, string][] = [
  ['Weak', 'abc'],
  ['Fair', 'abcdefgh1'],
  ['Good', 'Abcdefgh12!x'],
  ['Strong', 'StrongPass123!@#$'],
];

describe('the password strength indicator', () => {
  it.each(PASSWORDS)('shows %s the same on both pages', async (label, password) => {
    const register = onRegister(password);
    expect(register.id).toBe('password-strength');
    expect(register.getAttribute('aria-live')).toBe('polite');
    const bare = register.cloneNode(true) as HTMLElement;
    bare.removeAttribute('id');
    bare.removeAttribute('aria-live');
    const registerMarkup = bare.outerHTML;
    cleanup();

    const setup = await onSetup(password);
    expect(setup.textContent).toContain(label);
    expect(setup.outerHTML).toBe(registerMarkup);
  });

  it('draws the word in its colour and the bar as long as the score', () => {
    const block = onRegister('abcdefgh1');
    expect(block.querySelector('b')).toHaveClass('text-danger-ink');
    expect(block.querySelector('b')).toHaveTextContent('Fair');
    expect(block.lastElementChild!.firstElementChild).toHaveStyle({ width: '43%' });
  });
});
