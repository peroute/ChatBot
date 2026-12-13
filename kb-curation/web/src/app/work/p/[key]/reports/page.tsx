"use client";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { day, STATUS_DOT } from "@/lib/work";
import { Loading } from "@/components/ui";
import { ProjectFrame, useProject } from "@/components/work/project";

type Reports = {
  burndown?: { sprint: string; unit: string; total: number; days: { day: string; remaining: number | null }[] };
  velocity: { sprint: string; committed: number; done: number; issues_done: number }[];
  flow: { day: string; created: number; resolved: number }[];
  workload: { assignee: string; todo: number; doing: number; review: number; blocked: number }[];
};

const W = 560, H = 220, PAD = { l: 34, r: 12, t: 12, b: 26 };
const BLUE = "#2563eb", GREEN = "#059669", GRAY = "#a3a3a3";

function Frame({ title, legend, children }: { title: string; legend?: [string, string, boolean?][]; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line p-4">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        <div className="ml-auto flex gap-3">
          {legend?.map(([l, c, dashed]) => <span key={l} className="flex items-center gap-1.5 text-[12px] text-muted"><svg width="16" height="6"><line x1="0" y1="3" x2="16" y2="3" stroke={c} strokeWidth="2" strokeDasharray={dashed ? "3 3" : undefined} /></svg>{l}</span>)}
        </div>
      </div>
      {children}
    </section>
  );
}

function Axis({ max, ticks = 4 }: { max: number; ticks?: number }) {
  const ih = H - PAD.t - PAD.b;
  return (
    <g>
      {Array.from({ length: ticks + 1 }, (_, i) => {
        const v = (max / ticks) * i, y = PAD.t + ih - (v / max) * ih;
        return <g key={i}><line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} stroke="#f0f0f0" /><text x={PAD.l - 6} y={y + 3} fontSize="10" textAnchor="end" fill="#8a8a8a">{Math.round(v * 10) / 10}</text></g>;
      })}
    </g>
  );
}

function Lines({ series, labels, max }: { series: { name: string; color: string; dashed?: boolean; values: (number | null)[] }[]; labels: string[]; max: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, n = labels.length;
  const x = (i: number) => PAD.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => PAD.t + ih - (v / Math.max(1, max)) * ih;
  const every = Math.ceil(n / 8);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setHover(null)}>
        <Axis max={Math.max(1, max)} />
        {labels.map((l, i) => i % every === 0 && <text key={l} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" fill="#8a8a8a">{day(l)}</text>)}
        {series.map((s) => {
          const pts = s.values.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(" ");
          return (
            <g key={s.name}>
              <polyline points={pts} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "4 4" : undefined} strokeLinejoin="round" />
              {!s.dashed && n <= 31 && s.values.map((v, i) => (v == null ? null : <circle key={i} cx={x(i)} cy={y(v)} r="2.5" fill={s.color} />))}
            </g>
          );
        })}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="#d4d4d4" />}
        {hover != null && series.map((s) => s.values[hover] != null && <circle key={s.name} cx={x(hover)} cy={y(s.values[hover]!)} r="4" fill={s.color} stroke="white" strokeWidth="2" />)}
        {labels.map((l, i) => <rect key={l} x={x(i) - iw / Math.max(1, n) / 2} y={PAD.t} width={iw / Math.max(1, n)} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />)}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute top-2 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[12px] shadow-md" style={{ left: `${(x(hover) / W) * 100}%`, transform: "translateX(-50%)" }}>
          <p className="font-medium">{day(labels[hover])}</p>
          {series.map((s) => <p key={s.name} className="tabular-nums"><span className="mr-1 inline-block size-2 rounded-full" style={{ background: s.color }} />{s.name}: {s.values[hover] ?? "—"}</p>)}
        </div>
      )}
    </div>
  );
}

export default function ReportsPage() {
  const { data: p, error } = useProject();
  const r = useApi<Reports>(p ? `/api/work/projects/${p.id}/reports` : null);
  const d = r.data;
  return (
    <ProjectFrame p={p} error={error}>
      {!d ? <Loading /> : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Frame title={d.burndown ? `Burndown · ${d.burndown.sprint}` : "Burndown"} legend={d.burndown ? [["Remaining", BLUE], ["Ideal", GRAY, true]] : undefined}>
            {d.burndown ? (
              <Lines labels={d.burndown.days.map((x) => x.day)} max={d.burndown.total}
                series={[{ name: `Remaining ${d.burndown.unit}`, color: BLUE, values: d.burndown.days.map((x) => x.remaining) },
                  { name: "Ideal", color: GRAY, dashed: true, values: d.burndown.days.map((_, i, a) => Math.round((d.burndown!.total * (1 - i / Math.max(1, a.length - 1))) * 10) / 10) }]} />
            ) : <p className="py-10 text-center text-sm text-muted">Start a sprint to see its burndown.</p>}
          </Frame>

          <Frame title="Velocity" legend={d.velocity.length ? [["Committed", GRAY], ["Done", GREEN]] : undefined}>
            {d.velocity.length ? (() => {
              const max = Math.max(1, ...d.velocity.flatMap((v) => [v.committed, v.done]));
              const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, band = iw / d.velocity.length, bw = Math.min(28, band / 3);
              return (
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
                  <Axis max={max} />
                  {d.velocity.map((v, i) => {
                    const cx = PAD.l + band * i + band / 2;
                    const bar = (val: number, off: number, c: string, label: string) => {
                      const h = (val / max) * ih;
                      return <g key={label}><rect x={cx + off} y={PAD.t + ih - h} width={bw} height={Math.max(0, h)} rx="3" fill={c}><title>{`${v.sprint} ${label}: ${val}`}</title></rect>
                        <text x={cx + off + bw / 2} y={PAD.t + ih - h - 4} fontSize="10" textAnchor="middle" fill="#525252">{val}</text></g>;
                    };
                    return <g key={v.sprint}>{bar(v.committed, -bw - 1, GRAY, "committed")}{bar(v.done, 1, GREEN, "done")}
                      <text x={cx} y={H - 8} fontSize="10" textAnchor="middle" fill="#8a8a8a">{v.sprint.replace(/^.* Sprint /, "Sprint ")}</text></g>;
                  })}
                </svg>
              );
            })() : <p className="py-10 text-center text-sm text-muted">Velocity shows after the first sprint is completed.</p>}
          </Frame>

          <Frame title="Created vs resolved, last 30 days" legend={[["Created", BLUE], ["Resolved", GREEN]]}>
            <Lines labels={d.flow.map((x) => x.day)} max={Math.max(1, ...d.flow.flatMap((x) => [x.created, x.resolved]))}
              series={[{ name: "Created", color: BLUE, values: d.flow.map((x) => x.created) }, { name: "Resolved", color: GREEN, values: d.flow.map((x) => x.resolved) }]} />
          </Frame>

          <Frame title="Open work by person">
            {d.workload.length ? (
              <div className="space-y-2.5 py-1">
                {(() => {
                  const max = Math.max(1, ...d.workload.map((w) => w.todo + w.doing + w.review + w.blocked));
                  return d.workload.sort((a, b) => b.todo + b.doing + b.review + b.blocked - (a.todo + a.doing + a.review + a.blocked)).map((w) => {
                    const tot = w.todo + w.doing + w.review + w.blocked;
                    return (
                      <div key={w.assignee} className="flex items-center gap-3 text-[12px]">
                        <span className="w-28 truncate font-medium">{w.assignee}</span>
                        <div className="flex h-4 flex-1 overflow-hidden rounded" style={{ maxWidth: `${(tot / max) * 100}%` }}>
                          {(["doing", "review", "blocked", "todo"] as const).map((s) => w[s] ? <div key={s} title={`${s}: ${w[s]}`} className="border-r-2 border-white last:border-r-0" style={{ width: `${(w[s] / tot) * 100}%`, background: STATUS_DOT[s] }} /> : null)}
                        </div>
                        <span className="w-6 text-right tabular-nums text-muted">{tot}</span>
                      </div>
                    );
                  });
                })()}
                <p className="flex gap-3 pt-1 text-[11px] text-muted">{(["doing", "review", "blocked", "todo"] as const).map((s) => <span key={s} className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: STATUS_DOT[s] }} />{s === "todo" ? "To do" : s === "doing" ? "In progress" : s === "review" ? "In review" : "Blocked"}</span>)}</p>
              </div>
            ) : <p className="py-10 text-center text-sm text-muted">Nothing open.</p>}
          </Frame>
        </div>
      )}
    </ProjectFrame>
  );
}
