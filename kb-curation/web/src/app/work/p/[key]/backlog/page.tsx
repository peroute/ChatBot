"use client";
import { ChevronDown, ChevronRight, Play, Plus } from "lucide-react";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { day, type Issue, type Sprint } from "@/lib/work";
import { Button, inputCls, Label, Modal, useToast } from "@/components/ui";
import { IssueDrawer, IssueRow } from "@/components/work/bits";
import { ProjectFrame, useProject } from "@/components/work/project";
import { useWork } from "@/components/work/shell";

type Backlog = { sprints: (Sprint & { issues: Issue[] })[]; backlog: Issue[] };

export default function BacklogPage() {
  const { data: p, error, reload: reloadProject } = useProject();
  const { refreshKey } = useWork();
  const bl = useApi<Backlog>(p ? `/api/work/projects/${p.id}/backlog?r=${refreshKey}` : null);
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [starting, setStarting] = useState<Sprint | null>(null);
  const [completing, setCompleting] = useState<Sprint | null>(null);
  const [quick, setQuick] = useState<Record<string, string>>({});

  const reload = () => { bl.reload(); reloadProject(); };
  const drop = async (sprintId: number | null, beforeId: number | null) => {
    const id = drag;
    setDrag(null); setOver(null);
    if (!id || !p || id === beforeId) return;
    try {
      await api(`/api/work/projects/${p.id}/rank`, { body: { issue_id: id, sprint_id: sprintId, before_id: beforeId } });
      bl.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const add = async (sprintId: number | null) => {
    const k = String(sprintId);
    const title = (quick[k] ?? "").trim();
    if (!title || !p) return;
    try {
      await api(`/api/work/projects/${p.id}/issues`, { body: { title, type: "story", sprint_id: sprintId } });
      setQuick({ ...quick, [k]: "" });
      bl.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const newSprint = async () => {
    if (!p) return;
    try { await api(`/api/work/projects/${p.id}/sprints`, { body: {} }); reload(); } catch (e) { toast((e as Error).message, true); }
  };

  const section = (key: string, title: React.ReactNode, sub: React.ReactNode, items: Issue[], sprintId: number | null, actions?: React.ReactNode) => {
    const pts = items.reduce((a, i) => a + (i.points ?? 0), 0);
    return (
      <div key={key} className="mb-4 rounded-xl border border-line bg-subtle/50">
        <div className="flex items-center gap-2 px-3 py-2.5">
          <button onClick={() => setFolded({ ...folded, [key]: !folded[key] })} className="text-muted">{folded[key] ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}</button>
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold">{title} <span className="ml-1 text-[12px] font-normal text-muted">{items.length} issue{items.length === 1 ? "" : "s"}{pts ? ` · ${pts} pts` : ""}</span></p>
            {sub && <p className="text-xs text-muted">{sub}</p>}
          </div>
          {actions}
        </div>
        {!folded[key] && (
          <div onDragOver={(e) => { e.preventDefault(); setOver(`${key}-end`); }} onDrop={(e) => { e.preventDefault(); drop(sprintId, null); }}
            className={cn("mx-2 mb-2 min-h-[44px] overflow-hidden rounded-lg border border-line bg-white", over === `${key}-end` && drag && "ring-2 ring-blue-200")}>
            {items.map((i) => (
              <div key={i.id} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(`b-${i.id}`); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(sprintId, i.id); }}
                className={cn(over === `b-${i.id}` && drag && drag !== i.id && "border-t-2 border-blue-400")}>
                <IssueRow it={i} onOpen={() => setOpen(i.key)} drag={p?.can_edit ? { onDragStart: () => setDrag(i.id), onDragEnd: () => { setDrag(null); setOver(null); } } : undefined} />
              </div>
            ))}
            {!items.length && <p className="px-3 py-3 text-[13px] text-muted">{sprintId ? "Drag issues here to plan this sprint." : "Your backlog is empty."}</p>}
            {p?.can_edit && (
              <div className="flex items-center gap-2 border-t border-line px-3 py-1.5">
                <Plus className="size-4 text-muted" />
                <input className="h-7 flex-1 bg-transparent text-[13px] outline-none placeholder:text-neutral-400" placeholder="Create issue (story) and press Enter"
                  value={quick[String(sprintId)] ?? ""} onChange={(e) => setQuick({ ...quick, [String(sprintId)]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add(sprintId)} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <ProjectFrame p={p} error={error} actions={p?.can_admin ? <Button onClick={newSprint}>Create sprint</Button> : null}>
      {bl.data && (
        <>
          {bl.data.sprints.map((s) => section(`s${s.id}`, <>{s.name} {s.state === "active" && <span className="ml-1 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-blue-700">Active</span>}</>,
            <>{s.start_date ? `${day(s.start_date)} – ${day(s.end_date)}` : "Not started"}{s.goal ? ` · ${s.goal}` : ""}</>, s.issues, s.id,
            p?.can_admin ? (s.state === "active"
              ? <Button size="sm" onClick={() => setCompleting(s)}>Complete sprint</Button>
              : <Button size="sm" variant="primary" disabled={bl.data!.sprints.some((x) => x.state === "active")} title={bl.data!.sprints.some((x) => x.state === "active") ? "Complete the active sprint first" : ""} onClick={() => setStarting(s)}><Play className="size-3.5" /> Start sprint</Button>) : null))}
          {section("backlog", "Backlog", null, bl.data.backlog, null,
            p?.can_admin && !bl.data.sprints.length ? <Button size="sm" onClick={newSprint}>Create sprint</Button> : null)}
        </>
      )}
      {open && <IssueDrawer issueKey={open} onClose={() => setOpen(null)} onChanged={bl.reload} />}
      {starting && <StartSprint s={starting} onClose={() => setStarting(null)} onDone={() => { setStarting(null); reload(); toast("Sprint started"); }} />}
      {completing && bl.data && <CompleteSprint s={completing} others={bl.data.sprints.filter((x) => x.id !== completing.id)} onClose={() => setCompleting(null)}
        onDone={(r) => { setCompleting(null); reload(); toast(`Sprint completed: ${r.done} of ${r.issues} done, ${r.moved} moved`); }} />}
    </ProjectFrame>
  );
}

function StartSprint({ s, onClose, onDone }: { s: Sprint; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState(() => {
    const now = new Date();
    const later = new Date(now);
    later.setDate(later.getDate() + 14);
    return { name: s.name, goal: s.goal, start_date: s.start_date ?? now.toISOString().slice(0, 10), end_date: s.end_date ?? later.toISOString().slice(0, 10) };
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <Modal title={`Start ${s.name}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={async () => {
      setBusy(true);
      try { await api(`/api/work/sprints/${s.id}/start`, { body: f }); onDone(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>Start</Button></>}>
      <p className="mb-3 text-sm text-muted">{s.stats.issues} issue{s.stats.issues === 1 ? "" : "s"}{s.stats.points ? `, ${s.stats.points} points` : ""} will be in this sprint.</p>
      <Label>Sprint name</Label><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div><Label>Start</Label><input type="date" className={inputCls} value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></div>
        <div><Label>End</Label><input type="date" className={inputCls} value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></div>
      </div>
      <div className="mt-3"><Label>Sprint goal</Label><textarea className={cn(inputCls, "h-20 py-2")} value={f.goal} onChange={(e) => setF({ ...f, goal: e.target.value })} /></div>
      {err && <p className="mt-3 text-sm text-orange-600">{err}</p>}
    </Modal>
  );
}

function CompleteSprint({ s, others, onClose, onDone }: { s: Sprint; others: Sprint[]; onClose: () => void; onDone: (r: { done: number; issues: number; moved: number }) => void }) {
  const [to, setTo] = useState<string>(others[0] ? String(others[0].id) : "");
  const [busy, setBusy] = useState(false);
  const left = s.stats.issues - s.stats.done;
  return (
    <Modal title={`Complete ${s.name}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={async () => {
      setBusy(true);
      try { const r = await api<{ result: { done: number; issues: number; moved: number } }>(`/api/work/sprints/${s.id}/complete`, { body: { move_to: to ? Number(to) : null } }); onDone(r.result); } finally { setBusy(false); }
    }}>Complete sprint</Button></>}>
      <p className="text-sm">{s.stats.done} of {s.stats.issues} issues are done{s.stats.points ? ` (${s.stats.done_points} of ${s.stats.points} points)` : ""}.</p>
      {left > 0 && (
        <div className="mt-3">
          <Label>Move the {left} open issue{left === 1 ? "" : "s"} to</Label>
          <select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>
            {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            <option value="">The backlog</option>
          </select>
        </div>
      )}
    </Modal>
  );
}
