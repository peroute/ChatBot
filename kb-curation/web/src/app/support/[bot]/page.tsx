"use client";
import { Clock, Eye, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArticleList, Icons, NotFound, SearchBox, Tile } from "@/components/support";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import { spBase, type SpHome } from "@/lib/support";

export default function SupportHome() {
  const bot = useParams<{ bot: string }>().bot;
  const { data: h, error } = useApi<SpHome>(`/api/support/${bot}`);
  if (error) return <NotFound bot={bot} text={error} />;
  if (!h) return <div className="py-20"><Loading /></div>;
  return (
    <>
      <section className="bg-brand text-white">
        <div className="mx-auto max-w-3xl px-4 py-14 text-center sm:py-16">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Find answers, faster</h1>
          <p className="mt-2 text-[15px] text-white/85">Search {h.total.toLocaleString()} {h.name} help articles, or ask the team.</p>
          <div className="mt-7"><SearchBox bot={bot} big /></div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
        <div className="grid gap-4 md:grid-cols-2">
          <Tile href={`${spBase(bot)}/browse`} icon={<Icons.BookOpen className="size-5" />} title="Knowledge" text="Browse articles by topic, rate them and leave a comment." />
          <Tile href={`${spBase(bot)}/help`} icon={<Icons.LifeBuoy className="size-5" />} title="Get help" text={`Ask the ${h.name} team a question or report a problem.`} />
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <ArticleList bot={bot} title="Most read" icon={<Eye className="size-4 text-muted" />} items={h.most_viewed} />
          <ArticleList bot={bot} title="Recently updated" icon={<Clock className="size-4 text-muted" />} items={h.recent} />
          <ArticleList bot={bot} title="Most useful" icon={<ThumbsUp className="size-4 text-muted" />} items={h.most_useful} />
        </div>

        {h.categories.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Browse by topic</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {h.categories.map((c) => (
                <Link key={c.id} href={`${spBase(bot)}/category/${c.id}`} className="group rounded-2xl border border-line bg-white px-5 py-4 hover:border-neutral-300 hover:shadow-sm">
                  <p className="font-medium text-ink group-hover:text-brand">{c.name}</p>
                  <p className="mt-0.5 text-xs text-muted">{c.count} {c.count === 1 ? "article" : "articles"}{c.children.length > 0 && ` · ${c.children.length} ${c.children.length === 1 ? "topic" : "topics"}`}</p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
