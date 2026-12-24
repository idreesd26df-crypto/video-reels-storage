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
