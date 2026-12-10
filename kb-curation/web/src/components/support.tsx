"use client";
import { BookOpen, ChevronRight, Eye, FileText, LifeBuoy, Search, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { SpCard, SpNode } from "@/lib/support";
import { spBase } from "@/lib/support";
import { ago, cn } from "@/lib/utils";

/** The public site's frame: a header with the knowledge base's name and the two ways in, and a footer. */
export function SupportFrame({ bot, name, children }: { bot: string; name?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-col bg-[#f7f7f8]">
      <header className="bg-[#111] text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href={spBase(bot)} className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand text-sm font-bold">TT</span>
            <span className="truncate text-[15px] font-semibold">{name ? `${name} Support` : "Support"}</span>
          </Link>
          <nav className="ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap text-sm">
            <Link href={`${spBase(bot)}/browse`} className="rounded-lg px-3 py-1.5 text-neutral-200 hover:bg-white/10 hover:text-white">Knowledge</Link>
            <Link href={`${spBase(bot)}/help`} className="rounded-lg px-3 py-1.5 text-neutral-200 hover:bg-white/10 hover:text-white">Get help</Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-muted sm:px-6">
          <span>Texas Tech University{name ? ` · ${name}` : ""}</span>
          <span>Can&apos;t find an answer? <Link href={`${spBase(bot)}/help`} className="text-brand hover:underline">Ask the team</Link></span>
        </div>
      </footer>
    </div>
  );
}

/** The search box: goes to the results page. */
export function SearchBox({ bot, initial = "", big, category }: { bot: string; initial?: string; big?: boolean; category?: number }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  return (
    <form role="search" className="relative" onSubmit={(e) => {
      e.preventDefault();
      if (q.trim()) router.push(`${spBase(bot)}/search?q=${encodeURIComponent(q.trim())}${category ? `&category=${category}` : ""}`);
    }}>
      <Search className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 text-neutral-400", big ? "left-5 size-5" : "left-3 size-4")} />
      <input aria-label="Search articles" value={q} onChange={(e) => setQ(e.target.value)} placeholder={big ? "Search for answers, e.g. transcript, enrollment, Canvas login" : "Search articles"}
        className={cn("w-full rounded-full border border-line bg-white text-ink outline-none placeholder:text-neutral-400 focus:border-neutral-400 focus:ring-4 focus:ring-white/30",
          big ? "h-14 pl-13 pr-28 text-base shadow-lg" : "h-10 pl-9 pr-4 text-sm")} />
      {big && <button type="submit" className="absolute right-2 top-1/2 h-10 -translate-y-1/2 rounded-full bg-brand px-5 text-sm font-medium text-white hover:bg-brand-dark">Search</button>}
    </form>
  );
}

export function Crumbs({ bot, items }: { bot: string; items: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[13px] text-muted">
      <Link href={spBase(bot)} className="hover:text-ink hover:underline">Home</Link>
      {items.map((it, i) => (
        <span key={i} className="flex items-center gap-1">
          <ChevronRight className="size-3.5 text-neutral-300" />
          {it.href ? <Link href={it.href} className="hover:text-ink hover:underline">{it.label}</Link> : <span className="text-ink">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/** One article in a list: title, a line of its text, views and when it changed. */
export function ArticleRow({ bot, a, terms }: { bot: string; a: SpCard; terms?: string[] }) {
  return (
    <Link href={`${spBase(bot)}/article/${a.id}`} className="group block px-5 py-4 hover:bg-subtle/70">
      <p className="flex items-start gap-2 text-[15px] font-medium text-brand group-hover:underline"><FileText className="mt-0.5 size-4 shrink-0 text-neutral-400" />{a.title}</p>
      {a.snippet && <p className="mt-1 line-clamp-2 pl-6 text-[13px] leading-relaxed text-neutral-600"><Highlight text={a.snippet} terms={terms} /></p>}
      <Meta a={a} className="mt-1.5 pl-6" />
    </Link>
  );
}

export function Meta({ a, className }: { a: Pick<SpCard, "views" | "helpful" | "updated" | "number" | "category">; className?: string }) {
  return (
    <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted", className)}>
      {a.number && <span className="font-mono">{a.number}</span>}
      {a.category && <span>{a.category}</span>}
      <span className="flex items-center gap-1"><Eye className="size-3" />{a.views.toLocaleString()} {a.views === 1 ? "view" : "views"}</span>
      {a.helpful > 0 && <span className="flex items-center gap-1"><ThumbsUp className="size-3" />{a.helpful} found it helpful</span>}
      <span>Updated {ago(a.updated)}</span>
    </p>
  );
}

export function Highlight({ text, terms }: { text: string; terms?: string[] }) {
  if (!terms?.length) return <>{text}</>;
  const rx = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return <>{text.split(rx).map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-ink">{p}</mark> : p))}</>;
}

/** A short list of articles in a card, like "Most viewed". */
export function ArticleList({ bot, title, items, icon }: { bot: string; title: string; items: SpCard[]; icon?: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white">
      <h2 className="flex items-center gap-2 border-b border-line bg-subtle/60 px-5 py-3 text-sm font-semibold">{icon}{title}</h2>
      {items.length === 0 ? <p className="px-5 py-6 text-sm text-muted">Nothing here yet.</p> : (
        <ul className="divide-y divide-line">
          {items.map((a) => (
            <li key={a.id}>
              <Link href={`${spBase(bot)}/article/${a.id}`} className="group flex gap-2.5 px-5 py-3">
                <FileText className="mt-0.5 size-4 shrink-0 text-neutral-400" />
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium leading-snug text-brand group-hover:underline">{a.title}</span>
                  <span className="mt-0.5 block text-xs text-muted">{a.views.toLocaleString()} {a.views === 1 ? "view" : "views"} · updated {ago(a.updated)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Categories, nested, with how many articles each holds. */
export function CategoryTree({ bot, nodes, current, depth = 0 }: { bot: string; nodes: SpNode[]; current?: number; depth?: number }) {
  return (
    <ul className={cn(depth ? "ml-3 border-l border-line pl-2" : "")}>
      {nodes.map((n) => {
        const open = current != null && (n.id === current || contains(n, current));
        return (
          <li key={n.id}>
            <Link href={`${spBase(bot)}/category/${n.id}`}
              className={cn("flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px]", n.id === current ? "bg-brand text-white" : "text-neutral-700 hover:bg-subtle hover:text-ink")}>
              <span className="truncate">{n.name}</span>
              <span className={cn("shrink-0 rounded-full px-1.5 text-[11px] font-semibold tabular-nums", n.id === current ? "bg-white/20" : "bg-neutral-100 text-neutral-600")}>{n.count}</span>
            </Link>
            {open && n.children.length > 0 && <CategoryTree bot={bot} nodes={n.children} current={current} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

function contains(n: SpNode, id: number): boolean {
  return n.children.some((k) => k.id === id || contains(k, id));
}

export function Tile({ href, icon, title, text }: { href: string; icon: ReactNode; title: string; text: string }) {
  return (
    <Link href={href} className="group flex items-start gap-4 rounded-2xl border border-line bg-white p-5 transition hover:border-neutral-300 hover:shadow-sm">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand text-white">{icon}</span>
      <span>
        <span className="block text-lg font-semibold text-ink group-hover:text-brand">{title}</span>
        <span className="mt-0.5 block text-sm text-muted">{text}</span>
      </span>
    </Link>
  );
}

export const Icons = { BookOpen, LifeBuoy };

export function NotFound({ bot, text }: { bot: string; text: string }) {
  if (text.startsWith("This support site isn't available")) {
    return <div className="mx-auto max-w-xl px-4 py-24 text-center"><p className="text-lg font-semibold">{text}</p><p className="mt-2 text-sm text-muted">Please check back later.</p></div>;
  }
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <p className="text-lg font-semibold">{text}</p>
      <p className="mt-2 text-sm text-muted">Try searching, or ask the team.</p>
      <div className="mx-auto mt-6 max-w-md"><SearchBox bot={bot} /></div>
      <Link href={`${spBase(bot)}/help`} className="mt-4 inline-block text-sm text-brand hover:underline">Get help</Link>
    </div>
  );
}

export function Pages({ page, pages, go }: { page: number; pages: number; go: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm">
      <button disabled={page <= 1} onClick={() => go(page - 1)} className="rounded-lg px-3 py-1.5 hover:bg-subtle disabled:opacity-40">← Previous</button>
      <span className="text-muted">Page {page} of {pages}</span>
      <button disabled={page >= pages} onClick={() => go(page + 1)} className="rounded-lg px-3 py-1.5 hover:bg-subtle disabled:opacity-40">Next →</button>
    </div>
  );
}
