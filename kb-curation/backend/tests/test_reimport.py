"""Importing from ServiceNow again must never lose work done here, and must tell the Chatbot section."""
from __future__ import annotations

from sqlalchemy import select

from conftest import needs_db
from sn_helpers import CATS, T1, T2, rec

pytestmark = needs_db
T3 = "2026-03-01 00:00:00"


def _imp(s, bot, sn, recs):
    return sn.import_kb(s, bot, {"categories": CATS, "articles": recs}, "ServiceNow import")


def test_reimport_keeps_a_waiting_ai_suggestion(env) -> None:
    from app.models import SnArticle, SnLink, SnLinkEvent

    s, bot, sn = env
    _imp(s, bot, sn, [rec("KB1", "published", body="Old")])
    a = s.scalar(select(SnArticle))
    link = SnLink(chatbot_id=bot.id, category_id=a.category_id, url="https://x.test/")
    s.add(link)
    s.commit()
    ev = SnLinkEvent(chatbot_id=bot.id, link_id=link.id, kind="changed", trigger="t", actor="t")
    s.add(ev)
    s.commit()
    sn.apply_decisions(s, link, ev, [{"action": "remove", "article_id": a.id, "reason": "gone"}])
    s.commit()
    assert a.status == "pending_retirement"
    _imp(s, bot, sn, [rec("KB1", "published", body="New", updated=T2)])
    s.refresh(a)
    assert a.status == "pending_retirement" and a.p_kind == "remove"      # the suggestion still waits for a person
    assert "New" in a.sn_content                                           # and ServiceNow's latest text is on record


def test_reimport_of_a_published_article_reaches_the_chatbot(env) -> None:
    from app.models import CbEntry, SnArticle

    s, bot, sn = env
    _imp(s, bot, sn, [rec("KB1", "published", body="Old")])
    a = s.scalar(select(SnArticle))
    e = CbEntry(chatbot_id=bot.id, status="live", title=a.title, content="Old", sn_article_id=a.id, synced_title=a.title, synced_content="Old")
    s.add(e)
    s.commit()
    _imp(s, bot, sn, [rec("KB1", "published", body="Changed", updated=T2)])
    s.refresh(a)
    s.refresh(e)
    assert a.revision == 1 and a.content == "Changed"
    assert e.p_kind == "update" and e.p_content == "Changed" and e.content == "Old"
    _imp(s, bot, sn, [rec("KB1", "retired", body="Changed", updated=T3)])
    s.refresh(a)
    s.refresh(e)
    assert a.status == "retired" and a.revision == 2 and e.p_kind == "remove"


def test_servicenow_change_is_not_lost_behind_a_pending_edit(env) -> None:
    from app.models import SnArticle

    s, bot, sn = env
    _imp(s, bot, sn, [rec("KB1", "published", body="Old")])
    a = s.scalar(select(SnArticle))
    sn.edit(s, a, "Pat", content="My edit")
    s.commit()
    _imp(s, bot, sn, [rec("KB1", "published", body="SN new", updated=T2)])
    s.refresh(a)
    assert a.p_content == "My edit" and "SN new" in a.sn_content           # the edit stays; ServiceNow's text is kept on record
    assert a.sn_updated == T1                                              # not marked as dealt with
    a.p_stage = "review"
    sn.discard(s, a, "Pat")                                                # the edit is dropped
    s.commit()
    _imp(s, bot, sn, [rec("KB1", "published", body="SN new", updated=T2)])   # the same import again now offers the change
    s.refresh(a)
    assert a.p_kind == "servicenow" and a.p_content == "SN new" and a.sn_updated == T2


def test_merge_keeps_chatbot_entries_linked(env) -> None:
    from app.models import CbEntry, SnArticle

    s, bot, sn = env
    _imp(s, bot, sn, [rec("KB1", "published", body="A", sys_id="1" * 32)])
    dup = SnArticle(chatbot_id=bot.id, status="published", number="KB1", sys_id="2" * 32, title="Article KB1", content="A", sn_content="A")
    s.add(dup)
    s.flush()
    e = CbEntry(chatbot_id=bot.id, status="live", title="x", content="A", sn_article_id=dup.id)
    s.add(e)
    s.commit()
    _imp(s, bot, sn, [rec("KB1", "published", body="A", sys_id="1" * 32, updated=T2)])
    s.refresh(e)
    assert s.query(SnArticle).count() == 1 and e.sn_article_id == s.scalar(select(SnArticle.id))


def test_keywords_follow_servicenow_even_when_nothing_else_changed(env) -> None:
    from app.models import SnArticle

    s, bot, sn = env
    _imp(s, bot, sn, [rec("KB1", "published", body="Text")])
    a = s.scalar(select(SnArticle))
    assert a.keywords == []
    before = a.revision
    _imp(s, bot, sn, [{**rec("KB1", "published", body="Text"), "keywords": ["Canvas", "Gradebook"]}])   # same date, keywords only
    s.refresh(a)
    assert a.keywords == ["Canvas", "Gradebook"] and a.revision == before and a.content is not None
    assert sn.release_items(s, bot)[0]["keywords"] == ["Canvas", "Gradebook"]
