"use client";
import { Clock, Loader2, MessageCircle, RotateCcw, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, useApi } from "@/lib/api";
import { Rich } from "@/components/rich";
import { cn, ago } from "@/lib/utils";

type Check = { verdict: "uses" | "partly" | "no"; reason: string } | null;
type Msg = { role: "user" | "assistant"; content: string; check?: Check; seconds?: number; error?: boolean };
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

/** A small chat with the live chatbot, docked at the bottom right of an article page: ask what a student would ask,
 *  see whether the answer comes from this article, and see when the chatbot will have what was last published. */
export function TryChat({ bot, articleId, entryId, title }: { bot: string; articleId?: number; entryId?: number; title?: string | null }) {
  const [open, setOpen] = useState(false);
  const q = articleId != null ? `?article_id=${articleId}` : entryId != null ? `?entry_id=${entryId}` : "";
  const status = useApi<Status>(open ? `/api/chatbots/${bot}/try/status${q}` : null, 30000);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState(() => `kb-curation-test-${crypto.randomUUID()}`);
  const end = useRef<HTMLDivElement>(null);
  // braces: newer browsers return a Promise from scrollIntoView, and an effect may only return a clean-up function
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy]);

  async function ask(message: string) {
    message = message.trim();
    if (!message || busy) return;
    const history = msgs.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: "user", content: message }]);
    setText("");
    setBusy(true);
    try {
      const r = await api<{ answer: string; seconds: number; check: Check }>(`/api/chatbots/${bot}/try`, {
        body: { message, history, session_id: session, article_id: articleId ?? null, entry_id: entryId ?? null },
      });
      setMsgs((m) => [...m, { role: "assistant", content: r.answer || "(no answer)", check: r.check, seconds: r.seconds }]);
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
        <MessageCircle className="size-4" /> Try in chatbot
      </button>
    );

  const s = status.data;
  const suggestion = title ? `${title.replace(/[?.!\s]+$/, "")}?` : null;
  return (
    <div role="dialog" aria-label="Try the chatbot" className="fixed bottom-5 right-5 z-30 flex h-[min(620px,calc(100vh-40px))] w-[min(400px,calc(100vw-40px))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <MessageCircle className="size-4 text-muted" />
        <p className="flex-1 truncate text-sm font-medium">Try the {s?.chatbot ?? "live"} chatbot</p>
        {msgs.length > 0 && <button onClick={restart} aria-label="New chat" title="New chat" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"><RotateCcw className="size-4" /></button>}
        <button onClick={() => setOpen(false)} aria-label="Close" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"><X className="size-4" /></button>
      </div>

      <Freshness s={s} error={status.error} />

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[13px]">
        {msgs.length === 0 && (
          <div className="space-y-2 text-muted">
            <p>Ask what a student would ask. The question goes to the real chatbot, so you see exactly what it answers today.</p>
            {articleId == null && entryId == null && <p>Asking about one article? Open it and use this button there: it also tells you whether the answer came from that article.</p>}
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
                  <p className="font-medium">{CHECK[m.check.verdict].label}</p>
                  {m.check.reason && <p className="mt-0.5 opacity-90">{m.check.reason}</p>}
                </div>
              )}
              {m.seconds != null && <p className="text-[11px] text-neutral-400">Answered in {m.seconds}s</p>}
            </div>
          ))}
        {busy && <p className="flex items-center gap-2 text-muted"><Loader2 className="size-3.5 animate-spin" /> The chatbot is answering…</p>}
        <div ref={end} />
      </div>

      <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input className="h-9 min-w-0 flex-1 rounded-[10px] border border-line px-3 text-sm outline-none focus:border-neutral-400" placeholder="Ask the chatbot…"
          maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} disabled={s ? !s.available : false} />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="flex size-9 items-center justify-center rounded-[10px] bg-ink text-white disabled:opacity-40"><Send className="size-4" /></button>
      </form>
      <p className="px-4 pb-2 text-[11px] text-neutral-400">Test questions show in the chatbot&apos;s logs, marked as KB Curation tests.</p>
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
