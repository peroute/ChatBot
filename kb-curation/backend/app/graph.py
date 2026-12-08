"""The Knowledge Map: a knowledge base as connected pieces. Knowledge base → categories → articles, the web pages
each category or article is kept in line with, and the chatbot that answers from it. Read-only, no article text."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from . import chatbot_kb, servicenow as sn
from .models import CbEntry, Chatbot, SnArticle, SnCategory, SnLink, User, now
from .users import allowed_cats, article_in

INTERNAL = sn.INTERNAL


def kb_graph(db: Session, bot: Chatbot, cats: set[int] | None) -> dict:
    """One knowledge base's pieces. `cats` is what the person may see (None: all of it)."""
    every = list(db.scalars(select(SnCategory).where(SnCategory.chatbot_id == bot.id).order_by(SnCategory.position, SnCategory.id)))
    arts = list(db.scalars(select(SnArticle).options(*sn.no_text()).where(SnArticle.chatbot_id == bot.id, article_in(cats)).order_by(SnArticle.id)))
    by_id = {c.id: c for c in every}
    keep: set[int] = set()                                  # a category is shown with all its parents
    for cid in ({a.category_id or a.p_category_id for a in arts} if cats is not None else set(by_id)):
        while cid in by_id and cid not in keep:
            keep.add(cid)
            cid = by_id[cid].parent_id
    seen = {a.id for a in arts}
    follows: dict[int, int] = {}
    whole = cats is None
    if whole and not bot.direct_feed:                       # chatbot entries that follow an article
        follows = dict(db.execute(select(CbEntry.sn_article_id, func.count()).where(
            CbEntry.chatbot_id == bot.id, CbEntry.status == "live", CbEntry.sn_article_id.is_not(None)).group_by(CbEntry.sn_article_id)).all())
    given: set[int] = set()
    chatbot = None
    if whole:
        src = chatbot_kb.source_state(db, bot)
        if bot.direct_feed:
            v = sn.latest(db, bot)
            given = {it["entry_id"] for it in chatbot_kb.direct_items(v)}
            chatbot = {"direct": True, "entries": len(given), "feed_on": bool(src.get("feed_on")), "version": v.number if v else None}
        else:
            v = chatbot_kb.latest(db, bot)
            n = db.scalar(select(func.count()).select_from(CbEntry).where(CbEntry.chatbot_id == bot.id, CbEntry.status == "live")) or 0
            chatbot = {"direct": False, "entries": n, "feed_on": bool(src.get("feed_on")), "version": v.number if v else None}
    links = [l for l in db.scalars(select(SnLink).where(SnLink.chatbot_id == bot.id).order_by(SnLink.id))
             if l.category_id in keep and (l.article_id is None or l.article_id in seen)]
    return {
        "key": bot.key, "name": bot.name, "whole": whole, "chatbot": chatbot,
        "categories": [{"id": c.id, "parent": c.parent_id if c.parent_id in keep else None, "name": c.name, "path": c.path}
                       for c in every if c.id in keep],
        "articles": [{"id": a.id, "category": (a.category_id or a.p_category_id) if (a.category_id or a.p_category_id) in keep else None,
                      "number": a.number, "title": (a.title or a.p_title or "Untitled").strip(), "status": a.status,
                      "internal": INTERNAL in (a.labels or []), "flags": [f for f in (a.labels or []) if f != INTERNAL],
                      "chatbot": bool(follows.get(a.id)) or a.id in given}
                     for a in arts],
        "pages": [{"id": l.id, "url": l.url, "title": l.title or l.label or l.url, "status": l.status, "category": l.category_id,
                   "article": l.article_id, "checked": l.last_checked_at, "changed": l.last_changed_at} for l in links],
    }


def all_graph(db: Session, user: User) -> dict:
    out = []
    for bot in db.scalars(select(Chatbot).order_by(Chatbot.id)):
        cats = allowed_cats(db, user, bot.id)
        if cats != set():
            out.append(kb_graph(db, bot, cats))
    return {"generated_at": now(), "kbs": out}
