"use client";
import { Eye } from "lucide-react";
import { useParams } from "next/navigation";
import { ArticleList, CategoryTree, Crumbs, NotFound, SearchBox } from "@/components/support";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { SpHome } from "@/lib/support";

/** The knowledge base: every topic, and the most read articles. */
export default function Browse() {
  const bot = useParams<{ bot: string }>().bot;
  const { data: h, error } = useApi<SpHome>(`/api/support/${bot}`);
  if (error) return <NotFound bot={bot} text={error} />;
  if (!h) return <div className="py-20"><Loading /></div>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Crumbs bot={bot} items={[{ label: "Knowledge" }]} />
        <div className="w-full sm:w-80"><SearchBox bot={bot} /></div>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-[280px_1fr]">
        <aside className="h-fit rounded-2xl border border-line bg-white p-3">
          <h2 className="px-2.5 pb-2 pt-1 text-sm font-semibold">Topics</h2>
          <CategoryTree bot={bot} nodes={h.categories} />
        </aside>
        <ArticleList bot={bot} title="Most read articles" icon={<Eye className="size-4 text-muted" />} items={h.most_viewed} />
      </div>
    </div>
  );
}
