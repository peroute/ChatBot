"use client";
import { Check, Eye, Link2, MessageSquare, Printer, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Rich } from "@/components/rich";
import { ArticleList, Crumbs, NotFound, SearchBox } from "@/components/support";
import { Button, inputCls, Label, Loading, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { spBase, type SpArticle, type SpComment } from "@/lib/support";
import { ago, cn, dateTime } from "@/lib/utils";

/** What this browser already did on an article (voted, sent feedback), so the page doesn't ask twice. */
const remember = (key: string, v?: string): string | null => {
  try {
    if (v !== undefined) localStorage.setItem(key, v);
    return localStorage.getItem(key);
  } catch { return null; }
};

export default function SupportArticle() {
  const { bot, id } = useParams<{ bot: string; id: string }>();
  const { data: a, error, setData } = useApi<SpArticle>(`/api/support/${bot}/articles/${id}`);
  useEffect(() => {
    api(`/api/support/${bot}/articles/${id}/view`, { method: "POST" }).catch(() => {});
  }, [bot, id]);
  useEffect(() => {
    if (a) document.title = `${a.title} · ${a.name} Support`;
  }, [a]);
  if (error) return <NotFound bot={bot} text={error} />;
  if (!a) return <div className="py-20"><Loading /></div>;
  const crumbs = a.crumbs;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Crumbs bot={bot} items={[{ label: "Knowledge", href: `${spBase(bot)}/browse` },
          ...crumbs.map((x) => ({ label: x.name, href: `${spBase(bot)}/category/${x.id}` })), { label: a.title }]} />
        <div className="w-full sm:w-72"><SearchBox bot={bot} /></div>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-5">
          <article className="overflow-hidden rounded-2xl border border-line bg-white">
            <div className="flex items-center justify-between gap-3 bg-[#2b2b2b] px-6 py-2.5 text-[13px] text-white/90">
              <span className="font-mono">{a.number ?? "Article"}</span>
              <span className="flex items-center gap-1 print:hidden">
                <IconBtn label="Copy link" onClick={async () => { await navigator.clipboard.writeText(location.href); }}><Link2 className="size-4" /></IconBtn>
                <IconBtn label="Print" onClick={() => window.print()}><Printer className="size-4" /></IconBtn>
              </span>
            </div>
            <div className="px-6 py-6 sm:px-8">
              <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-[28px]">{a.title}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                {a.revised_by && <span>Revised by {a.revised_by}</span>}
                <span title={dateTime(a.updated)}>Updated {ago(a.updated)}</span>
                <span className="flex items-center gap-1"><Eye className="size-3.5" />{a.views.toLocaleString()} {a.views === 1 ? "view" : "views"}</span>
              </p>
              {a.retiring && <p className="mt-4 rounded-xl bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">This article is being reviewed and may be retired soon.</p>}
              <div className="mt-5 border-t border-line pt-5"><Rich content={a.content.replace(/^\s*Back to Top\s*$/gim, "")} className="text-[15px]" /></div>
            </div>
            <Helpful bot={bot} a={a} onCounts={(h, n) => setData({ ...a, helpful: h, not_helpful: n })} />
          </article>

          <Comments bot={bot} a={a} onAdd={(c) => setData({ ...a, comments: [...a.comments, c] })} />
        </div>

        <aside className="space-y-5 print:hidden">
          <div className="rounded-2xl border border-line bg-white p-5">
            <p className="font-semibold">Still need help?</p>
            <p className="mt-1 text-sm text-muted">Ask the {a.name} team. You&apos;ll get a reference to follow your request.</p>
            <Link href={`${spBase(bot)}/help?article=${a.id}`} className="mt-3 inline-flex h-9 items-center rounded-[10px] bg-brand px-4 text-sm font-medium text-white hover:bg-brand-dark">Get help</Link>
          </div>
          {a.related.length > 0 && <ArticleList bot={bot} title="Related articles" items={a.related} />}
          <ArticleList bot={bot} title="Most useful" items={a.most_useful} />
        </aside>
      </div>
    </div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  const [done, setDone] = useState(false);
  return (
    <button aria-label={label} title={label} onClick={() => { onClick(); setDone(true); setTimeout(() => setDone(false), 1500); }}
      className="rounded-md p-1.5 hover:bg-white/10">{done ? <Check className="size-4" /> : children}</button>
  );
}

/** Helpful? Yes / No. "No" asks why; that goes to the team, not on the page. */
function Helpful({ bot, a, onCounts }: { bot: string; a: SpArticle; onCounts: (h: number, n: number) => void }) {
  const key = `kb-support-vote-${bot}-${a.id}`;
  // rendered only after the article loads in the browser, so reading localStorage here is safe
  const [vote, setVote] = useState<string | null>(() => remember(key));
  const [why, setWhy] = useState(false);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function cast(helpful: boolean) {
    const r = await api<{ helpful: number; not_helpful: number }>(`/api/support/${bot}/articles/${a.id}/helpful`, { body: { helpful } });
    onCounts(r.helpful, r.not_helpful);
    setVote(remember(key, helpful ? "yes" : "no"));
    if (!helpful) setWhy(true);
  }
  async function send() {
    setBusy(true);
    try {
      await api(`/api/support/${bot}/articles/${a.id}/feedback`, { body: { reason, comment, email, website: trap } });
      remember(key, "sent");
      setVote("sent");
      setWhy(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send that. Please try again.", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-line bg-subtle/50 px-6 py-4 sm:px-8 print:hidden">
      {!vote && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium">Was this article helpful?</p>
          <Button size="sm" onClick={() => cast(true)}><ThumbsUp className="size-3.5" /> Yes</Button>
          <Button size="sm" onClick={() => cast(false)}><ThumbsDown className="size-3.5" /> No</Button>
          {a.helpful > 0 && <span className="text-xs text-muted">{a.helpful} {a.helpful === 1 ? "person" : "people"} found this helpful</span>}
        </div>
      )}
      {vote === "yes" && <p className="flex items-center gap-2 text-sm text-emerald-800"><Check className="size-4" /> Thanks! Glad it helped.</p>}
      {vote === "sent" && <p className="flex items-center gap-2 text-sm text-emerald-800"><Check className="size-4" /> Thanks. The team will use your feedback to improve this article.</p>}
      {vote === "no" && !why && <button onClick={() => setWhy(true)} className="text-sm text-brand hover:underline">Tell us what was missing</button>}
      {vote === "no" && why && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <p className="text-sm font-medium">Sorry about that. What was wrong?</p>
          <div className="flex flex-wrap gap-2">
            {a.reasons.map((r) => (
              <button type="button" key={r} onClick={() => setReason(r)}
                className={cn("rounded-full border px-3 py-1 text-[13px]", reason === r ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-neutral-400")}>{r}</button>
            ))}
          </div>
          <textarea className={cn(inputCls, "h-20 py-2")} maxLength={3000} placeholder="What were you looking for? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <input className={inputCls} type="email" maxLength={160} placeholder="Your email, if you'd like a reply (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={trap} onChange={(e) => setTrap(e.target.value)} name="website" />
          <div className="flex gap-2">
            <Button variant="primary" size="sm" type="submit" busy={busy} disabled={!reason}>Send feedback</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setWhy(false)}>Not now</Button>
          </div>
        </form>
      )}
    </div>
  );
}

/** The public thread: visitors' questions and comments, and the team's answers. */
function Comments({ bot, a, onAdd }: { bot: string; a: SpArticle; onAdd: (c: SpComment) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [body, setBody] = useState("");
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const toast = useToast();
  async function post() {
    setBusy(true);
    try {
      const r = await api<{ comment: SpComment | null }>(`/api/support/${bot}/articles/${a.id}/comments`, { body: { name, email, body, website: trap } });
      if (r.comment) onAdd(r.comment);
      setBody("");
      setSent(true);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't post that. Please try again.", true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-line bg-white print:hidden">
      <h2 className="flex items-center gap-2 border-b border-line px-6 py-4 font-semibold">
        <MessageSquare className="size-4 text-muted" /> Questions and comments {a.comments.length > 0 && <span className="text-sm font-normal text-muted">{a.comments.length}</span>}
      </h2>
      {a.comments.length === 0 && <p className="px-6 py-5 text-sm text-muted">No comments yet. Ask a question about this article and the team will answer here.</p>}
      <ul className="divide-y divide-line">
        {a.comments.map((c) => (
          <li key={c.id} className="px-6 py-4">
            <p className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="font-medium">{c.name}</span>
              <span className="text-muted">{ago(c.created_at)}</span>
              {c.addressed && <span className="rounded-full bg-emerald-50 px-2 py-px text-[11px] font-medium text-emerald-800">Answered</span>}
            </p>
            <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed text-neutral-800">{c.body}</p>
            {c.replies.map((r, i) => (
              <div key={i} className={cn("mt-3 rounded-xl px-4 py-3", r.from_visitor ? "ml-0 bg-subtle" : "ml-4 border-l-2 border-brand bg-brand-soft/50")}>
                <p className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-medium">{r.from_visitor ? r.author : `${r.author} · ${a.name} team`}</span>
                  <span className="text-muted">{ago(r.created_at)}</span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed text-neutral-800">{r.body}</p>
              </div>
            ))}
          </li>
        ))}
      </ul>
      <form className="space-y-3 border-t border-line bg-subtle/40 px-6 py-5" onSubmit={(e) => { e.preventDefault(); post(); }}>
        <p className="text-sm font-medium">Ask a question or leave a comment</p>
        {sent && <p className="flex items-center gap-2 text-[13px] text-emerald-800"><Check className="size-4" /> Posted. The team will answer here.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Name</Label><input aria-label="Name" className={inputCls} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
          <div><Label>Email (not shown)</Label><input aria-label="Email" className={inputCls} required type="email" maxLength={160} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
        </div>
        <div><Label>Comment</Label><textarea aria-label="Comment" className={cn(inputCls, "h-24 py-2")} required minLength={2} maxLength={3000} value={body} onChange={(e) => setBody(e.target.value)} /></div>
        <input tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={trap} onChange={(e) => setTrap(e.target.value)} name="website" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">Your name and comment show on this page. Please don&apos;t include student IDs or other private details.</p>
          <Button variant="primary" type="submit" busy={busy} disabled={!name.trim() || !email.trim() || body.trim().length < 2}>Post</Button>
        </div>
      </form>
    </section>
  );
}
