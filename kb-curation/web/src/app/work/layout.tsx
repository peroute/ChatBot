"use client";
import { WorkShell } from "@/components/work/shell";

export default function WorkLayout({ children }: { children: React.ReactNode }) {
  return <WorkShell>{children}</WorkShell>;
}
