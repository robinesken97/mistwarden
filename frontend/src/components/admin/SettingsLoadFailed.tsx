// Added for Mistwarden on 2026-12-25.
import { LoadError } from './adminShared';

/** What the Settings and Appearance tabs show when the settings could not be loaded. */
export default function SettingsLoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <LoadError message={message || 'The settings could not be loaded.'} onRetry={onRetry} />
      <p className="text-sm text-ink-muted">Nothing can be changed here until they load, so nothing is saved over them.</p>
    </>
  );
}
