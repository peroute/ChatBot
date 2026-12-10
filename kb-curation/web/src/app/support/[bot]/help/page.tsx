"use client";
import { Check, Copy } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Crumbs, NotFound } from "@/components/support";
import { Button, inputCls, Label, Loading, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { spBase, type SpArticle, type SpHome } from "@/lib/support";
import { cn } from "@/lib/utils";

export default function HelpPage() {
  return <Suspense><Inner /></Suspense>;
}

/** Ask the team: the request lands in the Feedback inbox in KB Curation, and the visitor follows it on a private page. */
function Inner() {
  const bot = useParams<{ bot: string }>().bot;
  const about = useSearchParams().get("article");
  const home = useApi<SpHome>(`/api/support/${bot}`);
  const art = useApi<SpArticle>(about ? `/api/support/${bot}/articles/${about}` : null);
  const [f, setF] = useState({ name: "", email: "", phone: "", topic: "", subject: "", body: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ref: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  if (home.error) return <NotFound bot={bot} text={home.error} />;
  if (!home.data) return <div className="py-20"><Loading /></div>;
  const h = home.data;

  async function submit() {
    setBusy(true);
    try {
      const r = await api<{ ref: string; token: string }>(`/api/support/${bot}/requests`, { body: { ...f, article_id: art.data?.id ?? null } });
      setDone(r);
      window.scrollTo({ top: 0 });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't send that. Please try again.", true);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const link = done.token ? `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${spBase(bot)}/request/${done.token}` : "";
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-line bg-white p-8 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Check className="size-6" /></span>
          <h1 className="mt-4 text-xl font-semibold">Thanks, we&apos;ve got your request</h1>
          {done.ref && <p className="mt-1 text-sm text-muted">Your reference is <b className="font-mono text-ink">{done.ref}</b></p>}
          {link && (
            <>
              <p className="mx-auto mt-5 max-w-md text-sm text-neutral-700">The team will answer on your request&apos;s page. Save this link to check for replies; it&apos;s private to you.</p>
              <div className="mx-auto mt-3 flex max-w-md items-center gap-2 rounded-xl border border-line bg-subtle px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-left font-mono text-xs">{link}</span>
                <button onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-white">
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? "Copied" : "Copy"}
                </button>
              </div>
              <Link href={`${spBase(bot)}/request/${done.token}`} className="mt-5 inline-flex h-9 items-center rounded-[10px] bg-brand px-4 text-sm font-medium text-white hover:bg-brand-dark">Open my request</Link>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <Crumbs bot={bot} items={[{ label: "Get help" }]} />
      <form className="mt-5 space-y-5 rounded-2xl border border-line bg-white p-6 sm:p-8" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Get help</h1>
          <p className="mt-1 text-sm text-muted">Send a question or report a problem to the {h.name} team. Fields marked * are required.</p>
        </div>
        {art.data && (
          <p className="rounded-xl bg-subtle px-4 py-2.5 text-[13px]">About the article: <Link href={`${spBase(bot)}/article/${art.data.id}`} className="font-medium text-brand hover:underline">{art.data.title}</Link></p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div><Label>Name *</Label><input aria-label="Name" className={inputCls} required maxLength={80} value={f.name} onChange={set("name")} autoComplete="name" /></div>
          <div><Label>Email *</Label><input aria-label="Email" className={inputCls} required type="email" maxLength={160} value={f.email} onChange={set("email")} autoComplete="email" /></div>
          <div><Label>Phone</Label><input aria-label="Phone" className={inputCls} type="tel" maxLength={40} value={f.phone} onChange={set("phone")} autoComplete="tel" /></div>
          <div>
            <Label>Topic *</Label><select aria-label="Topic" className={cn(inputCls, "pr-8")} required value={f.topic} onChange={set("topic")}>
              <option value="">Choose a topic</option>
              {h.topics.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
        </div>
        <div><Label>Subject *</Label><input aria-label="Subject" className={inputCls} required minLength={3} maxLength={200} value={f.subject} onChange={set("subject")} placeholder="A short summary" /></div>
        <div><Label>Description *</Label><textarea aria-label="Description" className={cn(inputCls, "h-36 py-2")} required minLength={5} maxLength={6000} value={f.body} onChange={set("body")} placeholder="What do you need help with? Include course names or steps you tried." /></div>
        <input tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={f.website} onChange={set("website")} name="website" />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
          <p className="max-w-md text-xs text-muted">Only the {h.name} team sees your request and contact details. Please don&apos;t include passwords or Social Security numbers.</p>
          <Button variant="primary" type="submit" busy={busy}>Send request</Button>
        </div>
      </form>
    </div>
  );
}
