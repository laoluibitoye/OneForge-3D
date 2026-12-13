'use client';

import { useEffect, useRef, useState } from 'react';
import { fmtDate, fmtShort, type NumKey, type Week } from '@/lib/ofg';
import s from './Ofg.module.css';

export type Series = { key: NumKey; label: string; color: string };

type Props = {
  /** What the chart shows, for screen readers. */
  title: string;
  rows: Week[];
  series: Series[];
  /** stack: one column per Sunday, segments on top of each other. group: side-by-side columns. */
  mode: 'stack' | 'group';
  line?: (number | null)[];
  lineLabel?: string;
  fmt: (v: number | null) => string;
  tickFmt?: (v: number | null) => string;
  refY?: number;
  refLabel?: string;
};

const H = 250;
const M = { t: 16, r: 10, b: 30, l: 54 };
const GAP = 2; // surface gap between touching marks
const BAR_MAX = 24;

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

/** A column with a 4px rounded data-end and a square foot on the baseline. */
function column(x: number, y: number, w: number, h: number, round: boolean) {
  if (h <= 0 || w <= 0) return '';
  const r = round ? Math.min(4, h, w / 2) : 0;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function BarChart({ title, rows, series, mode, line, lineLabel, fmt, tickFmt, refY, refLabel }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(560);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = rows.length;
  const val = (r: Week, k: NumKey) => r[k];
  const heights = rows.map((r) =>
    mode === 'stack' ? series.reduce((a, se) => a + (val(r, se.key) ?? 0), 0) : Math.max(0, ...series.map((se) => val(r, se.key) ?? 0)),
  );
  const maxV = Math.max(1, ...heights, ...(line ?? []).filter((v): v is number => v != null), refY ?? 0);
  const step = niceStep(maxV / 4);
  const top = Math.ceil(maxV / step) * step;
  const y = (v: number) => M.t + (H - M.t - M.b) * (1 - v / top);
  const band = (W - M.l - M.r) / Math.max(n, 1);
  const cx = (k: number) => M.l + band * k + band / 2;
  const labelEvery = Math.ceil(n / Math.max(1, Math.floor((W - M.l - M.r) / 52)));
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);

  const groupW = Math.min(BAR_MAX * series.length, band * 0.72);
  const stackW = Math.min(BAR_MAX, band * 0.6);

  let path = '';
  if (line) {
    let on = false;
    line.forEach((v, k) => {
      if (v == null) {
        on = false;
        return;
      }
      path += `${on ? 'L' : 'M'}${cx(k).toFixed(1)} ${y(v).toFixed(1)}`;
      on = true;
    });
  }
  const lastLine = line ? [...line.keys()].reverse().find((k) => line[k] != null) : undefined;
  const lastK = n - 1;

  return (
    <div className={s.chartWrap}>
      <div ref={host} className={s.chart} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${title}, last ${n} Sundays. The All Sundays tab has the numbers as a table.`}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className={s.grid} />
              <text x={M.l - 8} y={y(v) + 4} textAnchor="end" className={s.axis}>
                {(tickFmt ?? fmt)(v)}
              </text>
            </g>
          ))}

          {refY != null && refY < top && (
            <g>
              <line x1={M.l} x2={W - M.r} y1={y(refY)} y2={y(refY)} className={s.refLine} />
              <text x={M.l + 6} y={y(refY) - 6} textAnchor="start" className={s.refText}>
                {refLabel}
              </text>
            </g>
          )}

          {rows.map((r, k) => {
            const x0 = cx(k);
            const marks: React.ReactNode[] = [];
            if (mode === 'stack') {
              const present = series.filter((se) => (val(r, se.key) ?? 0) > 0);
              let acc = 0;
              present.forEach((se, si) => {
                const v = val(r, se.key)!;
                const yTop = y(acc + v);
                const yBot = y(acc) - (si > 0 ? GAP : 0);
                marks.push(
                  <path key={se.key} d={column(x0 - stackW / 2, yTop, stackW, yBot - yTop, si === present.length - 1)} fill={se.color} />,
                );
                acc += v;
              });
            } else {
              const bw = (groupW - GAP * (series.length - 1)) / series.length;
              series.forEach((se, gi) => {
                const v = val(r, se.key);
                if (v == null) return;
                const x = x0 - groupW / 2 + gi * (bw + GAP);
                marks.push(<path key={se.key} d={column(x, y(v), bw, y(0) - y(v), true)} fill={se.color} />);
              });
            }
            return (
              <g key={r.date} opacity={hover == null || hover === k ? 1 : 0.55}>
                {marks}
                {(k % labelEvery === 0 || k === lastK) && (
                  <text x={x0} y={H - M.b + 18} textAnchor="middle" className={`${s.axis} ${k === lastK ? s.axisNow : ''}`}>
                    {fmtShort(r.date)}
                    {r.kind === 'thanksgiving' ? ' T' : ''}
                  </text>
                )}
              </g>
            );
          })}

          {mode === 'stack' && n > 0 && heights[lastK] > 0 && (
            <text x={cx(lastK)} y={y(heights[lastK]) - 7} textAnchor="middle" className={s.capLabel}>
              {fmt(heights[lastK])}
            </text>
          )}

          {path && <path d={path} className={s.avgLine} />}
          {line && lastLine != null && <circle cx={cx(lastLine)} cy={y(line[lastLine]!)} r={4} className={s.avgDot} />}

          {rows.map((r, k) => (
            <rect
              key={r.date}
              x={M.l + band * k}
              y={M.t}
              width={band}
              height={H - M.t - M.b}
              fill="transparent"
              onPointerEnter={() => setHover(k)}
              onPointerDown={() => setHover(k)}
            />
          ))}
        </svg>

        {hover != null && rows[hover] && (
          <div className={s.tip} style={{ left: `${Math.min(Math.max(0, (cx(hover) / W) * 100), 100)}%` }}>
            <div className={s.tipHead}>
              {fmtDate(rows[hover].date)}
              {rows[hover].kind === 'thanksgiving' ? ' · Thanksgiving' : rows[hover].kind === 'special' ? ' · Special' : ''}
            </div>
            {series.map((se) => (
              <div key={se.key} className={s.tipRow}>
                <i className={s.swatch} style={{ background: se.color }} />
                {se.label}: <b>{fmt(val(rows[hover], se.key))}</b>
              </div>
            ))}
            {mode === 'stack' && series.length > 1 && (
              <div className={s.tipRow}>
                Total: <b>{fmt(heights[hover] || null)}</b>
              </div>
            )}
            {line && line[hover] != null && (
              <div className={s.tipRow}>
                <i className={`${s.swatch} ${s.swatchLine}`} />
                {lineLabel}: <b>{fmt(line[hover])}</b>
              </div>
            )}
          </div>
        )}
      </div>

      <div className={s.legend}>
        {series.length > 1 &&
          series.map((se) => (
            <span key={se.key}>
              <i className={s.swatch} style={{ background: se.color }} />
              {se.label}
            </span>
          ))}
        {line && (
          <span>
            <i className={`${s.swatch} ${s.swatchLine}`} />
            {lineLabel}
          </span>
        )}
      </div>
    </div>
  );
}
