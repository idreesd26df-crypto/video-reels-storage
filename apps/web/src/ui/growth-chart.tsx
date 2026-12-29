import { useState } from 'react';
import { formatCount } from '../lib/model';

const W = 600, H = 150, TOP = 12, BOTTOM = 10;
const nice = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** One number over time: a line, its first and last values, the value under the pointer, and the same as a table. */
export function GrowthChart({ label, points }: { label: string; points: { day: string; value: number }[] }) {
  const [at, setAt] = useState<number | null>(null);
  if (points.length < 2) return null;
  const t = points.map((p) => Date.parse(p.day)), v = points.map((p) => p.value);
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const x = (i: number) => ((t[i]! - t[0]!) / (t[t.length - 1]! - t[0]!)) * W;
  const y = (i: number) => (hi === lo ? H / 2 : TOP + (1 - (v[i]! - lo) / span) * (H - TOP - BOTTOM));
  const last = points.length - 1, i = at ?? last;
  function move(clientX: number, box: DOMRect) {
    const px = ((clientX - box.left) / box.width) * W;
    let best = 0; for (let k = 1; k <= last; k++) if (Math.abs(x(k) - px) < Math.abs(x(best) - px)) best = k;
    setAt(best);
  }
  return (
    <figure className="growth">
      <figcaption className="row-between"><strong className="small">{label}</strong>
        <span className="small tabular" aria-live="polite">{nice(points[i]!.day)}: <strong>{points[i]!.value.toLocaleString()}</strong></span></figcaption>
      <div className="growth-plot" tabIndex={0} role="img" aria-label={`${label}: from ${v[0]!.toLocaleString()} on ${nice(points[0]!.day)} to ${v[last]!.toLocaleString()} on ${nice(points[last]!.day)}. Arrow keys read each day.`}
        onPointerMove={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerDown={(e) => move(e.clientX, e.currentTarget.getBoundingClientRect())} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d) { e.preventDefault(); setAt(Math.min(last, Math.max(0, i + d))); } }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <line className="growth-base" x1="0" x2={W} y1={H - 1} y2={H - 1} />
          {at != null && <line className="growth-cross" x1={x(i)} x2={x(i)} y1="0" y2={H} />}
          <polyline className="growth-line" points={points.map((_, k) => `${x(k)},${y(k)}`).join(' ')} />
        </svg>
        <span className="growth-dot" style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(i) / H) * 100}%` }} />
      </div>
      <div className="row-between small faint tabular"><span>{nice(points[0]!.day)} · {formatCount(v[0])}</span><span>{nice(points[last]!.day)} · {formatCount(v[last])}</span></div>
      <details className="small"><summary>Show as a table</summary>
        <div className="growth-table"><table className="table"><thead><tr><th>Day</th><th className="num">{label}</th></tr></thead>
          <tbody>{[...points].reverse().map((p) => <tr key={p.day}><td>{nice(p.day)}</td><td className="num tabular">{p.value.toLocaleString()}</td></tr>)}</tbody></table></div></details>
    </figure>
  );
}
