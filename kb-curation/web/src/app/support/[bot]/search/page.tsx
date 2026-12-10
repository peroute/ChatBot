"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ArticleRow, Crumbs, NotFound, Pages, SearchBox } from "@/components/support";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { spBase, type SpSearch } from "@/lib/support";
import { cn } from "@/lib/utils";

export default function SearchPage() {
  return <Suspense><Inner /></Suspense>;
}

function Inner() {
  const bot = useParams<{ bot: string }>().bot;
  const sp = useSearchParams();
  const router = useRouter();
  const q = sp.get("q") || "";
  const cat = sp.get("category");
  const page = Number(sp.get("page") || 1);
  const url = (p: { category?: string | null; page?: number }) =>
    `${spBase(bot)}/search?q=${encodeURIComponent(q)}${p.category ? `&category=${p.category}` : ""}${p.page && p.page > 1 ? `&page=${p.page}` : ""}`;
  const { data: r, error } = useApi<SpSearch>(`/api/support/${bot}/search?q=${encodeURIComponent(q)}&page=${page}${cat ? `&category=${cat}` : ""}`);
  if (error) return <NotFound bot={bot} text={error} />;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Crumbs bot={bot} items={[{ label: "Search" }]} />
      <div className="mt-4 max-w-2xl"><SearchBox key={q} bot={bot} initial={q} /></div>
      {!r ? <div className="py-16"><Loading /></div> : (
        <div className="mt-5 grid gap-5 md:grid-cols-[240px_1fr]">
          <aside className="h-fit rounded-2xl border border-line bg-white p-3 text-[13px]">
            <h2 className="px-2.5 pb-2 pt-1 text-sm font-semibold">Topic</h2>
            <Link href={url({})} className={cn("block rounded-lg px-2.5 py-1.5", !cat ? "bg-brand text-white" : "hover:bg-subtle")}>All topics</Link>
            {r.categories.map((c) => (
              <Link key={c.id} href={url({ category: String(c.id) })} className={cn("block truncate rounded-lg px-2.5 py-1.5", cat === String(c.id) ? "bg-brand text-white" : "hover:bg-subtle")}>{c.name}</Link>
            ))}
          </aside>
          <section className="overflow-hidden rounded-2xl border border-line bg-white">
            <p className="border-b border-line px-5 py-3 text-sm text-muted">
              {q ? <>{r.total} {r.total === 1 ? "result" : "results"} for <b className="text-ink">{q}</b></> : "Type something to search for."}
            </p>
            {r.total === 0 && q && (
              <div className="px-5 py-10 text-center text-sm">
                <p className="font-medium">No articles match that.</p>
                <p className="mt-1 text-muted">Try fewer or different words, or <Link href={`${spBase(bot)}/help`} className="text-brand hover:underline">ask the team</Link>.</p>
              </div>
            )}
            <div className="divide-y divide-line">{r.results.map((a) => <ArticleRow key={a.id} bot={bot} a={a} terms={r.terms} />)}</div>
            {r.pages > 1 && <Pages page={r.page} pages={r.pages} go={(p) => router.push(url({ category: cat, page: p }))} />}
          </section>
        </div>
      )}
    </div>
  );
}
