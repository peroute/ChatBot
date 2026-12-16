"""Ceasar's Schedule: the app drafts a week from everyone's free hours, he edits it slot by slot and publishes it.

The draft rules limit only the draft. His own adds and removes are never checked against them."""
from __future__ import annotations

from collections import Counter
from dataclasses import asdict
from datetime import date, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import free
from .db import get_db
from .draft import PER_DAY, Rules, draft
from .models import DraftRules, FreeHours, Schedule, Shift, User, now
from .users import require_manager

SLOTS = free.SLOTS
router = APIRouter(prefix="/api/schedule", dependencies=[Depends(require_manager)])


# ── draft rules ────────────────────────────────────────────────────────────────
class RulesIn(BaseModel):
    need: int
    min_slots: int
    max_slots: int
    gap_slots: int
    cap_slots: int


def current_rules(db: Session) -> Rules:
    """Ceasar's saved rules, or the defaults if he never changed them."""
    r = db.get(DraftRules, 1)
    return Rules(r.need, r.min_slots, r.max_slots, r.gap_slots, r.cap_slots) if r else Rules()


# Declared before /{week}, or "rules" would be read as a week.
@router.get("/rules")
def get_rules(db: Session = Depends(get_db)):
    return asdict(current_rules(db))


@router.put("/rules")
def save_rules(b: RulesIn, db: Session = Depends(get_db)):
    """Applies to new drafts and Redraft only; schedules already made stay as they are."""
    ok = (1 <= b.need <= 30 and 1 <= b.min_slots <= b.max_slots <= PER_DAY  # a shift fits in one day
          and 1 <= b.gap_slots <= 16 and b.min_slots <= b.cap_slots <= 58)  # cap fits one shortest shift; 58 slots = 29 h, TTU's limit on breaks
    if not ok:
        raise HTTPException(422, "Check the draft rules")
    r = db.get(DraftRules, 1)
    if not r:
        r = DraftRules(id=1)
        db.add(r)
    for k, v in b.model_dump().items():
        setattr(r, k, v)
    db.commit()
    return b.model_dump()


# ── weeks ──────────────────────────────────────────────────────────────────────
def check_week(week: str) -> tuple[str, bool]:
    """The week as "2026-12-21" and whether it can be changed (this week or next). 422 for a non-Monday or further ahead."""
    try:
        d = date.fromisoformat(week)
    except ValueError as e:
        raise HTTPException(422, "Pick a Monday") from e
    if d.weekday() != 0:
        raise HTTPException(422, "Pick a Monday")
    monday = free.this_monday()
    if d > monday + timedelta(weeks=1):
        raise HTTPException(422, "Pick this week or next")
    return d.isoformat(), d >= monday


def free_for_week(db: Session, week: str) -> dict[int, str]:
    """Every student's free slots that week: the normal week, with that week's differences on top. No rows = never free."""
    normal: dict[int, str] = {}
    different: dict[int, str] = {}
    for f in db.scalars(select(FreeHours).where(FreeHours.week.in_([free.NORMAL, week]))):
        (normal if f.week == free.NORMAL else different)[f.user_id] = f.slots
    out = {}
    for uid in db.scalars(select(User.id).where(User.role == "sa")):
        n = normal.get(uid, "0" * SLOTS)
        out[uid] = free.with_normal(different[uid], n) if uid in different else n
    return out


def add_draft(db: Session, week: str) -> None:
    """Adds a fresh draft's shifts for the week to the session (the caller commits)."""
    names = {u.id: u.name for u in db.scalars(select(User).where(User.role == "sa"))}
    pairs = draft(free_for_week(db, week), names, current_rules(db))
    db.add_all(Shift(week=week, slot=s, user_id=u) for s, u in pairs)


def week_view(db: Session, week: str, editable: bool) -> dict:
    """Everything the Schedule page needs for one week, so the grid and side panel need no other calls."""
    s = db.get(Schedule, week)
    slots: list[list[int]] = [[] for _ in range(SLOTS)]
    for sh in db.scalars(select(Shift).where(Shift.week == week).order_by(Shift.slot, Shift.user_id)):
        slots[sh.slot].append(sh.user_id)
    on = Counter(uid for people in slots for uid in people)
    fr = free_for_week(db, week)
    students = [{"id": u.id, "name": u.name, "free": fr[u.id], "hours": on[u.id] / 2}
                for u in db.scalars(select(User).where(User.role == "sa").order_by(User.name, User.id))]
    return {"week": week, "editable": editable, "exists": s is not None,
            # always UTC: read back from Postgres it comes in the server's time zone, so the same moment would print differently
            "published_at": s.published_at.astimezone(timezone.utc).isoformat() if s and s.published_at else None,
            "slots": slots, "students": students, "rules": asdict(current_rules(db))}


def open_week(db: Session, week: str, unpublished: bool = False) -> tuple[str, Schedule]:
    """For changes: the week must be this or next, and already opened (drafted).
    unpublished: also refuse a published week, so students only ever see what Ceasar published."""
    week, editable = check_week(week)
    if not editable:
        raise HTTPException(422, "Past weeks can't be changed")
    s = db.get(Schedule, week)
    if not s:
        raise HTTPException(404, "Open the week first")
    if unpublished and s.published_at:
        raise HTTPException(409, "Unpublish first")
    return week, s


@router.get("/{week}")
def get_week(week: str, db: Session = Depends(get_db)):
    """This or next week is drafted the first time it's opened. A past week is only shown, never created."""
    week, editable = check_week(week)
    if editable and not db.get(Schedule, week):
        db.add(Schedule(week=week))
        add_draft(db, week)
        try:
            db.commit()
        except IntegrityError:  # another tab drafted it at the same moment: keep theirs
            db.rollback()
    return week_view(db, week, editable)


@router.post("/{week}/redraft")
def redraft(week: str, db: Session = Depends(get_db)):
    """Start over from the current free hours and rules. Ceasar's edits to this week are lost (the page asks first)."""
    week, _ = open_week(db, week, unpublished=True)
    db.execute(delete(Shift).where(Shift.week == week))
    add_draft(db, week)
    db.commit()
    return week_view(db, week, True)


def check_slot(db: Session, slot: int, user_id: int) -> None:
    if not 0 <= slot < SLOTS:
        raise HTTPException(422, f"Slot must be 0 to {SLOTS - 1}")
    u = db.get(User, user_id)
    if not u or u.role != "sa":
        raise HTTPException(404, "No such student")


@router.put("/{week}/slots/{slot}/{user_id}")
def add_to_slot(week: str, slot: int, user_id: int, db: Session = Depends(get_db)):
    """Ceasar puts someone on a slot, even if they aren't free or are over the cap: his call."""
    week, _ = open_week(db, week, unpublished=True)
    check_slot(db, slot, user_id)
    if not db.get(Shift, (week, slot, user_id)):
        db.add(Shift(week=week, slot=slot, user_id=user_id))
        try:
            db.commit()
        except IntegrityError:  # the same add from another tab got there first: same result
            db.rollback()
    return week_view(db, week, True)


@router.delete("/{week}/slots/{slot}/{user_id}")
def remove_from_slot(week: str, slot: int, user_id: int, db: Session = Depends(get_db)):
    week, _ = open_week(db, week, unpublished=True)
    check_slot(db, slot, user_id)
    db.execute(delete(Shift).where(Shift.week == week, Shift.slot == slot, Shift.user_id == user_id))
    db.commit()
    return week_view(db, week, True)


@router.post("/{week}/publish")
def publish(week: str, db: Session = Depends(get_db)):
    """Locks the week. The time is the latest publish, so it changes after Unpublish and publish again."""
    week, s = open_week(db, week)
    s.published_at = now()
    db.commit()
    return week_view(db, week, True)


@router.post("/{week}/unpublish")
def unpublish(week: str, db: Session = Depends(get_db)):
    """Back to a draft Ceasar can edit or redraft; students stop seeing it until he publishes again."""
    week, s = open_week(db, week)
    s.published_at = None
    db.commit()
    return week_view(db, week, True)
