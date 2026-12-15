"""When a student is free: their normal week, and single weeks that are different."""
from __future__ import annotations

import re
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import FreeHours, User, now
from .users import current_user

SLOTS = 90  # Mon-Fri, 8 AM-5 PM, in half hours
NORMAL = "normal"
CENTRAL = ZoneInfo("America/Chicago")


def require_sa(user: User = Depends(current_user)) -> User:
    """The signed-in user, if they are a student. 403 otherwise."""
    if user.role != "sa":
        raise HTTPException(403, "Only students have free hours")
    return user


router = APIRouter(prefix="/api/free", dependencies=[Depends(require_sa)])


class NormalIn(BaseModel):
    slots: str


class WeekIn(NormalIn):
    note: str | None = None


def this_monday() -> date:
    """Monday of the current week in Texas."""
    today = now().astimezone(CENTRAL).date()
    return today - timedelta(days=today.weekday())


def clean_week(week: str) -> str:
    """The week's Monday as "2026-12-14". 422 unless it's a Monday from this week to 52 weeks ahead."""
    try:
        d = date.fromisoformat(week)
    except ValueError as e:
        raise HTTPException(422, "Pick a Monday") from e
    if d.weekday() != 0:
        raise HTTPException(422, "Pick a Monday")
    if d < this_monday():
        raise HTTPException(422, "That week has already passed")
    if d > this_monday() + timedelta(weeks=52):
        raise HTTPException(422, "Pick a week within the next year")
    return d.isoformat()  # fromisoformat also reads "20261214": one spelling per week, so no duplicate rows


def with_normal(marks: str, normal: str) -> str:
    """A different week as it really is: "-" takes the normal week's slot (twin of withNormal in web/src/lib/slots.ts)."""
    return "".join(n if m == "-" else m for m, n in zip(marks, normal))


def as_json(f: FreeHours) -> dict:
    return {"week": f.week, "slots": f.slots, "note": f.note}


def save(db: Session, user: User, week: str, slots: str, note: str | None = None) -> dict:
    """Add or replace the student's row for that week."""
    marks = "01" if week == NORMAL else "01-"  # a different week stores only what's different: "-" = same as normal
    if not re.fullmatch(f"[{marks}]{{{SLOTS}}}", slots):
        raise HTTPException(422, f"Free hours must be {SLOTS} slots of {' or '.join(marks)}")
    f = db.get(FreeHours, (user.id, week))
    if not f:
        f = FreeHours(user_id=user.id, week=week)
        db.add(f)
    f.slots, f.note = slots, note
    db.commit()
    return as_json(f)


@router.get("")
def my_free_hours(user: User = Depends(require_sa), db: Session = Depends(get_db)):
    """The student's normal week (all busy until they set it) and their different weeks from this week on."""
    monday = this_monday().isoformat()
    normal = db.get(FreeHours, (user.id, NORMAL))
    weeks = db.scalars(select(FreeHours).where(FreeHours.user_id == user.id, FreeHours.week != NORMAL,
                                               FreeHours.week >= monday).order_by(FreeHours.week))
    return {"this_week": monday, "normal": normal.slots if normal else "0" * SLOTS, "weeks": [as_json(f) for f in weeks]}


@router.put("/normal")
def save_normal(b: NormalIn, user: User = Depends(require_sa), db: Session = Depends(get_db)):
    return save(db, user, NORMAL, b.slots)


@router.put("/{week}")
def save_week(week: str, b: WeekIn, user: User = Depends(require_sa), db: Session = Depends(get_db)):
    note = (b.note or "").strip() or None
    if note and len(note) > 60:
        raise HTTPException(422, "Keep the note to 60 characters or less")
    return save(db, user, clean_week(week), b.slots, note)


@router.delete("/{week}")
def remove_week(week: str, user: User = Depends(require_sa), db: Session = Depends(get_db)):
    """Back to the normal week. "normal" itself isn't a date, so it can't be removed."""
    f = db.get(FreeHours, (user.id, clean_week(week)))
    if not f:
        raise HTTPException(404, "No different week for that date")
    db.delete(f)
    db.commit()
    return {"ok": True}
