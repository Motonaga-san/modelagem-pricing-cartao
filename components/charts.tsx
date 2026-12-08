"use client";

import type { ReactNode } from "react";

type LineSeries = {
  label: string;
  color: string;
  values: number[];
  axis?: "left" | "right";
  dashed?: boolean;
};

type LineChartProps = {
  x: number[];
  series: LineSeries[];
  height?: number;
  leftFormat?: (n: number) => string;
  rightFormat?: (n: number) => string;
  xFormat?: (n: number) => string;
  ariaLabel?: string;
};

function domain(vals: number[]): [number, number] {
  if (!vals.length) return [0, 1];
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.1 || 1;
    lo -= pad;
    hi += pad;
  }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

export function LineChart({
  x,
  series,
  height = 240,
  leftFormat,
  rightFormat,
  xFormat,
  ariaLabel,
}: LineChartProps) {
  const W = 640;
  const H = height;
  const m = { top: 14, right: series.some((s) => s.axis === "right") ? 56 : 18, bottom: 26, left: 64 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom;

  const leftVals = series.filter((s) => s.axis !== "right").flatMap((s) => s.values);
  const rightVals = series.filter((s) => s.axis === "right").flatMap((s) => s.values);
  const [l0, l1] = domain(leftVals);
  const [r0, r1] = domain(rightVals.length ? rightVals : [0, 1]);
  const x0 = x[0];
  const x1 = x[x.length - 1];
  const sx = (v: number) => (x1 === x0 ? m.left + plotW / 2 : m.left + ((v - x0) / (x1 - x0)) * plotW);
  const syL = (v: number) => m.top + (1 - (v - l0) / (l1 - l0)) * plotH;
  const syR = (v: number) => m.top + (1 - (v - r0) / (r1 - r0)) * plotH;

  const gridVals = [0, 0.25, 0.5, 0.75, 1];
  const fmtL = leftFormat ?? ((n) => `${Math.round(n)}`);
  const fmtR = rightFormat ?? ((n) => `${Math.round(n)}`);
  const fmtX = xFormat ?? ((n) => `${n}`);

  return (
    <figure className="chart" aria-label={ariaLabel}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" preserveAspectRatio="xMidYMid meet">
        {gridVals.map((g, i) => {
          const y = m.top + g * plotH;
          const val = l1 - g * (l1 - l0);
          return (
            <g key={i}>
              <line x1={m.left} x2={W - m.right} y1={y} y2={y} className="gridline" />
              <text x={m.left - 8} y={y + 3} textAnchor="end" className="axis">
                {fmtL(val)}
              </text>
            </g>
          );
        })}
        {series.some((s) => s.axis === "right") &&
          gridVals.map((g, i) => {
            const y = m.top + g * plotH;
            const val = r1 - g * (r1 - r0);
            return (
              <text key={`r${i}`} x={W - m.right + 8} y={y + 3} textAnchor="start" className="axis">
                {fmtR(val)}
              </text>
            );
          })}
        {x.map((xv, i) => (
          <text key={`x${i}`} x={sx(xv)} y={H - 6} textAnchor="middle" className="axis">
            {fmtX(xv)}
          </text>
        ))}
        {series.map((s) => {
          const sy = s.axis === "right" ? syR : syL;
          const pts = s.values.map((v, i) => `${sx(x[i])},${sy(v)}`).join(" ");
          return (
            <g key={s.label}>
              <polyline
                points={pts}
                fill="none"
                stroke={s.color}
                strokeWidth={2.4}
                strokeDasharray={s.dashed ? "6 4" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {s.values.map((v, i) => (
                <circle key={i} cx={sx(x[i])} cy={sy(v)} r={2.6} fill={s.color}>
                  <title>{`${s.label} · x=${fmtX(x[i])} · ${s.axis === "right" ? fmtR(v) : fmtL(v)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption className="legend">
        {series.map((s) => (
          <span key={s.label}>
            <i style={{ background: s.color }} /> {s.label}
            {s.axis === "right" ? <em> (eixo direito)</em> : null}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

type BarItem = { label: string; value: number; highlight?: boolean; sub?: string };

export function BarChart({
  items,
  valueFormat,
  height = 260,
  ariaLabel,
}: {
  items: BarItem[];
  valueFormat?: (n: number) => string;
  height?: number;
  ariaLabel?: string;
}) {
  const W = 640;
  const H = height;
  const m = { top: 20, right: 12, bottom: 52, left: 64 };
  const plotW = W - m.left - m.right;
  const plotH = H - m.top - m.bottom;
  const rawMax = Math.max(...items.map((i) => i.value), 0);
  const rawMin = Math.min(...items.map((i) => i.value), 0);
  const hi = rawMax === rawMin ? rawMax + 1 : rawMax;
  const lo = rawMax === rawMin ? rawMax - 1 : rawMin;
  const sy = (v: number) => m.top + (1 - (v - lo) / (hi - lo)) * plotH;
  const baseY = sy(0);
  const fmt = valueFormat ?? ((n) => `${Math.round(n)}`);
  const slot = plotW / Math.max(items.length, 1);
  const bw = Math.min(slot * 0.62, 64);

  return (
    <figure className="chart" aria-label={ariaLabel}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" preserveAspectRatio="xMidYMid meet">
        {[0, 0.5, 1].map((g, i) => {
          const y = m.top + g * plotH;
          return (
            <g key={i}>
              <line x1={m.left} x2={W - m.right} y1={y} y2={y} className="gridline" />
              <text x={m.left - 8} y={y + 3} textAnchor="end" className="axis">
                {fmt(hi - g * (hi - lo))}
              </text>
            </g>
          );
        })}
        {items.map((it, i) => {
          const top = Math.min(sy(it.value), baseY);
          const h = Math.abs(sy(it.value) - baseY);
          const x = m.left + slot * i + (slot - bw) / 2;
          const positive = it.value >= 0;
          return (
            <g key={it.label}>
              <rect
                x={x}
                y={top}
                width={bw}
                height={Math.max(h, 1)}
                rx={4}
                className={it.highlight ? "bar hl" : "bar"}
              >
                <title>{`${it.label}: ${fmt(it.value)}`}</title>
              </rect>
              <text
                x={x + bw / 2}
                y={positive ? top - 6 : top + h + 12}
                textAnchor="middle"
                className="barlabel"
              >
                {fmt(it.value)}
              </text>
              <text x={x + bw / 2} y={H - 30} textAnchor="middle" className="axis">
                {it.label}
              </text>
              {it.sub ? (
                <text x={x + bw / 2} y={H - 16} textAnchor="middle" className="axis sub">
                  {it.sub}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export function Sparkline({ values, color }: { values: number[]; color: string }): ReactNode {
  const W = 120;
  const H = 28;
  const [lo, hi] = domain(values);
  const pts = values
    .map((v, i) => `${(i / Math.max(values.length - 1, 1)) * W},${H - ((v - lo) / (hi - lo)) * H}`)
    .join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
    </svg>
  );
}
