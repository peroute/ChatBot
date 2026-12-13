"""Orbit's AI: read what came in from Claude (or what someone typed) and turn it into changes to their work, and
the chat agent that answers and acts with Orbit's tools.

Reading: the AI gets the person's projects and open issues and the new text, and returns structured changes. The
code applies them through work_core (so each is recorded and can be undone) and never trusts a key it was not shown.
"""
from __future__ import annotations

import json
import logging
import queue
import threading
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import ai, work_core as core
from .models import User, now
from .work_models import ISSUE_TYPES, OPEN, PRIORITIES, STATUS_IDS, OrbitFolder, OrbitMessage, OrbitSession, WorkIssue, WorkProject

log = logging.getLogger(__name__)
MAX_TEXT = 60_000           # characters of a conversation read at once: the start for context, the rest from the end

READ_SYSTEM = """You keep a person's work up to date in their tracker. You get their projects (key and name), the open issues in
them (key, status, assignee), and new text: a conversation they had with Claude, or a note they wrote. Work out what it means.

Return JSON only:
{
 "worth_recording": true|false,            // false for chit-chat, a question with no work behind it, or nothing new
 "reason": "why not, when false",
 "project": "<key from the list>" | null,
 "new_project": {"name": "...", "summary": "..."} | null,      // only when no listed project fits and this is real, separate work
 "title": "a short title for this session (5-8 words)",
 "summary": "2-4 sentences: what was done and what came of it",
 "updates": [{"kind": "progress|decision|blocker|note", "text": "one fact for the timeline, specific (names, numbers, files)"}],
 "new_issues": [{"title": "...", "type": "task|bug|story|idea|question|decision", "status": "todo|doing|review|blocked|done",
                 "priority": "Lowest|Low|Medium|High|Highest", "assignee": "a person's name when the text gives the work to someone, else null",
                 "description": "..."}],
 "issue_changes": [{"key": "<open issue key from the list>", "status": "todo|doing|review|blocked|done|dropped"|null, "comment": "what happened"|null}],
 "left_off": "where things stand now, written so the person can pick it up days later",
 "next_steps": ["the next concrete steps, most important first, at most 5"],
 "project_summary": "an updated 2-3 sentence description of the project, or null to keep it"
}
Rules: only facts from the text; never invent. Issues are concrete work still to do (or a bug, blocker, open question, decision);
at most 6 new issues, and never one that repeats an open issue: change that issue instead. Work finished in passing is an update,
not an issue. Prefer an existing project; pick the folder's or the hinted one when it fits. Keep text short and plain."""


def _trim(text: str) -> str:
    if len(text) <= MAX_TEXT:
        return text
    head = text[:8000]
    return head + "\n\n[… middle of the conversation left out …]\n\n" + text[-(MAX_TEXT - 8000):]


def _context(db: Session, user: User, hint: WorkProject | None) -> tuple[str, dict[str, WorkProject], dict[str, WorkIssue]]:
    ps = [p for p in db.scalars(select(WorkProject).where(WorkProject.id.in_(core.visible_ids(user)), WorkProject.status.in_(("active", "paused")))
                                .order_by(WorkProject.last_activity_at.desc()).limit(40)) if core.allowed(core.role(db, user, p), "edit")]
    if hint and hint not in ps:
        ps.insert(0, hint)
    by = {p.key: p for p in ps}
    keys = {p.id: p.key for p in ps}
    items = db.scalars(select(WorkIssue).where(WorkIssue.project_id.in_(list(keys)), WorkIssue.status.in_(OPEN))
                       .order_by(WorkIssue.updated_at.desc()).limit(250)).all() if ps else []
    names = core.user_names(db)
    issues = {f"{keys[i.project_id]}-{i.number}": i for i in items}
    lines = []
    for p in ps:
        lines.append(f"project {p.key}: {p.name}" + (" (the hinted one)" if hint and p.id == hint.id else "") +
                     (f" — {(p.summary or p.description)[:300]}" if p.summary or p.description else "") + (f" | left off: {p.left_off[:200]}" if p.left_off else ""))
        lines += [f"  {k} [{i.status}] {i.title}" + (f" ({names.get(i.assignee_id)})" if i.assignee_id else "")
                  for k, i in issues.items() if i.project_id == p.id]
    return ("\n".join(lines) or "(none yet)"), by, issues


def read(db: Session, ctx: core.Ctx, text: str, *, hint: WorkProject | None = None, folder: str | None = None, title: str = "") -> dict:
    """Ask the AI what this text means for the person's work and apply it. Returns what was done."""
    listing, by, issues = _context(db, ctx.user, hint)
    team = ", ".join(sorted(core.user_names(db).values()))
    user_msg = (f"Person: {ctx.user.name}. Team: {team}. Today: {date.today():%A %B %-d, %Y}. Source: {ctx.via or ctx.origin}."
                + (f" Claude Code folder: {folder}." if folder else "") + (f" Title: {title}." if title else "")
                + f"\n\nTheir projects and open issues:\n{listing}\n\nNew text:\n<<<\n{_trim(text)}\n>>>")
    out = ai.ask_json(READ_SYSTEM, user_msg, kind="main", max_tokens=3000, timeout=180)
    return apply(db, ctx, out, by, issues, hint)


def apply(db: Session, ctx: core.Ctx, out: dict, by: dict[str, WorkProject], issues: dict[str, WorkIssue], hint: WorkProject | None) -> dict:
    if not out.get("worth_recording", True):
        return {"recorded": False, "reason": str(out.get("reason") or "Nothing to record."), "project_id": None, "title": out.get("title") or "",
                "summary": "", "said": "Nothing to record: " + str(out.get("reason") or "no new work in it.")}
    p = by.get(str(out.get("project") or "").upper())
    created = False
    if p is None and isinstance(out.get("new_project"), dict) and (out["new_project"].get("name") or "").strip():
        p = core.create_project(db, ctx, out["new_project"]["name"], summary=out["new_project"].get("summary") or "")
        created = True
    p = p or hint
    if p is None:
        return {"recorded": False, "reason": "Couldn't tell which project this belongs to.", "project_id": None,
                "title": out.get("title") or "", "summary": out.get("summary") or "", "said": "Couldn't tell which project this belongs to."}
    said = [f"{'Started' if created else 'Updated'} {p.key} · {p.name}."]
    for u in (out.get("updates") or [])[:8]:
        if isinstance(u, dict) and (u.get("text") or "").strip():
            core.add_update(db, ctx, p, u["text"], u.get("kind") or "progress")
    made = []
    for it in (out.get("new_issues") or [])[:6]:
        if not isinstance(it, dict) or not (it.get("title") or "").strip():
            continue
        f = {"type": it.get("type") if it.get("type") in ISSUE_TYPES and it.get("type") != "epic" else "task",
             "status": it.get("status") if it.get("status") in ("todo", "doing", "review", "blocked", "done") else "todo",
             "description": it.get("description") or ""}
        if it.get("priority") in PRIORITIES:
            f["priority"] = PRIORITIES.index(it["priority"])
        who = core.find_user(db, it.get("assignee")) if it.get("assignee") else None
        f["assignee_id"] = who.id if who else (ctx.user.id if f["status"] in ("doing", "review") else None)
        n = core.create_issue(db, ctx, p, it["title"], **f)
        made.append(f"{p.key}-{n.number}")
    changed = []
    for ch in (out.get("issue_changes") or [])[:20]:
        if not isinstance(ch, dict):
            continue
        it = issues.get(str(ch.get("key") or "").upper())
        if it is None:
            continue                                         # never touch an issue the AI was not shown
        if ch.get("status") in STATUS_IDS and core.edit_issue(db, ctx, it, status=ch["status"]):
            changed.append(f"{ch['key'].upper()} → {core.LABEL[it.status]}")
        if (ch.get("comment") or "").strip():
            core.add_comment(db, ctx, it, ch["comment"])
    fields = {}
    if (out.get("left_off") or "").strip():
        fields["left_off"] = out["left_off"]
    if isinstance(out.get("next_steps"), list) and out["next_steps"]:
        fields["next_steps"] = [str(s) for s in out["next_steps"]][:5]
    if (out.get("project_summary") or "").strip() and (created or not p.summary or len(out["project_summary"]) > 40):
        fields["summary"] = out["project_summary"]
    if fields:
        core.edit_project(db, ctx, p, **fields)
    if made:
        said.append("New: " + ", ".join(made) + ".")
    if changed:
        said.append("Changed: " + ", ".join(changed) + ".")
    if fields.get("left_off"):
        said.append(f"Left off: {fields['left_off']}")
    if fields.get("next_steps"):
        said.append("Next: " + "; ".join(fields["next_steps"]))
    return {"recorded": True, "project_id": p.id, "title": out.get("title") or "", "summary": out.get("summary") or "", "said": " ".join(said)}


def log_text(db: Session, ctx: core.Ctx, text: str, hint: WorkProject | None = None) -> dict:
    """Someone told Orbit what they did (connector, chat or app). Kept as a session too, so it shows in the Inbox."""
    s = OrbitSession(user_id=ctx.user.id, origin=ctx.origin, external_id=f"log-{now().timestamp()}", title="", text=text,
                     read_upto=len(text), status="reading", project_id=hint.id if hint else None)
    db.add(s)
    db.flush()
    ctx.session_id = s.id
    r = read(db, ctx, text, hint=hint)
    s.status, s.summary, s.title = ("applied" if r["recorded"] else "nothing"), r["summary"], r["title"] or text[:80]
    s.project_id, s.note = r["project_id"], "" if r["recorded"] else r["reason"]
    db.commit()
    return r


# ── sessions that came in (background) ────────────────────────────────────────

_jobs: "queue.Queue[int]" = queue.Queue()
_started = False
_lock = threading.Lock()
VIA = {"claude_code": "Claude Code", "claude_ai": "claude.ai", "import": "claude.ai import", "connector": "Claude"}


def queue_session(session_id: int) -> None:
    global _started
    with _lock:
        if not _started:
            threading.Thread(target=_worker, name="orbit-read", daemon=True).start()
            _started = True
    _jobs.put(session_id)


def _worker() -> None:
    while True:
        sid = _jobs.get()
        try:
            read_session(sid)
        except Exception:  # noqa: BLE001 - the session carries its own error; the worker goes on
            log.exception("Orbit: could not read session %s", sid)


def read_session(session_id: int) -> None:
    from .db import SessionLocal
    with SessionLocal() as db:
        s = db.get(OrbitSession, session_id)
        if s is None or s.read_upto >= len(s.text or ""):
            return
        user = db.get(User, s.user_id)
        new = s.text[s.read_upto:]
        if len(new.strip()) < 200 and s.read_upto:            # a session that went on by a line or two: wait for more
            return
        s.status = "reading"
        db.commit()
        ctx = core.Ctx(user, origin=s.origin, session_id=s.id, via=VIA.get(s.origin, ""))
        folder = db.scalar(select(OrbitFolder).where(OrbitFolder.user_id == user.id, OrbitFolder.path == s.folder)) if s.folder else None
        hint = db.get(WorkProject, s.project_id or (folder.project_id if folder else None) or 0)
        if hint and not core.allowed(core.role(db, user, hint), "edit"):
            hint = None
        text = (f"(Earlier in this session: {s.summary})\n\n" if s.read_upto and s.summary else "") + new
        try:
            r = read(db, ctx, text, hint=hint, folder=s.folder, title=s.title)
        except Exception as e:  # noqa: BLE001
            db.rollback()
            s = db.get(OrbitSession, session_id)
            s.status, s.note = "error", f"Couldn't read it: {e}"[:500]
            db.commit()
            return
        s.read_upto = len(s.text)
        s.status = "applied" if r["recorded"] else ("nothing" if s.status != "applied" else "applied")
        if r["recorded"]:
            s.project_id = r["project_id"]
            s.summary = (s.summary + " " + r["summary"]).strip() if s.summary and r["summary"] else (r["summary"] or s.summary)
            s.title = s.title or r["title"]
            if folder and not folder.project_id:
                folder.project_id = r["project_id"]            # this folder's sessions go to the same place from now on
        s.note = "" if r["recorded"] else r["reason"]
        s.updated_at = now()
        db.commit()


# ── the chat agent ────────────────────────────────────────────────────────────

CHAT_SYSTEM = """You are Orbit's assistant. Orbit and Worklog are the team's work tracker: projects (keys like KBC), issues (KBC-12:
epics, stories, tasks, bugs, subtasks), sprints, comments, time logged, where each project was left off, and a timeline fed by
their Claude sessions. You talk with {name}. Today is {today}.

You act by calling tools, one at a time. Reply with JSON only, either
  {{"tool": "<name>", "args": {{...}}}}     to call a tool (you will get its result back), or
  {{"answer": "<your reply in Markdown>"}}  when you are done.
Read before you answer (orbit_my_work, orbit_overview, orbit_get_project, orbit_get_issue, orbit_find_issues, orbit_search).
When the person asks for a change ("create a task for Ryan", "move KBC-12 to review", "log 2h on KBC-4"), make it with the exact
tools (orbit_create_issue, orbit_update_issue, orbit_log_time, orbit_comment …); for a free-text account of their work use
orbit_log_work. Then say plainly what changed, with issue keys. Never claim a change you did not make. Be brief and specific.

Tools:
{tools}
{context}"""


def chat(db: Session, user: User, chat_id: int, history: list[dict], context: dict) -> dict:
    """One assistant turn: tool calls until an answer. Returns {content, steps, change_ids}."""
    from . import work_tools as tools
    ctx = core.Ctx(user, origin="chat", via="Orbit chat")
    picked = ""
    pids = [int(i) for i in (context or {}).get("projects") or []]
    if pids:
        picked = "\nThe person picked this context; focus on it:\n" + "\n\n".join(core.memory(db, user, i) for i in pids[:6])
    people = [int(i) for i in (context or {}).get("people") or []]
    if people:
        names = core.user_names(db)
        picked += "\nThe person asks about: " + ", ".join(names.get(p, "") for p in people) + " (use orbit_team / orbit_my_work with person)."
    spec = "\n".join(f"- {t.name}: {t.description} Args: {json.dumps(t.params)}" + (f" Required: {t.required}" if t.required else "")
                     for t in tools.TOOLS)
    system = CHAT_SYSTEM.format(name=user.name, today=f"{date.today():%A %B %-d, %Y}", tools=spec, context=picked)
    msgs = [{"role": m["role"], "content": m["content"]} for m in history[-16:]]
    steps: list[dict] = []
    for _ in range(8):
        try:
            out = ai.parse_json(ai.ask(system, msgs, kind="main", max_tokens=2500, timeout=120, want_json=True))
        except ai.AIError as e:
            return {"content": f"Sorry, I couldn't get an answer from the AI: {e}", "steps": steps, "change_ids": ctx.changes}
        if "answer" in out or "tool" not in out:
            return {"content": str(out.get("answer") or "Done."), "steps": steps, "change_ids": ctx.changes}
        name, args = str(out["tool"]), out.get("args") if isinstance(out.get("args"), dict) else {}
        result, err = tools.call(db, ctx, name, args)
        steps.append({"tool": name, "args": args, "error": err, "summary": result[:300]})
        msgs += [{"role": "assistant", "content": json.dumps({"tool": name, "args": args})},
                 {"role": "user", "content": f"Result of {name}{' (error)' if err else ''}:\n{result[:12000]}"}]
    return {"content": "I went round in circles there. Could you say it another way?", "steps": steps, "change_ids": ctx.changes}


def save_reply(db: Session, chat_id: int, r: dict) -> OrbitMessage:
    m = OrbitMessage(chat_id=chat_id, role="assistant", content=r["content"], steps=r["steps"], change_ids=r["change_ids"])
    db.add(m)
    db.commit()
    return m
