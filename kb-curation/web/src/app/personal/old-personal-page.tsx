// Replaced by projects (/personal and /personal/[id]); kept, not routed.
"use client";
import { AlertTriangle, ArrowLeft, BookOpenCheck, Check, Download, FileText, History, Loader2, Lock, MessageSquarePlus, NotebookPen, Pencil, RefreshCw, Search, Send, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { API, api, useApi } from "@/lib/api";
import { Button, ErrorNote, inputCls, Loading, ToastProvider, useToast } from "@/components/ui";
import { ago, cn } from "@/lib/utils";

/* Personal KB: a private knowledge base for the signed-in person. Upload files, write notes, pick what to ask, chat. */

type Source = {
  id: number; kind: "file" | "note"; title: string; filename: string | null; size: number; status: "indexing" | "ready" | "error"; error: string | null;
  chars: number; chunks: number; embedded: boolean; updated_at: string; text?: string; cut?: boolean;
};
type Sources = { sources: Source[]; ai: boolean; max_file_mb: number; types: string[]; bytes: number };
type Cite = { n: number; source_id: number; title: string; snippet: string };
type Msg = { id: number; role: "user" | "assistant"; content: string; citations: Cite[]; source_ids: number[] };
type Chat = { id: number; title: string; updated_at: string };

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const kindOf = (s: Source) => (s.kind === "note" ? "Note" : (s.filename?.split(".").pop() ?? "file").toUpperCase());

export default function PersonalPage() {
  return <ToastProvider><Personal /></ToastProvider>;
}

function Personal() {
  const toast = useToast();
  const list = useApi<Sources>("/api/personal/sources");
  const chats = useApi<Chat[]>("/api/personal/chats");
  const me = useApi<{ name: string }>("/api/me");
  const [off, setOff] = useState<Set<number>>(new Set());          // sources left out of answers
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<{ id: number; snippet?: string } | "new-note" | null>(null);
  const [chatId, setChatId] = useState<number | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [history, setHistory] = useState(false);
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const all = useMemo(() => list.data?.sources ?? [], [list.data]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, asking]);
  const reading = all.some((s) => s.status === "indexing");
  const reloadList = list.reload;
  useEffect(() => {                                              // refresh only while a source is being read
    if (!reading) return;
    const t = setInterval(reloadList, 2500);
    return () => clearInterval(t);
  }, [reading, reloadList]);

  // unsaved text in the open note: ask before it is thrown away
  const dirty = useRef(false);
  const show = (next: { id: number; snippet?: string } | "new-note" | null) => {
    if (dirty.current && !window.confirm("Discard the changes you have not saved?")) return false;
    dirty.current = false;
    setOpen(next);
    return true;
  };
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const ready = all.filter((s) => s.status === "ready" && s.chunks > 0);
  const picked = ready.filter((s) => !off.has(s.id));
  const shown = all.filter((s) => !find.trim() || `${s.title} ${s.filename ?? ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  const toggle = (id: number) => setOff((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const upload = async (files: FileList | File[]) => {
    const arr = [...files];
    setUploading(arr.length);
    let ok = 0;
    for (const f of arr) {
      try {
        const r = await fetch(`${API}/api/personal/sources/upload?filename=${encodeURIComponent(f.name)}`, { method: "POST", body: f, credentials: "include",
          headers: { "Content-Type": "application/octet-stream", "X-File-Type": f.type } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.detail === "string" ? j.detail : r.status === 413 ? `${f.name} is larger than ${list.data?.max_file_mb ?? 25} MB.` : `Could not upload ${f.name} (${r.status})`);
        ok++;
      } catch (e) { toast((e as Error).message, true); }
      setUploading((n) => n - 1);
    }
    setUploading(0);
    if (ok) toast(`${ok} ${ok === 1 ? "file" : "files"} added. Reading ${ok === 1 ? "it" : "them"} now.`);
    list.reload();
    if (file.current) file.current.value = "";
  };

  const loadChat = async (id: number) => {
    if (asking) return;                                          // the answer on its way belongs to the chat that is open
    try {
      const c = await api<{ messages: Msg[] }>(`/api/personal/chats/${id}`);
      if (!show(null)) return;
      setChatId(id); setMsgs(c.messages); setHistory(false);
    } catch (e) { toast((e as Error).message, true); }
  };
  const newChat = () => { if (asking || !show(null)) return; setChatId(null); setMsgs([]); setHistory(false); };
  const dropChat = async (id: number) => {
    if (!window.confirm("Delete this chat? This cannot be undone.")) return;
    try { await api(`/api/personal/chats/${id}`, { method: "DELETE" }); if (id === chatId) newChat(); chats.reload(); } catch (e) { toast((e as Error).message, true); }
  };
  const ask = async () => {
    const q = question.trim();
    if (!q || asking) return;
    if (!picked.length) { toast(ready.length ? "Tick at least one source to answer from." : "Add a file or a note first.", true); return; }
    if (!show(null)) return;
    setQuestion(""); setAsking(true);
    setMsgs((m) => [...m, { id: -Date.now(), role: "user", content: q, citations: [], source_ids: [] }]);
    try {
      const r = await api<{ chat: Chat; message: Msg }>("/api/personal/ask", { body: { question: q, chat_id: chatId, source_ids: picked.length === ready.length ? [] : picked.map((s) => s.id) } });
      setChatId(r.chat.id); setMsgs((m) => [...m, r.message]); chats.reload();
    } catch (e) { toast((e as Error).message, true); setMsgs((m) => m.slice(0, -1)); setQuestion(q); } finally { setAsking(false); }
  };

  return (
    <div className="flex h-full flex-col bg-subtle"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) upload(e.dataTransfer.files); }}>
      <header className="shrink-0 bg-[#161616] text-white">
        <div className="flex items-center gap-2.5 px-6 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-brand"><BookOpenCheck className="size-4" /></div>
            <span className="text-[15px] font-semibold tracking-tight">KB Curation</span>
          </Link>
          <span className="ml-2 flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-neutral-300"><Lock className="size-3" /> Personal KB{me.data ? ` · ${me.data.name}` : ""}</span>
          <Link href="/" className="ml-auto flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] text-neutral-300 hover:bg-white/10 hover:text-white"><ArrowLeft className="size-3.5" /> All knowledge bases</Link>
        </div>
      </header>
      <input ref={file} type="file" multiple className="hidden" accept={list.data?.types.join(",")} onChange={(e) => e.target.files?.length && upload(e.target.files)} />

      <div className="grid min-h-0 flex-1 grid-cols-[360px_minmax(0,1fr)] gap-4 p-4">
        {/* sources */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-white">
          <div className="border-b border-line p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">My sources</h2>
              <span className="text-xs tabular-nums text-muted">{all.length ? `${all.length} · ${size(list.data?.bytes ?? 0)}` : ""}</span>
            </div>
            <p className="mt-1 flex items-start gap-1.5 text-xs text-muted"><Lock className="mt-0.5 size-3 shrink-0" /> Private to you. No one else can see, search or ask your sources, admins included.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="primary" busy={uploading > 0} onClick={() => file.current?.click()}><Upload className="size-4" /> Upload files</Button>
              <Button onClick={() => show("new-note")}><NotebookPen className="size-4" /> New note</Button>
            </div>
            {all.length > 5 && <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
              <input className={cn(inputCls, "pl-9")} placeholder="Find a source" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>}
          </div>
          {ready.length > 1 && <div className="flex items-center justify-between border-b border-line px-4 py-2 text-xs text-muted">
            <span>Answering from {picked.length} of {ready.length}</span>
            <button className="font-medium text-ink hover:underline" onClick={() => setOff(picked.length === ready.length ? new Set(ready.map((s) => s.id)) : new Set())}>{picked.length === ready.length ? "Untick all" : "Tick all"}</button>
          </div>}
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
            {list.error && !list.data && <ErrorNote>{list.error}</ErrorNote>}
            {!list.data ? (!list.error && <Loading />) : all.length === 0 ? (
              <button onClick={() => file.current?.click()} className="m-2 flex w-[calc(100%-16px)] flex-col items-center rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center hover:bg-subtle">
                <Upload className="size-5 text-neutral-400" />
                <span className="mt-2 text-sm font-medium">Drop files here or choose them</span>
                <span className="mt-1 text-xs text-muted">PDF, Word, PowerPoint, Excel, HTML or text, up to {list.data.max_file_mb} MB each</span>
              </button>
            ) : shown.map((s) => {
              const on = typeof open === "object" && open?.id === s.id;
              const usable = s.status === "ready" && s.chunks > 0;
              return (
                <div key={s.id} className={cn("group flex items-start gap-2.5 rounded-xl px-2 py-2", on ? "bg-neutral-100" : "hover:bg-subtle")}>
                  <button aria-label={off.has(s.id) ? `Answer from ${s.title}` : `Leave ${s.title} out of answers`} aria-pressed={usable && !off.has(s.id)} disabled={!usable} onClick={() => toggle(s.id)}
                    className={cn("mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-md border", !usable ? "border-neutral-200 bg-neutral-100" : off.has(s.id) ? "border-neutral-300 bg-white" : "border-ink bg-ink text-white")}>
                    {usable && !off.has(s.id) && <Check className="size-3" strokeWidth={3} />}
                  </button>
                  <button className="min-w-0 flex-1 text-left" onClick={() => show({ id: s.id })}>
                    <span className="flex items-center gap-1.5 text-[13px] font-medium">
                      {s.kind === "note" ? <NotebookPen className="size-3.5 shrink-0 text-amber-600" /> : <FileText className="size-3.5 shrink-0 text-blue-600" />}
                      <span className="truncate">{s.title}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                      {s.status === "indexing" ? <><Loader2 className="size-3 animate-spin" /> Reading and indexing…</>
                        : s.status === "error" ? <span className="flex items-center gap-1 text-orange-700"><AlertTriangle className="size-3" /> {s.error}</span>
                        : <>{kindOf(s)} · {s.kind === "file" ? size(s.size) : `${s.chars.toLocaleString()} characters`} · {ago(s.updated_at)}</>}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          {list.data && !list.data.ai && <p className="border-t border-line px-4 py-2 text-xs text-orange-800">The AI is off on this server: sources are found by keywords and answers show the matching passages.</p>}
        </section>

        {/* chat, or the source that is open */}
        <section className="relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-white">
          {open && (
            <SourceView key={open === "new-note" ? "new" : open.id} id={open === "new-note" ? null : open.id} snippet={open === "new-note" ? undefined : open.snippet}
              onDirty={(d) => { dirty.current = d; }}
              onClose={() => show(null)} onSaved={(s) => { dirty.current = false; list.reload(); setOpen({ id: s.id }); }} onGone={() => { dirty.current = false; setOpen(null); list.reload(); }} />
          )}
          {/* the chat stays mounted behind an open source, so it is where you left it when you come back */}
          <div className={cn("flex min-h-0 flex-1 flex-col", open && "hidden")}>
              <div className="flex items-center gap-2 border-b border-line px-5 py-3">
                <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{chatId ? chats.data?.find((c) => c.id === chatId)?.title ?? "Chat" : "Ask your sources"}</h2>
                <Button size="sm" disabled={asking} onClick={() => setHistory((h) => !h)}><History className="size-3.5" /> Chats{chats.data?.length ? ` (${chats.data.length})` : ""}</Button>
                <Button size="sm" disabled={asking} onClick={newChat}><MessageSquarePlus className="size-3.5" /> New chat</Button>
              </div>
              {history && (
                <div className="absolute right-4 top-14 z-20 max-h-[60%] w-80 overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-lg">
                  {!chats.data?.length ? <p className="px-3 py-4 text-center text-xs text-muted">No chats yet.</p> : chats.data.map((c) => (
                    <div key={c.id} className={cn("group flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-neutral-100", c.id === chatId && "bg-neutral-100")}>
                      <button className="min-w-0 flex-1 text-left" onClick={() => loadChat(c.id)}>
                        <span className="block truncate text-[13px] font-medium">{c.title}</span>
                        <span className="block text-xs text-muted">{ago(c.updated_at)}</span>
                      </button>
                      <button aria-label={`Delete chat ${c.title}`} onClick={() => dropChat(c.id)} className="rounded-md p-1 text-neutral-400 hover:bg-white hover:text-brand"><Trash2 className="size-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}
              <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-5">
                {msgs.length === 0 ? (
                  <div className="mx-auto max-w-lg pt-16 text-center">
                    <div className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-ink text-white"><Lock className="size-5" /></div>
                    <h3 className="mt-4 text-lg font-semibold tracking-tight">Your Personal KB</h3>
                    <p className="mt-1.5 text-sm text-muted">
                      {ready.length ? "Ask a question. The answer comes only from the sources you tick on the left, and every fact shows the source it came from."
                        : "Upload files or write notes on the left. Once they are read, ask questions and get answers only from them."}
                    </p>
                  </div>
                ) : (
                  <div className="mx-auto max-w-3xl space-y-5">
                    {msgs.map((m) => m.role === "user" ? (
                      <div key={m.id} className="flex justify-end"><p className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-sm text-white">{m.content}</p></div>
                    ) : (
                      <div key={m.id}>
                        <div className="rounded-2xl rounded-bl-md border border-line bg-subtle px-4 py-3 text-sm leading-relaxed"><Answer text={m.content} cites={m.citations} onCite={(c) => setOpen({ id: c.source_id, snippet: c.snippet })} /></div>
                        {m.citations.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">
                          {m.citations.map((c) => (
                            <button key={c.n} onClick={() => setOpen({ id: c.source_id, snippet: c.snippet })} title={c.snippet.slice(0, 300)} className="flex max-w-[260px] items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-xs hover:border-neutral-400">
                              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-ink text-[10px] font-semibold text-white">{c.n}</span>
                              <span className="truncate">{c.title}</span>
                            </button>
                          ))}
                        </div>}
                      </div>
                    ))}
                    {asking && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Searching {picked.length} {picked.length === 1 ? "source" : "sources"}…</p>}
                    <div ref={end} />
                  </div>
                )}
              </div>
              <div className="border-t border-line p-4">
                <div className="mx-auto max-w-3xl">
                  <div className="flex items-end gap-2 rounded-2xl border border-line bg-white p-2 focus-within:border-neutral-400">
                    <textarea rows={1} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={ready.length ? "Ask your sources a question" : "Add a source first"}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } }}
                      className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400" />
                    <Button variant="primary" busy={asking} disabled={!question.trim()} onClick={ask} aria-label="Ask"><Send className="size-4" /></Button>
                  </div>
                  <p className="mt-1.5 px-1 text-xs text-muted">
                    {!ready.length ? "No source is ready yet." : picked.length === ready.length ? `Answering from all ${ready.length} ${ready.length === 1 ? "source" : "sources"}.` : `Answering from ${picked.length} of ${ready.length} sources: ${picked.slice(0, 3).map((s) => s.title).join(", ")}${picked.length > 3 ? "…" : ""}`}
                  </p>
                </div>
              </div>
          </div>
        </section>
      </div>
      {drag && <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-ink/40"><p className="rounded-2xl bg-white px-8 py-6 text-base font-semibold shadow-xl">Drop to add to your Personal KB</p></div>}
    </div>
  );
}

/** The answer text with **bold**, line breaks and its [n] citations as buttons. */
function Answer({ text, cites, onCite }: { text: string; cites: Cite[]; onCite: (c: Cite) => void }) {
  const by = new Map(cites.map((c) => [c.n, c]));
  return (
    <div className="space-y-2">
      {text.split(/\n{2,}/).map((para, i) => (
        <p key={i} className="whitespace-pre-wrap">
          {para.split(/(\[\d+\]|\*\*[^*\n]+\*\*)/g).map((part, j) => {
            const c = /^\[(\d+)\]$/.exec(part);
            if (c) {
              const cite = by.get(Number(c[1]));
              return cite ? <button key={j} onClick={() => onCite(cite)} title={cite.title} className="mx-0.5 inline-flex size-[18px] items-center justify-center rounded-full bg-ink align-[1px] text-[10px] font-semibold text-white hover:bg-brand">{cite.n}</button> : null;
            }
            return part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={j}>{part.slice(2, -2)}</strong> : <span key={j}>{part}</span>;
          })}
        </p>
      ))}
    </div>
  );
}

function SourceView({ id, snippet, onClose, onSaved, onGone, onDirty }: { id: number | null; snippet?: string; onClose: () => void; onSaved: (s: Source) => void; onGone: () => void; onDirty: (dirty: boolean) => void }) {
  const toast = useToast();
  const q = useApi<Source>(id ? `/api/personal/sources/${id}` : null);
  const s = q.data;
  const reloadSource = q.reload;
  const reading = s?.status === "indexing";
  useEffect(() => {                                              // refresh only while it is being read
    if (!reading) return;
    const t = setInterval(reloadSource, 2500);
    return () => clearInterval(t);
  }, [reading, reloadSource]);
  const note = id === null || s?.kind === "note";
  const [title, setTitle] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(id === null);
  const mark = useRef<HTMLElement>(null);
  useEffect(() => { mark.current?.scrollIntoView({ block: "center" }); }, [s?.id, snippet]);

  const t = title ?? s?.title ?? "";
  const body = content ?? s?.text ?? "";
  const dirty = id === null ? !!(t.trim() || body.trim()) : (title !== null && title.trim() !== s?.title) || (content !== null && content !== s?.text);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  const save = async () => {
    setBusy(true);
    try {
      const r = id === null ? await api<Source>("/api/personal/sources/note", { body: { title: t, content: body } })
        : await api<Source>(`/api/personal/sources/${id}`, { method: "PUT", body: { title: t, ...(note && content !== null ? { content: body } : {}) } });
      toast(id === null ? "Note added" : "Saved");
      setTitle(null); setContent(null); setEditing(false);
      if (id !== null) q.setData(r);                              // show what was saved at once, not the copy from before
      onSaved(r);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!s || !window.confirm(`Delete “${s.title}” from your Personal KB? This cannot be undone.`)) return;
    try { await api(`/api/personal/sources/${s.id}`, { method: "DELETE" }); toast("Deleted"); onGone(); } catch (e) { toast((e as Error).message, true); }
  };
  const again = async () => { if (!s) return; try { await api(`/api/personal/sources/${s.id}/reindex`, { body: {} }); q.reload(); onSaved(s); } catch (e) { toast((e as Error).message, true); } };

  const at = snippet && s?.text ? s.text.indexOf(snippet.slice(0, 160)) : -1;
  if (id !== null && q.error && !s) return <div className="p-5"><ErrorNote>{q.error}</ErrorNote></div>;
  if (id !== null && !s) return <Loading />;
  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-5 py-3">
        <button onClick={onClose} aria-label="Back to the chat" className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-neutral-600 hover:bg-neutral-100"><ArrowLeft className="size-3.5" /> Chat</button>
        <input value={t} onChange={(e) => setTitle(e.target.value)} placeholder={id === null ? "Note title" : "Title"} aria-label="Title"
          className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold outline-none hover:border-line focus:border-neutral-400" />
        {note && id !== null && !editing && <Button size="sm" onClick={() => setEditing(true)}><Pencil className="size-3.5" /> Edit</Button>}
        {s?.kind === "file" && <a href={`${API}/api/personal/sources/${s.id}/file`}><Button size="sm"><Download className="size-3.5" /> Original</Button></a>}
        {s?.status === "error" && s.kind === "file" && <Button size="sm" onClick={again}><RefreshCw className="size-3.5" /> Try again</Button>}
        {dirty && <Button size="sm" variant="primary" busy={busy} onClick={save}>{id === null ? "Add note" : "Save"}</Button>}
        {s && <Button size="sm" onClick={remove} aria-label="Delete"><Trash2 className="size-3.5" /></Button>}
        {id === null && <Button size="sm" onClick={onClose} aria-label="Cancel"><X className="size-3.5" /></Button>}
      </div>
      {s && <p className="border-b border-line bg-subtle px-5 py-1.5 text-xs text-muted">
        {s.status === "indexing" ? "Reading and indexing…" : s.status === "error" ? <span className="text-orange-700">{s.error}</span>
          : <>{kindOf(s)} · {s.chars.toLocaleString()} characters in {s.chunks} {s.chunks === 1 ? "passage" : "passages"} · {s.embedded ? "found by meaning and keywords" : "found by keywords"} · updated {ago(s.updated_at)}</>}
      </p>}
      {note && editing ? (
        <textarea autoFocus={id === null} value={body} onChange={(e) => setContent(e.target.value)} placeholder="Write anything you want to ask about later: notes, procedures, contacts, meeting minutes…"
          className="min-h-0 flex-1 resize-none px-6 py-5 text-sm leading-relaxed outline-none placeholder:text-neutral-400" />
      ) : (
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {!body ? <p className="text-sm text-muted">{s?.status === "indexing" ? "The text shows here once the file is read." : "Nothing to show."}</p> : (
            <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">
              {at >= 0 ? <>{body.slice(0, at)}<mark ref={mark} className="rounded bg-yellow-200 px-0.5">{body.slice(at, at + snippet!.length)}</mark>{body.slice(at + snippet!.length)}</> : body}
            </pre>
          )}
          {s?.cut && <p className="mt-4 text-xs text-muted">Only the first part is shown here. The whole file is indexed.</p>}
        </div>
      )}
    </>
  );
}
