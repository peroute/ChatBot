"use client";
import { ArrowLeft, BookOpenCheck } from "lucide-react";
import Link from "next/link";
import { useApi } from "@/lib/api";
import { KnowledgeMap, type MapData } from "@/components/knowledge-map";
import { ErrorNote, Loading } from "@/components/ui";

/** The Knowledge Map of every knowledge base together, on a screen of its own. */
export default function AllMapPage() {
  const q = useApi<MapData>("/api/graph");
  return (
    <div className="flex h-full flex-col bg-subtle">
      <header className="bg-[#161616] text-white">
        <div className="flex items-center gap-2.5 px-6 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex size-7 items-center justify-center rounded-lg bg-brand"><BookOpenCheck className="size-4" /></div>
            <span className="text-[15px] font-semibold tracking-tight">KB Curation</span>
          </Link>
          <span className="ml-2 rounded-full bg-white/10 px-2.5 py-0.5 text-xs text-neutral-300">Knowledge Map · all knowledge bases</span>
          <Link href="/" className="ml-auto flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] text-neutral-300 hover:bg-white/10 hover:text-white"><ArrowLeft className="size-3.5" /> All knowledge bases</Link>
        </div>
      </header>
      <main className="min-h-0 flex-1 p-4">
        {q.error && !q.data && <ErrorNote>{q.error}</ErrorNote>}
        {!q.data ? (!q.error && <Loading />) : <KnowledgeMap data={q.data} height="100%" defaultArticles={false} />}
      </main>
    </div>
  );
}
