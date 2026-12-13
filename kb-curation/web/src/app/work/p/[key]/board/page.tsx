"use client";
import { Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { day, STATUS_DOT, STATUS_LABEL, STATUS_ORDER, TYPE_LABEL, type Issue, type Sprint, type StatusId, selectCls } from "@/lib/work";
import { Button, inputCls, useToast } from "@/components/ui";
import { IssueCard, IssueDrawer, Person } from "@/components/work/bits";
import { ProjectFrame, useProject } from "@/components/work/project";
import { useWork } from "@/components/work/shell";

type Board = { sprint: Sprint | null; issues: Issue[] };

export default function BoardPage() {
  const { data: p, error } = useProject();
  const { refreshKey, meta } = useWork();
  const board = useApi<Board>(p ? `/api/work/projects/${p.id}/board?r=${refreshKey}` : null);
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [who, setWho] = useState<number | "all" | "none">("all");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [label, setLabel] = useState("");
  const [lanes, setLanes] = useState(false);
  const [optimistic, setOptimistic] = useState<Record<number, StatusId>>({});

  const issues = useMemo(() => (board.data?.issues ?? []).map((i) => (optimistic[i.id] ? { ...i, status: optimistic[i.id] } : i)).filter((i) =>
    (who === "all" || (who === "none" ? i.assignee_id == null : i.assignee_id === who))
    && (!type || i.type === type) && (!label || i.labels.includes(label))
    && (!q || `${i.key} ${i.title}`.toLowerCase().includes(q.toLowerCase()))), [board.data, optimistic, who, type, label, q]);
  const columns = STATUS_ORDER.filter((s) => s !== "dropped" || issues.some((i) => i.status === "dropped"));
  const people = useMemo(() => {
    const m = new Map<number, string>();
    (board.data?.issues ?? []).forEach((i) => i.assignee_id && m.set(i.assignee_id, i.assignee ?? ""));
    return [...m.entries()];
  }, [board.data]);

  const move = async (id: number, status: StatusId) => {
    const it = board.data?.issues.find((i) => i.id === id);
    if (!it || it.status === status) return;
    setOptimistic((o) => ({ ...o, [id]: status }));
    try {
      await api(`/api/work/issues/${id}`, { method: "PATCH", body: { status } });
      await board.reload();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setOptimistic((o) => { const n = { ...o }; delete n[id]; return n; });
    }
  };

  const sprint = board.data?.sprint;
  const laneKeys: (number | null)[] = lanes ? [...new Set(issues.map((i) => i.assignee_id))].sort((a, b) => (a == null ? 1 : b == null ? -1 : a - b)) : [null];
  return (
    <ProjectFrame p={p} error={error}>
      {p && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {p.board === "scrum" && (sprint ? (
              <div className="mr-2">
                <p className="text-[15px] font-semibold">{sprint.name}</p>
                <p className="text-xs text-muted">{day(sprint.start_date)} – {day(sprint.end_date)}{sprint.goal ? ` · ${sprint.goal}` : ""} · {sprint.stats.done}/{sprint.stats.issues} done</p>
              </div>
            ) : null)}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
              <input className={cn(inputCls, "h-8 w-48 pl-8 text-[13px]")} placeholder="Search this board" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="flex items-center -space-x-1.5">
              {people.map(([id, name]) => (
                <button key={id} onClick={() => setWho(who === id ? "all" : id)} className={cn("rounded-full ring-2", who === id ? "ring-brand" : "ring-white")} title={name}>
                  <Person id={id} name={name} size="md" />
                </button>
              ))}
            </div>
            <button onClick={() => setWho(who === "none" ? "all" : "none")} className={cn("h-8 rounded-lg px-2 text-[13px]", who === "none" ? "bg-ink text-white" : "text-muted hover:bg-subtle")}>Unassigned</button>
            {meta && <button onClick={() => setWho(who === meta.me.id ? "all" : meta.me.id)} className={cn("h-8 rounded-lg px-2 text-[13px]", who === meta.me.id ? "bg-ink text-white" : "text-muted hover:bg-subtle")}>Only my issues</button>}
            <select className={cn(selectCls, "h-8 w-auto text-[13px]")} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>{(meta?.types ?? []).filter((t) => t !== "epic").map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
            {!!p.labels.length && (
              <select className={cn(selectCls, "h-8 w-auto text-[13px]")} value={label} onChange={(e) => setLabel(e.target.value)}>
                <option value="">All labels</option>{p.labels.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            )}
            <label className="ml-auto flex items-center gap-1.5 text-[13px] text-muted"><input type="checkbox" checked={lanes} onChange={(e) => setLanes(e.target.checked)} /> Swimlanes by person</label>
          </div>

          {p.board === "scrum" && board.data && !sprint ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 px-6 py-14 text-center">
              <p className="font-medium">No active sprint</p>
              <p className="mt-1 text-sm text-muted">Plan one in the backlog: add issues to a sprint and start it.</p>
              <Link href={`/work/p/${p.key}/backlog`}><Button className="mt-4" variant="primary">Go to the backlog</Button></Link>
            </div>
          ) : (
            <div className="overflow-x-auto pb-4">
              {laneKeys.map((lane) => {
                const inLane = lanes ? issues.filter((i) => i.assignee_id === lane) : issues;
                return (
                  <div key={String(lane)} className="mb-4">
                    {lanes && <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold">{lane == null ? "Unassigned" : <><Person id={lane} name={inLane[0]?.assignee ?? ""} /> {inLane[0]?.assignee}</>} <span className="font-normal text-muted">{inLane.length}</span></p>}
                    <div className="grid min-w-[980px] gap-3" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(200px, 1fr))` }}>
                      {columns.map((s) => {
                        const cards = inLane.filter((i) => i.status === s).sort((a, b) => a.rank - b.rank);
                        const zone = `${lane}-${s}`;
                        return (
                          <div key={s} onDragOver={(e) => { e.preventDefault(); setOver(zone); }} onDragLeave={() => setOver((o) => (o === zone ? null : o))}
                            onDrop={(e) => { e.preventDefault(); setOver(null); const id = Number(e.dataTransfer.getData("text/plain")); if (id) move(id, s); }}
                            className={cn("flex min-h-[200px] flex-col rounded-xl bg-subtle p-2 transition-colors", over === zone && drag && "bg-blue-50 ring-2 ring-blue-200")}>
                            {!lanes || lane === laneKeys[0] ? (
                              <p className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                                <span className="size-2 rounded-full" style={{ background: STATUS_DOT[s] }} />{STATUS_LABEL[s]} <span className="font-normal">{cards.length}</span>
                              </p>
                            ) : <div className="h-1" />}
                            <div className="flex flex-col gap-2">
                              {cards.map((i) => <IssueCard key={i.id} it={i} onOpen={() => setOpen(i.key)} dragging={p.can_edit ? setDrag : undefined} />)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {open && <IssueDrawer issueKey={open} onClose={() => setOpen(null)} onChanged={board.reload} />}
        </>
      )}
    </ProjectFrame>
  );
}
