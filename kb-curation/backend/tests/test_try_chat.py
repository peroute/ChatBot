"""Try it in the chatbot: the live chatbot's answer, whether it came from the article, and when the chatbot will have
what was last published."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from tests.conftest import needs_db

pytestmark = needs_db


def _setup(env, monkeypatch, agents):
    from app import ai, chat_test
    from app.models import CbSource, Chatbot, SnArticle

    s, _, sn = env
    lms = Chatbot(key="lms", name="Learning Management System", description="", direct_feed=True)
    s.add(lms)
    s.flush()
    rows = {n: SnArticle(chatbot_id=lms.id, status=st, number=n, title=t, content=c, labels=fl, sn_content="x")
            for n, st, t, c, fl in [("KB10", "published", "Submit an assignment", "1. Open Assignments.\n2. Select Submit.", []),
                                    ("KB11", "published", "Agent notes", "For staff.", ["Internal only"]),
                                    ("KB14", "draft", "Not ready", None, [])]}
    s.add_all(rows.values())
    s.commit()
    sn.publish_version(s, lms, "First", "Pat")
    s.add(CbSource(chatbot_id=lms.id, feed_on=True))
    s.commit()
    monkeypatch.setattr(chat_test, "CHATBOT_API_URL", "https://chatbot.test")
    monkeypatch.setattr(chat_test, "_live_agents", lambda: agents)
    asked = []
    monkeypatch.setattr(chat_test, "_ask_chatbot", lambda key, b: asked.append((key, b.message, len(b.history))) or "Open Assignments, then select Submit.")
    monkeypatch.setattr(ai, "enabled", lambda: True)
    monkeypatch.setattr(ai, "ask_json", lambda system, user, **kw: {"verdict": "uses", "reason": "Same steps as the article."})
    return s, sn, lms, rows, asked


def test_try_answers_and_checks_the_article(env, api_client, monkeypatch) -> None:
    nxt = datetime.now(timezone.utc) + timedelta(minutes=12)
    agents = [{"id": "lms", "kb_version": 1, "kb_last_updated": "2026-12-10T01:00:00+00:00", "kb_checked_at": "2026-12-10T02:00:00+00:00",
               "kb_next_check_at": nxt.isoformat(), "kb_poll_minutes": 30, "kb_loading": False}]
    s, sn, lms, rows, asked = _setup(env, monkeypatch, agents)
    c = api_client
    a = rows["KB10"]

    st = c.get("/api/chatbots/lms/try/status", params={"article_id": a.id}).json()
    assert st["freshness"]["state"] == "current" and st["freshness"]["published_version"] == 1 and st["freshness"]["poll_minutes"] == 30
    assert st["subject"]["state"] == "in" and "release 1" in st["subject"]["message"]
    assert c.get("/api/chatbots/lms/try/status", params={"article_id": rows["KB11"].id}).json()["subject"]["state"] == "internal"
    assert c.get("/api/chatbots/lms/try/status", params={"article_id": rows["KB14"].id}).json()["subject"]["state"] == "out"

    r = c.post("/api/chatbots/lms/try", json={"message": "How do I submit?", "article_id": a.id,
                                              "history": [{"role": "user", "content": "hi"}, {"role": "assistant", "content": "Hello"}]}).json()
    assert r["answer"].startswith("Open Assignments") and r["check"]["verdict"] == "uses" and r["seconds"] >= 0
    assert asked == [("lms", "How do I submit?", 2)]
    # without an article there is nothing to check against
    assert c.post("/api/chatbots/lms/try", json={"message": "Hi"}).json()["check"] is None

    # an edit that isn't released yet: the chatbot still answers from release 1
    sn.edit(s, a, "Pat", content="1. Open Assignments.\n2. Select Submit.\n3. Done.")
    s.commit()
    assert c.get("/api/chatbots/lms/try/status", params={"article_id": a.id}).json()["subject"]["state"] == "changed"
    sn.send_for_review(s, a, "Pat")
    sn.publish_article(s, a, "Lee")
    sn.publish_version(s, lms, "Second", "Pat")
    s.commit()
    st = c.get("/api/chatbots/lms/try/status", params={"article_id": a.id}).json()
    f = st["freshness"]
    assert st["subject"]["state"] == "in" and f["state"] == "waiting" and f["published_version"] == 2 and f["chatbot_version"] == 1
    assert datetime.fromisoformat(f["expected_by"]) == nxt + timedelta(minutes=f["load_minutes"])

    agents[0]["kb_loading"] = True
    assert c.get("/api/chatbots/lms/try/status").json()["freshness"]["state"] == "loading"
    agents[0].update(kb_loading=False, kb_version=2)
    assert c.get("/api/chatbots/lms/try/status").json()["freshness"]["state"] == "current"


def test_try_when_the_chatbot_cant_help(env, api_client, monkeypatch) -> None:
    from app import chat_test
    from app.models import CbSource

    s, sn, lms, rows, _ = _setup(env, monkeypatch, None)
    c = api_client
    assert c.get("/api/chatbots/lms/try/status").json()["freshness"]["state"] == "unknown"      # can't be reached
    s.get(CbSource, lms.id).feed_on = False
    s.commit()
    assert c.get("/api/chatbots/lms/try/status").json()["freshness"]["state"] == "off"
    monkeypatch.setattr(chat_test, "CHATBOT_API_URL", "")
    st = c.get("/api/chatbots/lms/try/status").json()
    assert st["available"] is False and st["freshness"]["state"] == "unknown"
    assert c.post("/api/chatbots/lms/try", json={"message": "Hi"}).status_code == 503
    assert c.get("/api/chatbots/lms/try/status", params={"article_id": 999999}).status_code == 404
    assert c.get("/api/chatbots/nope/try/status").status_code == 404
    assert c.post("/api/chatbots/lms/try", json={"message": ""}).status_code == 422


def test_try_respects_category_access(env, monkeypatch) -> None:
    """Someone with only some categories can't try against an article outside them, or against a chatbot KB entry."""
    from fastapi.testclient import TestClient

    from app.db import get_db
    from app.main import app
    from app.models import User
    from app.users import current_user

    from app.models import SnCategory

    s, sn, lms, rows, _ = _setup(env, monkeypatch, [])
    other = SnCategory(chatbot_id=lms.id, sys_id="c" * 32, name="Other", path="Other")
    s.add(other)
    s.commit()
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: User(id=2, name="Sam", password_hash="x", is_admin=False, kb_ids=[], cat_ids=[other.id])
    try:
        c = TestClient(app)
        assert c.get("/api/chatbots/lms/try/status", params={"article_id": rows["KB10"].id}).status_code == 404
        assert c.get("/api/chatbots/lms/try/status", params={"entry_id": 1}).status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_try_keeps_a_history(env, api_client, monkeypatch) -> None:
    """Every question asked is kept: your own list, everyone's for people with the whole KB, and one article's."""
    from app.models import TryLog

    s, sn, lms, rows, _ = _setup(env, monkeypatch, [])
    c = api_client
    a = rows["KB10"]
    c.post("/api/chatbots/lms/try", json={"message": "How do I submit?", "article_id": a.id})
    c.post("/api/chatbots/lms/try", json={"message": "Anything else?"})
    s.add(TryLog(chatbot_id=lms.id, user_id=99, actor="Lee", question="Someone else's", answer="x"))
    s.commit()
    mine = c.get("/api/chatbots/lms/try/history").json()
    assert [h["question"] for h in mine] == ["Anything else?", "How do I submit?"]
    first = mine[1]
    assert first["about"] == "Submit an assignment" and first["verdict"] == "uses" and first["mine"] is True and first["answer"].startswith("Open")
    assert mine[0]["about"] is None and mine[0]["verdict"] is None
    every = c.get("/api/chatbots/lms/try/history", params={"everyone": True}).json()
    assert len(every) == 3 and every[0]["actor"] == "Lee" and every[0]["mine"] is False
    assert [h["question"] for h in c.get("/api/chatbots/lms/try/history", params={"article_id": a.id}).json()] == ["How do I submit?"]
