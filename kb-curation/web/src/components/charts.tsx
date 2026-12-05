"use client";
/* Charts for the Insights page, drawn in SVG/HTML (no chart library).
   Colors are the validated categorical slots, tied to an entity and the same wherever it appears:
   Published = blue, In review = orange, Draft / sent back = aqua, Pending retirement = yellow, Retired = magenta.
   Each has a step for the light surface and one for the dark band (checked against each surface for color-blind
   separation and contrast). Ordered buckets use one blue ramp, light to dark. Text never takes a series color, and
   every chart carries its numbers in a legend, at the bar tip or in a table view. */
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SERIES = { blue: "#257de0", orange: "#f47230", aqua: "#00b894", yellow: "#f2a600", magenta: "#ee7fac" } as const;
export const SERIES_DARK = { blue: "#338ced", aqua: "#00a888", magenta: "#e24d8b" } as const;
export const RAMP = ["#84b9f3", "#338ced", "#1b64be", "#0e3d7e"] as const;       // ordered buckets, youngest to oldest
const TRACK = "#dbe9fb";

export type Part = { key: string; label: string; value: number; color: string };

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const fmt = (n: number) => n.toLocaleString();
const share = (v: number, total: number) => (total ? Math.round((v / total) * 100) : 0);
const niceMax = (v: number) => {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v) ?? 10 * p);
};

export function Legend({ parts, dark }: { parts: Part[]; dark?: boolean }) {
  return (
    <div className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs", dark ? "text-neutral-400" : "text-neutral-600")}>
      {parts.map((p) => (
        <span key={p.key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: p.color }} />
          {p.label}<span className={cn("tabular-nums", dark ? "text-white" : "text-ink")}>{fmt(p.value)}</span>
        </span>
      ))}
    </div>
  );
}

/** Stacked weekly columns with a hover tooltip. `dark` draws it for the dark band. */
export function StackedColumns({ rows, series, xLabel, dark, height = 190 }: {
  rows: { key: string; label: string; values: Record<string, number> }[];
  series: { key: string; label: string; color: string }[];
  xLabel?: (i: number) => boolean; dark?: boolean; height?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const top = 8, bottom = 24, left = 26;
  const grid = dark ? "#2e2e2e" : "#ebebeb", axis = dark ? "#9c9c9c" : "#6b6b6b";
  const plotW = Math.max(0, w - left), plotH = height - top - bottom;
  const totals = rows.map((r) => series.reduce((s, x) => s + (r.values[x.key] ?? 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const band = rows.length ? plotW / rows.length : 0;
  const bw = Math.min(24, band * 0.6);
  const y = (v: number) => top + plotH - (v / max) * plotH;
  return (
    <div ref={ref} className="relative">
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={`Decisions per week: ${rows.map((r, i) => `${r.label} ${totals[i]}`).join(", ")}`}>
          {[0, max / 2, max].map((t) => (
            <g key={t}>
              <line x1={left} x2={w} y1={y(t)} y2={y(t)} stroke={grid} />
              <text x={left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={axis} style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(t)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const x = left + i * band + (band - bw) / 2;
            let acc = 0;
            const segs = series.map((s) => ({ s, v: r.values[s.key] ?? 0 })).filter((x) => x.v > 0);
            return (
              <g key={r.key} opacity={hover !== null && hover !== i ? 0.45 : 1}>
                {segs.map(({ s, v }, j) => {
                  const y0 = y(acc), y1 = y(acc + v);
                  acc += v;
                  const last = j === segs.length - 1;
                  const hgt = Math.max(0, y0 - y1 - (last ? 0 : 2));          // 2px surface gap between segments
                  const r4 = last ? Math.min(4, hgt, bw / 2) : 0;
                  const yt = y1 + (last ? 0 : 2);
                  return <path key={s.key} fill={s.color}
                    d={`M${x},${yt + hgt} V${yt + r4} Q${x},${yt} ${x + r4},${yt} H${x + bw - r4} Q${x + bw},${yt} ${x + bw},${yt + r4} V${yt + hgt} Z`} />;
                })}
                {(xLabel ? xLabel(i) : true) && <text x={x + bw / 2} y={height - 6} textAnchor="middle" fontSize={11} fill={axis}>{r.label}</text>}
                <rect x={left + i * band} y={top} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && rows[hover] && (
        <div className="pointer-events-none absolute z-10 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg"
          style={{ left: Math.min(Math.max(0, left + hover * band + band / 2 - 85), Math.max(0, w - 170)), top: 0, width: 170 }}>
          <p className="mb-1 font-medium text-ink">Week of {rows[hover].label}</p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center gap-1.5 text-neutral-600">
              <span className="size-2 rounded-[2px]" style={{ background: s.color }} />{s.label}
              <span className="ml-auto tabular-nums text-ink">{fmt(rows[hover].values[s.key] ?? 0)}</span>
            </p>
          ))}
          <p className="mt-1 flex border-t border-line pt-1 text-neutral-600">Total<span className="ml-auto tabular-nums text-ink">{fmt(totals[hover])}</span></p>
        </div>
      )}
    </div>
  );
}

/** The article states as a left-to-right pipeline: one stage per state with its count and share. */
export function Pipeline({ stages, hrefFor }: { stages: Part[]; hrefFor?: (key: string) => string }) {
  const total = stages.reduce((s, p) => s + p.value, 0);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {stages.map((p, i) => {
        const body = (
          <>
            <p className="flex items-center gap-1.5 text-xs text-muted"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.label}</p>
            <p className="mt-1.5 text-2xl font-semibold leading-none text-ink">{fmt(p.value)}</p>
            <div className="mt-3 h-1 rounded-full bg-neutral-100" role="meter" aria-valuenow={share(p.value, total)} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.label}: share of all articles`}>
              <div className="h-full rounded-full" style={{ width: `${share(p.value, total)}%`, background: p.color }} />
            </div>
            <p className="mt-1.5 text-[11px] text-muted">{share(p.value, total)}% of all</p>
          </>
        );
        const cls = "relative block h-full rounded-xl border border-line bg-white px-4 py-3.5";
        return (
          <div key={p.key} className="relative h-full">
            {hrefFor ? <Link href={hrefFor(p.key)} className={cn(cls, "transition hover:border-neutral-300 hover:shadow-sm")}>{body}</Link> : <div className={cls}>{body}</div>}
            {i < stages.length - 1 && <span aria-hidden className="absolute -right-[9px] top-1/2 z-10 hidden -translate-y-1/2 text-neutral-300 sm:block">›</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Ordered buckets of one whole (how long things have waited): one blue ramp, light to dark, shares printed inside. */
export function AgeBar({ buckets, label }: { buckets: { label: string; count: number }[]; label: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const total = buckets.reduce((s, b) => s + b.count, 0);
  const shown = buckets.map((b, i) => ({ ...b, i })).filter((b) => b.count > 0);
  const gaps = Math.max(0, shown.length - 1) * 2;
  return (
    <div>
      <div ref={ref} role="img" aria-label={`${label}: ${buckets.map((b) => `${b.label} ${b.count}`).join(", ")}`} className="flex h-7 gap-[2px]">
        {total === 0 ? <div className="h-full w-full rounded bg-neutral-100" /> : shown.map((b) => {
          const pw = ((w - gaps) * b.count) / total, txt = `${share(b.count, total)}%`;
          return (
            <div key={b.label} onMouseEnter={() => setHover(b.i)} onMouseLeave={() => setHover(null)}
              className="flex h-full items-center rounded px-2 text-xs font-medium tabular-nums transition-opacity"
              style={{ width: pw, background: RAMP[b.i], color: b.i === 0 ? "#191919" : "#fff", opacity: hover !== null && hover !== b.i ? 0.55 : 1 }}>
              {pw > txt.length * 7 + 16 && txt}
            </div>
          );
        })}
      </div>
      <ul className="mt-3 space-y-1.5 text-[13px]">
        {buckets.map((b, i) => (
          <li key={b.label} className={cn("flex items-center gap-2", hover !== null && hover !== i && "opacity-50")}>
            <span className="size-2.5 rounded-[3px]" style={{ background: RAMP[i] }} />
            <span className="flex-1 text-neutral-700">{b.label}</span>
            <span className="tabular-nums text-ink">{fmt(b.count)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Several ratios, one per row, each against its own whole: name, bar and figure, bars aligned. */
export function MeterList({ rows }: { rows: { label: string; value: number; total: number; note?: ReactNode; empty?: string }[] }) {
  return (
    <div className="space-y-4">
      {rows.map((r) => {
        const none = r.total === 0;
        return (
          <div key={r.label} title={none ? r.empty : `${r.label}: ${fmt(r.value)} of ${fmt(r.total)}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] text-neutral-700">{r.label}</span>
              <span className="shrink-0 text-[13px] tabular-nums text-muted">
                {none ? (r.empty ?? "—") : <>{fmt(r.value)} of {fmt(r.total)} <b className="ml-1 font-semibold text-ink">{share(r.value, r.total)}%</b></>}
              </span>
            </div>
            <div className="mt-1.5 h-2 rounded-full" style={{ background: none ? "#f0f0f0" : TRACK }} role="meter" aria-label={r.label}
              aria-valuenow={share(r.value, r.total)} aria-valuemin={0} aria-valuemax={100}>
              {!none && <div className="h-full rounded-full" style={{ width: `${share(r.value, r.total)}%`, background: SERIES.blue }} />}
            </div>
            {r.note && <p className="mt-1 text-xs text-muted">{r.note}</p>}
          </div>
        );
      })}
    </div>
  );
}

/** People ranked by a count: initials, name, bar, figure. */
export function Leaderboard({ rows, unit }: { rows: { name: string; count: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="space-y-3" aria-label={`${unit} per person`}>
      {rows.map((r) => (
        <li key={r.name} className="flex items-center gap-3" title={`${r.name}: ${fmt(r.count)} ${unit}`}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[11px] font-semibold text-neutral-600">
            {r.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex justify-between gap-2 text-[13px]"><span className="truncate">{r.name}</span><span className="tabular-nums text-ink">{fmt(r.count)}</span></p>
            <div className="mt-1 h-1.5 rounded-full bg-neutral-100"><div className="h-full rounded-full" style={{ width: `${(r.count / max) * 100}%`, background: SERIES.blue }} /></div>
          </div>
        </li>
      ))}
    </ul>
  );
}
