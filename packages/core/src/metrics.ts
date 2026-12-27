const SUFFIX: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

/** Reads counts as platforms show them: "1,234", "12.3K", "1.2M". Returns null if no number. */
export function parseCount(text: string | null | undefined): number | null {
  if (text == null) return null;
  const clean = String(text).trim().toLowerCase().replace(/[\s,]/g, '');
  const m = clean.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? SUFFIX[m[2]]! : 1);
  return Math.round(n);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A post's views over the median views of the account's recent posts of the same format. */
export function outlierRatio(views: number, peerViews: number[], minPeers = 5): number | null {
  if (peerViews.length < minPeers) return null;
  const m = median(peerViews);
  if (!m) return null;
  return views / m;
}

export interface StatReading { views: number | null; taken_at: string }

export function viewsPerHour(earlier: StatReading, later: StatReading): number | null {
  if (earlier.views == null || later.views == null) return null;
  const hours = (Date.parse(later.taken_at) - Date.parse(earlier.taken_at)) / 3_600_000;
  if (!(hours > 0)) return null;
  return (later.views - earlier.views) / hours;
}

/**
 * A count from the database or an API as a plain number: numbers, digit strings ("6283456789", how bigint columns
 * can arrive) and bigints. Null for anything that isn't a non-negative count.
 */
export function toCount(v: unknown): number | null {
  if (typeof v === 'bigint') return v >= 0n ? Number(v) : null;
  if (typeof v === 'string') { const t = v.trim(); return /^\d+$/.test(t) ? Number(t) : null; }
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  return null;
}

const UNITS: [number, string][] = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];

/** Short count for cards: 999, 12.3K, 32.5M, 6.28B (three significant digits, so 6.28B and 1.98B read right). */
export function formatCount(v: unknown): string {
  const n = toCount(v);
  if (n == null) return '—';
  if (n < 1000) return String(n);
  for (let i = 0; i < UNITS.length; i++) {
    const [size, unit] = UNITS[i]!;
    if (n < size) continue;
    const x = n / size;
    const digits = x >= 100 ? 0 : x >= 10 ? 1 : 2;
    const shown = Number(x.toFixed(digits));
    // 999.95K rounds up to 1000K: show it as 1M instead
    if (shown >= 1000 && i > 0) return `${Number((n / UNITS[i - 1]![0]).toFixed(2))}${UNITS[i - 1]![1]}`;
    return `${shown}${unit}`;
  }
  return String(n);
}
