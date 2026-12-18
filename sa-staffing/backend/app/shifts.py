"""A student's own shifts and the open spots they can pick up, in published weeks only (this week and next)."""
from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Callable, Iterable

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import free, models, schedule, settings, texts
from .db import get_db
from .draft import PER_DAY
from .free import CENTRAL, require_sa
from .models import Alert, Schedule, Shift, User, active_on

router = APIRouter(prefix="/api/shifts", dependencies=[Depends(require_sa)])


def runs(slots: Iterable[int]) -> list[tuple[int, int]]:
    """Back-to-back slots as (first, last) pairs, sorted. A run never crosses into the next day."""
    out: list[tuple[int, int]] = []
    for s in sorted(slots):
        if out and out[-1][1] == s - 1 and s // PER_DAY == out[-1][0] // PER_DAY:
            out[-1] = (out[-1][0], s)
        else:
            out.append((s, s))
    return out


def slot_start(week: str, slot: int) -> datetime:
    """When a slot starts, in Texas time."""
    d = date.fromisoformat(week) + timedelta(days=slot // PER_DAY)
    n = slot % PER_DAY
    return datetime.combine(d, time(8 + n // 2, 30 * (n % 2)), CENTRAL)


def touching(a: int, b: int, mine: set[int]) -> tuple[int, int]:
    """How many of the student's own slots sit right before a and right after b, the same day."""
    before = after = 0
    while a - before - 1 in mine and (a - before - 1) // PER_DAY == a // PER_DAY:
        before += 1
    while b + after + 1 in mine and (b + after + 1) // PER_DAY == b // PER_DAY:
        after += 1
    return before, after


def stretches(open_slots: set[int], free: str, mine: set[int], cap_slots: int, max_slots: int,
              started: Callable[[int], bool], min_slots: int = 1) -> list[tuple[int, int]]:
    """The stretches a student can pick up: open slots they're free for, not on, not started.
    Trimmed so the week stays within cap_slots and a shift joined with their own stays within max_slots;
    dropped if the shift they'd end up with is shorter than min_slots."""
    candidates = {s for s in open_slots if free[s] == "1" and s not in mine and not started(s)}
    room = cap_slots - len(mine)
    out = []
    for a, end in runs(candidates):
        before, after = touching(a, end, mine)
        b = end
        if before + (b - a + 1) + after > max_slots:  # cut the end, so it no longer joins the shift after it
            b = min(b - 1, a + max_slots - before - 1)
        b = min(b, a + room - 1)
        if b >= a and before + (b - a + 1) + (after if b == end else 0) >= min_slots:
            out.append((a, b))
            room -= b - a + 1
    return out


# ── with the database ─────────────────────────────────────────────────────────
def now() -> datetime:
    """The current time (its own name here so tests can set the clock)."""
    return models.now()


def week_slots(db: Session, week: str) -> list[list[int]]:
    """User ids on each of the week's 90 slots."""
    slots: list[list[int]] = [[] for _ in range(free.SLOTS)]
    for sh in db.scalars(select(Shift).where(Shift.week == week)):
        slots[sh.slot].append(sh.user_id)
    return slots


def my_stretches(db: Session, week: str, user_id: int, slots: list[list[int]] | None = None,
                 free_time: str | None = None) -> list[tuple[int, int]]:
    """The open stretches this student can pick up in the week. None when Ceasar has turned pick-ups off.
    Anyone can pick up, free or not, until their last day; pass free_time to keep only what they said they're free for
    (who gets texted)."""
    if not settings.current_settings(db).allow_pickups:
        return []
    if free_time is None:
        free_time = schedule.cut("1" * free.SLOTS, week, db.get(User, user_id).removed_on)
    slots = slots or week_slots(db, week)
    rules = schedule.current_rules(db)
    short = {i for i, people in enumerate(slots) if len(people) < rules.need}
    for a in db.scalars(select(Alert).where(Alert.week == week, Alert.user_id == user_id)):
        short -= set(range(a.first_slot, a.last_slot + 1))  # never offer a student the shift they just dropped
    mine = {i for i, people in enumerate(slots) if user_id in people}
    t = now()
    return stretches(short, free_time, mine, rules.cap_slots, rules.max_slots,
                     lambda s: slot_start(week, s) <= t, rules.min_slots)


def check_range(first: int, last: int) -> None:
    """422 unless first..last is a real stretch of slots on one day."""
    if not (0 <= first <= last < free.SLOTS and first // PER_DAY == last // PER_DAY):
        raise HTTPException(422, "Pick a shift on one day")


def lock_week(db: Session, week: str) -> Schedule:
    """The week's schedule row, locked until commit, so two students changing it at once take turns. 404 unless published."""
    s = db.execute(select(Schedule).where(Schedule.week == week).with_for_update()).scalar_one_or_none()
    if not s or not s.published_at:
        raise HTTPException(404, "Not posted yet")
    return s


def can_drop(week: str, first: int, notice_hours: int) -> bool:
    """A shift can be dropped until notice_hours before it starts."""
    return slot_start(week, first) - timedelta(hours=notice_hours) > now()


def manager(db: Session) -> User | None:
    """Ceasar."""
    return db.scalars(select(User).where(User.role == "manager")).first()


def textable(u: User | None) -> bool:
    """Only people who signed up (agreed to texts) and gave a phone get texts."""
    return bool(u and u.phone and u.password_hash)


def helpers(db: Session, week: str, first: int, last: int, exclude: int) -> list[tuple[User, tuple[int, int]]]:
    """Signed-up students (not `exclude`, not removed) free for part of first..last, each with the stretch they could take."""
    slots = week_slots(db, week)
    free_time = schedule.free_for_week(db, week)
    out = []
    for u in db.scalars(select(User).where(User.role == "sa", User.id != exclude, active_on(models.today()))
                        .order_by(User.name, User.id)):
        if textable(u):
            hit = next(((a, b) for a, b in my_stretches(db, week, u.id, slots, free_time[u.id]) if a <= last and b >= first), None)
            if hit:
                out.append((u, hit))
    return out


def text_helpers(tasks: BackgroundTasks, db: Session, week: str, first: int, last: int, exclude: int,
                 only: set[int] | None = None) -> int:
    """Text everyone who could fill first..last (text 2), or only those of them in `only`. Returns how many were texted."""
    m = manager(db)
    boss = m.name.split()[0] if m else "Ceasar"
    found = [(u, part) for u, part in helpers(db, week, first, last, exclude) if only is None or u.id in only]
    for u, (a, b) in found:
        tasks.add_task(texts.send_text, u.phone,
                       f"{boss} needs help {texts.span(week, a, b)}. First to pick it up gets it: {texts.link('/my-shifts')}")
    return len(found)


def view(db: Session, user: User) -> dict:
    """This week and next as the student sees them: a draft week shows nothing."""
    monday = free.this_monday()
    notice = settings.current_settings(db).notice_hours
    weeks = []
    for week in (monday.isoformat(), (monday + timedelta(weeks=1)).isoformat()):
        s = db.get(Schedule, week)
        w = {"week": week, "published": bool(s and s.published_at), "shifts": [], "open": []}
        if w["published"]:
            slots = week_slots(db, week)
            w["shifts"] = [{"first": a, "last": b, "can_drop": can_drop(week, a, notice)}
                           for a, b in runs(i for i, people in enumerate(slots) if user.id in people)]
            w["open"] = [{"first": a, "last": b} for a, b in my_stretches(db, week, user.id, slots)]
        weeks.append(w)
    return {"weeks": weeks, "notice_hours": notice}


class PickupIn(BaseModel):
    first: int
    last: int


@router.get("")
def my_shifts(user: User = Depends(require_sa), db: Session = Depends(get_db)):
    return view(db, user)


@router.post("/{week}/pickup")
def pickup(week: str, b: PickupIn, user: User = Depends(require_sa), db: Session = Depends(get_db)):
    """Take part or all of an open stretch. Checked again under the lock, so of two students tapping at once only one gets it."""
    check_range(b.first, b.last)
    if not settings.current_settings(db).allow_pickups:
        raise HTTPException(409, "Pick-ups are turned off")
    lock_week(db, week)
    slots = week_slots(db, week)
    if not any(a <= b.first <= b.last <= z for a, z in my_stretches(db, week, user.id, slots)):
        raise HTTPException(409, "Already covered")
    # part of a stretch can still be too short on its own, so check the shift they'd end up with
    before, after = touching(b.first, b.last, {i for i, people in enumerate(slots) if user.id in people})
    if before + (b.last - b.first + 1) + after < schedule.current_rules(db).min_slots:
        raise HTTPException(409, "Too short to pick up")
    db.add_all(Shift(week=week, slot=s, user_id=user.id) for s in range(b.first, b.last + 1))
    db.commit()
    return view(db, user)


@router.post("/{week}/drop")
def drop(week: str, b: PickupIn, tasks: BackgroundTasks, user: User = Depends(require_sa), db: Session = Depends(get_db)):
    """Can't make it: give back one whole shift, tell Ceasar, and (if he chose Automatic) text who could fill it."""
    check_range(b.first, b.last)
    lock_week(db, week)
    mine = db.scalars(select(Shift.slot).where(Shift.week == week, Shift.user_id == user.id)).all()
    if (b.first, b.last) not in runs(mine):
        raise HTTPException(404, "Not your shift")
    if not can_drop(week, b.first, settings.current_settings(db).notice_hours):
        raise HTTPException(409, "Too late to drop this shift")
    db.query(Shift).filter(Shift.week == week, Shift.user_id == user.id, Shift.slot.between(b.first, b.last)).delete()
    db.add(Alert(week=week, user_id=user.id, first_slot=b.first, last_slot=b.last))
    db.commit()
    m = manager(db)
    if textable(m):  # texts go out after the response, so a slow Twilio never holds up the student
        tasks.add_task(texts.send_text, m.phone,
                       f"{user.name} can't make {texts.span(week, b.first, b.last)}. Open the schedule: {texts.link(f'/schedule?week={week}')}")
    if settings.current_settings(db).auto_fill:
        text_helpers(tasks, db, week, b.first, b.last, user.id)
    return view(db, user)
