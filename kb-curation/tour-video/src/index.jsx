import React from "react";
import { registerRoot, Composition, AbsoluteFill, Sequence, Audio, Img, staticFile, useCurrentFrame, useVideoConfig, interpolate, Easing, spring } from "remotion";
import TL from "./timeline.json";
import BOXES from "./boxes.json";

const FPS = TL.fps;
const LEAD = 0.5;
const INK = "#0a0a0a", MUTED = "#737373", LINE = "#e5e5e5", ACCENT = "#7c3aed";
const FONT = 'Inter, -apple-system, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';
const ease = Easing.bezier(0.33, 0, 0.2, 1);
const sec = (f) => f / FPS;
const fade = (t, a, b, d = 0.35) => interpolate(t, [a, a + d, b - d, b], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
const appear = (t, a, d = 0.45) => interpolate(t, [a, a + d], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
const S = Object.fromEntries(TL.scenes.map((s) => [s.id, s]));
const cue = (id, name) => S[id].cues[name];

// ── screen geometry: screenshots are 1600×900 CSS px (captured at 2×) ─────────────────────────
const W = 1600, H = 900;
const WIN = { x: 150, y: 120, w: 1620, h: 911 + 40 };   // window incl. 40px title bar
const K = WIN.w / W;                                  // css px → video px

const box = (name, pad = 0) => { const b = BOXES[name]; return { x: b.x - pad, y: b.y - pad, w: b.width + pad * 2, h: b.height + pad * 2 }; };
const rect = (x, y, w, h) => ({ x, y, w, h });

function camAt(b, maxZoom = 1.9) {
  if (!b) return { z: 1, tx: 0, ty: 0 };
  const z = Math.max(1, Math.min(maxZoom, (W * 0.86) / b.w, (H * 0.8) / b.h));
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const tx = Math.min(0, Math.max(W - W * z, W / 2 - cx * z));
  const ty = Math.min(0, Math.max(H - H * z, H / 2 - cy * z));
  return { z, tx, ty };
}
// keys: [{t, box, zoom}] — camera moves to each key over `d` seconds starting at t
function camera(t, keys, d = 1.0) {
  let cur = camAt(null);
  for (const k of keys) {
    const target = camAt(k.box, k.zoom);
    const p = interpolate(t, [k.t, k.t + (k.d || d)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
    if (p <= 0) break;
    cur = { z: cur.z + (target.z - cur.z) * p, tx: cur.tx + (target.tx - cur.tx) * p, ty: cur.ty + (target.ty - cur.ty) * p };
  }
  return cur;
}

function Ring({ t, b, from, to, spot = true, label }) {
  const o = fade(t, from, to, 0.3);
  if (o <= 0) return null;
  const pulse = 1 + 0.04 * Math.sin((t - from) * 5);
  return (
    <div style={{ position: "absolute", left: b.x - 6, top: b.y - 6, width: b.w + 12, height: b.h + 12, borderRadius: 12, opacity: o,
      border: `3px solid ${ACCENT}`, boxShadow: `0 0 0 ${6 * pulse}px rgba(124,58,237,.18)${spot ? ", 0 0 0 4000px rgba(15,15,20,.28)" : ""}` }}>
      {label && <div style={{ position: "absolute", left: -3, top: -34, background: ACCENT, color: "#fff", font: `600 15px ${FONT}`, padding: "5px 10px", borderRadius: 8, whiteSpace: "nowrap" }}>{label}</div>}
    </div>
  );
}

function Cursor({ t, path }) {
  // path: {t0, t1, from:[x,y], to:[x,y], click}
  const p = interpolate(t, [path.t0, path.t1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const o = fade(t, path.t0 - 0.2, path.click + 0.9, 0.2);
  if (o <= 0) return null;
  const x = path.from[0] + (path.to[0] - path.from[0]) * p, y = path.from[1] + (path.to[1] - path.from[1]) * p;
  const c = t - path.click;
  const press = c > 0 && c < 0.25 ? 0.85 : 1;
  return (
    <>
      {c > 0 && c < 0.7 && <div style={{ position: "absolute", left: x - 30, top: y - 30, width: 60, height: 60, borderRadius: 30, border: `3px solid ${ACCENT}`,
        opacity: 1 - c / 0.7, transform: `scale(${0.4 + c * 1.6})` }} />}
      <svg width="30" height="36" viewBox="0 0 24 28" style={{ position: "absolute", left: x - 3, top: y - 2, opacity: o, transform: `scale(${press})`, transformOrigin: "3px 2px", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.35))" }}>
        <path d="M2 1 L2 22 L7.5 16.8 L11.2 25.5 L14.8 24 L11.2 15.5 L18.5 15.5 Z" fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </>
  );
}

// a screenshot inside the window, with camera, rings and cursor drawn in screenshot coordinates
function Screen({ t, shots, keys, rings = [], cursor, children }) {
  const cam = camera(t, keys);
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: "#fff" }}>
      <div style={{ position: "absolute", width: W, height: H, transformOrigin: "0 0", transform: `scale(${K}) translate(${cam.tx}px, ${cam.ty}px) scale(${cam.z})` }}>
        {shots.map((s, i) => (
          <Img key={s.src} src={staticFile(s.src)} style={{ position: "absolute", width: W, height: H, opacity: i === 0 ? 1 : appear(t, s.at, 0.35) }} />
        ))}
        {rings.map((r, i) => <Ring key={i} t={t} {...r} />)}
        {cursor && <Cursor t={t} path={cursor} />}
      </div>
      {children}
    </AbsoluteFill>
  );
}

function Window({ children, url, opacity, lift }) {
  return (
    <div style={{ position: "absolute", left: WIN.x, top: WIN.y + lift, width: WIN.w, height: WIN.h, borderRadius: 16, overflow: "hidden", opacity,
      background: "#fff", boxShadow: "0 30px 80px rgba(0,0,0,.18), 0 0 0 1px rgba(0,0,0,.08)" }}>
      <div style={{ height: 40, background: "#f6f6f5", borderBottom: `1px solid ${LINE}`, display: "flex", alignItems: "center", padding: "0 16px", gap: 8 }}>
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => <div key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c }} />)}
        <div style={{ margin: "0 auto", background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, padding: "4px 18px", font: `500 14px ${FONT}`, color: MUTED, minWidth: 520, textAlign: "center" }}>{url}</div>
        <div style={{ width: 52 }} />
      </div>
      <div style={{ position: "absolute", left: 0, top: 40, width: WIN.w, height: WIN.h - 40 }}>{children}</div>
    </div>
  );
}

function StepTag({ t, n, title }) {
  const o = appear(t, 0.1, 0.5);
  return (
    <div style={{ position: "absolute", left: WIN.x, top: 44, display: "flex", alignItems: "center", gap: 14, opacity: o, transform: `translateY(${(1 - o) * 12}px)` }}>
      {n && <div style={{ width: 40, height: 40, borderRadius: 20, background: INK, color: "#fff", font: `700 19px ${FONT}`, display: "grid", placeItems: "center" }}>{n}</div>}
      <div style={{ font: `650 30px ${FONT}`, color: INK, letterSpacing: -0.4 }}>{title}</div>
    </div>
  );
}

const Chip = ({ children, bg, fg, style }) => <span style={{ background: bg, color: fg, borderRadius: 999, padding: "7px 16px", font: `600 20px ${FONT}`, whiteSpace: "nowrap", ...style }}>{children}</span>;

// ── scenes (t = seconds since the scene started) ──────────────────────────────────────────
const SCENES = {
  home: { n: null, title: "Home: what needs you, and the whole flow", url: "kb-curation › TTU K-12 › Home",
    render: (t) => <Screen t={t} shots={[{ src: "home.png" }]}
      keys={[{ t: cue("home", "needs") - 0.4, box: box("home.needs", 20), zoom: 1.3 }, { t: cue("home", "flow") - 0.4, box: rect(276, 500, 1292, 260), zoom: 1.25 },
             { t: cue("home", "live") - 0.6, box: rect(1080, 560, 490, 190), zoom: 1.8 }]}
      rings={[{ b: rect(276, 342, 1292, 132), from: cue("home", "needs"), to: cue("home", "flow") - 0.4, label: "What needs you right now" },
              { b: rect(276, 557, 1292, 192), from: cue("home", "flow"), to: cue("home", "live") - 0.6, label: "From ServiceNow to the live chatbot" },
              { b: rect(1340, 572, 222, 130), from: cue("home", "live"), to: 99, label: "What the live chatbot reads" }]} /> },
  import: { n: 1, title: "Articles come in from ServiceNow", url: "kb-curation › TTU K-12 › Knowledge base",
    render: (t) => <Screen t={t} shots={[{ src: "kb.png" }, { src: "kb-internal.png", at: cue("import", "internal") - 0.5 }]}
      keys={[{ t: cue("import", "tabs") - 0.4, box: box("kb.tabs", 30), zoom: 1.8 }, { t: cue("import", "internal") - 0.6, box: rect(560, 215, 1010, 190), zoom: 1.5 }, { t: cue("import", "out") + 1.2, box: null }]}
      rings={[{ b: box("kb.tabs", 2), from: cue("import", "tabs"), to: cue("import", "internal") - 0.6, label: "Same states as ServiceNow" },
              { b: box("kb.internal", 3), from: cue("import", "internal") + 0.3, to: cue("import", "out") + 1.4, label: "Staff only" }]} /> },
  webpages: { n: 2, title: "Each category watches its TTU web pages", url: "kb-curation › TTU K-12 › Web pages",
    render: (t) => <Screen t={t} shots={[{ src: "webpages.png" }]}
      keys={[{ t: cue("webpages", "chips") - 0.5, box: rect(280, 330, 1000, 200), zoom: 1.5 }, { t: cue("webpages", "pull") - 0.5, box: box("wp.pull", 30), zoom: 1.5 }, { t: cue("webpages", "ai") - 0.4, box: null }]}
      rings={[{ b: rect(540, 348, 410, 70), from: cue("webpages", "chips"), to: cue("webpages", "pull") - 0.5, label: "Page → the categories it keeps up to date" },
              { b: box("wp.pull", 0), from: cue("webpages", "pull"), to: cue("webpages", "ai") - 0.3, label: "Pulled at 12 pm and 3 pm" }]}>
      <AiCard t={t - cue("webpages", "ai")} />
    </Screen> },
  todo: { n: 3, title: "To do: everything that needs a person", url: "kb-curation › TTU K-12 › To do",
    render: (t) => <Screen t={t} shots={[{ src: "todo.png" }]}
      keys={[{ t: cue("todo", "row") - 0.3, box: box("todo.row", 40), zoom: 1.5 }]}
      rings={[{ b: box("todo.badge", 8), from: cue("todo", "badge") - 0.2, to: cue("todo", "row"), spot: false },
              { b: box("todo.row", 0), from: cue("todo", "row") + 0.2, to: 99, label: "Suggested by the AI" }]} /> },
  article: { n: 4, title: "A person reviews every change", url: "kb-curation › TTU K-12 › Article",
    render: (t) => {
      const click = cue("article", "click") + 0.6, pb = box("art.publish");
      return <Screen t={t} shots={[{ src: "article.png" }, { src: "article-diff.png", at: cue("article", "diff") - 0.6 }, { src: "article-published.png", at: click + 0.15 }]}
        keys={[{ t: cue("article", "reason") - 0.4, box: box("art.reason", 20), zoom: 1.5 }, { t: cue("article", "diff") - 0.4, box: box("art.diff", 50), zoom: 1.6 },
               { t: cue("article", "click") - 1.0, box: rect(820, 740, 460, 150), zoom: 1.6 }, { t: cue("article", "state") - 0.6, box: rect(1290, 30, 290, 120), zoom: 1.7 }]}
        rings={[{ b: box("art.reason", 2), from: cue("article", "reason"), to: cue("article", "diff") - 0.6, label: "Why, and which web page" },
                { b: box("art.diff", 4), from: cue("article", "diff"), to: cue("article", "click") - 1.0, label: "Exactly what changed" },
                { b: box("art.state", 6), from: cue("article", "state"), to: 99, label: "Live the whole time" }]}
        cursor={{ t0: cue("article", "click") - 0.6, t1: click - 0.1, click, from: [900, 800], to: [pb.x + pb.w / 2 - 8, pb.y + pb.h / 2] }} />;
    } },
  release: { n: 5, title: "Release: a numbered record of the whole KB", url: "kb-curation › TTU K-12 › Release",
    render: (t) => {
      const click = cue("release", "click") + 0.5, rb = box("rel.button");
      return <Screen t={t} shots={[{ src: "release.png" }, { src: "release-done.png", at: click + 0.15 }]}
        keys={[{ t: cue("release", "next") - 0.5, box: box("rel.next", 20), zoom: 1.5 }, { t: cue("release", "history") - 0.5, box: box("rel.history", 30), zoom: 1.5 }]}
        rings={[{ b: box("rel.next", 2), from: cue("release", "next"), to: click, spot: false },
                { b: box("rel.history", 2), from: cue("release", "history"), to: 99, label: "Every version is kept" }]}
        cursor={{ t0: cue("release", "click") - 0.7, t1: click - 0.1, click, from: [1000, 700], to: [rb.x + rb.w / 2, rb.y + rb.h / 2] }} />;
    } },
  chatbot: { n: 6, title: "The chatbot has its own knowledge base", url: "kb-curation › TTU K-12 › Chatbot",
    render: (t) => {
      const rev = cue("chatbot", "review") - 0.4, ent = cue("chatbot", "approve") - 0.5, bottom = ent + 1.6, click = bottom + 1.0, ab = box("cbe.approve");
      return <Screen t={t} shots={[{ src: "chatbot.png" }, { src: "chatbot-review.png", at: rev }, { src: "chatbot-entry.png", at: ent }, { src: "chatbot-entry-bottom.png", at: bottom }, { src: "chatbot-entry-done.png", at: click + 0.15 }]}
        keys={[{ t: cue("chatbot", "kb") - 0.3, box: rect(276, 170, 1292, 300), zoom: 1.25 }, { t: rev, box: box("cbr.row", 70), zoom: 1.35 }, { t: ent, box: box("cbe.diff", 50), zoom: 1.5, d: 0.6 },
               { t: bottom, box: rect(780, 740, 500, 150), zoom: 1.6, d: 0.6 }, { t: click + 0.4, box: null, d: 0.7 }]}
        rings={[{ b: box("cb.follow", 2), from: cue("chatbot", "follows"), to: rev, label: "Each entry follows an article" },
                { b: box("cbr.row", 0), from: rev + 0.4, to: ent, label: "Waiting for a person" },
                { b: box("cbe.diff", 4), from: ent + 0.4, to: bottom, label: "The same change, for the chatbot" }]}
        cursor={{ t0: bottom + 0.2, t1: click - 0.1, click, from: [900, 780], to: [ab.x + ab.w / 2, ab.y + ab.h / 2] }} />;
    } },
  publish: { n: 7, title: "Publish: what the live chatbot answers from", url: "kb-curation › TTU K-12 › Chatbot › Publish",
    render: (t) => {
      const click = 2.3, pb = box("cbp.button"), live = cue("publish", "live"), off = cue("publish", "off");
      return <Screen t={t} shots={[{ src: "chatbot-publish.png" }, { src: "chatbot-publish-done.png", at: click + 0.15 }]}
        keys={[{ t: 0.6, box: rect(1100, 190, 380, 360), zoom: 1.5 }, { t: cue("publish", "switch") - 0.7, box: box("cbp.banner", 30), zoom: 1.4 }, { t: live - 0.2, box: null, d: 0.7 }, { t: off - 0.5, box: box("cbp.banner", 30), zoom: 1.4 }]}
        rings={[{ b: box("cbp.switch", 8), from: cue("publish", "switch"), to: live - 0.2, label: "The switch" },
                { b: box("cbp.switch", 8), from: off, to: 99, label: "Off: back to its Word document" }]}
        cursor={{ t0: 1.2, t1: click - 0.1, click, from: [1000, 640], to: [pb.x + pb.w / 2, pb.y + pb.h / 2] }}>
        <LiveCard t={t - live} out={off - 0.6 - live} />
      </Screen>;
    } },
  history: { n: null, title: "History and access", url: "kb-curation › TTU K-12 › History",
    render: (t) => <Screen t={t} shots={[{ src: "history.png" }, { src: "users.png", at: cue("history", "users") - 0.3 }]}
      keys={[{ t: cue("history", "list") - 0.6, box: rect(394, 110, 1056, 520), zoom: 1.3 }, { t: cue("history", "users") - 0.4, box: rect(394, 110, 1056, 420), zoom: 1.3 }]}
      rings={[{ b: rect(394, 190, 1056, 330), from: cue("history", "list"), to: cue("history", "users") - 0.4, label: "Who decided, and when" },
              { b: rect(394, 130, 1056, 300), from: cue("history", "users") + 0.4, to: 99, label: "Admins choose who opens each KB" }]} /> },
};

function AiCard({ t }) {
  if (t < 0) return null;
  const o = appear(t, 0, 0.5);
  const chips = [["A change, in review", "#fff7ed", "#c2410c"], ["A new article, in review", "#fff7ed", "#c2410c"], ["Pending retirement", "#fef2f2", "#b91c1c"]];
  return (
    <div style={{ position: "absolute", right: 60, bottom: 60, width: 760, background: "#fff", borderRadius: 20, padding: "28px 32px", opacity: o, transform: `translateY(${(1 - o) * 30}px)`,
      boxShadow: "0 24px 60px rgba(0,0,0,.22), 0 0 0 1px rgba(0,0,0,.06)", font: `400 20px ${FONT}`, color: INK }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
        <div style={{ width: 38, height: 38, borderRadius: 10, background: "#f3e8ff", color: ACCENT, display: "grid", placeItems: "center", font: `700 18px ${FONT}` }}>AI</div>
        <div style={{ font: `650 24px ${FONT}` }}>A page changed. The AI suggests one of:</div>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {chips.map(([l, bg, fg], i) => <Chip key={l} bg={bg} fg={fg} style={{ opacity: appear(t, 0.5 + i * 0.35), transform: `scale(${0.9 + 0.1 * appear(t, 0.5 + i * 0.35)})` }}>{l}</Chip>)}
      </div>
      <div style={{ marginTop: 18, color: MUTED, fontSize: 18, opacity: appear(t, 1.8) }}>Every suggestion waits for a person in To do.</div>
    </div>
  );
}

function LiveCard({ t, out }) {
  if (t < 0) return null;
  const o = appear(t, 0, 0.5) * (1 - appear(t, out, 0.4));
  if (o <= 0) return null;
  const Box = ({ title, sub, dark, at }) => (
    <div style={{ width: 400, background: dark ? INK : "#fff", color: dark ? "#fff" : INK, borderRadius: 20, padding: 28, opacity: appear(t, at), transform: `translateY(${(1 - appear(t, at)) * 18}px)`,
      boxShadow: "0 20px 50px rgba(0,0,0,.12), 0 0 0 1px rgba(0,0,0,.06)" }}>
      <div style={{ font: `650 26px ${FONT}`, marginBottom: 8 }}>{title}</div>
      <div style={{ font: `400 20px ${FONT}`, color: dark ? "#d4d4d4" : MUTED, lineHeight: 1.45 }}>{sub}</div>
    </div>
  );
  return (
    <div style={{ position: "absolute", inset: 0, background: `rgba(250,250,249,${0.93 * o})`, display: "grid", placeItems: "center" }}>
      <div style={{ opacity: o, display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          <Box title="Chatbot KB · version 5" sub="Approved by a person, then published." at={0.2} />
          <svg width="90" height="40" style={{ opacity: appear(t, 0.7) }}><path d="M4 20 H78 M62 6 L80 20 L62 34" stroke={INK} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <Box title="Live chatbot" sub="Picks up the new version at its next check." dark at={0.9} />
        </div>
        <Chip bg="#ecfdf5" fg="#047857" style={{ opacity: appear(t, 1.5) }}>Within about 30 minutes</Chip>
      </div>
    </div>
  );
}

// ── intro and outro ──────────────────────────────────────────────────────────────────────
function Node({ title, sub, icon, o, highlight }) {
  return (
    <div style={{ width: 318, padding: "28px 24px", borderRadius: 22, background: highlight ? INK : "#fff", color: highlight ? "#fff" : INK, opacity: o, transform: `translateY(${(1 - o) * 24}px)`,
      boxShadow: "0 20px 50px rgba(0,0,0,.10), 0 0 0 1px rgba(0,0,0,.07)" }}>
      <div style={{ font: `700 32px ${FONT}`, marginBottom: 8 }}>{icon}</div>
      <div style={{ font: `650 29px ${FONT}`, letterSpacing: -0.4 }}>{title}</div>
      <div style={{ font: `400 19px ${FONT}`, color: highlight ? "#d4d4d4" : MUTED, marginTop: 6, lineHeight: 1.35 }}>{sub}</div>
    </div>
  );
}
const Arrow = ({ o }) => <svg width="84" height="40" style={{ opacity: o, flexShrink: 0 }}><path d={`M6 20 H${6 + 64 * o} M58 6 L74 20 L58 34`} stroke="#a3a3a3" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function Intro({ t }) {
  const title = fade(t, 0, cue("intro", "person") + 0.2, 0.5);
  const d = (x) => appear(t, x, 0.6);
  const diagramIn = cue("intro", "person"), kbc = cue("intro", "kbc"), bot = cue("intro", "bot");
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ position: "absolute", textAlign: "center", opacity: title, transform: `scale(${0.96 + 0.04 * appear(t, 0, 0.8)})` }}>
        <div style={{ font: `750 120px ${FONT}`, letterSpacing: -4, color: INK }}>KB Curation</div>
        <div style={{ font: `400 34px ${FONT}`, color: MUTED, marginTop: 10, opacity: appear(t, 1.6) }}>Accurate answers for our chatbots, approved by a person.</div>
      </div>
      <div style={{ display: "flex", alignItems: "stretch", gap: 12, opacity: appear(t, diagramIn + 0.2) }}>
        <Node icon="▤" title="ServiceNow" sub="Help articles" o={d(diagramIn + 0.3)} />
        <div style={{ display: "grid", placeItems: "center" }}><Arrow o={d(diagramIn + 0.8)} /></div>
        <Node icon="✓" title="KB Curation" sub="A person approves every change" o={d(diagramIn + 1.1)} highlight />
        <div style={{ display: "grid", placeItems: "center" }}><Arrow o={d(kbc + 0.5)} /></div>
        <Node icon="✎" title="Chatbot KB" sub="Entries for students and parents" o={d(kbc + 0.8)} />
        <div style={{ display: "grid", placeItems: "center" }}><Arrow o={d(bot - 0.3)} /></div>
        <Node icon="◉" title="Live chatbot" sub="K-12 and TTU Online" o={d(bot)} />
      </div>
    </AbsoluteFill>
  );
}

function Outro({ t }) {
  const steps = ["Import", "Watch", "Suggest", "Review", "Release", "Publish"];
  const end = cue("outro", "end");
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 60 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {steps.map((s, i) => {
          const o = appear(t, cue("outro", `s${i}`) - 0.1, 0.35);
          const on = s === "Review";
          return (
            <React.Fragment key={s}>
              {i > 0 && <div style={{ width: 30, height: 4, borderRadius: 2, background: "#d4d4d4", opacity: o }} />}
              <div style={{ padding: "17px 28px", borderRadius: 999, background: on ? INK : "#fff", color: on ? "#fff" : INK, font: `650 32px ${FONT}`, opacity: o, transform: `scale(${0.85 + 0.15 * o})`,
                boxShadow: "0 12px 30px rgba(0,0,0,.08), 0 0 0 1px rgba(0,0,0,.07)" }}>{s}</div>
            </React.Fragment>
          );
        })}
      </div>
      <div style={{ textAlign: "center", opacity: appear(t, end), transform: `translateY(${(1 - appear(t, end)) * 16}px)` }}>
        <div style={{ font: `750 84px ${FONT}`, letterSpacing: -3, color: INK }}>KB Curation</div>
        <div style={{ font: `400 28px ${FONT}`, color: MUTED, marginTop: 8 }}>The AI suggests. A person decides.</div>
      </div>
    </AbsoluteFill>
  );
}

// ── main ─────────────────────────────────────────────────────────────────────────────────
function Tour() {
  const frame = useCurrentFrame();
  const T = sec(frame);
  const winStart = S.home.from, winEnd = S.outro.from;
  const winO = fade(T, winStart - 0.1, winEnd + 0.3, 0.55);
  const lift = (1 - appear(T, winStart - 0.1, 0.7)) * 40;
  const active = TL.scenes.find((s) => T >= s.from && T < s.from + s.dur) || TL.scenes[TL.scenes.length - 1];
  return (
    <AbsoluteFill style={{ background: "radial-gradient(1200px 700px at 50% 30%, #ffffff 0%, #f4f4f2 60%, #ecebe8 100%)", fontFamily: FONT }}>
      {TL.scenes.map((s) => (
        <Sequence key={s.id} from={Math.round((s.from + LEAD) * FPS)} durationInFrames={Math.round((s.dur - LEAD) * FPS)}>
          <Audio src={staticFile(s.audio)} />
        </Sequence>
      ))}
      <Sequence from={0} durationInFrames={Math.round(S.intro.dur * FPS) + 10}><IntroWrap /></Sequence>
      {winO > 0 && (
        <Window url={SCENES[active.id]?.url || SCENES.history.url} opacity={winO} lift={lift}>
          {TL.scenes.filter((s) => SCENES[s.id]).map((s) => (
            <Sequence key={s.id} from={Math.round(s.from * FPS)} durationInFrames={Math.round(s.dur * FPS) + 12} layout="none">
              <SceneLayer id={s.id} />
            </Sequence>
          ))}
        </Window>
      )}
      {TL.scenes.filter((s) => SCENES[s.id]).map((s) => (
        <Sequence key={"tag" + s.id} from={Math.round(s.from * FPS)} durationInFrames={Math.round(s.dur * FPS)}>
          <TagWrap id={s.id} />
        </Sequence>
      ))}
      <Sequence from={Math.round(S.outro.from * FPS)}><OutroWrap /></Sequence>
    </AbsoluteFill>
  );
}
const IntroWrap = () => { const f = useCurrentFrame(); const t = sec(f); return <AbsoluteFill style={{ opacity: 1 - appear(t, S.intro.dur - 0.4, 0.5) }}><Intro t={t} /></AbsoluteFill>; };
const OutroWrap = () => { const t = sec(useCurrentFrame()); return <AbsoluteFill style={{ opacity: appear(t, 0.1, 0.5) }}><Outro t={t} /></AbsoluteFill>; };
const TagWrap = ({ id }) => { const t = sec(useCurrentFrame()); const sc = SCENES[id]; const out = 1 - appear(t, S[id].dur - 0.35, 0.3); return <div style={{ opacity: out }}><StepTag t={t} n={sc.n} title={sc.title} /></div>; };
const SceneLayer = ({ id }) => {
  const t = sec(useCurrentFrame());
  const o = appear(t, 0, 0.4);
  return <AbsoluteFill style={{ opacity: o }}>{SCENES[id].render(t)}</AbsoluteFill>;
};

const Root = () => (
  <Composition id="Tour" component={Tour} durationInFrames={Math.ceil(TL.total * FPS)} fps={FPS} width={1920} height={1080} />
);
registerRoot(Root);
