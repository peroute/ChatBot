"use client";
/* Orbit's chat: the floating "Ask Orbit" panel on every /work page, and the pieces the full Chat page shares
   (messages with the tools it used, undo, the box you type in). The assistant reads and changes Worklog with the
   same tools Claude gets through the connector. */
import { ArrowUp, Loader2, MessageCircle, Plus, Sparkles, Undo2, Wrench, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui";
import { useWork } from "./shell";

export type Step = { tool: string; args: Record<string, unknown>; error: boolean; summary: string };
export type Msg = { id: number; role: "user" | "assistant"; content: string; steps: Step[]; change_ids: number[]; created_at: string; undone?: boolean };
export type ChatFull = { id: number; title: string; context: { projects?: number[]; people?: number[] }; messages: Msg[] };

export const SUGGESTED = ["What am I working on?", "Where did I leave off?", "Create a task for …", "What's blocked?"];

/** "orbit_create_issue" → "Create issue". */
export const toolName = (t: string) => {
  const s = t.replace(/^orbit_/, "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g;

/** Bold, `code` and issue keys inside one line. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  parts.forEach((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) out.push(<b key={i}>{p.slice(2, -2)}</b>);
    else if (p.startsWith("`") && p.endsWith("`") && p.length > 2) out.push(<code key={i} className="rounded bg-neutral-100 px-1 font-mono text-[12px]">{p.slice(1, -1)}</code>);
    else {
      let last = 0;
      for (const m of p.matchAll(KEY)) {
        if (m.index! > last) out.push(<Fragment key={`${i}-${last}`}>{p.slice(last, m.index)}</Fragment>);
        out.push(<Link key={`${i}-${m.index}`} href={`/work/i/${m[1]}`} className="font-medium text-brand hover:underline">{m[1]}</Link>);
        last = m.index! + m[1].length;
      }
      if (last < p.length) out.push(<Fragment key={`${i}-end`}>{p.slice(last)}</Fragment>);
    }
  });
  return out;
}

/** Simple Markdown: headings, bullet and numbered lines, paragraphs. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const L = list;
    blocks.push(L.ordered
      ? <ol key={blocks.length} className="my-1 list-decimal space-y-0.5 pl-5">{L.items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ol>
      : <ul key={blocks.length} className="my-1 list-disc space-y-0.5 pl-5">{L.items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>);
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const b = line.match(/^\s*[-*•]\s+(.*)$/), n = line.match(/^\s*\d+[.)]\s+(.*)$/), h = line.match(/^#{1,4}\s+(.*)$/);
    if (b || n) {
      const ordered = !!n;
      if (list && list.ordered !== ordered) flush();
      list = list ?? { ordered, items: [] };
      list.items.push((b ?? n)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    if (h) blocks.push(<p key={blocks.length} className="mt-2 font-semibold">{inline(h[1])}</p>);
    else blocks.push(<p key={blocks.length} className="my-1">{inline(line)}</p>);
  }
  flush();
  return <div className="text-[13.5px] leading-relaxed">{blocks}</div>;
}

export function MessageView({ m, onUndone }: { m: Msg; onUndone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (m.role === "user") {
    return <div className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-[13.5px] text-white">{m.content}</div></div>;
  }
  const undo = async () => {
    setBusy(true);
    try {
      const r = await api<{ undone: number }>("/api/orbit/undo", { body: { change_ids: m.change_ids } });
      toast(r.undone ? `Undid ${r.undone} change${r.undone > 1 ? "s" : ""}` : "Nothing left to undo");
      onUndone();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-brand text-white"><Sparkles className="size-3.5" /></span>
      <div className="min-w-0 flex-1">
        {!!m.steps.length && (
          <div className="mb-1.5 flex flex-wrap gap-1">
            {m.steps.map((s, i) => (
              <span key={i} title={s.summary} className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium", s.error ? "bg-orange-50 text-orange-700" : "bg-neutral-100 text-neutral-600")}>
                <Wrench className="size-3" />{toolName(s.tool)}{s.error && " (didn't work)"}
              </span>
            ))}
          </div>
        )}
        <Markdown text={m.content} />
        {!!m.change_ids.length && !m.undone && (
          <button disabled={busy} onClick={undo} className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[12px] text-neutral-600 hover:bg-subtle disabled:opacity-50">
            {busy ? <Loader2 className="size-3 animate-spin" /> : <Undo2 className="size-3" />} Undo these changes
          </button>
        )}
      </div>
    </div>
  );
}

/** The conversation and the box under it. `chatId` null: the first message starts a chat (with `context`). */
export function Conversation({ chatId, onChat, context, compact }: { chatId: number | null; onChat: (id: number) => void; context?: ChatFull["context"]; compact?: boolean }) {
  const toast = useToast();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);                                   // ids for messages not saved yet

  useEffect(() => {
    if (chatId == null || chatId === loadedFor) return;
    let gone = false;
    api<ChatFull>(`/api/orbit/chats/${chatId}`).then((c) => { if (!gone) { setMsgs(c.messages); setLoadedFor(chatId); } }).catch(() => {});
    return () => { gone = true; };
  }, [chatId, loadedFor]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, sending]);

  const shown = chatId == null ? [] : msgs;
  const send = async (content: string) => {
    const c = content.trim();
    if (!c || sending) return;
    setSending(true);
    setText("");
    let id = chatId;
    seq.current += 1;
    const temp: Msg = { id: -seq.current, role: "user", content: c, steps: [], change_ids: [], created_at: "" };
    setMsgs((m) => [...(chatId == null ? [] : m), temp]);
    try {
      if (id == null) {
        const made = await api<ChatFull>("/api/orbit/chats", { body: { context: context ?? {} } });
        id = made.id;
        setLoadedFor(id);
        onChat(id);
      }
      const reply = await api<Msg>(`/api/orbit/chats/${id}/messages`, { body: { content: c } });
      setMsgs((m) => [...m, reply]);
    } catch (e) {
      toast((e as Error).message, true);
      setMsgs((m) => m.filter((x) => x.id !== temp.id));
      setText(c);
    } finally {
      setSending(false);
      box.current?.focus();
    }
  };
  const markUndone = (id: number) => setMsgs((ms) => ms.map((x) => (x.id === id ? { ...x, undone: true } : x)));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cn("scroll-thin min-h-0 flex-1 overflow-y-auto", compact ? "px-4 py-4" : "px-6 py-6")}>
        {!shown.length && !sending ? (
          <div className={cn("mx-auto", compact ? "pt-6" : "max-w-lg pt-16")}>
            <div className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-brand text-white"><Sparkles className="size-5" /></div>
            <p className="text-center text-[15px] font-semibold">Ask Orbit</p>
            <p className="mx-auto mt-1 max-w-sm text-center text-[13px] text-muted">Ask about your work or your team&apos;s, or tell it what to change. It can create and update issues, log time and note where you left off.</p>
            <div className="mt-4 grid gap-1.5">
              {SUGGESTED.map((s) => (
                <button key={s} onClick={() => (s.endsWith("…") ? (setText(s.replace(" …", " ")), box.current?.focus()) : send(s))}
                  className="rounded-xl border border-line px-3 py-2 text-left text-[13px] hover:border-neutral-300 hover:bg-subtle">{s}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className={cn("space-y-4", !compact && "mx-auto max-w-3xl")}>
            {shown.map((m) => <MessageView key={m.id} m={m} onUndone={() => markUndone(m.id)} />)}
            {sending && <div className="flex items-center gap-2 text-[13px] text-muted"><Loader2 className="size-4 animate-spin" /> Working on it…</div>}
            <div ref={end} />
          </div>
        )}
      </div>
      <div className={cn("border-t border-line", compact ? "p-3" : "px-6 py-4")}>
        <div className={cn("flex items-end gap-2 rounded-2xl border border-line bg-white px-3 py-2 focus-within:border-neutral-400", !compact && "mx-auto max-w-3xl")}>
          <textarea ref={box} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask, or tell Orbit what changed…"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
            className="max-h-40 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-[13.5px] outline-none placeholder:text-neutral-400" style={{ height: Math.min(160, 24 + (text.split("\n").length - 1) * 20) }} />
          <button aria-label="Send" disabled={!text.trim() || sending} onClick={() => send(text)} className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-white hover:bg-brand-dark disabled:opacity-40">
            {sending ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

const STORE = "orbit-ask-chat";

/** The floating Ask Orbit button and panel. Its chat survives moving between pages (sessionStorage). */
export function AskOrbit() {
  const path = usePathname();
  const { projects } = useWork();
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const v = Number(sessionStorage.getItem(STORE));
    return v > 0 ? v : null;
  });
  const [n, setN] = useState(0);           // remounts the conversation for "New chat"
  const pick = (id: number | null) => {
    setChatId(id);
    if (id) sessionStorage.setItem(STORE, String(id)); else sessionStorage.removeItem(STORE);
  };
  // on a project page, a new chat starts with that project as its context
  const key = path.match(/^\/work\/p\/([^/]+)/)?.[1];
  const here = key ? projects?.find((p) => p.key.toUpperCase() === decodeURIComponent(key).toUpperCase()) : undefined;
  if (path.startsWith("/work/chat")) return null;
  return (
    <>
      {!open && (
        <button onClick={() => setOpen(true)} aria-label="Ask Orbit" title="Ask Orbit"
          className="fixed bottom-6 right-6 z-40 flex h-12 items-center gap-2 rounded-full bg-ink pl-4 pr-5 text-[13px] font-medium text-white shadow-lg hover:bg-neutral-800">
          <MessageCircle className="size-5" /> Ask Orbit
        </button>
      )}
      {open && (
        <div className="slidein fixed inset-y-0 right-0 z-40 flex w-full max-w-[420px] flex-col border-l border-line bg-white shadow-2xl">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <span className="grid size-7 place-items-center rounded-lg bg-brand text-white"><Sparkles className="size-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-semibold">Ask Orbit</p>
              <p className="truncate text-[11px] text-muted">{here && chatId == null ? `New chats focus on ${here.key} · ${here.name}` : "Your work and your team's, from Worklog"}</p>
            </div>
            <button onClick={() => { pick(null); setN((x) => x + 1); }} title="New chat" className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-neutral-600 hover:bg-neutral-100"><Plus className="size-3.5" /> New chat</button>
            <Link href={chatId ? `/work/chat?c=${chatId}` : "/work/chat"} className="rounded-lg px-2 py-1 text-[12px] text-neutral-600 hover:bg-neutral-100">Full page</Link>
            <button onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="size-4" /></button>
          </div>
          <Conversation key={n} compact chatId={chatId} onChat={pick} context={here ? { projects: [here.id] } : undefined} />
        </div>
      )}
    </>
  );
}
