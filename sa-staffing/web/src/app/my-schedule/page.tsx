"use client";
import { CalendarClock } from "lucide-react";
import { Shell } from "@/components/shell";
import { Card } from "@/components/ui";

/** The SA's page. Free hours and shifts arrive in pieces 2 and 4. */
export default function MyPage() {
  return (
    <Shell role="sa">
      <Card className="mx-auto max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand"><CalendarClock className="size-5" /></div>
        <h1 className="text-lg font-bold">You&apos;re all set</h1>
        <p className="mt-1 text-sm text-muted">Your schedule is coming soon. You&apos;ll be able to set the hours you&apos;re free and see your shifts here.</p>
      </Card>
    </Shell>
  );
}
