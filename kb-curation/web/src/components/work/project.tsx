"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ProjectFull } from "@/lib/work";
import { Button, ErrorNote, Loading } from "@/components/ui";
import { useWork } from "./shell";

/** The project this page is about, from /work/p/[key]. `refreshKey` reloads it when an issue is created anywhere. */
export function useProject() {
  const { key } = useParams<{ key: string }>();
  const { refreshKey } = useWork();
  const r = useApi<ProjectFull>(`/api/work/projects/key/${encodeURIComponent(key)}?r=${refreshKey}`);
  return { key, ...r };
}

/** Header and tabs shared by every project page. */
export function ProjectFrame({ p, error, children, actions, wide = true }: { p?: ProjectFull; error?: string | null; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const path = usePathname();
  const { createIssue } = useWork();
  if (error && !p) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!p) return <Loading />;
  const base = `/work/p/${p.key}`;
  const tabs = [
    { href: base, label: "Summary" },
    { href: `${base}/board`, label: "Board" },
    ...(p.board === "scrum" ? [{ href: `${base}/backlog`, label: "Backlog" }] : []),
    { href: `/work/issues?project=${p.id}`, label: "Issues", external: true },
    { href: `${base}/reports`, label: "Reports" },
    { href: `${base}/settings`, label: "Settings" },
  ];
  return (
    <div className={cn("mx-auto px-7 py-5", wide ? "max-w-[1500px]" : "max-w-5xl")}>
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-lg text-xs font-bold text-white" style={{ background: p.color }}>{p.key.slice(0, 3)}</span>
        <div className="min-w-0">
          <p className="text-[12px] text-muted"><Link href="/work/projects" className="hover:underline">Projects</Link> / {p.key}</p>
          <h1 className="truncate text-xl font-semibold tracking-tight">{p.name}</h1>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {actions}
          {p.can_edit && <Button variant="primary" onClick={() => createIssue(p.id)}><Plus className="size-4" /> Create issue</Button>}
        </div>
      </div>
      <nav className="mt-4 flex gap-1 border-b border-line">
        {tabs.map((t) => {
          const active = !t.external && (t.href === base ? path === base : path.startsWith(t.href));
          return <Link key={t.href} href={t.href} className={cn("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", active ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink")}>{t.label}</Link>;
        })}
      </nav>
      <div className="pt-5">{children}</div>
    </div>
  );
}
