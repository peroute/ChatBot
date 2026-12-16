"""Ceasar's student list: who's on it, and adding someone (they show as Invited until they sign up)."""
from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import free
from .db import get_db
from .models import FreeHours, Schedule, Shift, User
from .users import norm_email, norm_phone, require_manager

router = APIRouter(prefix="/api/students", dependencies=[Depends(require_manager)])


class StudentIn(BaseModel):
    name: str
    email: str
    phone: str | None = None  # Ceasar often only knows name and email; the student gives it at sign-up


def clean_person(name: str | None, email: str | None, phone: str | None) -> tuple[str, str, str | None]:
    """Trimmed name, normalised email and phone (None when left blank). 422 with a message the form can show."""
    name, email = (name or "").strip(), norm_email(email or "")
    if not name or len(name) > 80:
        raise HTTPException(422, "Enter a name (up to 80 characters)")
    if "@" not in email or len(email) > 200:
        raise HTTPException(422, "Enter a valid email")
    if not (phone or "").strip():
        return name, email, None
    try:
        return name, email, norm_phone(phone)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


class StudentPatch(BaseModel):
    """Only the fields sent are changed. A blank phone clears it."""

    name: str | None = None
    email: str | None = None
    phone: str | None = None


def as_json(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone,
            "status": "signed_up" if u.password_hash else "invited"}


@router.get("")
def list_students(db: Session = Depends(get_db)):
    """Every student, with the weeks from this one on that differ from their normal week,
    and their hours in next week's schedule (None until that week is opened)."""
    changes = defaultdict(list)  # by student, from one query instead of one per student
    for f in db.scalars(select(FreeHours).where(FreeHours.week != free.NORMAL, FreeHours.week >= free.this_monday().isoformat())
                        .order_by(FreeHours.week)):
        changes[f.user_id].append({"week": f.week, "note": f.note})
    nxt = (free.this_monday() + timedelta(days=7)).isoformat()
    slots = dict(db.execute(select(Shift.user_id, func.count()).where(Shift.week == nxt).group_by(Shift.user_id)).all())
    opened = db.get(Schedule, nxt) is not None
    return [as_json(u) | {"changes": changes[u.id], "hours_next_week": slots.get(u.id, 0) / 2 if opened else None}
            for u in db.scalars(select(User).where(User.role == "sa").order_by(User.name))]


@router.post("")
def add_student(b: StudentIn, db: Session = Depends(get_db)):
    name, email, phone = clean_person(b.name, b.email, b.phone)
    u = User(name=name, email=email, phone=phone, role="sa")
    db.add(u)
    try:
        db.commit()
    except IntegrityError as e:  # the unique email: also catches two adds of the same email at once
        db.rollback()
        raise HTTPException(409, "That email is already on the list") from e
    return as_json(u)


@router.patch("/{student_id}")
def edit_student(student_id: int, b: StudentPatch, db: Session = Depends(get_db)):
    """Ceasar fixes a student's name, email or phone (e.g. a typo that stops them signing up)."""
    u = db.get(User, student_id)
    if not u or u.role != "sa":  # never the manager's own account
        raise HTTPException(404, "No such student")
    sent = b.model_fields_set
    name, email, phone = clean_person(b.name if "name" in sent else u.name, b.email if "email" in sent else u.email,
                                      b.phone if "phone" in sent else u.phone)
    u.name, u.email, u.phone = name, email, phone
    try:
        db.commit()
    except IntegrityError as e:  # the new email belongs to someone else
        db.rollback()
        raise HTTPException(409, "That email is already on the list") from e
    return as_json(u)
