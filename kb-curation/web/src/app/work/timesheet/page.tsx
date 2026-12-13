"use client";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { minutes } from "@/lib/work";
import { Button, Loading } from "@/components/ui";

type Sheet = { from: string; days: string[]; rows: { issue_id: number; key: string; title: string; days: Record<string, number>; total: number; entries: { id: number; day: string; minutes: number; note: string }[] }[]; total: number };

const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function Timesheet() {
  const [week, setWeek] = useState(() => iso(new Date()));
  const sheet = useApi<Sheet>(`/api/work/timesheet?week=${week}`);
  const shift = (n: number) => { const d = new Date(`${week}T12:00:00`); d.setDate(d.getDate() + n * 7); setWeek(iso(d)); };
  const d = sheet.data;
  const today = iso(new Date());
  return (
    <div className="mx-auto max-w-6xl px-7 py-6">
      <div className="flex items-center gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Timesheet</h1>
          <p className="mt-0.5 text-[13px] text-muted">Time you logged on issues. Log it on an issue, or tell Claude &ldquo;log 2h on KBC-4&rdquo;.</p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
          <span className="w-44 text-center text-[13px] font-medium">{d ? `${new Date(`${d.from}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${new Date(`${d.days[6]}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : ""}</span>
          <Button size="sm" variant="ghost" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
          <Button size="sm" onClick={() => setWeek(iso(new Date()))}>This week</Button>
        </div>
      </div>
      {!d ? <Loading /> : (
        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-subtle text-[11px] uppercase tracking-wider text-muted">
                <th className="px-4 py-2 text-left font-semibold">Issue</th>
                {d.days.map((x) => <th key={x} className={cn("w-[72px] px-2 py-2 text-right font-semibold", x === today && "text-brand")}>{new Date(`${x}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</th>)}
                <th className="w-[80px] px-4 py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.issue_id} className="border-b border-line last:border-b-0 hover:bg-subtle">
                  <td className="max-w-0 truncate px-4 py-2.5"><Link href={`/work/i/${r.key}`} className="hover:underline"><span className="text-muted">{r.key}</span> {r.title}</Link></td>
                  {d.days.map((x) => <td key={x} title={r.entries.filter((e) => e.day === x).map((e) => e.note).filter(Boolean).join("; ")} className="px-2 py-2.5 text-right tabular-nums">{r.days[x] ? minutes(r.days[x]) : <span className="text-neutral-300">·</span>}</td>)}
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{minutes(r.total)}</td>
                </tr>
              ))}
              {!d.rows.length && <tr><td colSpan={9} className="px-4 py-10 text-center text-muted">No time logged this week.</td></tr>}
            </tbody>
            {!!d.rows.length && (
              <tfoot>
                <tr className="border-t border-line bg-subtle font-semibold">
                  <td className="px-4 py-2">Total</td>
                  {d.days.map((x) => <td key={x} className="px-2 py-2 text-right tabular-nums">{minutes(d.rows.reduce((a, r) => a + (r.days[x] ?? 0), 0))}</td>)}
                  <td className="px-4 py-2 text-right tabular-nums">{minutes(d.total)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
