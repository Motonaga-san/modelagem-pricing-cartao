"use client";

import type { ReactNode } from "react";

export function Card({
  title,
  subtitle,
  right,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={`card ${className}`} id={id}>
      {(title || right) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
  hint,
}: {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  display?: string;
  hint?: ReactNode;
}) {
  return (
    <label className="slider">
      <span className="slider-top">
        <span className="slider-label">{label}</span>
        <b>{display ?? value}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <span className="muted tiny">{hint}</span>}
    </label>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  suffix,
  hint,
}: {
  label: ReactNode;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: ReactNode;
}) {
  return (
    <label className="numfield">
      <span className="slider-label">{label}</span>
      <span className="numfield-row">
        <input
          type="number"
          value={Number.isFinite(value) ? value : 0}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {suffix && <em>{suffix}</em>}
      </span>
      {hint && <span className="muted tiny">{hint}</span>}
    </label>
  );
}

export function Badge({
  children,
  tone = "accent",
}: {
  children: ReactNode;
  tone?: "accent" | "warn" | "mut" | "neg" | "pos";
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Delta({
  value,
  format,
  invert = false,
}: {
  value: number;
  format: (v: number) => string;
  invert?: boolean;
}) {
  const good = invert ? value < 0 : value > 0;
  const bad = invert ? value > 0 : value < 0;
  const cls = good ? "pos" : bad ? "neg" : "mut";
  return (
    <i className={`delta ${cls}`}>
      {value > 0 ? "▲" : value < 0 ? "▼" : "•"} {format(value)}
    </i>
  );
}

export function Stat({
  label,
  value,
  foot,
  accent,
}: {
  label: ReactNode;
  value: ReactNode;
  foot?: ReactNode;
  accent?: boolean;
}) {
  return (
    <div className={`stat ${accent ? "stat-accent" : ""}`}>
      <span className="muted small">{label}</span>
      <b className="stat-value">{value}</b>
      {foot && <span className="small">{foot}</span>}
    </div>
  );
}
