"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Crumbs, NotFound } from "@/components/support";
import { Button, inputCls, Loading, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { spBase, type SpRequest } from "@/lib/support";
import { ago, cn, dateTime } from "@/lib/utils";

/** The visitor's private page for one request: its status, the team's answers, and a box to add more. */
export default function RequestPage() {
  const { bot, token } = useParams<{ bot: string; token: string }>();
  const { data: r, error, setData } = useApi<SpRequest>(`/api/support/${bot}/requests/${token}`, 60000);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (error) return <NotFound bot={bot} text={error} />;
  if (!r) return <div className="py-20"><Loading /></div>;

  async function add() {
    setBusy(true);
    try {
      setData(await api<SpRequest>(`/api/support/${bot}/requests/${token}/messages`, { body: { body: text } }));
      setText("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send that. Please try again.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <Crumbs bot={bot} items={[{ label: "Get help", href: `${spBase(bot)}/help` }, { label: r.ref }]} />
      <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-white">
        <div className="border-b border-line px-6 py-5">
          <p className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="font-mono text-muted">{r.ref}</span>
            <span className={cn("rounded-full px-2 py-px text-[11px] font-medium", r.status === "addressed" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")}>
              {r.status === "addressed" ? "Addressed" : "Open"}
            </span>
            {r.topic && <span className="text-muted">{r.topic}</span>}
          </p>
          <h1 className="mt-2 text-xl font-semibold">{r.subject}</h1>
          <p className="mt-1 text-xs text-muted">Sent {dateTime(r.created_at)}{r.article && <> · about <Link href={`${spBase(bot)}/article/${r.article.id}`} className="text-brand hover:underline">{r.article.title}</Link></>}</p>
        </div>
        <div className="space-y-4 px-6 py-5">
          <Bubble who={`${r.from} (you)`} when={r.created_at} body={r.body} mine />
          {r.replies.map((x, i) => <Bubble key={i} who={x.from_visitor ? `${x.author} (you)` : `${x.author} · ${r.name} team`} when={x.created_at} body={x.body} mine={x.from_visitor} />)}
          {r.replies.every((x) => x.from_visitor) && <p className="text-[13px] text-muted">The team hasn&apos;t replied yet. This page updates by itself.</p>}
        </div>
        <form className="space-y-3 border-t border-line bg-subtle/40 px-6 py-5" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <textarea className={cn(inputCls, "h-24 py-2")} required maxLength={6000} placeholder="Add more details or reply to the team" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex justify-end"><Button variant="primary" type="submit" busy={busy} disabled={!text.trim()}>Send</Button></div>
        </form>
      </div>
      <p className="mt-3 text-center text-xs text-muted">Keep this page&apos;s link to come back to your request. Only people with the link can see it.</p>
    </div>
  );
}

function Bubble({ who, when, body, mine }: { who: string; when: string; body: string; mine?: boolean }) {
  return (
    <div className={cn("rounded-xl px-4 py-3", mine ? "bg-subtle" : "border-l-2 border-brand bg-brand-soft/50")}>
      <p className="flex flex-wrap items-center gap-2 text-[13px]"><span className="font-medium">{who}</span><span className="text-muted" title={dateTime(when)}>{ago(when)}</span></p>
      <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed text-neutral-800">{body}</p>
    </div>
  );
}
