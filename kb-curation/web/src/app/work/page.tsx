"use client";
/* Orbit: the god's-eye view. Everyone's work in the projects you're in, where you left off, what to start with,
   what you're waiting on, and what happened lately (much of it straight from Claude). */
import { AlertTriangle, ArrowRight, Clock, FolderKanban, Hourglass, KeyRound, Loader2, PlayCircle, Send, Sparkles, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, useApi } from "@/lib/api";
import { ago, cn } from "@/lib/utils";
import { ORIGIN } from "@/lib/work";
import { Avatar, Button, Card, Empty, ErrorNote, inputCls, Loading, useToast } from "@/components/ui";
import { OrbitGraph, type Overview } from "@/components/work/orbit-graph";
import { useWork } from "@/components/work/shell";

const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const KIND_TONE: Record<string, string> = {
  unblocks: "bg-violet-50 text-violet-700", blocked: "bg-orange-50 text-orange-700", overdue: "bg-orange-50 text-orange-700", due: "bg-amber-50 text-amber-700",
  review: "bg-violet-50 text-violet-700", stale: "bg-neutral-100 text-neutral-600", priority: "bg-orange-50 text-orange-700", quiet: "bg-neutral-100 text-neutral-600",
};
const KIND_LABEL: Record<string, string> = { unblocks: "Unblocks others", blocked: "Blocked", overdue: "Overdue", due: "Due soon", review: "In review", stale: "Stale", priority: "Priority", quiet: "Quiet" };
const UPDATE_LABEL: Record<string, string> = { progress: "Progress", decision: "Decision", blocker: "Blocker", note: "Note", handoff: "Hand-off" };

export default function OrbitOverview() {
  const { refreshKey } = useWork();
  const { data, error, reload } = useApi<Overview>("/api/orbit/overview", 60000);
  useEffect(() => { if (refreshKey) reload(); }, [refreshKey, reload]);
  if (error && !data) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <Loading />;
  const mine = data.issues.filter((i) => i.assignee_id === data.me.id);
  const count = (s: string) => mine.filter((i) => i.status === s).length;
  return (
    <div className="mx-auto w-full max-w-[1400px] px-8 py-7">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{hello()}, {data.me.name.split(" ")[0]}</h1>
          <p className="mt-1 text-sm text-muted">
            {data.projects.length ? <>You have <b className="text-ink">{count("doing")}</b> in progress, <b className="text-ink">{count("review")}</b> in review, <b className="text-ink">{count("blocked")}</b> blocked and <b className="text-ink">{count("todo")}</b> to do, across {data.projects.length} project{data.projects.length > 1 ? "s" : ""} with {data.people.length} {data.people.length === 1 ? "person" : "people"}.</>
              : "Everyone's work in one place, kept up to date by Claude."}
          </p>
        </div>
        {data.inbox_waiting > 0 && (
          <Link href="/work/inbox?tab=waiting" className="ml-auto inline-flex items-center gap-1.5 rounded-[10px] border border-line px-3 py-2 text-[13px] font-medium hover:bg-subtle">
            {data.inbox_waiting} Claude chat{data.inbox_waiting > 1 ? "s" : ""} waiting to be picked <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>

      {!data.projects.length ? (
        <Card className="mt-6">
          <Empty icon={<Sparkles className="size-5" />} title="Nothing in Orbit yet"
            action={<div className="flex flex-wrap justify-center gap-2">
              <Link href="/work/projects?new=1" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-brand px-3.5 text-sm font-medium text-white hover:bg-brand-dark"><FolderKanban className="size-4" /> Create a project</Link>
              <Link href="/work/connect" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-3.5 text-sm font-medium hover:bg-subtle"><KeyRound className="size-4" /> Connect Claude</Link>
            </div>}>
            Create a project in Worklog, or connect Claude and tell it what you worked on: Orbit files it into projects and issues, notes where you left off, and draws everyone&apos;s work here.
          </Empty>
          <div className="mx-auto max-w-2xl px-6 pb-8"><LogBox onDone={reload} /></div>
        </Card>
      ) : (
        <>
          <div className="mt-6"><OrbitGraph data={data} /></div>
          <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
            <div className="space-y-6">
              <Section icon={<PlayCircle className="size-4" />} title="Pick up where you left off">
                {data.left_off.length ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {data.left_off.map((l) => (
                      <Link key={l.project_id} href={`/work/p/${l.key}`} className="group rounded-xl border border-line p-3.5 hover:border-neutral-300 hover:shadow-sm">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-neutral-100 px-1.5 text-[11px] font-semibold text-neutral-600">{l.key}</span>
                          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{l.name}</span>
                          <span className="shrink-0 text-[11px] text-muted">{ago(l.last_activity_at)}</span>
                        </div>
                        <p className={cn("mt-2 line-clamp-3 text-[13px] leading-snug", !l.left_off && "text-muted")}>{l.left_off || "Not noted yet. Log what you did and Orbit will note it."}</p>
                        {!!l.next_steps.length && (
                          <ul className="mt-2 space-y-0.5">
                            {l.next_steps.map((s, i) => <li key={i} className="flex gap-1.5 text-[12px] text-neutral-600"><ArrowRight className="mt-0.5 size-3 shrink-0 text-muted" /><span className="line-clamp-1">{s}</span></li>)}
                          </ul>
                        )}
                      </Link>
                    ))}
                  </div>
                ) : <p className="text-sm text-muted">Nothing yet.</p>}
              </Section>
              <Section icon={<Send className="size-4" />} title="Tell Orbit what you did">
                <LogBox onDone={reload} projects={data.projects.filter((p) => p.can_edit)} />
              </Section>
              <Section icon={<Clock className="size-4" />} title="Lately">
                {data.activity.length ? (
                  <ul className="divide-y divide-line">
                    {data.activity.slice(0, 20).map((a) => (
                      <li key={a.id} className="flex gap-3 py-2.5">
                        <Avatar id={a.user_id} name={a.user || "?"} className="size-7 text-[11px]" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] text-muted">
                            <b className="text-ink">{a.user}</b> · <Link href={`/work/p/${a.key}`} className="hover:underline">{a.project}</Link> · {UPDATE_LABEL[a.kind] ?? a.kind}
                            {a.origin !== "app" && <> · via {ORIGIN[a.origin] ?? a.origin}</>} · {ago(a.created_at)}
                          </p>
                          <p className="mt-0.5 text-[13px] leading-snug">{a.text}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted">No updates yet. They appear as people log work, here or from Claude.</p>}
              </Section>
            </div>
            <div className="space-y-6">
              <Section icon={<Sparkles className="size-4" />} title="Start here">
                {data.suggestions.length ? (
                  <ul className="space-y-1.5">
                    {data.suggestions.map((s, i) => (
                      <li key={i}>
                        <Link href={s.issue_id ? `/work/i/${s.key}` : `/work/p/${s.key}`} className="flex items-start gap-2.5 rounded-xl border border-line px-3 py-2.5 hover:border-neutral-300 hover:bg-subtle">
                          <span className={cn("mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", KIND_TONE[s.kind] ?? "bg-neutral-100 text-neutral-600")}>{KIND_LABEL[s.kind] ?? s.kind}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium">{s.issue_id && <span className="text-muted">{s.key} </span>}{s.title}</span>
                            <span className="block text-[12px] text-muted">{s.reason} · {s.project}</span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted">Nothing stands out: no blocked, overdue, urgent or stale work of yours.</p>}
              </Section>
              <Section icon={<Hourglass className="size-4" />} title="Waiting on others">
                {data.waiting_on_others.length ? (
                  <ul className="space-y-1.5">
                    {data.waiting_on_others.map((w) => (
                      <li key={`${w.issue_id}-${w.waits_for_key}`} className="rounded-xl border border-line px-3 py-2.5 text-[13px]">
                        <Link href={`/work/i/${w.key}`} className="font-medium hover:underline">{w.key} {w.title}</Link>
                        <p className="mt-0.5 flex items-center gap-1 text-[12px] text-muted"><AlertTriangle className="size-3 text-orange-500" /> waits for <Link href={`/work/i/${w.waits_for_key}`} className="font-medium text-ink hover:underline">{w.waits_for_key}</Link> {w.waits_for} · {w.owner}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted">Nothing of yours is waiting on someone else.</p>}
              </Section>
              <Section icon={<FolderKanban className="size-4" />} title="Projects">
                <ul className="space-y-1">
                  {[...data.projects].sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at)).map((p) => {
                    const open = p.counts.todo + p.counts.doing + p.counts.review + p.counts.blocked;
                    return (
                      <li key={p.id}>
                        <Link href={`/work/p/${p.key}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-subtle">
                          <span className="grid size-6 shrink-0 place-items-center rounded text-[9px] font-bold text-white" style={{ background: p.color }}>{p.key.slice(0, 3)}</span>
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.name}</span>
                          {p.counts.blocked > 0 && <span className="rounded bg-orange-50 px-1.5 text-[11px] font-semibold text-orange-700">{p.counts.blocked} blocked</span>}
                          <span className="text-[12px] tabular-nums text-muted">{open} open</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-4">
      <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold"><span className="text-muted">{icon}</span>{title}</h2>
      {children}
    </section>
  );
}

/** "Tell Orbit what you did": plain words in, issues and the timeline updated, with Undo. */
function LogBox({ onDone, projects }: { onDone: () => void; projects?: { id: number; key: string; name: string }[] }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [pid, setPid] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ said: string; change_ids: number[]; recorded: boolean } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api<{ said: string; change_ids: number[]; recorded: boolean }>("/api/orbit/log", { body: { text, project_id: pid ? Number(pid) : null } });
      setResult(r);
      if (r.recorded) setText("");
      onDone();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    if (!result) return;
    setUndoing(true);
    try {
      await api("/api/orbit/undo", { body: { change_ids: result.change_ids } });
      toast("Undone");
      setResult(null);
      onDone();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setUndoing(false);
    }
  };
  return (
    <div>
      <textarea className={cn(inputCls, "h-24 py-2")} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="e.g. Finished the support site search, moved KBC-12 to review. Ryan should test it off campus. Next: email notifications." />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {projects && projects.length > 0 && (
          <select className={cn(inputCls, "h-8 w-auto max-w-60 text-[13px]")} value={pid} onChange={(e) => setPid(e.target.value)} aria-label="Project">
            <option value="">Let Orbit pick the project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
          </select>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="primary" busy={busy} disabled={text.trim().length < 3} onClick={send}>{!busy && <Send className="size-3.5" />} Update my work</Button>
      </div>
      {busy && <p className="mt-2 flex items-center gap-1.5 text-[12px] text-muted"><Loader2 className="size-3 animate-spin" /> Reading it and updating your projects…</p>}
      {result && (
        <div className={cn("mt-3 rounded-xl px-3.5 py-2.5 text-[13px]", result.recorded ? "bg-emerald-50 text-emerald-900" : "bg-neutral-100 text-neutral-700")}>
          <p>{result.said}</p>
          {result.recorded && !!result.change_ids.length && (
            <button disabled={undoing} onClick={undo} className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium underline-offset-2 hover:underline disabled:opacity-50">
              {undoing ? <Loader2 className="size-3 animate-spin" /> : <Undo2 className="size-3" />} Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
