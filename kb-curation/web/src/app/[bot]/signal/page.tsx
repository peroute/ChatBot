"use client";
import { CircleCheck, ClipboardList, ExternalLink, Merge, Pencil, Phone, Radar, RefreshCw, RotateCcw, XCircle, MessageSquare } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useBot } from "@/components/shell";
import { Badge, Button, Card, Drawer, Empty, ErrorNote, inputCls, Label, Loading, Modal, Page, PageHeader, Tabs, useToast, type Tone } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { useUrlState } from "@/lib/url-state";
import { ago, cn, dateTime, plural } from "@/lib/utils";

type Issue = { id: number; key: string; status: string; status_label: string; done: boolean; done_at: string | null; title: string };
type Topic = {
  id: number; title: string; summary: string; status: "open" | "filed" | "resolved" | "dismissed"; count: number; recent: number;
  last_asked_at: string | null; first_asked_at: string | null; kinds: Record<string, number>; channels: Record<string, number>;
  gap: number; issue: Issue | null; asked_after_resolved: number; filed_by: string | null; filed_at: string | null;
  dismissed_by: string | null; dismissed_reason: string; sample: string;
};
type Item = {
  id: number; question: string; answer: string; agent: string; channel: string; asked_at: string | null; failure_type: string;
  failure_label: string; root_cause: string; suggested_answer: string; pinned: boolean;
};
type Overview = { kbs: { id: number | null; key: string; name: string; items: number; recent: number; open_topics: number }[]; enabled: boolean;
  last_run: string | null; last_error: string | null; running: boolean; labels: Record<string, string> };
type Project = { id: number; key: string; name: string; people: { id: number; name: string }[] };
type Status = "open" | "filed" | "resolved" | "dismissed" | "all";

const KIND_TONE: Record<string, Tone> = { kb_gap: "orange", retrieval_failure: "amber", incomplete: "amber", hallucination: "orange",
  intent_mismatch: "violet", escalation_needed: "blue" };
const STATUS_TONE: Record<string, Tone> = { open: "orange", filed: "blue", resolved: "green", dismissed: "neutral" };
const STATUS_LABEL: Record<string, string> = { open: "Open", filed: "Filed", resolved: "Resolved", dismissed: "Dismissed" };

export default function SignalPage() {
  return <Suspense><Inner /></Suspense>;
}

/** What people asked the assistants (chat and phone) that they couldn't answer well, grouped into topics by meaning.
 *  From AgentScope's evaluation of every answer. File a topic as a Worklog issue for whoever owns the content. */
function Inner() {
  const bot = useBot();
  const toast = useToast();
  const [kb, setKb] = useUrlState<string>("kb", bot);
  const [status, setStatus] = useUrlState<Status>("status", "open");
  const [days, setDays] = useUrlState<string>("days", "30");
  const [openId, setOpenId] = useState<number | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const ov = useApi<Overview>(`/api/signal/overview?days=${days}`, 30000);
  const list = useApi<{ topics: Topic[] }>(`/api/signal/topics?kb=${kb}&status=${status}&days=${days}`, 30000);
  const all = useApi<{ topics: Topic[] }>(`/api/signal/topics?kb=${kb}&status=all&days=${days}`, 30000);
  const counts = (all.data?.topics ?? []).reduce<Record<string, number>>((a, t) => ({ ...a, [t.status]: (a[t.status] ?? 0) + 1 }), {});
  const here = ov.data?.kbs.find((k) => k.key === kb);
  const reload = () => { list.reload(); all.reload(); ov.reload(); };

  const merge = async () => {
    if (picked.length < 2) return;
    const [into, ...rest] = [...picked].sort((a, b) => (list.data?.topics.find((t) => t.id === b)?.count ?? 0) - (list.data?.topics.find((t) => t.id === a)?.count ?? 0));
    try {
      await api("/api/signal/topics/merge", { body: { into, ids: rest } });
      setPicked([]);
      reload();
      toast(`Merged ${plural(picked.length, "topic")}`);
    } catch (e) { toast(e instanceof Error ? e.message : "Couldn't merge", true); }
  };
  const refresh = async () => {
    try { await api("/api/signal/refresh", { body: {} }); toast("Refreshing from AgentScope. This takes a minute."); }
    catch (e) { toast(e instanceof Error ? e.message : "Couldn't refresh", true); }
  };

  return (
    <Page>
      <PageHeader title="Signal"
        description="What people asked the chatbots and phone agents that they couldn't answer well, grouped by subject. AgentScope judges every answer; the ones that missed come here. File a topic as a Worklog issue for whoever owns the content, and see whether people keep asking once it's done."
        actions={<div className="flex items-center gap-2">
          {ov.data?.last_run && <span className="text-xs text-neutral-500">Updated {ago(ov.data.last_run)}</span>}
          <Button size="sm" onClick={refresh}><RefreshCw className="size-3.5" /> Refresh</Button>
        </div>} />

      {ov.data && !ov.data.enabled && (
        <Card className="mb-5 px-5 py-3 text-[13px]">Signal isn&apos;t connected to AgentScope yet (AGENTSCOPE_API_URL and AGENTSCOPE_SERVICE_TOKEN on the server).</Card>
      )}
      {ov.data?.last_error && <ErrorNote>The last refresh failed: {ov.data.last_error}</ErrorNote>}

      {(ov.data?.kbs.length ?? 0) > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {ov.data!.kbs.map((k) => (
            <button key={k.key} onClick={() => { setKb(k.key); setPicked([]); }}
              className={cn("rounded-xl border px-3.5 py-2 text-left transition-colors", kb === k.key ? "border-brand bg-brand/5" : "border-line bg-white hover:bg-subtle")}>
              <div className="text-[13px] font-medium">{k.name}</div>
              <div className="text-xs text-neutral-500">{plural(k.open_topics, "open topic")} · {plural(k.recent, "question")} in {days} days</div>
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPicked([]); }} items={[
          { value: "open", label: "Open", count: counts.open }, { value: "filed", label: "Filed", count: counts.filed },
          { value: "resolved", label: "Resolved", count: counts.resolved }, { value: "dismissed", label: "Dismissed", count: counts.dismissed },
          { value: "all", label: "All" }]} />
        <select value={days} onChange={(e) => setDays(e.target.value)} className="h-9 rounded-[10px] border border-line bg-white px-3 text-sm">
          <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="0">All time</option>
        </select>
        {picked.length > 1 && <Button size="sm" onClick={merge}><Merge className="size-3.5" /> Merge {picked.length} topics</Button>}
        {here && <span className="ml-auto text-xs text-neutral-500">{plural(here.items, "question")} in all</span>}
      </div>

      {list.error ? <ErrorNote>{String(list.error)}</ErrorNote> : !list.data ? <Loading /> : list.data.topics.length === 0 ? (
        <Empty icon={<Radar className="size-5" />} title={status === "open" ? "Nothing open" : "No topics here"}>
          {status === "open" ? "Every question the assistants missed is filed, resolved or dismissed, or none came in." : "Try another tab or a longer period."}
        </Empty>
      ) : (
        <Card className="divide-y divide-line">
          {list.data.topics.map((t) => (
            <div key={t.id} className="flex items-start gap-3 px-4 py-3 hover:bg-subtle/60">
              <input type="checkbox" className="mt-1.5" checked={picked.includes(t.id)} aria-label="Pick to merge"
                onChange={(e) => setPicked((p) => e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id))} />
              <button onClick={() => setOpenId(t.id)} className="min-w-0 flex-1 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-medium">{t.title}</span>
                  <Badge tone={STATUS_TONE[t.status]} dot>{STATUS_LABEL[t.status]}</Badge>
                  {t.issue && <Badge tone="outline">{t.issue.key} · {t.issue.status_label}</Badge>}
                  {t.status === "resolved" && t.asked_after_resolved > 0 && <Badge tone="orange">{plural(t.asked_after_resolved, "question")} since done</Badge>}
                </div>
                <div className="mt-0.5 line-clamp-1 text-[13px] text-neutral-600">{t.summary || `“${t.sample}”`}</div>
                <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-neutral-500">
                  {Object.entries(t.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => <Badge key={k} tone={KIND_TONE[k] ?? "neutral"}>{ov.data?.labels[k] ?? k} {n}</Badge>)}
                  {Object.entries(t.channels).map(([c, n]) => <span key={c} className="inline-flex items-center gap-1">{c.startsWith("Phone") ? <Phone className="size-3" /> : <MessageSquare className="size-3" />}{c} {n}</span>)}
                  {t.last_asked_at && <span>· last asked {ago(t.last_asked_at)}</span>}
                </div>
              </button>
              <div className="w-20 shrink-0 text-right">
                <div className="text-lg font-semibold tabular-nums">{days === "0" ? t.count : t.recent}</div>
                <div className="text-[11px] text-neutral-500">{days === "0" ? "asked" : `in ${days} days`}{days !== "0" && t.count !== t.recent ? ` · ${t.count} all` : ""}</div>
              </div>
            </div>
          ))}
        </Card>
      )}

      {openId !== null && <TopicDrawer id={openId} onClose={() => setOpenId(null)} onChanged={reload} topics={list.data?.topics ?? []} />}
    </Page>
  );
}

function TopicDrawer({ id, onClose, onChanged, topics }: { id: number; onClose: () => void; onChanged: () => void; topics: Topic[] }) {
  const toast = useToast();
  const d = useApi<{ topic: Topic; items: Item[] }>(`/api/signal/topics/${id}`);
  const [filing, setFiling] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const t = d.data?.topic;

  const act = async (path: string, body: unknown, done: string) => {
    try {
      await api(path, { body });
      d.reload();
      onChanged();
      toast(done);
    } catch (e) { toast(e instanceof Error ? e.message : "Couldn't do that", true); }
  };

  return (
    <Drawer title={t?.title ?? "Topic"} subtitle={t ? `${plural(t.count, "question")} · first ${dateTime(t.first_asked_at)} · last ${ago(t.last_asked_at)}` : undefined} onClose={onClose}>
      {!d.data ? <Loading /> : (
        <div className="space-y-5">
          {t!.summary && <p className="text-[14px] text-neutral-700">{t!.summary}</p>}

          <div className="flex flex-wrap gap-2">
            {t!.status === "open" && <Button variant="primary" size="sm" onClick={() => setFiling(true)}><ClipboardList className="size-3.5" /> File as a Worklog issue</Button>}
            {t!.issue && <Link href={`/work/i/${t!.issue.key}`} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-white px-3 text-[13px] hover:bg-subtle">
              {t!.issue.done ? <CircleCheck className="size-3.5 text-emerald-600" /> : <ExternalLink className="size-3.5" />} {t!.issue.key} · {t!.issue.status_label}</Link>}
            {t!.status === "open" && <Button size="sm" onClick={() => setDismissing(true)}><XCircle className="size-3.5" /> Dismiss</Button>}
            {t!.status === "dismissed" && <Button size="sm" onClick={() => act(`/api/signal/topics/${id}/status`, { status: "open" }, "Opened again")}><RotateCcw className="size-3.5" /> Open again</Button>}
            <Button size="sm" onClick={() => setRenaming(true)}><Pencil className="size-3.5" /> Rename</Button>
          </div>

          {t!.status === "dismissed" && <Card className="px-4 py-2.5 text-[13px]">Dismissed by {t!.dismissed_by}{t!.dismissed_reason ? `: ${t!.dismissed_reason}` : ""}. New questions on this subject still come here.</Card>}
          {t!.status === "resolved" && (
            <Card className="px-4 py-2.5 text-[13px]">
              {t!.issue?.key} is done. {t!.asked_after_resolved > 0
                ? <span className="text-orange-700">{plural(t!.asked_after_resolved, "question")} came in after that: check the KB really answers it now.</span>
                : "No one has asked since."}
            </Card>
          )}

          <div>
            <div className="mb-2 text-[13px] font-medium text-neutral-700">What people asked</div>
            <div className="space-y-2.5">
              {d.data.items.map((i) => (
                <Card key={i.id} className="px-4 py-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-medium">{i.question}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                        <Badge tone={KIND_TONE[i.failure_type] ?? "neutral"}>{i.failure_label}</Badge>
                        <span>{i.channel} · {i.agent} · {dateTime(i.asked_at)}</span>
                      </div>
                    </div>
                    <MoveMenu item={i} topics={topics.filter((x) => x.id !== id)} onMoved={() => { d.reload(); onChanged(); }} />
                  </div>
                  <details className="mt-2 text-[13px]">
                    <summary className="cursor-pointer text-neutral-600">What the assistant said, and why it missed</summary>
                    <div className="mt-2 whitespace-pre-wrap rounded-lg bg-subtle px-3 py-2 text-neutral-700">{i.answer}</div>
                    {i.root_cause && <div className="mt-2 text-neutral-600"><span className="font-medium">Why: </span>{i.root_cause}</div>}
                    {i.suggested_answer && <div className="mt-2"><div className="font-medium text-neutral-700">Suggested answer (AI, check the facts)</div>
                      <div className="mt-1 whitespace-pre-wrap text-neutral-700">{i.suggested_answer}</div></div>}
                  </details>
                </Card>
              ))}
            </div>
          </div>
        </div>
      )}
      {filing && t && <FileModal topic={t} onClose={() => setFiling(false)} onDone={() => { setFiling(false); d.reload(); onChanged(); }} />}
      {dismissing && <ReasonModal onClose={() => setDismissing(false)} onSave={(reason) => { setDismissing(false); act(`/api/signal/topics/${id}/status`, { status: "dismissed", reason }, "Dismissed"); }} />}
      {renaming && t && <RenameModal title={t.title} onClose={() => setRenaming(false)} onSave={(title) => { setRenaming(false); act(`/api/signal/topics/${id}/rename`, { title }, "Renamed"); }} />}
    </Drawer>
  );
}

function MoveMenu({ item, topics, onMoved }: { item: Item; topics: Topic[]; onMoved: () => void }) {
  const toast = useToast();
  const move = async (topic_id: number | null) => {
    try { await api(`/api/signal/items/${item.id}/move`, { body: topic_id === null ? {} : { topic_id } }); onMoved(); toast("Moved"); }
    catch (e) { toast(e instanceof Error ? e.message : "Couldn't move it", true); }
  };
  return (
    <select value="" aria-label="Move this question" title="Move this question to another topic"
      onChange={(e) => { const v = e.target.value; if (v) move(v === "new" ? null : Number(v)); }}
      className="h-7 max-w-36 shrink-0 rounded-lg border border-line bg-white px-1.5 text-xs text-neutral-600">
      <option value="">Move…</option>
      <option value="new">To a new topic</option>
      {topics.slice(0, 40).map((t) => <option key={t.id} value={t.id}>{t.title.slice(0, 60)}</option>)}
    </select>
  );
}

function FileModal({ topic, onClose, onDone }: { topic: Topic; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data } = useApi<{ projects: Project[] }>("/api/signal/projects");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [assignee, setAssignee] = useState<number | null>(null);
  const [priority, setPriority] = useState("medium");
  const [title, setTitle] = useState(`KB gap: ${topic.title}`);
  const [busy, setBusy] = useState(false);
  const project = data?.projects.find((p) => p.id === (projectId ?? data?.projects[0]?.id));
  const save = async () => {
    if (!project) return;
    setBusy(true);
    try {
      const r = await api<{ issue: Issue }>(`/api/signal/topics/${topic.id}/file`, { body: { project_id: project.id, assignee_id: assignee, priority, title } });
      toast(`Filed as ${r.issue.key}`);
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : "Couldn't file it", true); setBusy(false); }
  };
  return (
    <Modal title="File as a Worklog issue" onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" busy={busy} disabled={!project} onClick={save}>File issue</Button></>}>
      {!data ? <Loading /> : data.projects.length === 0 ? (
        <p className="text-[13px]">You aren&apos;t an editor of any Worklog project. <Link href="/work/projects?new=1" className="text-brand hover:underline">Create a project</Link> first.</p>
      ) : (
        <div className="space-y-3">
          <div><Label>Title</Label><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div><Label>Project</Label>
            <select className={inputCls} value={project?.id ?? ""} onChange={(e) => { setProjectId(Number(e.target.value)); setAssignee(null); }}>
              {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.key})</option>)}
            </select></div>
          <div><Label>Assign to</Label>
            <select className={inputCls} value={assignee ?? ""} onChange={(e) => setAssignee(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Nobody yet</option>
              {project?.people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select></div>
          <div><Label>Priority</Label>
            <select className={inputCls} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="lowest">Lowest</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="highest">Highest</option>
            </select></div>
          <p className="text-xs text-neutral-500">The issue lists the questions, what the assistant said, and AgentScope&apos;s suggested answer. When it&apos;s done, this topic shows as resolved.</p>
        </div>
      )}
    </Modal>
  );
}

function ReasonModal({ onClose, onSave }: { onClose: () => void; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal title="Dismiss this topic" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onSave(reason)}>Dismiss</Button></>}>
      <Label>Why (optional)</Label>
      <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Not something this KB should answer" autoFocus />
    </Modal>
  );
}

function RenameModal({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (t: string) => void }) {
  const [v, setV] = useState(title);
  return (
    <Modal title="Rename topic" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!v.trim()} onClick={() => onSave(v.trim())}>Save</Button></>}>
      <input className={inputCls} value={v} onChange={(e) => setV(e.target.value)} autoFocus />
    </Modal>
  );
}

