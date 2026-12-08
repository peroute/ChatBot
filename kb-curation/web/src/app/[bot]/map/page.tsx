"use client";
import { useApi } from "@/lib/api";
import { useBot } from "@/components/shell";
import { KnowledgeMap, type MapData } from "@/components/knowledge-map";
import { ErrorNote, Loading, Page, PageHeader } from "@/components/ui";

export default function MapPage() {
  const bot = useBot();
  const q = useApi<MapData>(`/api/chatbots/${bot}/graph`);
  return (
    <Page wide>
      <PageHeader title="Knowledge Map" description="This knowledge base as connected pieces: categories, articles, the web pages they follow and the chatbot. Drag a node, scroll to zoom, select one to see what it connects to." />
      {q.error && !q.data && <ErrorNote>{q.error}</ErrorNote>}
      {!q.data ? (!q.error && <Loading />) : <KnowledgeMap data={q.data} height="calc(100vh - 190px)" />}
    </Page>
  );
}
