// Added for Mistwarden on 2026-12-20.
// /dev/weapon-attack with the providers App.tsx gives every page (main.tsx mounts it instead of App).

import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '@/lib/queryClient';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { ToastProvider } from '@/contexts/ToastContext';
import WeaponAttack from './WeaponAttack';

export default function WeaponAttackEntry() {
  return <QueryClientProvider client={queryClient}><ThemeProvider><ToastProvider><WeaponAttack /></ToastProvider></ThemeProvider></QueryClientProvider>;
}
