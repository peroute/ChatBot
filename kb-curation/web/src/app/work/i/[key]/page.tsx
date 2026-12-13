"use client";
import { useParams } from "next/navigation";
import { IssueView } from "@/components/work/bits";
import { useWork } from "@/components/work/shell";

export default function IssuePage() {
  const { key } = useParams<{ key: string }>();
  const { refreshKey } = useWork();
  return <div className="mx-auto max-w-6xl px-7 py-6"><IssueView key={`${key}-${refreshKey}`} issueKey={decodeURIComponent(key)} /></div>;
}
