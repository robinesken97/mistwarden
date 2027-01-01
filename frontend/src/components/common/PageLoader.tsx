import { Loader2 } from 'lucide-react';

/** Minimal full-screen spinner shown while a lazy page chunk loads. */
export default function PageLoader() {
  return (
    <div
      className="min-h-page flex items-center justify-center"
      aria-live="polite"
      aria-label="Loading page"
    >
      <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-hidden="true" />
    </div>
  );
}
