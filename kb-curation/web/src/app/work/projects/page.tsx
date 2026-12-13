"use client";
import { FolderKanban, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/lib/api";
import { ago, cn } from "@/lib/utils";
import { OPEN, STATUS_DOT, STATUS_ORDER, type ProjectFull, type Role } from "@/lib/work";
import { Button, inputCls, Label, Loading, Modal, Tabs } from "@/components/ui";
import { useWork } from "@/components/work/shell";

export default function ProjectsPage() {
  return <Suspense fallback={<Loading />}><Projects /></Suspense>;
}

function Projects() {
  const { projects, reloadProjects } = useWork();
  const params = useSearchParams();
  const router = useRouter();
  const [creating, setCreating] = useState(params.get("new") === "1");
  const [tab, setTab] = useState<"active" | "all">("active");
  const list = (projects ?? []).filter((p) => (tab === "all" ? true : p.status === "active" || p.status === "paused"));
  return (
    <div className="mx-auto max-w-6xl px-7 py-6">
      <div className="flex items-start gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Projects</h1>
          <p className="mt-0.5 text-[13px] text-muted">Everything you&apos;re in. Only a project&apos;s people can see it.</p>
        </div>
        <Button variant="primary" className="ml-auto" onClick={() => setCreating(true)}><Plus className="size-4" /> New project</Button>
      </div>
      <Tabs className="mb-4 mt-5" value={tab} onChange={setTab} items={[{ value: "active", label: "Active" }, { value: "all", label: "All", count: projects?.length }]} />
      {!projects ? <Loading /> : !list.length ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 px-6 py-14 text-center">
          <FolderKanban className="mx-auto size-8 text-neutral-400" />
          <p className="mt-2 font-medium">No projects yet</p>
          <p className="mt-1 text-sm text-muted">Create one for a team effort or just for yourself. Claude can also start one when you log work.</p>
          <Button className="mt-4" variant="primary" onClick={() => setCreating(true)}>New project</Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line">
          <div className="grid grid-cols-[minmax(0,2fr)_110px_90px_minmax(0,1.2fr)_120px_110px] gap-3 border-b border-line bg-subtle px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span>Project</span><span>Lead</span><span>Open</span><span>Progress</span><span>Sprint</span><span>Activity</span>
          </div>
          {list.map((p) => {
            const total = STATUS_ORDER.reduce((a, s) => a + (p.counts[s] ?? 0), 0);
            const open = OPEN.reduce((a, s) => a + (p.counts[s] ?? 0), 0);
            return (
              <Link key={p.id} href={`/work/p/${p.key}`} className="grid grid-cols-[minmax(0,2fr)_110px_90px_minmax(0,1.2fr)_120px_110px] items-center gap-3 border-b border-line px-4 py-3 last:border-b-0 hover:bg-subtle">
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg text-[10px] font-bold text-white" style={{ background: p.color }}>{p.key.slice(0, 3)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-muted">{p.key} · {p.board} · {p.people} {p.people === 1 ? "person" : "people"}{p.status !== "active" ? ` · ${p.status}` : ""}</span>
                  </span>
                </span>
                <span className="truncate text-[13px]">{p.owner}</span>
                <span className="text-[13px] tabular-nums">{open}{p.counts.blocked ? <span className="ml-1 text-orange-600">({p.counts.blocked} blocked)</span> : null}</span>
                <span className="flex h-2 overflow-hidden rounded-full bg-neutral-100">
                  {STATUS_ORDER.map((s) => (p.counts[s] ? <span key={s} style={{ width: `${(p.counts[s] / Math.max(1, total)) * 100}%`, background: STATUS_DOT[s] }} className="border-r border-white last:border-r-0" /> : null))}
                </span>
                <span className="truncate text-[12px] text-muted">{p.active_sprint ?? (p.board === "kanban" ? "Kanban" : "—")}</span>
                <span className="text-[12px] text-muted">{ago(p.last_activity_at)}</span>
              </Link>
            );
          })}
        </div>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} onDone={(p) => { setCreating(false); reloadProjects(); router.push(`/work/p/${p.key}`); }} />}
    </div>
  );
}

function NewProject({ onClose, onDone }: { onClose: () => void; onDone: (p: ProjectFull) => void }) {
  const { meta } = useWork();
  const [f, setF] = useState({ name: "", key: "", description: "", board: "scrum" });
  const [people, setPeople] = useState<{ user_id: number; role: Role }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const suggested = f.name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 4).toUpperCase();
  return (
    <Modal title="New project" width="max-w-lg" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!f.name.trim()} onClick={async () => {
      setBusy(true); setErr("");
      try { onDone(await api<ProjectFull>("/api/work/projects", { body: { ...f, key: f.key || null, members: people } })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    }}>Create project</Button></>}>
      <div className="grid grid-cols-[1fr_120px] gap-3">
        <div><Label>Name</Label><input autoFocus className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. KB Curation" /></div>
        <div><Label>Key</Label><input className={cn(inputCls, "uppercase")} value={f.key} maxLength={10} onChange={(e) => setF({ ...f, key: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} placeholder={suggested.length >= 2 ? suggested : "KBC"} /></div>
      </div>
      <div className="mt-3"><Label>Description</Label><textarea className={cn(inputCls, "h-20 py-2")} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What is this project about? (optional)" /></div>
      <div className="mt-3"><Label>Board</Label>
        <div className="grid grid-cols-2 gap-2">
          {(["scrum", "kanban"] as const).map((b) => (
            <button key={b} onClick={() => setF({ ...f, board: b })} className={cn("rounded-xl border p-3 text-left", f.board === b ? "border-ink ring-1 ring-ink" : "border-line hover:border-neutral-300")}>
              <p className="text-[13px] font-semibold capitalize">{b}</p>
              <p className="text-xs text-muted">{b === "scrum" ? "Plan in sprints from a backlog" : "One continuous flow of work"}</p>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3"><Label>People</Label>
        <div className="flex flex-wrap gap-1.5">
          {(meta?.people ?? []).filter((x) => x.id !== meta?.me.id).map((x) => {
            const on = people.find((m) => m.user_id === x.id);
            return <button key={x.id} onClick={() => setPeople(on ? people.filter((m) => m.user_id !== x.id) : [...people, { user_id: x.id, role: "editor" }])}
              className={cn("rounded-full border px-2.5 py-1 text-[12px]", on ? "border-ink bg-ink text-white" : "border-line hover:border-neutral-300")}>{x.name}</button>;
          })}
        </div>
        <p className="mt-1.5 text-xs text-muted">They join as editors; change roles later in Settings. You can leave this empty for a personal project.</p>
      </div>
      {err && <p className="mt-3 text-sm text-orange-600">{err}</p>}
    </Modal>
  );
}
