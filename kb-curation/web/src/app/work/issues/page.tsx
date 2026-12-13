"use client";
import { Search } from "lucide-react";
import { Suspense, useMemo, useState } from "react";
import { useApi } from "@/lib/api";
import { useUrlState } from "@/lib/url-state";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, STATUS_ORDER, TYPE_LABEL, type Issue, selectCls } from "@/lib/work";
import { inputCls, Loading, Pager, paged } from "@/components/ui";
import { IssueDrawer, IssueRow } from "@/components/work/bits";
import { useWork } from "@/components/work/shell";

export default function IssuesPage() {
  return <Suspense fallback={<Loading />}><Navigator /></Suspense>;
}

function Navigator() {
  const { projects, meta, refreshKey } = useWork();
  const [project, setProject] = useUrlState<string>("project", "");
  const [assignee, setAssignee] = useUrlState<string>("assignee", "");
  const [status, setStatus] = useUrlState<string>("status", "open");
  const [type, setType] = useUrlState<string>("type", "");
  const [q, setQ] = useUrlState<string>("q", "");
  const [typed, setTyped] = useState(q);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"updated" | "priority" | "key">("updated");
  const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams(Object.entries({ status, project_id: project, assignee, type, q, r: String(refreshKey) }).filter(([, v]) => v));
  const list = useApi<Issue[]>(`/api/work/issues?${qs}`);
  const rows = useMemo(() => [...(list.data ?? [])].sort((a, b) =>
    sort === "priority" ? b.priority - a.priority : sort === "key" ? a.key.localeCompare(b.key, undefined, { numeric: true }) : b.updated_at.localeCompare(a.updated_at)), [list.data, sort]);
  const pg = paged(rows, page, 50);
  const sel = cn(selectCls, "h-8 w-auto text-[13px]");
  return (
    <div className="mx-auto max-w-6xl px-7 py-6">
      <h1 className="text-xl font-semibold tracking-tight">Issues</h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <form onSubmit={(e) => { e.preventDefault(); setQ(typed); setPage(1); }} className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
          <input className={cn(inputCls, "h-8 w-60 pl-8 text-[13px]")} placeholder="Words or a key like KBC-12" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={() => setQ(typed)} />
        </form>
        <select className={sel} value={project} onChange={(e) => { setProject(e.target.value); setPage(1); }}>
          <option value="">All projects</option>{(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className={sel} value={assignee} onChange={(e) => { setAssignee(e.target.value); setPage(1); }}>
          <option value="">Anyone</option><option value="me">Me</option><option value="none">Unassigned</option>
          {(meta?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className={sel} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="open">Open</option><option value="done">Done</option><option value="any">Any status</option>
          {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select className={sel} value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
          <option value="">All types</option>{(meta?.types ?? []).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        <select className={cn(sel, "ml-auto")} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="updated">Recently updated</option><option value="priority">Priority</option><option value="key">Key</option>
        </select>
      </div>
      <div className="mt-4">
        {!list.data ? <Loading /> : !rows.length ? <p className="rounded-xl border border-dashed border-neutral-300 px-6 py-12 text-center text-sm text-muted">No issues match.</p> : (
          <>
            <div className="overflow-hidden rounded-xl border border-line">{pg.rows.map((i) => <IssueRow key={i.id} it={i} onOpen={() => setOpen(i.key)} />)}</div>
            <Pager page={pg.page} pages={pg.pages} total={rows.length} size={50} onPage={setPage} noun="issue" />
          </>
        )}
      </div>
      {open && <IssueDrawer issueKey={open} onClose={() => setOpen(null)} onChanged={list.reload} />}
    </div>
  );
}
