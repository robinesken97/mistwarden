// ============================================
// Formatting Utilities
// ============================================

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The one way the app writes a day: "6 Sep", with the year when it is not this one, or always (`withYear`). Its own month names, not the
 * browser's: the interface is English, and en-GB writes "Sept".
 */
export function dayText(date: string | number | Date, now: Date = new Date(), withYear = false): string {
  const d = new Date(date);
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return withYear || d.getFullYear() !== now.getFullYear() ? `${day} ${d.getFullYear()}` : day;
}

export const formatDate = (date: string | Date): string => dayText(date);

export function formatDateTime(date: string | Date): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface RelativeTimeOptions {
  /** The moment to count back from, in milliseconds; the current time when left out. */
  now?: number;
  /** "5 minutes ago" in place of "5m ago". */
  words?: boolean;
  /** From this many days back, the date itself (formatDate); left out, the days count on. */
  dateAfterDays?: number;
}

/** How long ago `date` was: "just now", "5m ago", "3h ago", "2d ago". */
export function formatRelativeTime(date: string | Date, options: RelativeTimeOptions = {}): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const seconds = Math.floor(((options.now ?? Date.now()) - d.getTime()) / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const ago = (n: number, short: string, word: string) =>
    options.words ? `${n} ${word}${n === 1 ? '' : 's'} ago` : `${n}${short} ago`;

  if (seconds < 60) return 'just now';
  if (minutes < 60) return ago(minutes, 'm', 'minute');
  if (hours < 24) return ago(hours, 'h', 'hour');
  if (options.dateAfterDays !== undefined && days >= options.dateAfterDays) return formatDate(d);
  return ago(days, 'd', 'day');
}

/**
 * How a length of time is written:
 * - `largest`: its largest whole unit, "45s", "5m", "3h", "1 day", "2 days".
 * - `hoursMinutes`: to the nearest minute, "3h 30m", "3h" on the hour, "45m", or "<1m" under half a minute.
 * - `words`: the same, spaced: "3 h 30 min", "3 h", "45 min", "<1 min".
 */
export type DurationStyle = 'largest' | 'hoursMinutes' | 'words';

export function formatDuration(ms: number, style: DurationStyle): string {
  if (style === 'largest') {
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    return days === 1 ? '1 day' : `${days} days`;
  }
  const [h, m] = style === 'words' ? [' h', ' min'] : ['h', 'm'];
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return `<1${m}`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}${m}`;
  return minutes % 60 === 0 ? `${hours}${h}` : `${hours}${h} ${minutes % 60}${m}`;
}

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

export interface FileSizeOptions {
  /** Decimal places from KB up; 1 when left out. */
  decimals?: number;
  /** Decimal places for KB alone, when they differ from the larger units. */
  kbDecimals?: number;
  /** Decimal places for a size under 1 KB; 0 when left out. Zero is always "0 B". */
  byteDecimals?: number;
  /** The smallest unit: KB writes a size under 1 KB in KB. */
  smallest?: 'B' | 'KB';
  /** The largest unit; GB when left out. */
  largest?: 'MB' | 'GB' | 'TB';
}

/** A size in bytes in the largest unit it fills: "512 B", "1.5 KB", "2.5 MB". */
export function formatFileSize(bytes: number, options: FileSizeOptions = {}): string {
  const smallest = SIZE_UNITS.indexOf(options.smallest ?? 'B');
  const largest = SIZE_UNITS.indexOf(options.largest ?? 'GB');
  let i = smallest;
  while (i < largest && bytes >= 1024 ** (i + 1)) i += 1;
  const unit = SIZE_UNITS[i];
  if (unit === 'B' && bytes === 0) return '0 B';
  const decimals =
    unit === 'B' ? (options.byteDecimals ?? 0) : unit === 'KB' ? (options.kbDecimals ?? options.decimals ?? 1) : (options.decimals ?? 1);
  return `${(bytes / 1024 ** i).toFixed(decimals)} ${unit}`;
}

export const aOrAn = (label: string): string => (/^[AEIOU]/i.test(label) ? 'an' : 'a');

/** Words of the server's as a sentence: with a period where they end without one. */
export const asSentence = (words: string): string => (/[.!?]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`);

/** A whole number as the app writes it: ungrouped up to four digits, a point between thousands from five, whatever the locale. */
export const formatCount = (n: number): string => (Math.abs(n) < 10_000 ? String(n) : n.toLocaleString('de-DE'));
