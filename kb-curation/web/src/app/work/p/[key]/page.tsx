"use client";
import { Flag, Pencil } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import { ago, cn } from "@/lib/utils";
import { day, ORIGIN, STATUS_DOT, STATUS_LABEL, STATUS_ORDER, type Issue } from "@/lib/work";
import { Avatar, Button, inputCls, useToast } from "@/components/ui";
import { IssueDrawer, IssueRow } from "@/components/work/bits";
import { ProjectFrame, useProject } from "@/components/work/project";
import { useWork } from "@/components/work/shell";

type Update = { id: number; user_id: number; user: string; kind: string; text: string; origin: string; created_at: string };

export default function ProjectSummary() {
  const { data: p, error, reload } = useProject();
  const { refreshKey } = useWork();
  const open = useApi<Issue[]>(p ? `/api/work/issues?project_id=${p.id}&status=open&r=${refreshKey}` : null);
  const rep = useApi<{ timeline: Update[] }>(p ? `/api/work/projects/${p.id}/reports?r=${refreshKey}` : null);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ left_off: "", next: "" });
  const [post, setPost] = useState({ text: "", kind: "progress" });
  const [drawer, setDrawer] = useState<string | null>(null);

  if (!p) return <ProjectFrame p={p} error={error}>{null}</ProjectFrame>;
  const total = STATUS_ORDER.reduce((a, s) => a + (p.counts[s] ?? 0), 0);
  const sprint = p.sprints.find((s) => s.state === "active");
  const byPerson = new Map<string, Issue[]>();
  (open.data ?? []).filter((i) => i.status !== "todo").forEach((i) => { const k = i.assignee ?? "Unassigned"; byPerson.set(k, [...(byPerson.get(k) ?? []), i]); });
  const saveLeftOff = async () => {
    try {
      await api(`/api/work/projects/${p.id}`, { method: "PATCH", body: { left_off: draft.left_off, next_steps: draft.next.split("\n").map((x) => x.trim()).filter(Boolean) } });
      setEditing(false);
      reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const addUpdate = async () => {
    try {
      await api(`/api/orbit/log`, { body: { text: post.text, project_id: p.id } });
      setPost({ text: "", kind: "progress" });
      reload(); rep.reload(); open.reload();
      toast("Logged. Orbit updated the project.");
    } catch (e) { toast((e as Error).message, true); }
  };

  return (
    <ProjectFrame p={p} error={error}>
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          {(p.summary || p.description) && <p className="text-[14px] leading-relaxed text-neutral-700">{p.summary || p.description}</p>}

          <section className="rounded-xl border border-line p-4">
            <div className="flex items-center gap-2">
              <Flag className="size-4 text-brand" />
              <h2 className="text-[14px] font-semibold">Where it was left off</h2>
              <span className="text-xs text-muted">· last activity {ago(p.last_activity_at)}</span>
              {p.can_edit && !editing && <button className="ml-auto text-muted hover:text-ink" onClick={() => { setDraft({ left_off: p.left_off, next: p.next_steps.join("\n") }); setEditing(true); }}><Pencil className="size-3.5" /></button>}
            </div>
            {editing ? (
              <div className="mt-3 space-y-2">
                <textarea className={cn(inputCls, "h-20 py-2")} value={draft.left_off} onChange={(e) => setDraft({ ...draft, left_off: e.target.value })} placeholder="Where things stand now" />
                <textarea className={cn(inputCls, "h-24 py-2")} value={draft.next} onChange={(e) => setDraft({ ...draft, next: e.target.value })} placeholder="Next steps, one per line" />
                <div className="flex gap-2"><Button size="sm" variant="primary" onClick={saveLeftOff}>Save</Button><Button size="sm" onClick={() => setEditing(false)}>Cancel</Button></div>
              </div>
            ) : (
              <>
                <p className="mt-2 text-[14px] leading-relaxed">{p.left_off || <span className="text-muted">Not noted yet. It fills in as you log work here or in Claude.</span>}</p>
                {!!p.next_steps.length && (
                  <ol className="mt-3 space-y-1">
                    {p.next_steps.map((s, i) => <li key={i} className="flex gap-2 text-[13px]"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand">{i + 1}</span>{s}</li>)}
                  </ol>
                )}
              </>
            )}
          </section>

          {p.can_edit && (
            <section>
              <textarea className={cn(inputCls, "h-20 py-2")} value={post.text} onChange={(e) => setPost({ ...post, text: e.target.value })}
                placeholder={`Tell Orbit what happened on ${p.key}: what you did, decided, or what's next. It updates issues and where this was left off.`} />
              {post.text.trim().length > 2 && <Button className="mt-2" size="sm" variant="primary" onClick={addUpdate}>Log it</Button>}
            </section>
          )}

          <section>
            <h2 className="mb-2 text-[14px] font-semibold">Open issues <span className="font-normal text-muted">{open.data?.length ?? ""}</span></h2>
            <div className="overflow-hidden rounded-xl border border-line">
              {(open.data ?? []).slice(0, 40).map((i) => <IssueRow key={i.id} it={i} onOpen={() => setDrawer(i.key)} />)}
              {open.data && !open.data.length && <p className="px-4 py-6 text-center text-sm text-muted">Nothing open.</p>}
            </div>
            {(open.data?.length ?? 0) > 40 && <Link href={`/work/issues?project=${p.id}`} className="mt-2 inline-block text-[13px] text-brand hover:underline">See all {open.data?.length}</Link>}
          </section>
        </div>

        <aside className="space-y-5">
          <section className="rounded-xl border border-line p-4">
            <h2 className="mb-3 text-[13px] font-semibold">Status</h2>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-100">
              {STATUS_ORDER.map((s) => (p.counts[s] ? <div key={s} title={`${STATUS_LABEL[s]}: ${p.counts[s]}`} style={{ width: `${(p.counts[s] / Math.max(1, total)) * 100}%`, background: STATUS_DOT[s] }} className="border-r-2 border-white last:border-r-0" /> : null))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-y-1 text-[12px]">
              {STATUS_ORDER.map((s) => <span key={s} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: STATUS_DOT[s] }} />{STATUS_LABEL[s]} <b className="ml-auto mr-4 tabular-nums">{p.counts[s] ?? 0}</b></span>)}
            </div>
          </section>
          {sprint && (
            <section className="rounded-xl border border-line p-4">
              <h2 className="text-[13px] font-semibold">{sprint.name}</h2>
              <p className="text-xs text-muted">{day(sprint.start_date)} – {day(sprint.end_date)}{sprint.goal ? ` · ${sprint.goal}` : ""}</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100"><div className="h-full bg-emerald-600" style={{ width: `${(sprint.stats.done / Math.max(1, sprint.stats.issues)) * 100}%` }} /></div>
              <p className="mt-1.5 text-xs text-muted">{sprint.stats.done}/{sprint.stats.issues} issues{sprint.stats.points ? ` · ${sprint.stats.done_points}/${sprint.stats.points} points` : ""}</p>
              <Link href={`/work/p/${p.key}/board`} className="mt-2 inline-block text-[13px] text-brand hover:underline">Open the board</Link>
            </section>
          )}
          {!!p.epics.length && (
            <section className="rounded-xl border border-line p-4">
              <h2 className="mb-2 text-[13px] font-semibold">Epics</h2>
              {p.epics.map((e) => <button key={e.id} onClick={() => setDrawer(e.key)} className="block w-full truncate py-1 text-left text-[13px] hover:underline"><span className="text-muted">{e.key}</span> {e.title} <span className="text-xs text-muted">· {STATUS_LABEL[e.status]}</span></button>)}
            </section>
          )}
          <section className="rounded-xl border border-line p-4">
            <h2 className="mb-2 text-[13px] font-semibold">Who&apos;s on what</h2>
            {[...byPerson.entries()].map(([who, list]) => (
              <div key={who} className="mb-2">
                <p className="text-[12px] font-semibold">{who}</p>
                {list.slice(0, 4).map((i) => <button key={i.id} onClick={() => setDrawer(i.key)} className="block w-full truncate text-left text-[12px] text-muted hover:text-ink"><span className="mr-1 inline-block size-1.5 rounded-full align-middle" style={{ background: STATUS_DOT[i.status] }} />{i.key} {i.title}</button>)}
              </div>
            ))}
            {!byPerson.size && <p className="text-[13px] text-muted">Nothing in progress.</p>}
            <p className="mt-2 border-t border-line pt-2 text-xs text-muted">{p.members.map((m) => m.name).join(", ")}</p>
          </section>
          <section className="rounded-xl border border-line p-4">
            <h2 className="mb-2 text-[13px] font-semibold">Timeline</h2>
            {(rep.data?.timeline ?? []).slice(0, 15).map((u) => (
              <div key={u.id} className="mb-3 flex gap-2">
                <Avatar id={u.user_id} name={u.user} className="size-6 text-[10px]" />
                <div className="min-w-0">
                  <p className="text-[12px] text-muted"><b className="text-ink">{u.user}</b> · {u.kind} · {ago(u.created_at)}{u.origin !== "app" ? ` · ${ORIGIN[u.origin] ?? u.origin}` : ""}</p>
                  <p className="text-[13px] leading-snug">{u.text}</p>
                </div>
              </div>
            ))}
            {rep.data && !rep.data.timeline.length && <p className="text-[13px] text-muted">Updates from you, the team and Claude appear here.</p>}
          </section>
        </aside>
      </div>
      {drawer && <IssueDrawer issueKey={drawer} onClose={() => setDrawer(null)} onChanged={() => { open.reload(); reload(); }} />}
    </ProjectFrame>
  );
}
