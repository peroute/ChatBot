"use client";
import { ExternalLink, Maximize2, Minus, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/* The Knowledge Map: a knowledge base drawn as connected pieces, the way a graph database shows its nodes.
   Knowledge base → categories → articles, the web pages they are kept in line with, and the chatbot that answers
   from them. Drag a node, scroll to zoom, select a node to see what it connects to. */

export type MapKb = {
  key: string; name: string; whole: boolean;
  chatbot: { direct: boolean; entries: number; feed_on: boolean; version: number | null } | null;
  categories: { id: number; parent: number | null; name: string; path: string }[];
  articles: { id: number; category: number | null; number: string | null; title: string; status: string; internal: boolean; flags: string[]; chatbot: boolean }[];
  pages: { id: number; url: string; title: string; status: string; category: number; article: number | null; checked: string | null; changed: string | null }[];
};
export type MapData = { kbs: MapKb[] };

type Kind = "kb" | "chatbot" | "category" | "article" | "page";
type Audience = "all" | "external" | "internal";
type Node = {
  id: string; kind: Kind; kb: string; label: string; sub: string; r: number; color: string; ring?: string; parent?: string;
  href?: string; url?: string; facts: [string, string][]; q: number;
};
type Edge = { a: string; b: string; len: number };
type Model = { nodes: Node[]; edges: Edge[]; adj: Map<string, string[]>; byId: Map<string, Node>; counts: Record<Kind, number> };
type Sim = { id: string; x: number; y: number; vx: number; vy: number; r: number; q: number; ax: number; ay: number; g: number; held: boolean };

const C = { kb: "#161616", chatbot: "#cc0000", category: "#257de0", published: "#00a37a", waiting: "#f2a600", retired: "#a3aab3", internal: "#f47230", page: "#8e4ec6" };
const STATE: Record<string, string> = { published: "Published", review: "In review", draft: "Draft", pending_retirement: "Pending retirement", retired: "Retired" };
const LIVE = new Set(["published", "pending_retirement"]);
const KIND: Record<Kind, string> = { kb: "Knowledge base", chatbot: "Chatbot", category: "Category", article: "Article", page: "Web page" };
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

function build(data: MapData, f: { audience: Audience; live: boolean; articles: boolean; pages: boolean; kbs: Set<string> }): Model {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const pageNodes = new Map<string, Node>();
  for (const kb of data.kbs) {
    if (f.kbs.size && !f.kbs.has(kb.key)) continue;
    const kbId = `kb:${kb.key}`;
    const arts = kb.articles.filter((a) => (f.audience === "all" || (f.audience === "internal") === a.internal) && (!f.live || LIVE.has(a.status)));
    const shown = new Set(arts.map((a) => a.id));
    const cats = new Map(kb.categories.map((c) => [c.id, c]));
    const total = new Map<number, number>();                       // articles in a category and everything under it
    const own = new Map<number, number>();
    for (const a of arts) {
      if (a.category == null) continue;
      own.set(a.category, (own.get(a.category) ?? 0) + 1);
      for (let c: number | null | undefined = a.category; c != null && cats.has(c); c = cats.get(c)!.parent) total.set(c, (total.get(c) ?? 0) + 1);
    }
    const internal = arts.filter((a) => a.internal).length;
    nodes.push({ id: kbId, kind: "kb", kb: kb.key, label: kb.name, sub: `${arts.length.toLocaleString()} articles`, r: 24, color: C.kb, q: 7, href: `/${kb.key}/home`,
      facts: [["Articles shown", arts.length.toLocaleString()], ["Internal only", internal.toLocaleString()], ["Categories", String(total.size)], ["Web pages", String(new Set(kb.pages.map((p) => p.url)).size)]] });
    if (kb.chatbot) {
      const cb = kb.chatbot;
      nodes.push({ id: `cb:${kb.key}`, kind: "chatbot", kb: kb.key, label: `${kb.name} chatbot`, sub: cb.feed_on ? "Live, on" : "Live, off", r: 15, color: C.chatbot, q: 3.5, parent: kbId,
        ring: cb.feed_on ? "#00a37a" : "#a3aab3", href: `/${kb.key}/chatbot`,
        facts: [["Entries", cb.entries.toLocaleString()], ["Source", cb.direct ? "Reads the latest release" : "Its own chatbot knowledge base"],
          ["Version", cb.version ? `v${cb.version}` : "None yet"], ["Live chatbot", cb.feed_on ? "On" : "Off"]] });
      edges.push({ a: kbId, b: `cb:${kb.key}`, len: 110 });
    }
    for (const c of kb.categories) {
      const n = total.get(c.id) ?? 0;
      if (!n) continue;
      const parent = c.parent != null && total.get(c.parent) ? `cat:${c.parent}` : kbId;
      nodes.push({ id: `cat:${c.id}`, kind: "category", kb: kb.key, label: c.name, sub: `${n} ${n === 1 ? "article" : "articles"}`, r: 7 + Math.min(14, Math.sqrt(n) * 1.25), color: C.category, q: 4 + Math.min(5, Math.sqrt(n) * 0.45),
        parent, href: `/${kb.key}/servicenow/kb?category=${c.id}`, facts: [["Path", c.path], ["Articles shown", String(n)], ["Directly in it", String(own.get(c.id) ?? 0)]] });
      edges.push({ a: parent, b: `cat:${c.id}`, len: (parent === kbId ? 170 : 100) + Math.sqrt(n) * 9 });
    }
    if (f.articles) for (const a of arts) {
      const parent = a.category != null && total.get(a.category) ? `cat:${a.category}` : kbId;
      const color = a.internal ? C.internal : a.status === "published" ? C.published : a.status === "retired" || a.status === "pending_retirement" ? C.retired : C.waiting;
      nodes.push({ id: `art:${a.id}`, kind: "article", kb: kb.key, label: a.title, sub: a.number ?? "No number", r: 4.5, color, q: 1, parent, ring: a.chatbot ? C.chatbot : undefined,
        href: `/${kb.key}/servicenow/article/${a.id}`,
        facts: [["Number", a.number ?? "None"], ["State", STATE[a.status] ?? a.status], ["Audience", a.internal ? "Internal only" : "External"],
          ...(a.flags.length ? [["Flags", a.flags.join(", ")] as [string, string]] : []), ...(a.chatbot ? [["Chatbot", "Answers from this article"] as [string, string]] : [])] });
      edges.push({ a: parent, b: `art:${a.id}`, len: 36 + Math.sqrt(own.get(a.category ?? -1) ?? 1) * 4.5 });
    }
    if (f.pages) for (const p of kb.pages) {
      const target = p.article != null && shown.has(p.article) ? (f.articles ? `art:${p.article}` : null) : null;
      const art = p.article != null ? kb.articles.find((a) => a.id === p.article) : null;
      if (p.article != null && !shown.has(p.article)) continue;                         // its article is filtered out
      const to = target ?? (art?.category != null && total.get(art.category) ? `cat:${art.category}` : total.get(p.category) ? `cat:${p.category}` : null);
      if (!to) continue;
      let n = pageNodes.get(p.url);
      if (!n) {
        n = { id: `page:${p.url}`, kind: "page", kb: kb.key, label: p.title, sub: host(p.url), r: 5.5, color: C.page, q: 1.2, parent: to, url: p.url, href: `/${kb.key}/servicenow/web-pages`,
          ring: p.status === "error" ? C.internal : undefined,
          facts: [["Address", p.url], ["Last read", p.checked ? new Date(p.checked).toLocaleString() : "Not yet"], ["Last change", p.changed ? new Date(p.changed).toLocaleString() : "None seen"],
            ["Status", p.status === "error" ? "Could not be read" : p.status === "ok" ? "Read without errors" : "Waiting for its first read"]] };
        pageNodes.set(p.url, n);
        nodes.push(n);
      }
      if (!edges.some((e) => e.a === to && e.b === n!.id)) edges.push({ a: to, b: n.id, len: 46 });
    }
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.a) || !byId.has(e.b)) continue;
    adj.set(e.a, [...(adj.get(e.a) ?? []), e.b]);
    adj.set(e.b, [...(adj.get(e.b) ?? []), e.a]);
  }
  for (const n of nodes) if (n.kind === "chatbot") {                // a chatbot also touches every article it answers from
    const mine = nodes.filter((m) => m.kind === "article" && m.kb === n.kb && m.ring === C.chatbot).map((m) => m.id);
    adj.set(n.id, [...(adj.get(n.id) ?? []), ...mine]);
  }
  const counts = { kb: 0, chatbot: 0, category: 0, article: 0, page: 0 } as Record<Kind, number>;
  for (const n of nodes) counts[n.kind]++;
  return { nodes, edges: edges.filter((e) => byId.has(e.a) && byId.has(e.b)), adj, byId, counts };
}

function step(sim: Sim[], at: Map<string, Sim>, edges: Edge[], alpha: number) {
  const cell = 150;
  const grid = new Map<number, Sim[]>();
  for (const n of sim) {
    const k = (Math.floor(n.x / cell) + 4096) * 8192 + Math.floor(n.y / cell) + 4096;
    const b = grid.get(k);
    if (b) b.push(n); else grid.set(k, [n]);
  }
  for (const [k, bucket] of grid) {
    for (const dk of [0, 1, 8191, 8192, 8193]) {                 // each neighbouring pair of cells once
      const other = grid.get(k + dk);
      if (!other) continue;
      for (let i = 0; i < bucket.length; i++) for (let j = dk === 0 ? i + 1 : 0; j < other.length; j++) {
        const a = bucket[i], b = other[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > cell * cell) continue;
        if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.25; }
        const d = Math.sqrt(d2);
        const min = a.r + b.r + 6;
        const push = Math.min(6, (alpha * 260 * a.q * b.q) / d2 + (d < min ? (min - d) * 0.35 : 0));
        const ux = dx / d, uy = dy / d;
        a.vx -= ux * push; a.vy -= uy * push; b.vx += ux * push; b.vy += uy * push;
      }
    }
  }
  for (const e of edges) {
    const a = at.get(e.a), b = at.get(e.b);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const pull = ((d - e.len) / d) * 0.09 * alpha;
    const wa = b.q / (a.q + b.q), wb = a.q / (a.q + b.q);            // the lighter end moves more
    a.vx += dx * pull * wa; a.vy += dy * pull * wa; b.vx -= dx * pull * wb; b.vy -= dy * pull * wb;
  }
  for (const n of sim) {
    n.vx += (n.ax - n.x) * n.g * alpha; n.vy += (n.ay - n.y) * n.g * alpha;
    if (n.held) { n.vx = 0; n.vy = 0; continue; }
    n.vx *= 0.8; n.vy *= 0.8;
    n.x += Math.max(-28, Math.min(28, n.vx)); n.y += Math.max(-28, Math.min(28, n.vy));
  }
}

const Seg = <T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) => (
  <div role="group" aria-label={label} className="flex h-8 items-center rounded-[10px] border border-line bg-white p-0.5 text-xs font-medium">
    {items.map(([v, l]) => (
      <button key={v} onClick={() => onChange(v)} className={cn("h-full rounded-lg px-2.5 transition-colors", value === v ? "bg-ink text-white" : "text-neutral-600 hover:bg-neutral-100")}>{l}</button>
    ))}
  </div>
);
const Chip = ({ on, onClick, color, children }: { on: boolean; onClick: () => void; color: string; children: React.ReactNode }) => (
  <button onClick={onClick} aria-pressed={on} className={cn("flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-medium transition-colors", on ? "border-line bg-white text-ink" : "border-transparent bg-neutral-100 text-neutral-400")}>
    <span className="size-2.5 rounded-full" style={{ background: on ? color : "#cfd4da" }} />{children}
  </button>
);

export function KnowledgeMap({ data, height, defaultArticles = true }: { data: MapData; height: number | string; defaultArticles?: boolean }) {
  const multi = data.kbs.length > 1;
  const [audience, setAudience] = useState<Audience>("all");
  const [live, setLive] = useState(true);
  const [articles, setArticles] = useState(defaultArticles);
  const [pages, setPages] = useState(true);
  const [kbs, setKbs] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const model = useMemo(() => build(data, { audience, live, articles, pages, kbs }), [data, audience, live, articles, pages, kbs]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return new Set(model.nodes.filter((n) => words.every((w) => `${n.label} ${n.sub} ${n.url ?? ""}`.toLowerCase().includes(w))).map((n) => n.id));
  }, [q, model]);
  const picked = sel && model.byId.has(sel) ? model.byId.get(sel)! : null;
  const near = useMemo(() => {
    const id = picked?.id ?? hover;
    return id && model.byId.has(id) ? new Set([id, ...(model.adj.get(id) ?? [])]) : null;
  }, [picked, hover, model]);

  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const S = useRef({ sim: [] as Sim[], at: new Map<string, Sim>(), alpha: 0, view: { x: 0, y: 0, k: 1 }, needFit: true, touched: false, dirty: true });
  const live_ = useRef({ model, found, near, picked: picked?.id ?? null, hover, size });

  useEffect(() => { live_.current = { model, found, near, picked: picked?.id ?? null, hover, size }; S.current.dirty = true; }, [model, found, near, picked, hover, size]);

  useEffect(() => {                                              // keep positions across filters; new nodes start beside their parent
    const s = S.current;
    const order = [...new Set(model.nodes.filter((n) => n.kind === "kb").map((n) => n.kb))];
    const ring = order.length > 1 ? 420 + order.length * 90 : 0;
    const anchor = new Map(order.map((k, i) => [k, order.length > 1 ? [Math.cos((i / order.length) * 2 * Math.PI - Math.PI / 2) * ring, Math.sin((i / order.length) * 2 * Math.PI - Math.PI / 2) * ring] : [0, 0]]));
    const next: Sim[] = [];
    const at = new Map<string, Sim>();
    for (const n of model.nodes) {
      const [ax, ay] = anchor.get(n.kb) ?? [0, 0];
      const old = s.at.get(n.id);
      const from = n.parent ? at.get(n.parent) ?? s.at.get(n.parent) : null;
      const spread = n.kind === "category" ? 120 : 40;
      const p: Sim = old ?? { id: n.id, x: (from?.x ?? ax) + (Math.random() - 0.5) * spread, y: (from?.y ?? ay) + (Math.random() - 0.5) * spread, vx: 0, vy: 0, r: n.r, q: n.q, ax, ay, g: 0, held: false };
      p.r = n.r; p.q = n.q; p.ax = ax; p.ay = ay; p.g = n.kind === "kb" ? 0.12 : 0.006;
      next.push(p); at.set(n.id, p);
    }
    const fresh = next.filter((p) => !s.at.has(p.id)).length;
    s.sim = next; s.at = at;
    if (fresh > next.length * 0.25) {                            // mostly new: settle before the first frame, so it appears laid out
      let a = 1;
      for (let i = 0; i < 320; i++) { step(next, at, model.edges, a); a *= 0.988; }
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
    const s = S.current, { w, h } = live_.current.size;
    if (!s.sim.length || !w) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of s.sim) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r); }
    const k = Math.max(0.12, Math.min(1.6, Math.min((w - 80) / (x1 - x0 || 1), (h - 80) / (y1 - y0 || 1))));
    s.view = { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k };
    s.dirty = true;
  }, []);

  useEffect(() => {                                              // the drawing loop
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const s = S.current, cv = canvas.current, L = live_.current;
      if (!cv || !L.size.w) return;
      if (s.alpha > 0.02) {
        step(s.sim, s.at, L.model.edges, s.alpha); s.alpha *= 0.985;
        if (s.alpha <= 0.02) s.needFit = true;
        s.dirty = true;
      }
      if (s.needFit) { s.needFit = false; if (!s.touched) fit(); }
      if (!s.dirty) return;
      s.dirty = false;
      const dpr = window.devicePixelRatio || 1;
      if (cv.width !== L.size.w * dpr || cv.height !== L.size.h * dpr) { cv.width = L.size.w * dpr; cv.height = L.size.h * dpr; }
      const c = cv.getContext("2d")!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, L.size.w, L.size.h);
      const { x: tx, y: ty, k } = s.view;
      c.translate(tx, ty); c.scale(k, k);
      const focus = L.near ?? L.found;
      const lit = (id: string) => !focus || focus.has(id);
      c.lineWidth = 1 / k;
      for (const e of L.model.edges) {
        const a = s.at.get(e.a), b = s.at.get(e.b);
        if (!a || !b) continue;
        const on = L.near ? L.near.has(e.a) && L.near.has(e.b) : lit(e.a) && lit(e.b);
        c.strokeStyle = on ? (L.near ? "rgba(22,22,22,.55)" : "rgba(22,22,22,.16)") : "rgba(22,22,22,.04)";
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      }
      const labels: [Node, Sim][] = [];
      for (const n of L.model.nodes) {
        const p = s.at.get(n.id);
        if (!p) continue;
        const on = lit(n.id);
        c.globalAlpha = on ? 1 : 0.13;
        c.beginPath(); c.arc(p.x, p.y, n.r, 0, 6.2832); c.fillStyle = n.color; c.fill();
        c.lineWidth = 1.5 / k; c.strokeStyle = "#fff"; c.stroke();
        if (n.ring) { c.lineWidth = n.kind === "article" ? 1.1 : 2.2; c.strokeStyle = n.ring; c.beginPath(); c.arc(p.x, p.y, n.r + (n.kind === "article" ? 1.9 : 3), 0, 6.2832); c.stroke(); }
        if (n.id === L.picked || n.id === L.hover) { c.lineWidth = 3 / k; c.strokeStyle = "rgba(22,22,22,.85)"; c.beginPath(); c.arc(p.x, p.y, n.r + 5 / k, 0, 6.2832); c.stroke(); }
        const always = n.kind === "kb" || n.kind === "chatbot" || n.id === L.picked || n.id === L.hover;
        if (on && (always || (n.kind === "category" && (k > 0.5 || n.r > 14)) || (focus && focus.size <= 40) || k > 1.7)) labels.push([n, p]);
      }
      c.globalAlpha = 1;
      c.textAlign = "center"; c.textBaseline = "top";
      const rank = (n: Node) => (n.id === L.picked || n.id === L.hover ? 100 : n.kind === "kb" ? 90 : n.kind === "chatbot" ? 80 : n.r);
      labels.sort((a, b) => rank(b[0]) - rank(a[0]));
      const taken: [number, number, number, number][] = [];       // boxes of labels already drawn: a label that would overlap one is skipped
      for (const [n, p] of labels) {
        const big = n.kind === "kb";
        const px = (big ? 14 : n.kind === "category" || n.kind === "chatbot" ? 11.5 : 10.5) / Math.max(k, 0.55);
        c.font = `${big || n.kind === "category" ? 600 : 500} ${px}px Inter, system-ui, sans-serif`;
        const text = n.label.length > 34 ? n.label.slice(0, 33) + "…" : n.label;
        const tw = c.measureText(text).width / 2 + 3 / k, top = p.y + n.r + 4 / k;
        const box: [number, number, number, number] = [p.x - tw, top, p.x + tw, top + px * 1.25];
        if (rank(n) < 80 && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
        taken.push(box);
        c.lineWidth = 3.5 / Math.max(k, 0.55); c.strokeStyle = "rgba(255,255,255,.92)"; c.lineJoin = "round";
        c.strokeText(text, p.x, p.y + n.r + 4 / k);
        c.fillStyle = n.kind === "article" || n.kind === "page" ? "#4a4f57" : "#161616";
        c.fillText(text, p.x, p.y + n.r + 4 / k);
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
      e.preventDefault();
      const p = world(e);
      const k = Math.max(0.1, Math.min(4, s.view.k * Math.exp(-e.deltaY * 0.0015)));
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
    const k = Math.max(0.1, Math.min(4, s.view.k * by));
    s.view = { k, x: w / 2 - ((w / 2 - s.view.x) / s.view.k) * k, y: h / 2 - ((h / 2 - s.view.y) / s.view.k) * k };
    s.touched = true; s.dirty = true;
  };
  const refit = () => { S.current.touched = false; fit(); };
  const toggleKb = (key: string) => setKbs((old) => { const n = new Set(old); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const linked = picked ? (model.adj.get(picked.id) ?? []).map((id) => model.byId.get(id)!).filter(Boolean) : [];
  const tip = !picked && hover ? model.byId.get(hover) : null;

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white" style={{ height }}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in the map" aria-label="Find in the map"
            className="h-8 w-full rounded-[10px] border border-line bg-white pl-8 pr-2 text-[13px] outline-none placeholder:text-neutral-400 focus:border-neutral-400" />
        </div>
        <Seg label="Audience" value={audience} onChange={setAudience} items={[["all", "Everything"], ["external", "External"], ["internal", "Internal only"]]} />
        <Seg label="States" value={live ? "live" : "all"} onChange={(v) => setLive(v === "live")} items={[["live", "Published"], ["all", "All states"]]} />
        <Chip on={articles} onClick={() => setArticles((v) => !v)} color={C.published}>Articles</Chip>
        <Chip on={pages} onClick={() => setPages((v) => !v)} color={C.page}>Web pages</Chip>
        {multi && data.kbs.map((k) => <Chip key={k.key} on={!kbs.size || kbs.has(k.key)} onClick={() => toggleKb(k.key)} color={C.kb}>{k.name}</Chip>)}
        <span className="ml-auto text-xs tabular-nums text-muted">
          {found ? `${found.size} found · ` : ""}{model.counts.category} categories · {model.counts.article ? `${model.counts.article.toLocaleString()} articles · ` : ""}{model.counts.page} web pages
        </span>
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1 bg-[radial-gradient(circle,#e4e7eb_1px,transparent_1px)] [background-size:22px_22px]">
        <canvas ref={canvas} className="absolute inset-0 size-full touch-none" style={{ cursor: "grab" }} aria-label="Knowledge Map" role="img" />
        {model.nodes.length === 0 && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">Nothing matches these filters.</p>}
        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-white/95 px-3 py-2 text-[11px] text-neutral-600">
          {([["Knowledge base", C.kb], ["Category", C.category], ["Published", C.published], ["Internal only", C.internal], ["In review or draft", C.waiting], ["Retired", C.retired], ["Web page", C.page], ["Chatbot", C.chatbot]] as const)
            .map(([l, col]) => <span key={l} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: col }} />{l}</span>)}
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2" style={{ borderColor: C.chatbot }} />The chatbot answers from it</span>
        </div>
        <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-xl border border-line bg-white">
          <button onClick={() => zoom(1.3)} title="Zoom in" aria-label="Zoom in" className="flex size-8 items-center justify-center text-neutral-600 hover:bg-neutral-100"><Plus className="size-4" /></button>
          <button onClick={() => zoom(1 / 1.3)} title="Zoom out" aria-label="Zoom out" className="flex size-8 items-center justify-center text-neutral-600 hover:bg-neutral-100"><Minus className="size-4" /></button>
          <button onClick={() => refit()} title="Fit everything" aria-label="Fit everything" className="flex size-8 items-center justify-center text-neutral-600 hover:bg-neutral-100"><Maximize2 className="size-4" /></button>
        </div>
        {tip && <div className="pointer-events-none absolute left-3 top-3 max-w-xs rounded-xl border border-line bg-white/95 px-3 py-2 shadow-sm">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{KIND[tip.kind]}</p>
          <p className="text-[13px] font-medium">{tip.label}</p>
          <p className="text-xs text-muted">{tip.sub}</p>
        </div>}
        {picked && (
          <aside className="absolute bottom-3 right-14 top-3 flex w-[300px] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-lg">
            <div className="flex items-start gap-2 border-b border-line p-4">
              <span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: picked.color }} />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{KIND[picked.kind]}</p>
                <p className="text-sm font-semibold leading-snug">{picked.label}</p>
              </div>
              <button onClick={() => setSel(null)} aria-label="Close" className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100"><X className="size-4" /></button>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
              <dl className="space-y-2 text-[13px]">
                {picked.facts.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {picked.href && <Link href={picked.href} className="rounded-[10px] bg-ink px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800">
                  {picked.kind === "article" ? "Open the article" : picked.kind === "category" ? "See its articles" : picked.kind === "page" ? "Watched web pages" : picked.kind === "chatbot" ? "Open the chatbot KB" : "Open its home"}
                </Link>}
                {picked.url && <a href={picked.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-[10px] border border-line px-3 py-1.5 text-xs font-medium hover:bg-subtle">Visit the page <ExternalLink className="size-3" /></a>}
              </div>
              <p className="mt-5 text-xs font-medium uppercase tracking-wider text-muted">Connected to {linked.length}</p>
              <div className="mt-1">
                {linked.slice(0, 60).map((n) => (
                  <button key={n.id} onClick={() => setSel(n.id)} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] hover:bg-neutral-100">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: n.color }} />
                    <span className="min-w-0 flex-1 truncate">{n.label}</span>
                    <span className="shrink-0 text-[11px] text-muted">{KIND[n.kind]}</span>
                  </button>
                ))}
                {linked.length > 60 && <p className="px-1.5 py-1 text-xs text-muted">and {linked.length - 60} more</p>}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
