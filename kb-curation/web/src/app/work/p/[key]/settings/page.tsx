"use client";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { selectCls, type ProjectFull, type Role } from "@/lib/work";
import { Avatar, Button, inputCls, Label, useToast } from "@/components/ui";
import { PersonSelect } from "@/components/work/bits";
import { ProjectFrame, useProject } from "@/components/work/project";
import { useWork } from "@/components/work/shell";

const ROLE_HINT: Record<string, string> = { viewer: "reads everything", editor: "works on issues", admin: "also people and sprints", lead: "owns the project" };

export default function SettingsPage() {
  const { data: p, error, reload } = useProject();
  return <ProjectFrame p={p} error={error} wide={false}>{p && <Settings key={p.id} p={p} reload={reload} />}</ProjectFrame>;
}

function Settings({ p, reload }: { p: ProjectFull; reload: () => void }) {
  const { meta, reloadProjects } = useWork();
  const toast = useToast();
  const router = useRouter();
  const [f, setF] = useState({ name: p.name, description: p.description, board: p.board, status: p.status });
  const [add, setAdd] = useState<number | null>(null);
  const [addRole, setAddRole] = useState<Role>("editor");
  const [busy, setBusy] = useState(false);
  const admin = p.can_admin;
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); reload(); reloadProjects(); if (ok) toast(ok); } catch (e) { toast((e as Error).message, true); }
  };
  const candidates = (meta?.people ?? []).filter((x) => !p.members.some((m) => m.user_id === x.id));
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-[15px] font-semibold">Details</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Name</Label><input disabled={!admin} className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><Label>Key</Label><input disabled className={inputCls} value={p.key} /><p className="mt-1 text-xs text-muted">Issues are {p.key}-1, {p.key}-2 …; the key can&apos;t change.</p></div>
          <div className="sm:col-span-2"><Label>Description</Label><textarea disabled={!admin} className={cn(inputCls, "h-24 py-2")} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div><Label>Board</Label>
            <select disabled={!admin} className={inputCls} value={f.board} onChange={(e) => setF({ ...f, board: e.target.value as "scrum" | "kanban" })}>
              <option value="scrum">Scrum: sprints and a backlog</option><option value="kanban">Kanban: one continuous board</option>
            </select></div>
          <div><Label>Status</Label>
            <select disabled={!admin} className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ProjectFull["status"] })}>
              <option value="active">Active</option><option value="paused">Paused</option><option value="done">Done</option><option value="archived">Archived (hidden)</option>
            </select></div>
        </div>
        {admin && <Button className="mt-3" variant="primary" busy={busy} onClick={async () => { setBusy(true); await run(() => api(`/api/work/projects/${p.id}`, { method: "PATCH", body: f }), "Saved"); setBusy(false); }}>Save</Button>}
      </section>

      <section>
        <h2 className="mb-1 text-[15px] font-semibold">People</h2>
        <p className="mb-3 text-[13px] text-muted">Only the people here can see this project. Assigning an issue to someone adds them as an editor.</p>
        <div className="overflow-hidden rounded-xl border border-line">
          {p.members.map((m) => (
            <div key={m.user_id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
              <Avatar id={m.user_id} name={m.name} className="size-7 text-[11px]" />
              <span className="flex-1 text-[13px] font-medium">{m.name}</span>
              {m.role === "lead" || !admin ? <span className="text-[13px] text-muted">{m.role} · {ROLE_HINT[m.role]}</span> : (
                <>
                  <select className={cn(selectCls, "h-8 w-auto")} value={m.role} onChange={(e) => run(() => api(`/api/work/projects/${p.id}/members/${m.user_id}`, { method: "PUT", body: { role: e.target.value } }))}>
                    <option value="viewer">Viewer · reads</option><option value="editor">Editor · works on issues</option><option value="admin">Admin · people and sprints</option>
                  </select>
                  <button title="Remove" className="text-muted hover:text-orange-600" onClick={() => run(() => api(`/api/work/projects/${p.id}/members/${m.user_id}`, { method: "PUT", body: { role: null } }))}><Trash2 className="size-4" /></button>
                </>
              )}
            </div>
          ))}
        </div>
        {admin && !!candidates.length && (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="w-56"><Label>Add someone</Label><PersonSelect value={add} onChange={setAdd} people={candidates} allowNone /></div>
            <select className={cn(inputCls, "w-40")} value={addRole} onChange={(e) => setAddRole(e.target.value as Role)}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option></select>
            <Button disabled={!add} onClick={() => run(async () => { await api(`/api/work/projects/${p.id}/members/${add}`, { method: "PUT", body: { role: addRole } }); setAdd(null); }, "Added")}>Add</Button>
          </div>
        )}
      </section>

      {p.mine && (
        <section className="rounded-xl border border-orange-200 p-4">
          <h2 className="text-[15px] font-semibold">Lead and deleting</h2>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="w-56"><Label>Hand the project to</Label><PersonSelect value={null} allowNone onChange={(v) => v && confirm("Hand this project over? You stay on as an admin.") && run(() => api(`/api/work/projects/${p.id}`, { method: "PATCH", body: { owner_id: v } }), "Handed over")} people={p.members.filter((m) => m.role !== "lead").map((m) => ({ id: m.user_id, name: m.name }))} /></div>
            <Button variant="danger" className="ml-auto" onClick={async () => {
              if (prompt(`This deletes ${p.key} with all its issues, comments and time. Type ${p.key} to confirm.`) !== p.key) return;
              await run(() => api(`/api/work/projects/${p.id}`, { method: "DELETE" }), "Project deleted");
              router.push("/work/projects");
            }}><Trash2 className="size-4" /> Delete project</Button>
          </div>
        </section>
      )}
    </div>
  );
}
