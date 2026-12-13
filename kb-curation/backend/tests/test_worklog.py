"""Worklog: projects and membership, issues with keys, the workflow, sprints, the backlog order, comments, time, undo."""
from __future__ import annotations

import pytest

from tests.conftest import needs_db

pytestmark = needs_db


@pytest.fixture()
def wl(env, monkeypatch):
    from fastapi.testclient import TestClient

    from app import ai, orbit_ai
    from app.db import get_db
    from app.main import app
    from app.models import User
    from app.users import current_user

    s, bot, sn = env
    ana = User(name="Ana Lopez", password_hash="x", personal_kb=True)
    ben = User(name="Ben", password_hash="x", personal_kb=True)
    cy = User(name="Cy", password_hash="x", personal_kb=True)
    s.add_all([ana, ben, cy])
    s.commit()
    who = {"user": ana}
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: who["user"]
    monkeypatch.setattr(ai, "enabled", lambda: True)
    monkeypatch.setattr(orbit_ai, "queue_session", lambda sid: None)
    yield TestClient(app), s, ana, ben, cy, who
    app.dependency_overrides.clear()


def test_projects_get_keys_and_only_members_see_them(wl):
    c, s, ana, ben, cy, who = wl
    p = c.post("/api/work/projects", json={"name": "KB Curation", "members": [{"user_id": ben.id, "role": "viewer"}]}).json()
    assert p["key"] == "KC" and p["role"] == "lead" and {m["name"] for m in p["members"]} == {"Ana Lopez", "Ben"}
    assert c.post("/api/work/projects", json={"name": "Other", "key": "KC"}).status_code == 409
    a = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Board view"}).json()
    b = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Backlog view", "type": "story"}).json()
    assert (a["key"], b["key"]) == ("KC-1", "KC-2")
    who["user"] = cy
    assert c.get(f"/api/work/projects/{p['id']}").status_code == 404 and c.get("/api/work/issues/KC-1").status_code == 404
    assert c.get("/api/work/projects").json() == []
    who["user"] = ben                                           # a viewer reads but can't change
    assert c.get("/api/work/issues/KC-1").json()["title"] == "Board view"
    assert c.patch(f"/api/work/issues/{a['id']}", json={"status": "doing"}).status_code == 403


def test_assigning_someone_brings_them_in_and_workflow_moves(wl):
    c, s, ana, ben, cy, who = wl
    p = c.post("/api/work/projects", json={"name": "Support site", "key": "SUP"}).json()
    it = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Off-campus check", "assignee_id": cy.id, "priority": 4}).json()
    assert it["assignee"] == "Cy" and it["status_label"] == "To Do"
    assert any(m["name"] == "Cy" and m["role"] == "editor" for m in c.get(f"/api/work/projects/{p['id']}").json()["members"])
    who["user"] = cy
    assert [i["key"] for i in c.get("/api/work/my").json()["issues"]] == ["SUP-1"]
    for st in ("doing", "review", "done"):
        assert c.patch(f"/api/work/issues/{it['id']}", json={"status": st}).json()["status"] == st
    d = c.get("/api/work/issues/SUP-1").json()
    assert d["done_at"] and [h["after"].get("status") for h in d["history"][:3]] == ["done", "review", "doing"]
    assert c.patch(f"/api/work/issues/{it['id']}", json={"status": "nope"}).status_code == 400


def test_sprints_backlog_order_and_completion(wl):
    c, s, ana, ben, cy, who = wl
    p = c.post("/api/work/projects", json={"name": "Orbit", "key": "ORB"}).json()
    ids = [c.post(f"/api/work/projects/{p['id']}/issues", json={"title": f"Story {n}", "type": "story", "points": n}).json()["id"] for n in (1, 2, 3)]
    sp = c.post(f"/api/work/projects/{p['id']}/sprints", json={"goal": "Ship v1"}).json()
    assert sp["name"] == "ORB Sprint 1"
    c.post(f"/api/work/projects/{p['id']}/rank", json={"issue_id": ids[2], "sprint_id": sp["id"]})
    c.post(f"/api/work/projects/{p['id']}/rank", json={"issue_id": ids[0], "sprint_id": sp["id"], "before_id": ids[2]})
    bl = c.get(f"/api/work/projects/{p['id']}/backlog").json()
    assert [i["title"] for i in bl["sprints"][0]["issues"]] == ["Story 1", "Story 3"] and [i["title"] for i in bl["backlog"]] == ["Story 2"]
    c.post(f"/api/work/sprints/{sp['id']}/start", json={})
    assert c.get(f"/api/work/projects/{p['id']}/board").json()["sprint"]["state"] == "active"
    sp2 = c.post(f"/api/work/projects/{p['id']}/sprints", json={}).json()
    assert c.post(f"/api/work/sprints/{sp2['id']}/start", json={}).status_code == 400        # one active sprint at a time
    c.patch(f"/api/work/issues/{ids[0]}", json={"status": "done"})
    rep = c.get(f"/api/work/projects/{p['id']}/reports").json()
    assert rep["burndown"]["unit"] == "points" and rep["burndown"]["total"] == 4 and rep["burndown"]["days"][0]["remaining"] == 3
    r = c.post(f"/api/work/sprints/{sp['id']}/complete", json={"move_to": sp2["id"]}).json()
    assert r["result"] == {"issues": 2, "done": 1, "points": 4.0, "done_points": 1.0, "moved": 1}
    assert c.get(f"/api/work/issues/{ids[2]}").json()["sprint_id"] == sp2["id"]
    assert c.get(f"/api/work/projects/{p['id']}/reports").json()["velocity"][0]["done"] == 1.0


def test_comments_time_subtasks_and_undo(wl):
    c, s, ana, ben, cy, who = wl
    p = c.post("/api/work/projects", json={"name": "Worklog", "key": "WL"}).json()
    epic = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Worklog v1", "type": "epic"}).json()
    st = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Board", "type": "story", "epic_id": epic["id"]}).json()
    sub = c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "Drag cards", "parent_id": st["id"]}).json()
    assert sub["type"] == "subtask"
    assert c.post(f"/api/work/projects/{p['id']}/issues", json={"title": "x", "epic_id": st["id"]}).status_code == 400   # not an epic
    d = c.post(f"/api/work/issues/{st['id']}/comments", json={"text": "Looks good"}).json()
    d = c.post(f"/api/work/issues/{st['id']}/time", json={"duration": "1h 30m", "note": "pairing"}).json()
    assert d["time_total"] == 90 and d["comments"][0]["text"] == "Looks good" and d["subtasks"][0]["title"] == "Drag cards"
    assert c.get(f"/api/work/issues/{epic['id']}").json()["children"][0]["key"] == "WL-2"
    assert c.post(f"/api/work/issues/{st['id']}/time", json={"duration": "soon"}).status_code == 400
    ts = c.get("/api/work/timesheet").json()
    assert ts["total"] == 90 and ts["rows"][0]["key"] == "WL-2"
    e = c.patch(f"/api/work/issues/{st['id']}", json={"status": "blocked", "assignee_id": ben.id}).json()
    assert c.post("/api/orbit/undo", json={"change_ids": e["change_ids"]}).json()["undone"] >= 1
    after = c.get(f"/api/work/issues/{st['id']}").json()
    assert after["status"] == "todo" and after["assignee_id"] is None


def test_parse_duration():
    from app.work_core import parse_duration
    assert [parse_duration(x) for x in ("90m", "1h 30m", "1.5h", "2d", 45, "30")] == [90, 90, 90, 960, 45, 30]
