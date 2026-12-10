"use client";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { SupportFrame } from "@/components/support";
import { ToastProvider } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { SpHome } from "@/lib/support";

/** The public support site of one knowledge base. No sign-in: parents, students and staff read it. */
export default function SupportLayout({ children }: { children: React.ReactNode }) {
  const bot = useParams<{ bot: string }>().bot;
  const home = useApi<SpHome>(`/api/support/${bot}`);
  useEffect(() => {
    if (home.data) document.title = `${home.data.name} Support`;
  }, [home.data]);
  return (
    <ToastProvider>
      <SupportFrame bot={bot} name={home.data?.name}>{children}</SupportFrame>
    </ToastProvider>
  );
}
