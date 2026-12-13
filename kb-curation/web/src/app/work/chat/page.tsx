"use client";
/* Orbit chat, full page: your chats on the left, the conversation on the right, and the context it focuses on
   (some projects, some people, or everything you can see). */
import { Check, ChevronDown, MessageCircle, Plus, Trash2, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api, useApi } from "@/lib/api";
import { ago, cn } from "@/lib/utils";
import { Loading, useToast } from "@/components/ui";
import { Conversation, type ChatFull } from "@/components/work/ask";
import { useWork } from "@/components/work/shell";

type ChatRow = { id: number; title: string; context: ChatFull["context"]; updated_at: string };

export default function ChatPage() {
  return <Suspense fallback={<Loading />}><Chat /></Suspense>;
}

function Chat() {
  const params = useSearchParams();
  const toast = useToast();
  const list = useApi<ChatRow[]>("/api/orbit/chats");
  const [chatId, setChatId] = useState<number | null>(() => Number(params.get("c")) || null);
  const [draftCtx, setDraftCtx] = useState<ChatFull["context"]>({});      // the context of a chat not started yet
  const [n, setN] = useState(0);
  const current = list.data?.find((c) => c.id === chatId);
  const ctx = chatId ? current?.context ?? {} : draftCtx;

  const open = (id: number | null) => {
    setChatId(id);
    setN((x) => x + 1);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("c", String(id)); else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  };
  const setContext = async (c: ChatFull["context"]) => {
    if (!chatId) { setDraftCtx(c); return; }
    try {
      await api(`/api/orbit/chats/${chatId}`, { method: "PATCH", body: { context: c } });
      list.reload();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const remove = async (id: number) => {
    if (!confirm("Delete this chat? Changes it made to your work stay.")) return;
    try {
      await api(`/api/orbit/chats/${id}`, { method: "DELETE" });
      if (id === chatId) open(null);
      list.reload();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <div className="flex h-full">
      <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-subtle/60">
        <div className="p-3">
          <button onClick={() => { setDraftCtx({}); open(null); }} className="flex h-9 w-full items-center justify-center gap-1.5 rounded-[10px] border border-line bg-white text-[13px] font-medium hover:bg-neutral-50">
            <Plus className="size-4" /> New chat
          </button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-2 pb-3">
          {!list.data ? <Loading /> : !list.data.length ? <p className="px-2 py-4 text-[12px] text-muted">Your chats show here.</p> : list.data.map((c) => (
            <div key={c.id} className={cn("group mb-0.5 flex items-center gap-1 rounded-lg px-2 py-1.5", c.id === chatId ? "bg-white shadow-sm ring-1 ring-black/5" : "hover:bg-white/70")}>
              <button onClick={() => open(c.id)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[13px] font-medium">{c.title}</span>
                <span className="block text-[11px] text-muted">{ago(c.updated_at)}</span>
              </button>
              <button onClick={() => remove(c.id)} aria-label="Delete chat" className="rounded p-1 text-neutral-400 opacity-0 hover:bg-neutral-100 hover:text-orange-600 group-hover:opacity-100"><Trash2 className="size-3.5" /></button>
            </div>
          ))}
        </div>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-6 py-3">
          <MessageCircle className="size-4 text-muted" />
          <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{current?.title ?? "New chat"}</h1>
          <ContextPicker value={ctx} onChange={setContext} />
        </div>
        <Conversation key={n} chatId={chatId} context={draftCtx} onChat={(id) => { setChatId(id); list.reload(); const u = new URL(window.location.href); u.searchParams.set("c", String(id)); window.history.replaceState(null, "", u); }} />
      </section>
    </div>
  );
}

/** Which projects and people the chat focuses on. Nothing picked: everything you can see. */
function ContextPicker({ value, onChange }: { value: ChatFull["context"]; onChange: (c: ChatFull["context"]) => void }) {
  const { projects, meta } = useWork();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, []);
  const ps = value.projects ?? [], people = value.people ?? [];
  const flip = (k: "projects" | "people", id: number) => {
    const cur = value[k] ?? [];
    onChange({ ...value, [k]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
  };
  const names = [...(projects ?? []).filter((p) => ps.includes(p.id)).map((p) => p.key), ...(meta?.people ?? []).filter((p) => people.includes(p.id)).map((p) => p.name.split(" ")[0])];
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[12px] font-medium hover:bg-subtle">
        <Users className="size-3.5 text-muted" /> {names.length ? `Focus: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}` : "Everything you can see"} <ChevronDown className="size-3.5 text-muted" />
      </button>
      {open && (
        <div className="rise absolute right-0 top-full z-30 mt-1 w-72 rounded-xl border border-line bg-white p-2 shadow-lg">
          <p className="px-1.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted">Projects</p>
          <div className="scroll-thin max-h-48 overflow-y-auto">
            {(projects ?? []).map((p) => (
              <button key={p.id} onClick={() => flip("projects", p.id)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] hover:bg-neutral-100">
                <span className={cn("grid size-4 place-items-center rounded border", ps.includes(p.id) ? "border-ink bg-ink text-white" : "border-neutral-300")}>{ps.includes(p.id) && <Check className="size-3" />}</span>
                <span className="w-12 shrink-0 text-[11px] font-semibold text-muted">{p.key}</span><span className="truncate">{p.name}</span>
              </button>
            ))}
            {!projects?.length && <p className="px-1.5 py-1 text-[12px] text-muted">No projects yet.</p>}
          </div>
          <p className="mt-2 px-1.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted">People</p>
          <div className="scroll-thin max-h-40 overflow-y-auto">
            {(meta?.people ?? []).filter((p) => p.id !== meta?.me.id).map((p) => (
              <button key={p.id} onClick={() => flip("people", p.id)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] hover:bg-neutral-100">
                <span className={cn("grid size-4 place-items-center rounded border", people.includes(p.id) ? "border-ink bg-ink text-white" : "border-neutral-300")}>{people.includes(p.id) && <Check className="size-3" />}</span>
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
          {(ps.length > 0 || people.length > 0) && <button onClick={() => onChange({})} className="mt-2 w-full rounded-lg px-1.5 py-1 text-left text-[12px] text-brand hover:bg-neutral-100">Clear: use everything</button>}
        </div>
      )}
    </div>
  );
}
