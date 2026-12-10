"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ArticleRow, CategoryTree, Crumbs, NotFound, Pages, SearchBox } from "@/components/support";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { spBase, type SpCategory } from "@/lib/support";

export default function CategoryPage() {
  return <Suspense><Inner /></Suspense>;
}

function Inner() {
  const { bot, id } = useParams<{ bot: string; id: string }>();
  const page = Number(useSearchParams().get("page") || 1);
  const router = useRouter();
  const { data: c, error } = useApi<SpCategory>(`/api/support/${bot}/categories/${id}?page=${page}`);
  if (error) return <NotFound bot={bot} text={error} />;
  if (!c) return <div className="py-20"><Loading /></div>;
  const crumbs = c.category.crumbs;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Crumbs bot={bot} items={[{ label: "Knowledge", href: `${spBase(bot)}/browse` },
          ...crumbs.map((x, i) => ({ label: x.name, href: i < crumbs.length - 1 ? `${spBase(bot)}/category/${x.id}` : undefined }))]} />
        <div className="w-full sm:w-80"><SearchBox bot={bot} category={c.category.id} /></div>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-[280px_1fr]">
        <aside className="h-fit rounded-2xl border border-line bg-white p-3">
          <h2 className="px-2.5 pb-2 pt-1 text-sm font-semibold">Topics</h2>
          <CategoryTree bot={bot} nodes={c.tree} current={c.category.id} />
        </aside>
        <section className="overflow-hidden rounded-2xl border border-line bg-white">
          <div className="border-b border-line px-5 py-4">
            <h1 className="text-xl font-semibold">{c.category.name}</h1>
            <p className="mt-0.5 text-sm text-muted">{c.total} {c.total === 1 ? "article" : "articles"}</p>
            {c.children.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {c.children.map((k) => (
                  <Link key={k.id} href={`${spBase(bot)}/category/${k.id}`} className="rounded-full border border-line px-3 py-1 text-[13px] hover:border-neutral-400">
                    {k.name} <span className="text-muted">{k.count}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="divide-y divide-line">{c.articles.map((a) => <ArticleRow key={a.id} bot={bot} a={a} />)}</div>
          {c.pages > 1 && <Pages page={c.page} pages={c.pages} go={(p) => router.push(`${spBase(bot)}/category/${id}?page=${p}`)} />}
        </section>
      </div>
    </div>
  );
}
