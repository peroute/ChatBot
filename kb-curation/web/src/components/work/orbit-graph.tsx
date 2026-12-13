"use client";
/* Orbit's graph: people, the projects they're in and the issues in those projects, drawn as connected pieces.
   Same approach as the Knowledge Map: a canvas, a small force layout, drag a node, drag the background to pan,
   scroll to zoom, click a node to see what it connects to. */
import { ExternalLink, Maximize2, Minus, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { PRIORITIES, STATUS_DOT, STATUS_LABEL, TYPE_LABEL, type Issue, type Project, type StatusId } from "@/lib/work";

export type Overview = {
  me: { id: number; name: string };
  people: { id: number; name: string; me: boolean }[];
  projects: (Project & { members: number[] })[];
  issues: Issue[];
  left_off: { project_id: number; key: string; name: string; left_off: string; next_steps: string[]; last_activity_at: string }[];
  suggestions: { kind: string; reason: string; issue_id: number | null; key: string; title: string; project_id: number; project: string; score: number }[];
  waiting_on_others: { issue_id: number; key: string; title: string; waits_for: string; waits_for_key: string; owner: string }[];
  activity: { id: number; project_id: number; project: string; key: string; user: string; user_id: number; kind: string; text: string; origin: string; created_at: string }[];
  inbox_waiting: number;
};

type Kind = "person" | "project" | "issue";
type Node = { id: string; kind: Kind; label: string; sub: string; r: number; color: string; q: number; href?: string; facts: [string, string][]; ring?: string };
type Edge = { a: string; b: string; len: number; dashed?: boolean };
type Model = { nodes: Node[]; edges: Edge[]; adj: Map<string, string[]>; byId: Map<string, Node> };
type Sim = { id: string; x: number; y: number; vx: number; vy: number; r: number; q: number; held: boolean };

const AV = ["#7c3aed", "#0891b2", "#d97706", "#16a34a", "#64748b"];        // the same colours Avatar uses
const ORDER: Record<Kind, number> = { issue: 0, project: 1, person: 2 };
const tint = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const OPEN = new Set<StatusId>(["todo", "doing", "review", "blocked"]);

function build(d: Overview, f: { justMe: boolean; hidden: Set<number>; done: boolean }): Model {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const names = new Map(d.people.map((p) => [p.id, p.name]));
  const projects = d.projects.filter((p) => !f.hidden.has(p.id));
  const keep = new Set(projects.map((p) => p.id));
  let issues = d.issues.filter((i) => keep.has(i.project_id) && i.type !== "epic" && (f.done || OPEN.has(i.status)));
  if (f.justMe) issues = issues.filter((i) => i.assignee_id === d.me.id || (i.assignee_id == null && projects.find((p) => p.id === i.project_id)?.owner_id === d.me.id));
  const people = new Set<number>([d.me.id]);
  for (const p of projects) { people.add(p.owner_id); if (!f.justMe) p.members.forEach((m) => people.add(m)); }
  for (const i of issues) if (i.assignee_id) people.add(i.assignee_id);
  for (const id of people) {
    const mine = issues.filter((i) => i.assignee_id === id);
    nodes.push({ id: `u:${id}`, kind: "person", label: id === d.me.id ? `${names.get(id) ?? "You"} (you)` : names.get(id) ?? "Someone", sub: `${mine.length} open`, r: id === d.me.id ? 22 : 17,
      color: AV[id % AV.length], q: 5, facts: [["In progress", String(mine.filter((i) => i.status === "doing").length)], ["In review", String(mine.filter((i) => i.status === "review").length)],
        ["Blocked", String(mine.filter((i) => i.status === "blocked").length)], ["To do", String(mine.filter((i) => i.status === "todo").length)]] });
  }
  for (const p of projects) {
    const open = issues.filter((i) => i.project_id === p.id && OPEN.has(i.status)).length;
    nodes.push({ id: `p:${p.id}`, kind: "project", label: p.name, sub: p.key, r: Math.min(34, 15 + Math.sqrt(open) * 3), color: p.color || "#2563eb", q: 6, href: `/work/p/${p.key}`,
      facts: [["Key", p.key], ["Lead", p.owner], ["Open issues", String(open)], ["Status", p.status], ...(p.active_sprint ? [["Sprint", p.active_sprint] as [string, string]] : []),
        ...(p.left_off ? [["Left off", p.left_off] as [string, string]] : [])] });
    edges.push({ a: `u:${p.owner_id}`, b: `p:${p.id}`, len: 150 });
    if (!f.justMe) for (const m of p.members) if (people.has(m)) edges.push({ a: `u:${m}`, b: `p:${p.id}`, len: 170 });
  }
  const ids = new Set(issues.map((i) => i.id));
  for (const i of issues) {
    nodes.push({ id: `i:${i.id}`, kind: "issue", label: `${i.key} ${i.title}`, sub: STATUS_LABEL[i.status], r: i.status === "blocked" ? 8 : 6.5, color: STATUS_DOT[i.status], q: 1,
      href: `/work/i/${i.key}`, ring: i.priority >= 3 ? "#ea580c" : undefined,
      facts: [["Status", STATUS_LABEL[i.status]], ["Type", TYPE_LABEL[i.type]], ["Priority", PRIORITIES[i.priority]], ["Assignee", i.assignee ?? "Unassigned"], ...(i.due ? [["Due", i.due] as [string, string]] : [])] });
    edges.push({ a: `p:${i.project_id}`, b: `i:${i.id}`, len: 70 });
    if (i.assignee_id && people.has(i.assignee_id)) edges.push({ a: `u:${i.assignee_id}`, b: `i:${i.id}`, len: 110 });
    for (const dep of i.depends_on) if (ids.has(dep)) edges.push({ a: `i:${dep}`, b: `i:${i.id}`, len: 80, dashed: true });
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    adj.set(e.a, [...(adj.get(e.a) ?? []), e.b]);
    adj.set(e.b, [...(adj.get(e.b) ?? []), e.a]);
  }
  return { nodes, edges: edges.filter((e) => byId.has(e.a) && byId.has(e.b)), adj, byId };
}

function step(sim: Sim[], at: Map<string, Sim>, edges: Edge[], alpha: number) {
  for (let i = 0; i < sim.length; i++) for (let j = i + 1; j < sim.length; j++) {
    const a = sim[i], b = sim[j];
    let dx = b.x - a.x, dy = b.y - a.y;
    let d2 = dx * dx + dy * dy;
    if (d2 > 90000) continue;
    if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.25; }
    const d = Math.sqrt(d2);
    const min = a.r + b.r + 8;
    const push = Math.min(6, (alpha * 420 * a.q * b.q) / d2 + (d < min ? (min - d) * 0.35 : 0));
    const ux = dx / d, uy = dy / d;
    a.vx -= ux * push; a.vy -= uy * push; b.vx += ux * push; b.vy += uy * push;
  }
  for (const e of edges) {
    const a = at.get(e.a), b = at.get(e.b);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const pull = ((d - e.len) / d) * (e.dashed ? 0.03 : 0.08) * alpha;
    const wa = b.q / (a.q + b.q), wb = a.q / (a.q + b.q);
    a.vx += dx * pull * wa; a.vy += dy * pull * wa; b.vx -= dx * pull * wb; b.vy -= dy * pull * wb;
  }
  for (const n of sim) {
    n.vx -= n.x * 0.004 * alpha; n.vy -= n.y * 0.004 * alpha;          // a gentle pull to the middle
    if (n.held) { n.vx = 0; n.vy = 0; continue; }
    n.vx *= 0.8; n.vy *= 0.8;
    n.x += Math.max(-28, Math.min(28, n.vx)); n.y += Math.max(-28, Math.min(28, n.vy));
  }
}

const Chip = ({ on, onClick, color, children }: { on: boolean; onClick: () => void; color: string; children: React.ReactNode }) => (
  <button onClick={onClick} aria-pressed={on}
    className={cn("flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors", on ? "border-line bg-white text-ink shadow-sm" : "border-transparent bg-neutral-100 text-neutral-400 hover:text-neutral-600")}>
    <span className="size-2.5 rounded-[3px]" style={{ background: on ? color : "#d4d4d4" }} />{children}
  </button>
);

export function OrbitGraph({ data, height = 560 }: { data: Overview; height?: number }) {
  const [justMe, setJustMe] = useState(false);
  const [done, setDone] = useState(false);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const model = useMemo(() => build(data, { justMe, hidden, done }), [data, justMe, hidden, done]);
  const picked = sel && model.byId.has(sel) ? model.byId.get(sel)! : null;
  const near = useMemo(() => {
    const id = picked?.id ?? hover;
    return id && model.byId.has(id) ? new Set([id, ...(model.adj.get(id) ?? [])]) : null;
  }, [picked, hover, model]);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const S = useRef({ sim: [] as Sim[], at: new Map<string, Sim>(), alpha: 0, view: { x: 0, y: 0, k: 1 }, needFit: true, touched: false, dirty: true });
  const L_ = useRef({ model, near, picked: picked?.id ?? null, hover, size });
  useEffect(() => { L_.current = { model, near, picked: picked?.id ?? null, hover, size }; S.current.dirty = true; }, [model, near, picked, hover, size]);

  useEffect(() => {                                              // keep positions across filters; new nodes start beside a neighbour
    const s = S.current;
    const next: Sim[] = [];
    const at = new Map<string, Sim>();
    for (const n of model.nodes) {
      const old = s.at.get(n.id);
      const nb = (model.adj.get(n.id) ?? []).map((x) => at.get(x) ?? s.at.get(x)).find(Boolean);
      const p: Sim = old ?? { id: n.id, x: (nb?.x ?? 0) + (Math.random() - 0.5) * 80, y: (nb?.y ?? 0) + (Math.random() - 0.5) * 80, vx: 0, vy: 0, r: n.r, q: n.q, held: false };
      p.r = n.r; p.q = n.q;
      next.push(p); at.set(n.id, p);
    }
    const fresh = next.filter((p) => !s.at.has(p.id)).length;
    s.sim = next; s.at = at;
    if (fresh > next.length * 0.25) {
      let a = 1;
      for (let i = 0; i < 300; i++) { step(next, at, model.edges, a); a *= 0.985; }
      s.alpha = 0.06;
    } else s.alpha = Math.max(s.alpha, 0.5);
    s.needFit = true; s.dirty = true;
  }, [model]);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const s = S.current, { w, h } = L_.current.size;
    if (!s.sim.length || !w) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of s.sim) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r); }
    const k = Math.max(0.2, Math.min(1.6, Math.min((w - 100) / (x1 - x0 || 1), (h - 100) / (y1 - y0 || 1))));
    s.view = { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k };
    s.dirty = true;
  }, []);

  useEffect(() => {                                              // the drawing loop
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const s = S.current, cv = canvas.current, L = L_.current;
      if (!cv || !L.size.w) return;
      if (s.alpha > 0.02) { step(s.sim, s.at, L.model.edges, s.alpha); s.alpha *= 0.985; if (s.alpha <= 0.02) s.needFit = true; s.dirty = true; }
      if (s.needFit) { s.needFit = false; if (!s.touched) fit(); }
      if (!s.dirty) return;
      s.dirty = false;
      const dpr = window.devicePixelRatio || 1;
      const pw = Math.round(L.size.w * dpr), ph = Math.round(L.size.h * dpr);
      if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
      const c = cv.getContext("2d")!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, L.size.w, L.size.h);
      const { x: tx, y: ty, k } = s.view;
      c.translate(tx, ty); c.scale(k, k);
      const lit = (id: string) => !L.near || L.near.has(id);
      const active = (id: string) => id === L.picked || id === L.hover;

      c.lineCap = "round";
      for (const e of L.model.edges) {
        const a = s.at.get(e.a), b = s.at.get(e.b);
        if (!a || !b) continue;
        const on = L.near ? L.near.has(e.a) && L.near.has(e.b) : true;
        const hot = on && !!L.near;
        c.setLineDash(e.dashed ? [5 / k, 4 / k] : []);
        c.strokeStyle = e.dashed ? (on ? "rgba(234,88,12,.7)" : "rgba(234,88,12,.12)") : hot ? "rgba(71,85,105,.7)" : on ? "rgba(148,163,184,.38)" : "rgba(148,163,184,.08)";
        c.lineWidth = (hot ? 1.7 : 1) / Math.max(k, 0.6);
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      }
      c.setLineDash([]);

      const labels: [Node, Sim][] = [];
      for (const n of [...L.model.nodes].sort((a, b) => ORDER[a.kind] - ORDER[b.kind])) {
        const p = s.at.get(n.id);
        if (!p) continue;
        const on = lit(n.id), hub = n.kind !== "issue";
        c.globalAlpha = on ? 1 : 0.15;
        if (active(n.id)) { c.beginPath(); c.arc(p.x, p.y, n.r + 7 / k, 0, 6.2832); c.fillStyle = tint(n.color, 0.18); c.fill(); }
        if (hub && on) { c.shadowColor = "rgba(15,23,42,.22)"; c.shadowBlur = 10; c.shadowOffsetY = 3; }
        c.beginPath();
        if (n.kind === "project") { const r = n.r, w = r * 2, rr = r * 0.45; c.moveTo(p.x - r + rr, p.y - r); c.arcTo(p.x + r, p.y - r, p.x + r, p.y + r, rr); c.arcTo(p.x + r, p.y + r, p.x - r, p.y + r, rr); c.arcTo(p.x - r, p.y + r, p.x - r, p.y - r, rr); c.arcTo(p.x - r, p.y - r, p.x - r + w, p.y - r, rr); c.closePath(); }
        else c.arc(p.x, p.y, n.r, 0, 6.2832);
        c.fillStyle = n.color; c.fill();
        c.shadowColor = "transparent"; c.shadowBlur = 0; c.shadowOffsetY = 0;
        c.lineWidth = (hub ? 2.5 : 1.3) / Math.max(k, 0.7); c.strokeStyle = "#fff"; c.stroke();
        if (n.ring) { c.lineWidth = 1.6 / Math.max(k, 0.7); c.strokeStyle = n.ring; c.beginPath(); c.arc(p.x, p.y, n.r + 2.4, 0, 6.2832); c.stroke(); }
        c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff";
        if (n.kind === "person") { c.font = `700 ${n.r * 0.85}px Inter, system-ui, sans-serif`; c.fillText(n.label.charAt(0).toUpperCase(), p.x, p.y + 0.5); }
        if (n.kind === "project") { c.font = `700 ${Math.min(n.r * 0.6, 13)}px Inter, system-ui, sans-serif`; c.fillText(n.sub.slice(0, 4), p.x, p.y + 0.5); }
        if (on && (hub || active(n.id) || (L.near && L.near.size <= 30) || k > 1.6)) labels.push([n, p]);
      }
      c.globalAlpha = 1;
      c.textAlign = "center"; c.textBaseline = "middle";
      const taken: [number, number, number, number][] = [];
      const z = 1 / Math.max(k, 0.45);
      const rank = (n: Node) => (active(n.id) ? 100 : n.kind === "person" ? 60 : n.kind === "project" ? 50 : 0);
      labels.sort((a, b) => rank(b[0]) - rank(a[0]));
      for (const [n, p] of labels) {
        const hub = n.kind !== "issue";
        const px = (hub ? 11.5 : 10.5) * z;
        c.font = `${hub || active(n.id) ? 600 : 500} ${px}px Inter, system-ui, sans-serif`;
        const text = n.label.length > 36 ? n.label.slice(0, 35) + "…" : n.label;
        const padX = 6 * z, h = px + 6 * z;
        const tw = c.measureText(text).width / 2 + padX, top = p.y + n.r + 6 * z;
        const box: [number, number, number, number] = [p.x - tw, top, p.x + tw, top + h];
        if (rank(n) < 100 && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
        taken.push(box);
        c.fillStyle = "rgba(255,255,255,.94)";
        c.beginPath(); c.roundRect(box[0], top, tw * 2, h, h / 2); c.fill();
        c.lineWidth = z; c.strokeStyle = active(n.id) ? tint(n.color, 0.6) : "rgba(15,23,42,.10)"; c.stroke();
        c.fillStyle = "#0f172a";
        c.fillText(text, p.x, top + h / 2 + 0.5 * z);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [fit]);

  useEffect(() => {                                              // pointer: drag a node, drag the background, wheel to zoom
    const cv = canvas.current;
    if (!cv) return;
    const s = S.current;
    const world = (e: { clientX: number; clientY: number }) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - s.view.x) / s.view.k, y: (e.clientY - r.top - s.view.y) / s.view.k, sx: e.clientX - r.left, sy: e.clientY - r.top }; };
    const hit = (x: number, y: number) => {
      let best: Sim | null = null, bd = Infinity;
      for (const n of s.sim) { const d = Math.hypot(n.x - x, n.y - y) - n.r; if (d < 6 / s.view.k && d < bd) { bd = d; best = n; } }
      return best;
    };
    let drag: { node: Sim | null; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null = null;
    const down = (e: PointerEvent) => {
      const p = world(e);
      drag = { node: hit(p.x, p.y), sx: p.sx, sy: p.sy, vx: s.view.x, vy: s.view.y, moved: false };
      if (drag.node) drag.node.held = true;
      cv.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const p = world(e);
      if (!drag) { const h = hit(p.x, p.y); setHover(h?.id ?? null); cv.style.cursor = h ? "pointer" : "grab"; return; }
      if (Math.hypot(p.sx - drag.sx, p.sy - drag.sy) > 3) drag.moved = true;
      if (!drag.moved) return;
      s.touched = true;
      if (drag.node) { drag.node.x = p.x; drag.node.y = p.y; s.alpha = Math.max(s.alpha, 0.25); }
      else { s.view.x = drag.vx + p.sx - drag.sx; s.view.y = drag.vy + p.sy - drag.sy; cv.style.cursor = "grabbing"; }
      s.dirty = true;
    };
    const up = () => {
      if (!drag) return;
      if (drag.node) drag.node.held = false;
      if (!drag.moved) setSel(drag.node?.id ?? null);
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;                        // the page scrolls; Ctrl/⌘ + scroll (or a pinch) zooms
      e.preventDefault();
      const p = world(e);
      const k = Math.max(0.15, Math.min(4, s.view.k * Math.exp(-e.deltaY * (Math.abs(e.deltaY) < 20 ? 0.01 : 0.0015))));
      s.view = { k, x: p.sx - p.x * k, y: p.sy - p.y * k };
      s.touched = true; s.dirty = true;
    };
    const leave = () => setHover(null);
    cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move); cv.addEventListener("pointerup", up);
    cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", leave); cv.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up);
      cv.removeEventListener("pointercancel", up); cv.removeEventListener("pointerleave", leave); cv.removeEventListener("wheel", wheel);
    };
  }, []);

  const zoom = (by: number) => {
    const s = S.current, { w, h } = size;
    const k = Math.max(0.15, Math.min(4, s.view.k * by));
    s.view = { k, x: w / 2 - ((w / 2 - s.view.x) / s.view.k) * k, y: h / 2 - ((h / 2 - s.view.y) / s.view.k) * k };
    s.touched = true; s.dirty = true;
  };
  const refit = () => { S.current.touched = false; fit(); };
  const toggle = (id: number) => setHidden((old) => { const n = new Set(old); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const linked = picked ? (model.adj.get(picked.id) ?? []).map((id) => model.byId.get(id)!).filter(Boolean) : [];
  const counts = { person: 0, project: 0, issue: 0 } as Record<Kind, number>;
  for (const n of model.nodes) counts[n.kind]++;

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <div role="group" aria-label="Whose work" className="flex h-8 items-center rounded-lg bg-neutral-100 p-0.5 text-xs font-medium">
          {([[false, "Everyone"], [true, "Just me"]] as const).map(([v, l]) => (
            <button key={l} onClick={() => setJustMe(v)} aria-pressed={justMe === v} className={cn("h-full rounded-md px-2.5", justMe === v ? "bg-white text-ink shadow-sm" : "text-neutral-500 hover:text-ink")}>{l}</button>
          ))}
        </div>
        <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-neutral-600 hover:bg-neutral-100">
          <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} /> Show done (2 weeks)
        </label>
        <span className="mx-1 h-5 w-px bg-line" />
        {data.projects.map((p) => <Chip key={p.id} on={!hidden.has(p.id)} onClick={() => toggle(p.id)} color={p.color}>{p.key}</Chip>)}
        <span className="ml-auto text-xs text-muted tabular-nums">{counts.person} people · {counts.project} projects · {counts.issue} issues</span>
      </div>
      <div ref={wrap} className="relative" style={{ height }}>
        <canvas ref={canvas} className="absolute inset-0 size-full touch-none" style={{ cursor: "grab" }} aria-label="Graph of people, projects and issues" />
        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] text-neutral-600 shadow-sm ring-1 ring-black/5">
          {(["todo", "doing", "review", "blocked", "done"] as StatusId[]).map((s) => <span key={s} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: STATUS_DOT[s] }} />{STATUS_LABEL[s]}</span>)}
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-blue-600" />Project</span>
          <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-[1.5px] border-dashed border-orange-500" />Blocked by</span>
        </div>
        <div className="absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-black/5">
          <button onClick={() => zoom(1.25)} aria-label="Zoom in" className="grid size-8 place-items-center hover:bg-neutral-100"><Plus className="size-4" /></button>
          <button onClick={() => zoom(0.8)} aria-label="Zoom out" className="grid size-8 place-items-center border-t border-line hover:bg-neutral-100"><Minus className="size-4" /></button>
          <button onClick={refit} aria-label="Fit" className="grid size-8 place-items-center border-t border-line hover:bg-neutral-100"><Maximize2 className="size-3.5" /></button>
        </div>
        {!model.nodes.length && <p className="absolute inset-0 grid place-items-center text-sm text-muted">Nothing to show with these filters.</p>}
        {picked && (
          <div className="rise absolute right-3 top-3 w-72 rounded-xl border border-line bg-white p-3.5 shadow-lg">
            <div className="flex items-start gap-2">
              <span className={cn("mt-1 size-3 shrink-0", picked.kind === "project" ? "rounded-[3px]" : "rounded-full")} style={{ background: picked.color }} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-snug">{picked.label}</p>
                <p className="text-[11px] uppercase tracking-wider text-muted">{picked.kind === "person" ? "Person" : picked.kind === "project" ? "Project" : "Issue"}</p>
              </div>
              <button onClick={() => setSel(null)} aria-label="Close" className="rounded p-0.5 text-neutral-400 hover:bg-neutral-100"><X className="size-3.5" /></button>
            </div>
            <dl className="mt-2.5 space-y-1 text-[12px]">
              {picked.facts.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="w-20 shrink-0 text-muted">{k}</dt><dd className="min-w-0 flex-1 break-words">{v}</dd></div>)}
            </dl>
            {picked.href && <Link href={picked.href} className="mt-2.5 inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline">Open <ExternalLink className="size-3" /></Link>}
            {!!linked.length && (
              <div className="mt-2.5 border-t border-line pt-2">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted">Connected ({linked.length})</p>
                <div className="scroll-thin max-h-36 overflow-y-auto">
                  {linked.slice(0, 40).map((n) => (
                    <button key={n.id} onClick={() => setSel(n.id)} className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[12px] hover:bg-neutral-100">
                      <span className={cn("size-2 shrink-0", n.kind === "project" ? "rounded-[2px]" : "rounded-full")} style={{ background: n.color }} /><span className="truncate">{n.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <p className="border-t border-line px-4 py-2 text-[11px] text-muted">Drag to move, Ctrl/⌘ + scroll to zoom, click anything to see what it connects to.</p>
    </div>
  );
}
