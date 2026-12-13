"use client";
/* From Claude: every Claude Code session, imported claude.ai chat and log that came in, and what Orbit did with it.
   Imported chats wait here until you pick them; anything Orbit changed can be undone. */
import { BookOpen, Eye, FileUp, FolderOpen, Loader2, Play, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { API, api, useApi } from "@/lib/api";
import { ago, cn } from "@/lib/utils";
import { Button, Card, Drawer, Empty, ErrorNote, inputCls, Loading, Modal, Tabs, useToast } from "@/components/ui";
import { useWork } from "@/components/work/shell";

type Session = {
  id: number; origin: string; origin_label: string; title: string; folder: string | null; summary: string; status: string; note: string;
  project_id: number | null; project: string | null; has_text: boolean; chars: number; started_at: string | null; created_at: string; updated_at: string; changes: number;
};
type Inbox = { sessions: Session[]; counts: Record<string, number> };
type Tab = "" | "waiting" | "applied" | "nothing" | "error";

const STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: "Queued", tone: "bg-blue-50 text-blue-700" }, reading: { label: "Reading…", tone: "bg-blue-50 text-blue-700" },
  applied: { label: "Filed", tone: "bg-emerald-50 text-emerald-700" }, nothing: { label: "Nothing to record", tone: "bg-neutral-100 text-neutral-600" },
  waiting: { label: "Waiting to be picked", tone: "bg-amber-50 text-amber-700" }, error: { label: "Couldn't read", tone: "bg-orange-50 text-orange-700" },
  undone: { label: "Undone", tone: "bg-neutral-100 text-neutral-500" },
};

export default function InboxPage() {
  return <Suspense fallback={<Loading />}><InboxInner /></Suspense>;
}

function InboxInner() {
  const params = useSearchParams();
  const toast = useToast();
  const { projects } = useWork();
  const [tab, setTab] = useState<Tab>(() => (params.get("tab") as Tab) ?? "");
  const { data, error, reload } = useApi<Inbox>(`/api/orbit/inbox${tab ? `?status=${tab}` : ""}`, 8000);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [into, setInto] = useState("");
  const [busy, setBusy] = useState("");
  const [view, setView] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);

  const editable = (projects ?? []).filter((p) => p.can_edit);
  const c = data?.counts ?? {};
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const waiting = (data?.sessions ?? []).filter((s) => s.status === "waiting");
  const run = async (what: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(what);
    try { await fn(); if (ok) toast(ok); reload(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(""); }
  };
  const read = (ids: number[]) => run(`read-${ids.join(",")}`, async () => {
    const r = await api<{ queued: number }>("/api/orbit/sessions/read", { body: { session_ids: ids, project_id: into ? Number(into) : null } });
    setPicked(new Set());
    toast(r.queued ? `Reading ${r.queued} chat${r.queued > 1 ? "s" : ""}. They'll be filed in a minute.` : "Nothing to read");
  });
  const flip = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="mx-auto w-full max-w-[1120px] px-8 py-7">
      <div className="flex flex-wrap items-start gap-4 pb-5">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-tight">From Claude</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Claude Code sessions, imported claude.ai chats and things you logged, and what Orbit did with each. Everything it changed can be undone.</p>
        </div>
        <div className="ml-auto flex gap-2">
          <Button onClick={() => setImporting(true)}><FileUp className="size-4" /> Import claude.ai chats</Button>
          <Link href="/work/connect" className="inline-flex h-9 items-center rounded-[10px] border border-line bg-white px-3.5 text-sm font-medium hover:bg-subtle">Connect Claude</Link>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={(v) => { setTab(v); setPicked(new Set()); }} items={[
          { value: "", label: "All", count: total }, { value: "waiting", label: "Waiting to be picked", count: c.waiting ?? 0 },
          { value: "applied", label: "Filed", count: c.applied ?? 0 }, { value: "nothing", label: "Nothing to record", count: c.nothing ?? 0 },
          { value: "error", label: "Errors", count: c.error ?? 0 },
        ]} />
      </div>
      {!!waiting.length && (
        <Card className="mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={waiting.every((s) => picked.has(s.id))} onChange={(e) => setPicked(e.target.checked ? new Set(waiting.map((s) => s.id)) : new Set())} />
            {picked.size ? `${picked.size} picked` : `Pick from ${waiting.length} waiting`}
          </label>
          <span className="flex-1" />
          <select className={cn(inputCls, "h-8 w-auto max-w-64 text-[13px]")} value={into} onChange={(e) => setInto(e.target.value)} aria-label="File into">
            <option value="">Let Orbit pick the project</option>
            {editable.map((p) => <option key={p.id} value={p.id}>File into {p.key} · {p.name}</option>)}
          </select>
          <Button size="sm" variant="primary" disabled={!picked.size} busy={busy.startsWith("read-")} onClick={() => read([...picked])}><Play className="size-3.5" /> Read picked</Button>
        </Card>
      )}
      {error && !data ? <ErrorNote>{error}</ErrorNote> : !data ? <Loading /> : !data.sessions.length ? (
        <Card><Empty icon={<BookOpen className="size-5" />} title={tab ? "Nothing here" : "Nothing from Claude yet"}>
          {tab ? "Try another tab." : "Connect Claude Code (sessions sync on their own), add the connector to claude.ai, or import your claude.ai chats."}
        </Empty></Card>
      ) : (
        <div className="space-y-2.5">
          {data.sessions.map((s) => {
            const st = STATUS[s.status] ?? { label: s.status, tone: "bg-neutral-100 text-neutral-600" };
            return (
              <Card key={s.id} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  {s.status === "waiting" && <input type="checkbox" className="mt-1" checked={picked.has(s.id)} onChange={() => flip(s.id)} aria-label={`Pick ${s.title}`} />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[11px] font-semibold text-neutral-600">{s.origin_label}</span>
                      <span className="min-w-0 truncate text-[14px] font-medium">{s.title}</span>
                      <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", st.tone)}>{s.status === "reading" && <Loader2 className="mr-1 inline size-3 animate-spin" />}{st.label}</span>
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
                      {s.folder && <span className="flex items-center gap-1"><FolderOpen className="size-3" />{s.folder}</span>}
                      {s.project && <span>→ {s.project}</span>}
                      {s.changes > 0 && <span>{s.changes} change{s.changes > 1 ? "s" : ""}</span>}
                      <span>{ago(s.updated_at)}</span>
                    </p>
                    {s.summary && <p className="mt-1.5 text-[13px] leading-snug">{s.summary}</p>}
                    {s.note && <p className={cn("mt-1 text-[12px]", s.status === "error" ? "text-orange-700" : "text-muted")}>{s.note}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {s.has_text && <Button size="sm" variant="ghost" onClick={() => setView(s.id)}><Eye className="size-3.5" /> View</Button>}
                    {s.has_text && s.status !== "reading" && s.status !== "new" && (
                      <Button size="sm" variant="ghost" busy={busy === `read-${s.id}`} onClick={() => read([s.id])}><Play className="size-3.5" /> {s.status === "waiting" ? "Read now" : "Read again"}</Button>
                    )}
                    {s.changes > 0 && (
                      <Button size="sm" variant="ghost" busy={busy === `undo-${s.id}`} onClick={() => run(`undo-${s.id}`, () => api(`/api/orbit/sessions/${s.id}/undo`, { body: {} }), "Its changes were undone")}>
                        <Undo2 className="size-3.5" /> Undo
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" title="Forget this session (the work it filed stays)" busy={busy === `del-${s.id}`}
                      onClick={() => { if (confirm("Forget this session? Its text is deleted; the issues and updates it made stay.")) run(`del-${s.id}`, () => api(`/api/orbit/sessions/${s.id}?keep_work=true`, { method: "DELETE" }), "Forgotten"); }}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {view != null && <SessionText id={view} onClose={() => setView(null)} />}
      {importing && <ImportExport onClose={() => setImporting(false)} onDone={() => { setImporting(false); setTab("waiting"); reload(); }} />}
    </div>
  );
}

function SessionText({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, error } = useApi<Session & { text: string }>(`/api/orbit/sessions/${id}`);
  return (
    <Drawer title={data?.title ?? "Session"} subtitle={data ? `${data.origin_label}${data.folder ? ` · ${data.folder}` : ""} · ${data.chars.toLocaleString()} characters` : undefined} onClose={onClose}>
      {error ? <ErrorNote>{error}</ErrorNote> : !data ? <Loading /> : (
        <>
          {data.chars > 50000 && <p className="mb-3 text-xs text-muted">Showing the last 50,000 characters.</p>}
          <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed">{data.text}</pre>
        </>
      )}
    </Drawer>
  );
}

function ImportExport({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async () => {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch(`${API}/api/orbit/import/claude-ai`, { method: "POST", body: fd, credentials: "include" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : `Import failed (${r.status})`);
      toast(`${j.added} new chat${j.added === 1 ? "" : "s"}${j.updated ? `, ${j.updated} updated` : ""}. Pick the ones to read.`);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Import claude.ai chats" width="max-w-lg" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!file} onClick={send}>Import</Button></>}>
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">
        <li>In claude.ai, open <b>Settings → Privacy → Export data</b>.</li>
        <li>Claude emails you a link; it downloads a <b>.zip</b> file.</li>
        <li>Choose that .zip here (or the <code className="rounded bg-neutral-100 px-1 text-[12px]">conversations.json</code> inside it).</li>
      </ol>
      <p className="mt-3 text-[13px] text-muted">Nothing is read yet: your chats wait under <b>Waiting to be picked</b>, and only the ones you pick are read into your projects.</p>
      <input type="file" accept=".zip,.json,application/zip,application/json" className="mt-4 block w-full text-[13px] file:mr-3 file:rounded-lg file:border file:border-line file:bg-white file:px-3 file:py-1.5 file:text-[13px] file:font-medium"
        onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      {err && <p className="mt-3 text-sm text-orange-600">{err}</p>}
    </Modal>
  );
}
