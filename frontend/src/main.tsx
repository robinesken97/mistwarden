import { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import AppRouter from './AppRouter.tsx';
import './assets/fonts/fonts.css';
import './index.css';
import { installStaleChunkReload } from './services/staleChunkReload';

// A tab open across a deploy asks for chunks the new image no longer has: reload once (services/staleChunkReload.ts).
installStaleChunkReload();

// DRAFT (branch draft-waffenangriff): mounted here and not in App.tsx, which open drafts change. Dev builds only.
const WeaponAttack = import.meta.env.DEV && window.location.pathname === '/dev/weapon-attack' ? lazy(() => import('./pages/dev/WeaponAttackEntry.tsx')) : null;

// Note: React.StrictMode is intentionally omitted here.
// StrictMode's double-invocation of effects causes WebSocket connections to be
// established and immediately torn down, making the campaign page unusable in dev.
// The WebSocketContext and socketClient are designed to handle connection lifecycle
// correctly without it.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <AppRouter>
    {WeaponAttack ? <Suspense><WeaponAttack /></Suspense> : <App />}
  </AppRouter>
);
