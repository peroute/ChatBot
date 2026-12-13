"""Orbit: the overview, the AI reader's guard rails, the connector (MCP + OAuth), Claude Code sync, import and memory."""
from __future__ import annotations

import base64
import hashlib

import pytest

from tests.conftest import needs_db

pytestmark = needs_db


@pytest.fixture()
def orbit(env, monkeypatch):
    from fastapi.testclient import TestClient

    from app import ai, orbit_ai
    from app.db import get_db
    from app.main import app
    from app.models import User
    from app.users import current_user

    s, bot, sn = env
    ana = User(name="Ana", password_hash="x", personal_kb=True)
    ben = User(name="Ben", password_hash="x", personal_kb=True)
    s.add_all([ana, ben])
    s.commit()
    who = {"user": ana}
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: who["user"]
    monkeypatch.setattr(ai, "enabled", lambda: True)
    queued = []
    monkeypatch.setattr(orbit_ai, "queue_session", queued.append)
    c = TestClient(app)
    yield c, s, ana, ben, who, queued
    app.dependency_overrides.clear()


def test_overview_only_shows_projects_you_are_in(orbit):
    c, s, ana, ben, who, _ = orbit
    p = c.post("/api/work/projects", json={"name": "Chatbot rollout", "key": "CR"}).json()
    c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Load test", "status": "doing", "assignee_id": ana.id})
    who["user"] = ben
    assert c.get("/api/orbit/overview").json()["projects"] == []
    who["user"] = ana
    c.put(f"/api/work/projects/{p['id']}/members/{ben.id}", json={"role": "viewer"})
    who["user"] = ben
    ov = c.get("/api/orbit/overview").json()
    assert [x["name"] for x in ov["projects"]] == ["Chatbot rollout"] and ov["issues"][0]["key"] == "CR-1"
    assert {x["name"] for x in ov["people"]} == {"Ana", "Ben"}


def test_the_reader_files_work_and_never_touches_issues_it_was_not_shown(orbit, monkeypatch):
    from app import ai, work_core as core
    from app.work_models import WorkIssue, WorkProject
    c, s, ana, ben, who, _ = orbit
    p = c.post("/api/work/projects", json={"name": "KB formatting", "key": "KBF"}).json()
    mine = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Fix Ryan's articles", "status": "doing"}).json()
    other = core.create_project(s, core.Ctx(ben), "Ben's secret", "SEC")
    theirs = core.create_issue(s, core.Ctx(ben), other, "Ben's issue")
    s.commit()
    seen = {}

    def fake(system, user, **kw):
        seen["prompt"] = user
        return {"worth_recording": True, "project": "KBF", "title": "Formatting fixed", "summary": "Fixed it.",
                "updates": [{"kind": "decision", "text": "Use AI labels, never rewrite words"}],
                "new_issues": [{"title": "Watch the next paste", "type": "task", "status": "todo", "priority": "High", "assignee": "Ben"}],
                "issue_changes": [{"key": "KBF-1", "status": "done", "comment": "8 articles fixed"}, {"key": "SEC-1", "status": "dropped"}],
                "left_off": "Deployed; watching new edits", "next_steps": ["Check Ryan's next edit"]}
    monkeypatch.setattr(ai, "ask_json", fake)
    r = c.post("/api/orbit/log", json={"text": "I fixed the formatting of Ryan's articles and deployed it. Ben should watch the next paste."}).json()
    assert r["recorded"] and r["project_id"] == p["id"] and "KBF-2" in r["said"]
    assert "Ben's secret" not in seen["prompt"]
    s.expire_all()
    assert s.get(WorkIssue, mine["id"]).status == "done" and s.get(WorkIssue, theirs.id).status == "todo"
    new = c.get("/api/work/issues/KBF-2").json()
    assert new["assignee"] == "Ben" and new["priority"] == 3
    d = c.get(f"/api/work/projects/{p['id']}").json()
    assert d["left_off"] == "Deployed; watching new edits" and d["next_steps"] == ["Check Ryan's next edit"]
    assert c.get("/api/work/issues/KBF-1").json()["comments"][0]["text"] == "8 articles fixed"
    sid = c.get("/api/orbit/inbox").json()["sessions"][0]["id"]
    assert c.post(f"/api/orbit/sessions/{sid}/undo").json()["undone"] >= 5
    s.expire_all()
    assert s.get(WorkIssue, mine["id"]).status == "doing" and s.get(WorkProject, p["id"]).left_off == ""
    assert c.get("/api/work/issues/KBF-2").status_code == 404


def _pkce():
    verifier = "v" * 50
    return verifier, base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def test_connector_needs_a_token_then_speaks_mcp(orbit):
    c, s, ana, ben, who, _ = orbit
    r = c.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}})
    assert r.status_code == 401 and "resource_metadata=" in r.headers["www-authenticate"]
    tok = c.post("/api/orbit/tokens", json={"name": "laptop"}).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    init = c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}}).json()
    assert init["result"]["protocolVersion"] == "2025-06-18" and "tools" in init["result"]["capabilities"]
    assert c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "method": "notifications/initialized"}).status_code == 202
    names = [t["name"] for t in c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"}).json()["result"]["tools"]]
    assert {"orbit_my_work", "orbit_log_work", "orbit_create_issue", "orbit_update_issue", "orbit_sprint_admin"} <= set(names)
    call = lambda n, a: c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": n, "arguments": a}}).json()["result"]  # noqa: E731
    text = lambda n, a: call(n, a)["content"][0]["text"]  # noqa: E731
    assert "Created project SS" in text("orbit_create_project", {"name": "Support site", "key": "SS"})
    assert "Created SS-1" in text("orbit_create_issue", {"project": "support", "title": "Off-campus test", "assignee": "Ben", "priority": "High"})
    assert "SS-1" in text("orbit_my_work", {"person": "Ben"})
    assert "In Review" in text("orbit_update_issue", {"issue": "ss-1", "status": "review", "note": "Tried from home"})
    assert "## Ben" in text("orbit_team", {})
    assert "Logged 1h 15m" in text("orbit_log_time", {"issue": "SS-1", "duration": "75m"})
    assert "Tried from home" in text("orbit_get_issue", {"issue": "SS-1"})
    assert "Created SS Sprint 1" in text("orbit_sprint_admin", {"project": "SS", "action": "create"})
    assert "Started" in text("orbit_sprint_admin", {"project": "SS", "action": "start"})
    assert call("orbit_get_project", {"project": "nope"})["isError"]
    ch = c.get("/api/orbit/changes").json()
    assert ch[0]["actor"] == "Ana via Claude Code"
    # revoked tokens stop working
    c.delete(f"/api/orbit/tokens/{c.get('/api/orbit/connect').json()['tokens'][0]['id']}")
    assert c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).status_code == 401


def test_oauth_sign_in_for_claude_ai(orbit):
    c, s, ana, ben, who, _ = orbit
    meta = c.get("/.well-known/oauth-protected-resource/mcp").json()
    asm = c.get("/.well-known/oauth-authorization-server").json()
    assert meta["authorization_servers"] == [asm["issuer"]] and "S256" in asm["code_challenge_methods_supported"]
    assert c.post("/oauth/register", json={"redirect_uris": ["http://evil.example/cb"]}).status_code == 400
    reg = c.post("/oauth/register", json={"redirect_uris": ["https://claude.ai/api/mcp/auth_callback"], "client_name": "Claude"}).json()
    verifier, challenge = _pkce()
    q = {"response_type": "code", "client_id": reg["client_id"], "redirect_uri": "https://claude.ai/api/mcp/auth_callback",
         "code_challenge": challenge, "code_challenge_method": "S256", "state": "xyz"}
    r = c.get("/oauth/authorize", params=q, follow_redirects=False)
    assert r.status_code == 302 and "/orbit/authorize?" in r.headers["location"]
    assert c.get("/api/orbit/oauth/client", params={"client_id": reg["client_id"], "redirect_uri": q["redirect_uri"]}).json()["host"] == "claude.ai"
    red = c.post("/api/orbit/oauth/approve", json={"client_id": reg["client_id"], "redirect_uri": q["redirect_uri"], "code_challenge": challenge,
                                                   "state": "xyz"}).json()["redirect"]
    code = red.split("code=")[1].split("&")[0]
    form = {"grant_type": "authorization_code", "code": code, "redirect_uri": q["redirect_uri"], "client_id": reg["client_id"]}
    assert c.post("/oauth/token", data=form | {"code_verifier": "wrong" * 10}).json()["error"] == "invalid_grant"
    from urllib.parse import unquote
    red = c.post("/api/orbit/oauth/approve", json={"client_id": reg["client_id"], "redirect_uri": q["redirect_uri"], "code_challenge": challenge,
                                                   "state": "xyz"}).json()["redirect"]
    form["code"] = unquote(red.split("code=")[1].split("&")[0])
    tok = c.post("/oauth/token", data=form | {"code_verifier": verifier}).json()
    assert tok["token_type"] == "Bearer" and tok["refresh_token"]
    assert c.post("/oauth/token", data=form | {"code_verifier": verifier}).status_code == 400      # a code works once
    h = {"Authorization": f"Bearer {tok['access_token']}"}
    assert c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).json()["result"] == {}
    new = c.post("/oauth/token", data={"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": reg["client_id"]}).json()
    assert new["access_token"] != tok["access_token"]
    assert c.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).status_code == 401   # rotated out


def test_claude_code_sync_only_keeps_folders_that_are_on(orbit):
    from app.work_models import OrbitSession
    c, s, ana, ben, who, queued = orbit
    tok = c.post("/api/orbit/tokens", json={"name": "mac"}).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    body = {"session_id": "abc", "cwd": "/Users/ana/kb", "event": "SessionEnd", "transcript": "Person: fix it\n\nClaude: done " * 100, "title": "fix it"}
    assert c.post("/api/orbit/hook/claude-code", headers=h, json=body).json()["synced"] is False
    assert s.query(OrbitSession).count() == 0                        # nothing kept from a folder that is off
    f = c.get("/api/orbit/connect").json()["folders"][0]
    assert f["path"] == "/Users/ana/kb" and f["sessions"] == 1
    w = c.post("/api/work/projects", json={"name": "KB"}).json()
    c.patch(f"/api/orbit/folders/{f['id']}", json={"sync": True, "project_id": w["id"]})
    r = c.post("/api/orbit/hook/claude-code", headers=h, json=body).json()
    assert r["synced"] and queued == [r["session"]]
    c.patch(f"/api/work/projects/{w['id']}", json={"left_off": "Half way through the hook"})
    ctx = c.post("/api/orbit/hook/claude-code/start", headers=h, json={"cwd": "/Users/ana/kb"}).json()["context"]
    assert "Half way through the hook" in ctx
    assert c.post("/api/orbit/hook/claude-code/start", headers=h, json={"cwd": "/elsewhere"}).json()["context"] == ""


def test_claude_ai_export_waits_in_the_inbox_until_picked(orbit):
    import io
    import json
    import zipfile
    c, s, ana, ben, who, queued = orbit
    convs = [{"uuid": "u1", "name": "Plan Orbit", "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-01T11:00:00Z",
              "chat_messages": [{"sender": "human", "content": [{"type": "text", "text": "Let's plan Orbit"}]},
                                {"sender": "assistant", "text": "Here is a plan"}]},
             {"uuid": "u2", "name": "Empty", "chat_messages": []}]
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("conversations.json", json.dumps(convs))
    r = c.post("/api/orbit/import/claude-ai", files={"file": ("export.zip", buf.getvalue(), "application/zip")}).json()
    assert r == {"added": 1, "updated": 0}
    box = c.get("/api/orbit/inbox", params={"status": "waiting"}).json()["sessions"]
    assert box[0]["title"] == "Plan Orbit" and box[0]["origin"] == "import" and not queued
    assert c.post("/api/orbit/sessions/read", json={"session_ids": [box[0]["id"]]}).json()["queued"] == 1 and queued == [box[0]["id"]]


def test_memory_export_reads_like_a_brief(orbit):
    c, s, ana, ben, who, _ = orbit
    w = c.post("/api/work/projects", json={"name": "Support site", "key": "SS"}).json()
    c.patch(f"/api/work/projects/{w['id']}", json={"left_off": "All three sites on", "next_steps": ["Off-campus check"]})
    c.post(f"/api/work/projects/{w['id']}/issues", json={"title": "Email notifications", "type": "idea"})
    md = c.get("/api/orbit/memory").text
    assert md.startswith("# Work context for Ana") and "All three sites on" in md and "- Off-campus check" in md
    assert "- SS-1 [To Do] Email notifications (idea, medium, unassigned)" in md


def test_chat_agent_acts_with_tools_and_its_changes_can_be_undone(orbit, monkeypatch):
    import json

    from app import ai
    c, s, ana, ben, who, _ = orbit
    c.post("/api/work/projects", json={"name": "Support site", "key": "SS"})
    replies = iter([{"tool": "orbit_create_issue", "args": {"project": "SS", "title": "Email notifications", "assignee": "Ben"}},
                    {"answer": "Created SS-1 for Ben."}])
    seen = []

    def fake(system, messages, **kw):
        seen.append(messages[-1]["content"])
        return json.dumps(next(replies))
    monkeypatch.setattr(ai, "ask", fake)
    chat = c.post("/api/orbit/chats", json={}).json()
    m = c.post(f"/api/orbit/chats/{chat['id']}/messages", json={"content": "create a task for Ben to add email notifications"}).json()
    assert m["content"] == "Created SS-1 for Ben." and m["steps"][0]["tool"] == "orbit_create_issue" and not m["steps"][0]["error"]
    assert "Created SS-1" in seen[1]                                  # the tool's result went back to the model
    assert c.get("/api/work/issues/SS-1").json()["assignee"] == "Ben"
    c.post("/api/orbit/undo", json={"change_ids": m["change_ids"]})
    assert c.get("/api/work/issues/SS-1").status_code == 404
    assert c.get(f"/api/orbit/chats/{chat['id']}").json()["title"].startswith("create a task for Ben")
