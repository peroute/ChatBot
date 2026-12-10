"""Try the live chatbot from an article page: ask it a question, see whether its answer comes from the article,
and see when the chatbot will have what was last published.

The question goes to the real chatbot (CHATBOT_API_URL), so the answer is exactly what students would get now.
These test questions show up in the chatbot's logs with the user agent KB_TEST_AGENT."""
from __future__ import annotations

import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import ai, chatbot_kb as cb, servicenow as sn
from .config import CHATBOT_API_URL
from .db import get_db
from .models import CbEntry, CbSource, Chatbot, SnArticle, TryLog, User
from .users import actor, allowed_cats, current_user, fits

router = APIRouter(dependencies=[Depends(current_user)])
KB_TEST_AGENT = "KB-Curation-Test/1.0"
LOAD_MINUTES = 5            # how long the chatbot takes to read a new version once it has seen it, at most, as a rule
MAX_ANSWER = 20_000
_agents: dict = {"at": 0.0, "data": None}


class Turn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(max_length=6000)


class TryIn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[Turn] = Field(default_factory=list, max_length=30)
    session_id: str = Field(default="", max_length=80)
    article_id: int | None = None     # a ServiceNow article: check whether the answer comes from it
    entry_id: int | None = None       # or a chatbot KB entry


def _bot(db: Session, key: str, user: User) -> tuple[Chatbot, set[int] | None]:
    bot = db.scalar(select(Chatbot).where(Chatbot.key == key))
    cats = allowed_cats(db, user, bot.id) if bot else set()
    if not bot or cats == set():
        raise HTTPException(404, "Chatbot not found")
    return bot, cats


def _subject(db: Session, bot: Chatbot, cats: set[int] | None, article_id: int | None, entry_id: int | None):
    """The article or entry the page is about, if the user may see it."""
    if article_id is not None:
        a = db.get(SnArticle, article_id)
        if not a or a.chatbot_id != bot.id or not fits(cats, a.category_id, a.p_category_id):
            raise HTTPException(404, "Article not found")
        return a
    if entry_id is not None:
        e = db.get(CbEntry, entry_id)
        if not e or e.chatbot_id != bot.id or cats is not None:      # the chatbot KB is for people with the whole KB
            raise HTTPException(404, "Entry not found")
        return e
    return None


def _live_agents() -> list[dict] | None:
    """The chatbot's GET /agents, kept for 15 seconds. None when the chatbot can't be reached."""
    if not CHATBOT_API_URL:
        return None
    if time.monotonic() - _agents["at"] < 15 and _agents["data"] is not None:
        return _agents["data"]
    try:
        r = httpx.get(f"{CHATBOT_API_URL}/agents", timeout=10, headers={"User-Agent": KB_TEST_AGENT})
        r.raise_for_status()
        data = r.json()
    except Exception:
        data = None
    _agents.update(at=time.monotonic(), data=data)
    return data


def _when(s: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(s) if s else None
    except ValueError:
        return None


def freshness(db: Session, bot: Chatbot) -> dict:
    """Which version is published for the chatbot, which one it has loaded, and when it will have the latest."""
    v = sn.latest(db, bot) if bot.direct_feed else cb.latest(db, bot)
    src = db.get(CbSource, bot.id)
    out: dict = {"published_version": v.number if v else None, "published_at": v.created_at if v else None,
                 "feed_on": bool(src and src.feed_on), "chatbot_version": None, "loaded_at": None, "checked_at": None,
                 "next_check_at": None, "poll_minutes": None, "expected_by": None, "load_minutes": LOAD_MINUTES}
    if not CHATBOT_API_URL:
        return out | {"state": "unknown", "message": "The chatbot's address isn't set up in KB Curation (CHATBOT_API_URL)."}
    if not (src and src.feed_on and v):
        return out | {"state": "off", "message": "This chatbot doesn't answer from KB Curation yet, so changes here don't reach it."}
    agents = _live_agents()
    me = next((x for x in agents or [] if x.get("id") == bot.key), None)
    if me is None:
        return out | {"state": "unknown", "message": "The chatbot can't be reached right now."}
    nxt = _when(me.get("kb_next_check_at"))
    out |= {"chatbot_version": me.get("kb_version"), "loaded_at": me.get("kb_last_updated"), "checked_at": me.get("kb_checked_at"),
            "next_check_at": me.get("kb_next_check_at"), "poll_minutes": me.get("kb_poll_minutes")}
    if me.get("kb_loading"):
        return out | {"state": "loading", "expected_by": datetime.now(timezone.utc) + timedelta(minutes=LOAD_MINUTES),
                      "message": "The chatbot is loading the latest version now. It usually takes a few minutes."}
    if me.get("kb_version") == v.number:
        return out | {"state": "current", "message": f"The chatbot has the latest version ({v.number})."}
    if "kb_version" not in me:      # a chatbot from before it reported versions
        return out | {"state": "unknown", "message": "The chatbot doesn't say which version it has."}
    out["expected_by"] = (nxt + timedelta(minutes=LOAD_MINUTES)) if nxt else None
    on = f"version {me['kb_version']}" if me.get("kb_version") else "an older version"
    return out | {"state": "waiting", "message": f"Version {v.number} is published, but the chatbot is still on {on}."}


def subject_state(db: Session, bot: Chatbot, s) -> dict:
    """Is this article's (or entry's) latest text in what the chatbot is given? in | changed | out | internal."""
    if isinstance(s, SnArticle) and bot.direct_feed:
        v = sn.latest(db, bot)
        given = {it["entry_id"] for it in cb.direct_items(v)}
        item = next((it for it in (v.items if v else []) if it.get("entry_id") == s.id), None)
        if s.id in given:
            if sn.has_proposal(s) or (item and item.get("revision") != s.revision):
                return {"state": "changed", "message": "This article has changes that aren't in a release yet. The chatbot answers from the "
                                                       f"version in release {v.number} until you publish a new release."}
            return {"state": "in", "message": f"This article is in release {v.number}, which the chatbot answers from."}
        if item and cb.INTERNAL in (item.get("labels") or []):
            return {"state": "internal", "message": "This article is Internal only, so the chatbot is never given it."}
        return {"state": "out", "message": "This article isn't in the latest release, so the chatbot doesn't have it. Publish a release to add it."}
    if isinstance(s, SnArticle):
        e = db.scalar(select(CbEntry).where(CbEntry.sn_article_id == s.id, CbEntry.status.in_(("live", "proposed"))).order_by(CbEntry.id).limit(1))
        if e is None:
            return {"state": "out", "message": "No chatbot KB entry follows this article, so the chatbot doesn't answer from it."}
        st = subject_state(db, bot, e)
        if st["state"] == "in" and sn.has_proposal(s):
            return {"state": "changed", "message": "This article has changes waiting for review. Once approved, its chatbot KB entry "
                                                   "is updated in Chatbot review and goes out with the next chatbot KB version."}
        if st["state"] == "in" and ((s.title or "") != (e.synced_title or "") or (s.content or "") != (e.synced_content or "")):
            return {"state": "changed", "message": "The chatbot KB entry hasn't caught up with this article's latest text yet. "
                                                   "Check Chatbot review, then publish a chatbot KB version."}
        return st
    v = cb.latest(db, bot)
    item = next((it for it in (v.items if v else []) if it.get("entry_id") == s.id), None)
    if item is None:
        return {"state": "out", "message": "This entry isn't in a published chatbot KB version yet, so the chatbot doesn't have it."}
    if cb.has_proposal(s) or item.get("revision") != s.revision:
        return {"state": "changed", "message": f"This entry has changes that aren't published yet. The chatbot answers from version {v.number} until you publish."}
    return {"state": "in", "message": f"This entry is in chatbot KB version {v.number}."}


def _ask_chatbot(key: str, b: TryIn) -> str:
    body = {"message": b.message, "session_id": b.session_id or f"kb-curation-test-{uuid.uuid4()}",
            "history": [t.model_dump() for t in b.history]}
    try:
        with httpx.stream("POST", f"{CHATBOT_API_URL}/chat/{key}", json=body, timeout=httpx.Timeout(150, connect=10),
                          headers={"User-Agent": KB_TEST_AGENT}) as r:
            if r.status_code == 429:
                raise HTTPException(429, "The chatbot is getting too many questions from KB Curation right now. Try again in a minute.")
            if r.status_code >= 400:
                r.read()
                try:
                    detail = r.json().get("detail")
                except Exception:
                    detail = None
                raise HTTPException(502, f"The chatbot answered with an error: {detail or r.status_code}")
            text = ""
            for chunk in r.iter_text():
                text += chunk
                if len(text) > MAX_ANSWER:
                    break
            return text.strip()
    except httpx.HTTPError:
        raise HTTPException(502, "The chatbot can't be reached right now.")


CHECK_SYSTEM = """You check whether a chatbot's answer came from one knowledge base article.
Reply with JSON only: {"verdict": "uses" | "partly" | "no", "reason": "<one short sentence>"}.
"uses": the answer's facts clearly come from this article. "partly": some of it does, or it is only touched on.
"no": the answer does not use this article (it says something else, says it doesn't know, or answers from elsewhere).
If the answer contradicts the article, say "no" and say what differs."""


def check_answer(subject: tuple[str, str] | None, question: str, answer: str) -> dict | None:
    if subject is None or not ai.enabled() or not answer:
        return None
    title, text = subject
    prompt = f"Article title: {title}\n\nArticle text:\n{text[:12000]}\n\nQuestion asked: {question}\n\nChatbot's answer:\n{answer[:6000]}"
    try:
        d = ai.ask_json(CHECK_SYSTEM, prompt, kind="small", max_tokens=300, timeout=60)
    except Exception:
        return None
    verdict = d.get("verdict") if d.get("verdict") in ("uses", "partly", "no") else None
    return {"verdict": verdict, "reason": str(d.get("reason") or "")[:400]} if verdict else None


@router.get("/api/chatbots/{key}/try/status")
def try_status(key: str, article_id: int | None = None, entry_id: int | None = None,
               user: User = Depends(current_user), db: Session = Depends(get_db)):
    bot, cats = _bot(db, key, user)
    s = _subject(db, bot, cats, article_id, entry_id)
    return {"chatbot": bot.name, "available": bool(CHATBOT_API_URL), "freshness": freshness(db, bot),
            "subject": subject_state(db, bot, s) if s is not None else None}


@router.post("/api/chatbots/{key}/try")
def try_chatbot(key: str, b: TryIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    bot, cats = _bot(db, key, user)
    s = _subject(db, bot, cats, b.article_id, b.entry_id)
    if not CHATBOT_API_URL:
        raise HTTPException(503, "The chatbot's address isn't set up in KB Curation (CHATBOT_API_URL).")
    subject = None if s is None else sn.current_text(s) if isinstance(s, SnArticle) else (s.title or "", s.content or "")
    key, bot_id, who, uid = bot.key, bot.id, actor(user), user.id
    db.rollback()                                 # end the transaction so no connection is held while the chatbot answers
    t = time.monotonic()
    answer = _ask_chatbot(key, b)
    seconds = round(time.monotonic() - t, 1)
    check = check_answer(subject, b.message, answer)
    log = TryLog(chatbot_id=bot_id, user_id=uid, actor=who, article_id=b.article_id if s is not None else None,
                 entry_id=b.entry_id if s is not None else None, question=b.message, answer=answer,
                 verdict=check["verdict"] if check else None, reason=check["reason"] if check else "", seconds=seconds)
    db.add(log)
    db.commit()
    return {"answer": answer, "seconds": seconds, "check": check, "id": log.id}


@router.get("/api/chatbots/{key}/try/history")
def try_history(key: str, everyone: bool = False, article_id: int | None = None, limit: int = 50,
                user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Questions asked with Try in chatbot, newest first: your own, or everyone's (for people with the whole KB)."""
    bot, cats = _bot(db, key, user)
    q = select(TryLog).where(TryLog.chatbot_id == bot.id)
    if not everyone or cats is not None:
        q = q.where(TryLog.user_id == user.id)
    if article_id is not None:
        q = q.where(TryLog.article_id == article_id)
    rows = list(db.scalars(q.order_by(TryLog.id.desc()).limit(max(1, min(limit, 200)))))
    titles = {a.id: a.title for a in db.scalars(select(SnArticle).where(SnArticle.id.in_({r.article_id for r in rows if r.article_id})))}
    entries = {e.id: e.title for e in db.scalars(select(CbEntry).where(CbEntry.id.in_({r.entry_id for r in rows if r.entry_id})))}
    return [{"id": r.id, "question": r.question, "answer": r.answer, "verdict": r.verdict, "reason": r.reason, "seconds": r.seconds,
             "actor": r.actor, "mine": r.user_id == user.id, "created_at": r.created_at,
             "article_id": r.article_id, "entry_id": r.entry_id,
             "about": titles.get(r.article_id) if r.article_id else entries.get(r.entry_id) if r.entry_id else None} for r in rows]
