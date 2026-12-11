"use client";
import { Clock, History, Loader2, MessageCircle, RotateCcw, Send, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, useApi } from "@/lib/api";
import { Rich } from "@/components/rich";
import { cn, ago } from "@/lib/utils";

type Check = { verdict: "uses" | "partly" | "no"; reason: string } | null;
type Msg = { role: "user" | "assistant"; content: string; check?: Check; seconds?: number; error?: boolean; about?: string };
type Fresh = {
  state: "current" | "waiting" | "loading" | "off" | "unknown"; message: string;
  published_version: number | null; published_at: string | null; chatbot_version: number | null;
  loaded_at: string | null; checked_at: string | null; next_check_at: string | null; poll_minutes: number | null;
  expected_by: string | null; load_minutes: number;
};
type Status = { chatbot: string; available: boolean; freshness: Fresh; subject: { state: "in" | "changed" | "out" | "internal"; message: string } | null };

const CHECK: Record<string, { label: string; cls: string }> = {
  uses: { label: "Answered from this article", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  partly: { label: "Partly from this article", cls: "bg-amber-50 text-amber-900 border-amber-200" },
  no: { label: "Didn't use this article", cls: "bg-neutral-100 text-neutral-700 border-neutral-200" },
};
const DOT: Record<string, string> = { current: "bg-emerald-500", in: "bg-emerald-500", waiting: "bg-amber-500", loading: "bg-blue-500", changed: "bg-amber-500",
  off: "bg-neutral-400", unknown: "bg-neutral-400", out: "bg-orange-500", internal: "bg-neutral-400" };
/** Chatbot answers use **bold**, which the article renderer doesn't: a line that is all bold becomes a heading, other ** go. */
const plain = (t: string) => t.split("\n").map((ln) => {
  const m = ln.trim().match(/^\*\*([^*]+?)\*\*:?$/);
  return m ? `### ${m[1]}` : ln.replace(/\*\*/g, "");
}).join("\n");
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

type Subject = { articleId?: number; entryId?: number; title?: string | null };
type Hist = { id: number; question: string; answer: string; verdict: "uses" | "partly" | "no" | null; reason: string;
  seconds: number | null; actor: string; mine: boolean; created_at: string; article_id: number | null; entry_id: number | null; about: string | null };

// The page tells the widget what it is about (an article or chatbot KB entry); the widget itself lives in the shell,
// so it stays open, with its conversation, while people move between pages.
const SubjectCtx = createContext<(s: Subject | null) => void>(() => {});
/** Call on an article or entry page: answers are then checked against it while the page is open. */
export function useTrySubject(s: Subject | null) {
  const set = useContext(SubjectCtx);
  const key = s ? `${s.articleId ?? ""}|${s.entryId ?? ""}|${s.title ?? ""}` : "";
  useEffect(() => {
    set(key ? s : null);
    return () => set(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for s
  }, [key, set]);
}

const STORE = "kb-try-chat";
type Saved = { bot: string; open: boolean; msgs: Msg[]; session: string };
function load(bot: string): Saved | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(STORE) || "null") as Saved | null;
    return v && v.bot === bot ? v : null;
  } catch { return null; }
}

/** Wraps a knowledge base's pages: one Try in chatbot widget for all of them, docked at the bottom right. */
export function TryChatProvider({ bot, children }: { bot: string; children: ReactNode }) {
  const [subject, setSubject] = useState<Subject | null>(null);
  const set = useCallback((s: Subject | null) => setSubject(s), []);
  return (
    <SubjectCtx.Provider value={set}>
      {children}
      <TryChat key={bot} bot={bot} subject={subject} />
    </SubjectCtx.Provider>
  );
}

/** A small chat with the live chatbot: ask what a student would ask, see whether the answer comes from the article
 *  that is open, and see when the chatbot will have what was last published. */
function TryChat({ bot, subject }: { bot: string; subject: Subject | null }) {
  const articleId = subject?.articleId, entryId = subject?.entryId, title = subject?.title;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "history">("chat");
  const q = articleId != null ? `?article_id=${articleId}` : entryId != null ? `?entry_id=${entryId}` : "";
  const status = useApi<Status>(open ? `/api/chatbots/${bot}/try/status${q}` : null, 30000);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState(() => `kb-curation-test-${crypto.randomUUID()}`);
  const [restored, setRestored] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // braces: newer browsers return a Promise from scrollIntoView, and an effect may only return a clean-up function
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy, tab]);
  // a reload keeps the conversation and whether the window was open (this browser tab only)
  useEffect(() => {
    const v = load(bot);
    if (v) { setOpen(v.open); setMsgs(v.msgs); setSession(v.session); }
    setRestored(true);
  }, [bot]);
  useEffect(() => {
    if (!restored) return;
    try { sessionStorage.setItem(STORE, JSON.stringify({ bot, open, msgs: msgs.slice(-40), session })); } catch {}
  }, [restored, bot, open, msgs, session]);

  async function ask(message: string) {
    message = message.trim();
    if (!message || busy) return;
    const history = msgs.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setTab("chat");
    setMsgs((m) => [...m, { role: "user", content: message }]);
    setText("");
    setBusy(true);
    try {
      const r = await api<{ answer: string; seconds: number; check: Check }>(`/api/chatbots/${bot}/try`, {
        body: { message, history, session_id: session, article_id: articleId ?? null, entry_id: entryId ?? null },
      });
      setMsgs((m) => [...m, { role: "assistant", content: r.answer || "(no answer)", check: r.check, seconds: r.seconds, about: title ?? undefined }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", content: e instanceof Error ? e.message : "Something went wrong.", error: true }]);
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    setMsgs([]);
    setSession(`kb-curation-test-${crypto.randomUUID()}`);
  }

  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-neutral-800">
        <MessageCircle className="size-4" /> Try in chatbot{msgs.length > 0 && <span className="rounded-full bg-white/20 px-1.5 text-[11px] tabular-nums">{Math.ceil(msgs.length / 2)}</span>}
      </button>
    );

  const s = status.data;
  const suggestion = title ? `${title.replace(/[?.!\s]+$/, "")}?` : null;
  const tabCls = (on: boolean) => cn("rounded-md px-2 py-0.5 text-xs font-medium", on ? "bg-ink text-white" : "text-muted hover:bg-subtle hover:text-ink");
  return (
    <div role="dialog" aria-label="Try the chatbot" className="fixed bottom-5 right-5 z-30 flex h-[min(620px,calc(100vh-40px))] w-[min(400px,calc(100vw-40px))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <MessageCircle className="size-4 text-muted" />
        <p className="flex-1 truncate text-sm font-medium" title={`Try the ${s?.chatbot ?? "live"} chatbot`}>{s?.chatbot ?? "Live"} chatbot</p>
        <button onClick={() => setTab("chat")} className={tabCls(tab === "chat")}>Chat</button>
        <button onClick={() => setTab("history")} className={tabCls(tab === "history")}><History className="mr-1 inline size-3" />History</button>
        {tab === "chat" && msgs.length > 0 && <button onClick={restart} aria-label="New chat" title="New chat" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"><RotateCcw className="size-4" /></button>}
        <button onClick={() => setOpen(false)} aria-label="Close" title="Close (the conversation is kept)" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"><X className="size-4" /></button>
      </div>

      {tab === "history" ? <HistoryList bot={bot} articleId={articleId} onAsk={ask} /> : <>
        <Freshness s={s} error={status.error} />

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[13px]">
          {msgs.length === 0 && (
            <div className="space-y-2 text-muted">
              <p>Ask what a student would ask. The question goes to the real chatbot, so you see exactly what it answers today.</p>
              {articleId == null && entryId == null && <p>Open an article while this is open and answers are also checked against that article.</p>}
              {suggestion && <button onClick={() => ask(suggestion)} className="rounded-full border border-line px-3 py-1 text-left text-xs text-ink hover:bg-subtle">{suggestion}</button>}
            </div>
          )}
          {msgs.map((m, i) => m.role === "user"
            ? <div key={i} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-3 py-2 text-white">{m.content}</p></div>
            : (
              <div key={i} className="space-y-1.5">
                <div className={cn("max-w-[95%] rounded-2xl rounded-bl-md px-3 py-2", m.error ? "bg-orange-50 text-orange-900" : "bg-subtle")}>
                  {m.error ? m.content : <Rich content={plain(m.content)} />}
                </div>
                {m.check && (
                  <div className={cn("rounded-lg border px-2.5 py-1.5 text-xs", CHECK[m.check.verdict].cls)}>
                    <p className="font-medium">{CHECK[m.check.verdict].label}{m.about && <span className="font-normal opacity-80">: {m.about}</span>}</p>
                    {m.check.reason && <p className="mt-0.5 opacity-90">{m.check.reason}</p>}
                  </div>
                )}
                {m.seconds != null && <p className="text-[11px] text-neutral-400">Answered in {m.seconds}s</p>}
              </div>
            ))}
          {busy && <p className="flex items-center gap-2 text-muted"><Loader2 className="size-3.5 animate-spin" /> The chatbot is answering…</p>}
          <div ref={end} />
        </div>

        {title && <p className="truncate border-t border-line bg-neutral-50/70 px-4 py-1.5 text-[11px] text-muted">Checking answers against: <span className="text-ink">{title}</span></p>}
        <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <input className="h-9 min-w-0 flex-1 rounded-[10px] border border-line px-3 text-sm outline-none focus:border-neutral-400" placeholder="Ask the chatbot…"
            maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} disabled={s ? !s.available : false} />
          <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="flex size-9 items-center justify-center rounded-[10px] bg-ink text-white disabled:opacity-40"><Send className="size-4" /></button>
        </form>
        <p className="px-4 pb-2 text-[11px] text-neutral-400">Test questions show in the chatbot&apos;s logs, marked as KB Curation tests.</p>
      </>}
    </div>
  );
}

/** Questions asked before, newest first: yours, or everyone's; on an article page, optionally only about it. */
function HistoryList({ bot, articleId, onAsk }: { bot: string; articleId?: number; onAsk: (q: string) => void }) {
  const [everyone, setEveryone] = useState(false);
  const [here, setHere] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const h = useApi<Hist[]>(`/api/chatbots/${bot}/try/history?limit=100${everyone ? "&everyone=true" : ""}${here && articleId != null ? `&article_id=${articleId}` : ""}`);
  const chip = (on: boolean) => cn("rounded-full border px-2.5 py-0.5 text-xs", on ? "border-ink bg-ink text-white" : "border-line text-muted hover:text-ink");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2">
        <button className={chip(!everyone)} onClick={() => setEveryone(false)}>Mine</button>
        <button className={chip(everyone)} onClick={() => setEveryone(true)}>Everyone</button>
        {articleId != null && <button className={chip(here)} onClick={() => setHere(!here)}>This article only</button>}
      </div>
      <div className="flex-1 overflow-y-auto text-[13px]">
        {h.error && <p className="px-4 py-3 text-orange-700">{h.error}</p>}
        {!h.data && !h.error && <p className="flex items-center gap-2 px-4 py-3 text-muted"><Loader2 className="size-3.5 animate-spin" /> Loading…</p>}
        {h.data?.length === 0 && <p className="px-4 py-6 text-center text-muted">No questions yet.</p>}
        {h.data?.map((r) => (
          <div key={r.id} className="border-b border-line last:border-0">
            <button onClick={() => setOpenId(openId === r.id ? null : r.id)} className="block w-full px-4 py-2.5 text-left hover:bg-subtle">
              <p className="line-clamp-2 font-medium text-ink">{r.question}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
                <span>{ago(r.created_at)}</span>
                {!r.mine && <span>· {r.actor}</span>}
                {r.about && <span className="truncate">· {r.about}</span>}
                {r.verdict && <span className={cn("rounded border px-1", CHECK[r.verdict].cls)}>{r.verdict === "uses" ? "From the article" : r.verdict === "partly" ? "Partly" : "Not from the article"}</span>}
              </p>
            </button>
            {openId === r.id && (
              <div className="space-y-2 px-4 pb-3">
                <div className="rounded-2xl rounded-bl-md bg-subtle px-3 py-2"><Rich content={plain(r.answer || "(no answer)")} /></div>
                {r.reason && <p className="text-xs text-muted">{r.reason}</p>}
                <button onClick={() => onAsk(r.question)} className="rounded-full border border-line px-3 py-1 text-xs text-ink hover:bg-subtle">Ask again now</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Which version the chatbot has, and when it will have the latest: the line people read before trusting a test. */
function Freshness({ s, error }: { s?: Status; error: string | null }) {
  if (error) return <p className="border-b border-line bg-orange-50 px-4 py-2 text-xs text-orange-900">{error}</p>;
  if (!s) return <p className="flex items-center gap-2 border-b border-line px-4 py-2 text-xs text-muted"><Loader2 className="size-3 animate-spin" /> Checking the chatbot…</p>;
  const f = s.freshness;
  const every = f.poll_minutes ? `every ${f.poll_minutes} min` : null;
  return (
    <div className="space-y-1.5 border-b border-line bg-neutral-50/70 px-4 py-2.5 text-xs text-neutral-700">
      <p className="flex gap-2"><span className={cn("mt-1 size-2 shrink-0 rounded-full", DOT[f.state])} /><span>{f.message}</span></p>
      {f.state === "waiting" && (
        <p className="flex gap-2 pl-0.5 text-neutral-600"><Clock className="mt-0.5 size-3 shrink-0" />
          <span>
            {f.expected_by ? <>Expected by about <b>{clock(f.expected_by)}</b>: </> : null}
            the chatbot checks for a new version {every ?? "on a schedule"}{f.next_check_at && <> (next check {ago(f.next_check_at)})</>}, then takes up to {f.load_minutes} min to load it.
          </span>
        </p>
      )}
      {f.state === "current" && (
        <p className="pl-4 text-neutral-500">
          Loaded {ago(f.loaded_at)}. When you publish again, the chatbot picks it up at its next check{every && <> ({every}{f.next_check_at && <>, next {ago(f.next_check_at)}</>})</>}, plus up to {f.load_minutes} min to load.
        </p>
      )}
      {s.subject && <p className="flex gap-2"><span className={cn("mt-1 size-2 shrink-0 rounded-full", DOT[s.subject.state])} /><span>{s.subject.message}</span></p>}
    </div>
  );
}
