"use client";
import { Clock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { minutes, STATUS_LABEL, type Issue, type StatusId } from "@/lib/work";
import { Loading } from "@/components/ui";
import { IssueDrawer, IssueRow } from "@/components/work/bits";
import { useWork } from "@/components/work/shell";

type My = { issues: Issue[]; reported: Issue[]; week: { from: string; days: Record<string, number>; total: number } };
const GROUPS: StatusId[] = ["doing", "review", "blocked", "todo", "done"];

export default function MyWork() {
  const { refreshKey, meta } = useWork();
  const my = useApi<My>(`/api/work/my?r=${refreshKey}`);
  const [open, setOpen] = useState<string | null>(null);
  const d = my.data;
  return (
    <div className="mx-auto max-w-6xl px-7 py-6">
      <h1 className="text-xl font-semibold tracking-tight">My work</h1>
      <p className="mt-0.5 text-[13px] text-muted">Everything assigned to you across your projects{meta ? `, ${meta.me.name}` : ""}. Claude sees the same list when you ask &ldquo;what am I working on?&rdquo;.</p>
      {!d ? <Loading /> : (
        <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_280px]">
          <div className="space-y-5">
            {GROUPS.map((g) => {
              const list = d.issues.filter((i) => (g === "done" ? i.category === "done" : i.status === g));
              if (!list.length) return null;
              return (
                <section key={g}>
                  <h2 className="mb-1.5 text-[13px] font-semibold">{g === "done" ? "Done this week" : STATUS_LABEL[g]} <span className="font-normal text-muted">{list.length}</span></h2>
                  <div className="overflow-hidden rounded-xl border border-line">{list.map((i) => <IssueRow key={i.id} it={i} onOpen={() => setOpen(i.key)} />)}</div>
                </section>
              );
            })}
            {!d.issues.length && (
              <div className="rounded-2xl border border-dashed border-neutral-300 px-6 py-12 text-center text-sm text-muted">
                Nothing assigned to you. Pick something up from a <Link href="/work/projects" className="text-brand hover:underline">project</Link>, or press C to create an issue.
              </div>
            )}
            {!!d.reported.length && (
              <section>
                <h2 className="mb-1.5 text-[13px] font-semibold">You asked others for <span className="font-normal text-muted">{d.reported.length}</span></h2>
                <div className="overflow-hidden rounded-xl border border-line">{d.reported.map((i) => <IssueRow key={i.id} it={i} onOpen={() => setOpen(i.key)} />)}</div>
              </section>
            )}
          </div>
          <aside className="h-fit rounded-xl border border-line p-4">
            <h2 className="flex items-center gap-1.5 text-[13px] font-semibold"><Clock className="size-4" /> Time this week</h2>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{minutes(d.week.total)}</p>
            <div className="mt-3 flex h-20 items-end gap-1.5">
              {Array.from({ length: 7 }, (_, i) => {
                const dt = new Date(`${d.week.from}T12:00:00`); dt.setDate(dt.getDate() + i);
                const k = dt.toISOString().slice(0, 10), m = d.week.days[k] ?? 0;
                const max = Math.max(60, ...Object.values(d.week.days));
                return (
                  <div key={k} className="flex flex-1 flex-col items-center gap-1" title={`${dt.toLocaleDateString(undefined, { weekday: "long" })}: ${minutes(m)}`}>
                    <div className="w-full rounded-t bg-blue-600" style={{ height: `${(m / max) * 64}px`, minHeight: m ? 3 : 0 }} />
                    <span className="text-[10px] text-muted">{dt.toLocaleDateString(undefined, { weekday: "narrow" })}</span>
                  </div>
                );
              })}
            </div>
            <Link href="/work/timesheet" className="mt-3 inline-block text-[13px] text-brand hover:underline">Open timesheet</Link>
          </aside>
        </div>
      )}
      {open && <IssueDrawer issueKey={open} onClose={() => setOpen(null)} onChanged={my.reload} />}
    </div>
  );
}
