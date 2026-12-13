"use client";
/* Connect Claude: the connector for claude.ai and Claude Desktop, Claude Code (token, sync hook, connector), the
   folders Claude Code runs in, tokens and signed-in apps, and Orbit as memory for Claude. */
import { Check, Copy, Download, ExternalLink, FolderOpen, KeyRound, Monitor, Sparkles, Terminal, Trash2, Wand2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { API, api, useApi } from "@/lib/api";
import { ago, cn } from "@/lib/utils";
import { Badge, Button, Card, ErrorNote, inputCls, Label, Loading, Switch, useToast } from "@/components/ui";
import { useWork } from "@/components/work/shell";

type Connect = {
  mcp_url: string; api_base: string; web_base: string; ai_on: boolean;
  tokens: { id: number; name: string; kind: "personal" | "access"; prefix: string; created_at: string; last_used_at: string | null; expires_at: string | null }[];
  folders: { id: number; path: string; sync: boolean; project_id: number | null; sessions: number; last_seen_at: string }[];
};

function CopyText({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  const toast = useToast();
  return (
    <button className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[12px] font-medium hover:bg-subtle", className)}
      onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { toast("Couldn't copy: select the text instead", true); } }}>
      {done ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />} {done ? "Copied" : label}
    </button>
  );
}

function Code({ children, copy }: { children: string; copy?: boolean }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-neutral-950 px-3.5 py-2.5">
      <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-relaxed text-neutral-100">{children}</code>
      {copy !== false && <CopyText text={children} className="border-white/15 bg-white/10 text-white hover:bg-white/20" />}
    </div>
  );
}

function Section({ icon, title, desc, children }: { icon: ReactNode; title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <Card className="p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-subtle text-neutral-600">{icon}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {desc && <p className="mt-0.5 text-[13px] text-muted">{desc}</p>}
          <div className="mt-4">{children}</div>
        </div>
      </div>
    </Card>
  );
}

export default function ConnectPage() {
  const toast = useToast();
  const { projects } = useWork();
  const { data, error, reload } = useApi<Connect>("/api/orbit/connect");
  const [tokName, setTokName] = useState("My Mac");
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [memProject, setMemProject] = useState("");

  if (error && !data) return <div className="p-8"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <Loading />;
  const editable = (projects ?? []).filter((p) => p.can_edit);
  const token = fresh ?? "<your token>";
  const install = `curl -fsSL ${data.api_base}/api/orbit/hook/install.sh | ORBIT_TOKEN=${token} bash`;
  const manual = `claude mcp add --scope user --transport http orbit ${data.mcp_url} --header "Authorization: Bearer ${token}"`;

  const run = async (what: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(what);
    try { await fn(); if (ok) toast(ok); reload(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(""); }
  };
  const makeToken = () => run("tok", async () => { const r = await api<{ token: string }>("/api/orbit/tokens", { body: { name: tokName.trim() || "Claude Code" } }); setFresh(r.token); });
  const memory = async (mode: "copy" | "download") => {
    setBusy(`mem-${mode}`);
    try {
      const r = await fetch(`${API}/api/orbit/memory${memProject ? `?project_id=${memProject}` : ""}`, { credentials: "include", cache: "no-store" });
      if (!r.ok) throw new Error(`Couldn't get it (${r.status})`);
      const text = await r.text();
      if (mode === "copy") { await navigator.clipboard.writeText(text); toast("Copied. Paste it into Claude."); }
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
        a.download = memProject ? `orbit-${projects?.find((p) => String(p.id) === memProject)?.key ?? "project"}.md` : "orbit-memory.md";
        a.click();
        URL.revokeObjectURL(a.href);
      }
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mx-auto w-full max-w-[920px] px-8 py-7">
      <h1 className="text-[22px] font-semibold tracking-tight">Connect Claude</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">Let Claude read and update your work: ask “what am I working on?”, “create a task for Ryan”, “move KBC-12 to review”, or just say what you did. Claude Code can also send its sessions here on its own.</p>
      {!data.ai_on && <div className="mt-4"><ErrorNote>The AI is off on this server, so sessions and logs can&apos;t be read into your projects yet. The connector&apos;s direct tools (issues, comments, time) still work.</ErrorNote></div>}

      <div className="mt-6 space-y-5">
        <Section icon={<Monitor className="size-4" />} title="claude.ai and Claude Desktop" desc="Add Orbit as a custom connector. You sign in once with your KB Curation account.">
          <ol className="list-decimal space-y-2 pl-5 text-[13px] leading-relaxed">
            <li>In claude.ai (or Claude Desktop), open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li>
            <li>Name it <b>Orbit</b> and paste this URL:<div className="mt-1.5"><Code>{data.mcp_url}</Code></div></li>
            <li>Choose <b>Connect</b>. An Orbit page opens: check it&apos;s your name and choose <b>Allow</b>.</li>
            <li>In a chat, turn Orbit on from the tools menu, then ask away.</li>
          </ol>
          <p className="mt-3 text-[12px] text-muted">claude.ai reaches Orbit from Anthropic&apos;s servers, so this server must be reachable from the internet (not only the campus network or VPN). Claude Code below works either way.</p>
        </Section>

        <Section icon={<Terminal className="size-4" />} title="Claude Code" desc="One command adds the Orbit connector and the sync hook to Claude Code on this computer.">
          <Label>1. Make a token for this computer</Label>
          <div className="flex gap-2">
            <input className={cn(inputCls, "max-w-64")} value={tokName} onChange={(e) => setTokName(e.target.value)} placeholder="e.g. Work laptop" />
            <Button variant="primary" busy={busy === "tok"} onClick={makeToken}><KeyRound className="size-4" /> Create token</Button>
          </div>
          {fresh && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <p className="mb-1.5 text-[12px] font-medium text-amber-900">Copy it now: it won&apos;t be shown again. It works like a password for your Orbit.</p>
              <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[12px]">{fresh}</code><CopyText text={fresh} /></div>
            </div>
          )}
          <div className="mt-5"><Label>2. Run this in a terminal</Label></div>
          <Code>{install}</Code>
          <p className="mt-2 text-[12px] text-muted">
            It saves the token in <code>~/.config/orbit</code>, adds Orbit&apos;s hooks to <code>~/.claude/settings.json</code> (backing it up first) and adds the connector with <code>claude mcp add</code>. Read it first if you like:{" "}
            <a className="text-brand hover:underline" href={`${data.api_base}/api/orbit/hook/install.sh`} target="_blank" rel="noreferrer">install.sh <ExternalLink className="inline size-3" /></a>{" · "}
            <a className="text-brand hover:underline" href={`${data.api_base}/api/orbit/hook/script`} target="_blank" rel="noreferrer">the hook script <ExternalLink className="inline size-3" /></a>
          </p>
          <details className="mt-3 text-[13px]">
            <summary className="cursor-pointer font-medium text-neutral-700">Only the connector, no sync</summary>
            <div className="mt-2"><Code>{manual}</Code></div>
          </details>
          <div className="mt-5"><Label>3. Pick the folders to sync</Label></div>
          <p className="text-[13px] text-muted">After your next Claude Code session, its folder shows below. Nothing from a folder is kept until you switch it on.</p>
        </Section>

        <Section icon={<FolderOpen className="size-4" />} title="Folders Claude Code runs in"
          desc="Switched on: when a session ends (or gets long), what you and Claude wrote is read into the chosen project. Never tool output or file contents; only which tools touched which files.">
          {!data.folders.length ? <p className="text-[13px] text-muted">None yet. Install the hook above, then use Claude Code in a project folder.</p> : (
            <div className="divide-y divide-line rounded-xl border border-line">
              {data.folders.map((f) => (
                <div key={f.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                  <Switch on={f.sync} onChange={(on) => run(`f-${f.id}`, () => api(`/api/orbit/folders/${f.id}`, { method: "PATCH", body: { sync: on } }), on ? "Syncing this folder" : "Stopped syncing")}
                    label={<span className="break-all font-mono text-[12px]">{f.path}</span>} hint={`${f.sessions} session${f.sessions === 1 ? "" : "s"} · last seen ${ago(f.last_seen_at)}`} />
                  <span className="flex-1" />
                  <select className={cn(inputCls, "h-8 w-auto max-w-56 text-[12px]")} value={f.project_id ?? ""} aria-label="Project for this folder"
                    onChange={(e) => run(`fp-${f.id}`, () => api(`/api/orbit/folders/${f.id}`, { method: "PATCH", body: { project_id: e.target.value ? Number(e.target.value) : null } }), "Saved")}>
                    <option value="">Orbit picks the project</option>
                    {editable.map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
                  </select>
                  <button aria-label="Remove folder" title="Remove (it comes back if Claude Code runs there again)" className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-orange-600"
                    onClick={() => run(`fd-${f.id}`, () => api(`/api/orbit/folders/${f.id}`, { method: "DELETE" }), "Removed")}><Trash2 className="size-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section icon={<KeyRound className="size-4" />} title="Tokens and signed-in apps" desc="Revoke anything you don't recognise or no longer use; it stops working at once.">
          {!data.tokens.length ? <p className="text-[13px] text-muted">None yet.</p> : (
            <div className="divide-y divide-line rounded-xl border border-line">
              {data.tokens.map((t) => (
                <div key={t.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[13px]">
                  <Badge tone={t.kind === "personal" ? "neutral" : "blue"}>{t.kind === "personal" ? "Token" : "Signed in"}</Badge>
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name || "Untitled"} <span className="font-mono text-[11px] font-normal text-muted">{t.prefix}…</span></span>
                  <span className="text-[12px] text-muted">{t.last_used_at ? `used ${ago(t.last_used_at)}` : "never used"} · made {ago(t.created_at)}</span>
                  <Button size="sm" variant="danger" busy={busy === `t-${t.id}`} onClick={() => { if (confirm(`Revoke “${t.name}”? Anything using it stops working.`)) run(`t-${t.id}`, () => api(`/api/orbit/tokens/${t.id}`, { method: "DELETE" }), "Revoked"); }}>Revoke</Button>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section icon={<Wand2 className="size-4" />} title="Memory for Claude" desc="Your projects as a short brief: where each was left off, next steps, open issues, recent decisions.">
          <div className="flex flex-wrap items-center gap-2">
            <select className={cn(inputCls, "h-9 w-auto max-w-72")} value={memProject} onChange={(e) => setMemProject(e.target.value)} aria-label="What to include">
              <option value="">Everything I&apos;m in</option>
              {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
            </select>
            <Button busy={busy === "mem-copy"} onClick={() => memory("copy")}><Copy className="size-4" /> Copy</Button>
            <Button busy={busy === "mem-download"} onClick={() => memory("download")}><Download className="size-4" /> Download .md</Button>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">Paste it into a Claude Project&apos;s instructions or knowledge, into claude.ai&apos;s memory, or save it as <code>CLAUDE.md</code> in a code folder. With the connector on, Claude can also fetch it itself (“load my Orbit memory”).</p>
        </Section>

        <Section icon={<Sparkles className="size-4" />} title="What Claude can do with Orbit">
          <ul className="grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
            {["Say what you're working on, or what a teammate is", "Pick up where you left off in a project", "Create issues, for you or anyone (“a task for Ryan”)",
              "Move issues along: in progress, review, done", "Comment and log time (“2h on KBC-4”)", "Plan, start and complete sprints",
              "Find issues and search past sessions", "Record what you did in plain words"].map((x) => (
              <li key={x} className="flex gap-2"><Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />{x}</li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-muted">Claude sees only the projects you&apos;re in, and every change it makes shows in the issue&apos;s history with “via Claude”, where you can undo it.</p>
        </Section>
      </div>
    </div>
  );
}
