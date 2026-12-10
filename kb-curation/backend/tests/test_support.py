"""The public support site and the SMEs' Feedback inbox."""
from __future__ import annotations

import uuid

import pytest

from tests.conftest import needs_db

pytestmark = needs_db


@pytest.fixture()
def site(env):
    """K-12 with two categories (one nested) and articles in every state the site has to tell apart."""
    from fastapi.testclient import TestClient

    from app import support
    from app.db import get_db
    from app.main import app
    from app.models import SnArticle, SnCategory, User
    from app.users import current_user

    s, bot, sn = env
    support._hits.clear()
    support._seen.clear()
    top = SnCategory(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, name="Students", path="Students", position=1)
    s.add(top)
    s.flush()
    sub = SnCategory(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, name="Transcripts", path="Students > Transcripts", parent_id=top.id)
    empty = SnCategory(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, name="Teachers", path="Teachers", position=2)
    s.add_all([sub, empty])
    s.flush()
    arts = {}
    for key, status, title, content, cat, labels in [
        ("pub", "published", "How do I request an unofficial transcript?", "1. Log in to Focus.\n2. Open the **Grades** tab.", sub.id, []),
        ("time", "published", "Student Expectations", "Time management matters.\nKeep a calendar of assignments.", top.id, []),
        ("old", "pending_retirement", "Old transcript form", "Use the paper transcript form.", sub.id, []),
        ("int", "published", "Agent notes on transcripts", "Staff only.", sub.id, ["Internal only"]),
        ("draft", "draft", "Not ready", None, top.id, []),
        ("gone", "retired", "Retired transcript page", "Gone.", sub.id, []),
    ]:
        a = SnArticle(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, status=status, number=f"KB{len(arts) + 10}", title=title, content=content,
                      sn_content=content, category_id=cat, labels=labels, keywords=["records"] if key == "pub" else [], support_shown=True)
        s.add(a)
        arts[key] = a
    bot.support_on = True
    s.commit()
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: User(id=1, name="Pat", password_hash="x", is_admin=True, kb_ids=[], cat_ids=[])
    yield {"c": TestClient(app), "s": s, "bot": bot, "sn": sn, "a": arts, "top": top, "sub": sub, "empty": empty, "app": app}
    app.dependency_overrides.clear()


def test_the_site_shows_only_what_visitors_may_read(site) -> None:
    c, a = site["c"], site["a"]
    home = c.get("/api/support/k12").json()
    assert home["name"] == "TTU K-12" and home["total"] == 3                       # published, pending retirement; never internal, draft, retired
    assert [n["name"] for n in home["categories"]] == ["Students"]                 # Teachers has nothing to read
    assert home["categories"][0]["count"] == 3 and home["categories"][0]["children"][0] == {"id": site["sub"].id, "name": "Transcripts", "count": 2, "children": []}
    assert "Students" in home["topics"] and home["topics"][-1] == "Something else"
    for k in ("int", "draft", "gone"):
        assert c.get(f"/api/support/k12/articles/{a[k].id}").status_code == 404
    art = c.get(f"/api/support/k12/articles/{a['pub'].id}").json()
    assert art["title"].startswith("How do I request") and [x["name"] for x in art["crumbs"]] == ["Students", "Transcripts"]
    assert [r["title"] for r in art["related"]] == ["Old transcript form"] and art["comments"] == []
    assert c.get(f"/api/support/k12/articles/{a['old'].id}").json()["retiring"] is True
    cat = c.get(f"/api/support/k12/categories/{site['top'].id}").json()
    assert cat["total"] == 3 and cat["articles"][0]["title"] == "Student Expectations" and cat["children"][0]["name"] == "Transcripts"
    assert c.get(f"/api/support/k12/categories/{site['empty'].id}").status_code == 404
    # a change waiting for review isn't shown until it is published
    site["sn"].edit(site["s"], a["pub"], "Pat", content="Brand new text")
    site["s"].commit()
    assert "Focus" in c.get(f"/api/support/k12/articles/{a['pub'].id}").json()["content"]
    # the site can be switched off
    site["bot"].support_on = False
    site["s"].commit()
    assert c.get("/api/support/k12").status_code == 404


def test_search(site) -> None:
    c = site["c"]
    r = c.get("/api/support/k12/search", params={"q": "transcript"}).json()
    assert [x["title"] for x in r["results"]] == ["How do I request an unofficial transcript?", "Old transcript form"]   # title first
    assert c.get("/api/support/k12/search", params={"q": "how do I get my records"}).json()["results"][0]["title"].startswith("How do I request")
    assert c.get("/api/support/k12/search", params={"q": "calendar"}).json()["results"][0]["snippet"].startswith("Time management")
    assert c.get("/api/support/k12/search", params={"q": "agent notes"}).json()["total"] == 0                          # internal stays out
    assert c.get("/api/support/k12/search", params={"q": "KB10"}).json()["results"][0]["number"] == "KB10"
    assert c.get("/api/support/k12/search", params={"q": "transcript", "category": site["top"].id}).json()["total"] == 2
    assert c.get("/api/support/k12/search", params={"q": ""}).json()["total"] == 0


def test_views_and_helpful_count_once_per_visitor(site) -> None:
    c, aid = site["c"], site["a"]["pub"].id
    for _ in range(3):
        c.post(f"/api/support/k12/articles/{aid}/view")
    c.post(f"/api/support/k12/articles/{aid}/view", headers={"X-Real-IP": "10.0.0.9"})
    assert c.get(f"/api/support/k12/articles/{aid}").json()["views"] == 2
    assert c.post(f"/api/support/k12/articles/{aid}/helpful", json={"helpful": True}).json() == {"helpful": 1, "not_helpful": 0}
    assert c.post(f"/api/support/k12/articles/{aid}/helpful", json={"helpful": False}).json() == {"helpful": 1, "not_helpful": 0}
    assert c.post(f"/api/support/k12/articles/{aid}/helpful", json={"helpful": False}, headers={"X-Real-IP": "10.0.0.9"}).json()["not_helpful"] == 1
    home = c.get("/api/support/k12").json()
    assert home["most_viewed"][0]["id"] == aid and home["most_useful"][0]["id"] == aid


def test_comments_feedback_and_the_inbox(site) -> None:
    c, aid = site["c"], site["a"]["pub"].id
    r = c.post(f"/api/support/k12/articles/{aid}/comments", json={"name": "Dana", "email": "dana@example.com", "body": "Where is the Grades tab on a phone?"})
    cid = r.json()["comment"]["id"]
    shown = c.get(f"/api/support/k12/articles/{aid}").json()["comments"]
    assert shown[0]["name"] == "Dana" and "email" not in shown[0] and shown[0]["addressed"] is False
    assert c.post(f"/api/support/k12/articles/{aid}/comments", json={"name": "X", "email": "nope", "body": "hello"}).status_code == 400
    assert c.post(f"/api/support/k12/articles/{aid}/comments", json={"name": "Bot", "email": "b@example.com", "body": "spam", "website": "x"}).json()["comment"] is None
    c.post(f"/api/support/k12/articles/{aid}/feedback", json={"reason": "Missing information", "comment": "No steps for the app."})

    box = c.get("/api/chatbots/k12/feedback").json()
    assert box["counts"]["open"] == 2 and box["counts"]["kinds"] == {"comment": 1, "feedback": 1, "request": 0}
    assert {i["kind"] for i in box["items"]} == {"comment", "feedback"} and box["items"][0]["article"]["title"].startswith("How do I")
    assert [b for b in c.get("/api/chatbots").json() if b["key"] == "k12"][0]["fb_open"] == 2

    # a public answer shows on the article; a note doesn't
    c.post(f"/api/chatbots/k12/feedback/{cid}/reply", json={"body": "Internal: check with IT", "public": False})
    d = c.post(f"/api/chatbots/k12/feedback/{cid}/reply", json={"body": "Tap the menu, then Grades.", "addressed": True}).json()
    assert d["status"] == "addressed" and d["addressed_by"] == "Pat" and d["seen"] is True and len(d["thread"]) == 2
    shown = c.get(f"/api/support/k12/articles/{aid}").json()["comments"][0]
    assert shown["addressed"] is True and [r["body"] for r in shown["replies"]] == ["Tap the menu, then Grades."]
    # hide it from the article, then reopen
    c.post(f"/api/chatbots/k12/feedback/{cid}/hide", json={"hidden": True})
    assert c.get(f"/api/support/k12/articles/{aid}").json()["comments"] == []
    assert c.get("/api/chatbots/k12/feedback", params={"status": "hidden"}).json()["total"] == 1
    assert c.post(f"/api/chatbots/k12/feedback/{cid}/status", json={"status": "open"}).json()["addressed_by"] is None
    fid = [i for i in box["items"] if i["kind"] == "feedback"][0]["id"]
    assert c.post(f"/api/chatbots/k12/feedback/{fid}/hide", json={"hidden": True}).status_code == 400
    # feedback replies are notes: there is nowhere public to answer
    assert c.post(f"/api/chatbots/k12/feedback/{fid}/reply", json={"body": "Added the app steps."}).json()["thread"][0]["public"] is False
    summary = c.get(f"/api/chatbots/k12/feedback-summary/{aid}").json()
    assert summary["total"] == 2 and summary["open"] == 2 and summary["shown"] is True
    assert c.get("/api/chatbots/k12/feedback", params={"q": "phone"}).json()["total"] == 1


def test_requests_and_the_visitors_status_page(site) -> None:
    c = site["c"]
    r = c.post("/api/support/k12/requests", json={"name": "Sam Lee", "email": "Sam@Example.com", "phone": "555-0100", "topic": "Students",
                                                  "subject": "Transcript for a new school", "body": "My new school needs my transcript by Friday.",
                                                  "article_id": site["a"]["pub"].id}).json()
    assert r["ref"].startswith("K12-") and len(r["token"]) > 20
    page = c.get(f"/api/support/k12/requests/{r['token']}").json()
    assert page["status"] == "open" and page["subject"] == "Transcript for a new school" and page["article"]["title"].startswith("How do I")
    assert "email" not in page and "phone" not in page
    item = c.get("/api/chatbots/k12/feedback", params={"kind": "request"}).json()["items"][0]
    assert item["email"] == "sam@example.com" and item["phone"] == "555-0100" and item["ref"] == r["ref"]
    c.post(f"/api/chatbots/k12/feedback/{item['id']}/reply", json={"body": "Note: registrar handles this", "public": False})
    c.post(f"/api/chatbots/k12/feedback/{item['id']}/reply", json={"body": "Sent to your new school today.", "addressed": True})
    page = c.get(f"/api/support/k12/requests/{r['token']}").json()
    assert page["status"] == "addressed" and [x["body"] for x in page["replies"]] == ["Sent to your new school today."]
    page = c.post(f"/api/support/k12/requests/{r['token']}/messages", json={"body": "Thanks! Can you also send it to me?"}).json()
    assert page["status"] == "open" and page["replies"][-1]["from_visitor"] is True
    assert c.get("/api/support/k12/requests/not-a-token").status_code == 404
    for _ in range(2):
        c.post("/api/support/k12/requests", json={"name": "Sam", "email": "s@example.com", "topic": "Students", "subject": "Again", "body": "Another one"})
    assert c.post("/api/support/k12/requests", json={"name": "Sam", "email": "s@example.com", "topic": "Students", "subject": "Again", "body": "Too many"}).status_code == 429


def test_smes_see_only_their_categories(site) -> None:
    from app.models import SnCategory, User
    from app.users import current_user

    c, s, bot = site["c"], site["s"], site["bot"]
    c.post(f"/api/support/k12/articles/{site['a']['pub'].id}/comments", json={"name": "Dana", "email": "d@example.com", "body": "About transcripts"})
    c.post("/api/support/k12/requests", json={"name": "Sam", "email": "s@example.com", "topic": "Something else", "subject": "General", "body": "A general question"})
    other = SnCategory(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, name="Parents", path="Parents")
    s.add(other)
    s.commit()
    site["app"].dependency_overrides[current_user] = lambda: User(id=2, name="Lee", password_hash="x", is_admin=False, kb_ids=[], cat_ids=[site["sub"].id])
    assert [i["kind"] for i in c.get("/api/chatbots/k12/feedback").json()["items"]] == ["comment"]          # not the general request
    site["app"].dependency_overrides[current_user] = lambda: User(id=3, name="Kim", password_hash="x", is_admin=False, kb_ids=[], cat_ids=[other.id])
    box = c.get("/api/chatbots/k12/feedback").json()
    assert box["total"] == 0
    assert c.put("/api/chatbots/k12/support", json={"on": False}).status_code == 403


def test_nothing_is_public_until_an_sme_ticks_it(env) -> None:
    """A knowledge base's site starts off, and an article shows only once ticked; each tick goes into its history."""
    from fastapi.testclient import TestClient

    from app.db import get_db
    from app.main import app
    from app.models import SnArticle, SnArticleEvent, User
    from app.users import current_user

    s, bot, sn = env
    a = SnArticle(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, status="published", number="KB1", title="Enrollment", content="How to enroll.", labels=[])
    i = SnArticle(chatbot_id=bot.id, sys_id=uuid.uuid4().hex, status="published", number="KB2", title="Agent notes", content="Staff.", labels=["Internal only"])
    s.add_all([a, i])
    s.commit()
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: User(id=1, name="Pat", password_hash="x", is_admin=True, kb_ids=[], cat_ids=[])
    c = TestClient(app)
    try:
        assert bot.support_on is False and c.get("/api/support/k12").status_code == 404
        assert c.put("/api/chatbots/k12/support", json={"on": True}).json() == {"support_on": True}
        assert c.get("/api/support/k12").json()["total"] == 0                                      # on, but nothing ticked
        lst = c.get("/api/chatbots/k12/support/articles").json()
        assert [x["title"] for x in lst["articles"]] == ["Agent notes", "Enrollment"] and lst["shown"] == 0
        assert c.post("/api/chatbots/k12/support/articles", json={"ids": [i.id], "shown": True}).status_code == 400
        assert c.post("/api/chatbots/k12/support/articles", json={"ids": [a.id], "shown": True}).json() == {"changed": 1}
        assert c.get("/api/support/k12").json()["total"] == 1
        assert c.get(f"/api/chatbots/k12/feedback-summary/{a.id}").json()["shown"] is True
        assert s.query(SnArticleEvent).filter_by(article_id=a.id, action="support_shown", actor="Pat").count() == 1
        assert c.get("/api/chatbots/k12/support/articles", params={"shown": "yes"}).json()["total"] == 1
        # flagged Internal only later: it leaves the site at once, though still ticked
        sn.set_flags(s, a, "Pat", ["Internal only"])
        s.commit()
        assert c.get("/api/support/k12").json()["total"] == 0
        assert c.get(f"/api/chatbots/k12/feedback-summary/{a.id}").json()["why_not"] == "it is Internal only"
        assert c.post("/api/chatbots/k12/support/articles", json={"ids": [a.id], "shown": False}).json() == {"changed": 1}
    finally:
        app.dependency_overrides.clear()
